import { Test, TestingModule } from '@nestjs/testing';
import {
  ChapaWebhookProcessorService,
  toSafeProcessingError,
} from '../providers/chapa/chapa-webhook-processor.service';
import { WebhookRetryWorker } from '../providers/chapa/webhook-retry.worker';
import { PrismaService } from '../../../prisma.service';
import { PaymentVerificationWorker } from '../payment-verification.worker';

jest.mock('crypto', () => ({
  ...jest.requireActual<typeof import('crypto')>('crypto'),
  randomUUID: () => 'lease-token-1',
}));

const LEASE = 'lease-token-1';

const makePrisma = () => ({
  webhookEvent: {
    updateMany: jest.fn(),
    findUnique: jest.fn(),
    findMany: jest.fn(),
  },
  paymentIntent: {
    findUnique: jest.fn(),
  },
});

const makeVerificationWorker = () => ({
  verify: jest.fn(),
});

describe('ChapaWebhookProcessorService', () => {
  let processor: ChapaWebhookProcessorService;
  let retryWorker: WebhookRetryWorker;
  let prisma: ReturnType<typeof makePrisma>;
  let worker: ReturnType<typeof makeVerificationWorker>;

  const NOW = new Date('2026-07-02T12:00:00.000Z');
  const EVENT_ID = 'evt-123';
  const INTENT_ID = 'intent-456';
  const ORDER_ID = 'order-789';
  const TX_REF = 'JFD-abcd1234-ef5678901234';
  const INTENT_UPDATED_AT = new Date('2026-07-02T11:59:00.000Z');

  const baseEvent = {
    id: EVENT_ID,
    provider: 'chapa',
    merchantRef: TX_REF,
    retryCount: 1, // after claim increments
    processingStatus: 'PROCESSING',
    leaseToken: LEASE,
  };

  beforeEach(async () => {
    jest.useFakeTimers().setSystemTime(NOW);
    prisma = makePrisma();
    worker = makeVerificationWorker();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ChapaWebhookProcessorService,
        WebhookRetryWorker,
        { provide: PrismaService, useValue: prisma },
        { provide: PaymentVerificationWorker, useValue: worker },
      ],
    }).compile();

    processor = module.get(ChapaWebhookProcessorService);
    retryWorker = module.get(WebhookRetryWorker);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  describe('claiming', () => {
    it('claims with lease token and enforces nextRetryAt on RETRY_PENDING', async () => {
      prisma.webhookEvent.updateMany.mockResolvedValue({ count: 1 });
      prisma.webhookEvent.findUnique.mockResolvedValue({ ...baseEvent });
      prisma.paymentIntent.findUnique.mockResolvedValue({
        id: INTENT_ID,
        orderId: ORDER_ID,
        status: 'AWAITING_VERIFICATION',
        updatedAt: INTENT_UPDATED_AT,
      });
      worker.verify.mockResolvedValue(undefined);

      await processor.processEvent(EVENT_ID);

      expect(prisma.webhookEvent.updateMany).toHaveBeenCalledWith({
        where: {
          id: EVENT_ID,
          OR: [
            { processingStatus: 'PENDING' },
            { processingStatus: 'RETRY_PENDING', nextRetryAt: { lte: NOW } },
            { processingStatus: 'PROCESSING', leaseExpiresAt: { lt: NOW } },
          ],
        },
        data: expect.objectContaining({
          processingStatus: 'PROCESSING',
          retryCount: { increment: 1 },
          leaseToken: LEASE,
          leaseExpiresAt: new Date(
            NOW.getTime() + ChapaWebhookProcessorService.LEASE_MS,
          ),
        }),
      });
    });

    it('skips a RETRY_PENDING event before nextRetryAt (claim matches nothing)', async () => {
      // The atomic claim's where clause excludes not-yet-due retries, so the
      // database returns count 0 — the processor must do nothing further.
      prisma.webhookEvent.updateMany.mockResolvedValue({ count: 0 });

      await processor.processEvent(EVENT_ID);

      expect(prisma.webhookEvent.findUnique).not.toHaveBeenCalled();
      expect(worker.verify).not.toHaveBeenCalled();
    });

    it('skips when another worker holds the claim (count 0)', async () => {
      prisma.webhookEvent.updateMany.mockResolvedValue({ count: 0 });

      await processor.processEvent(EVENT_ID);

      expect(prisma.webhookEvent.findUnique).not.toHaveBeenCalled();
      expect(worker.verify).not.toHaveBeenCalled();
    });

    it('stops when the lease was taken over between claim and read', async () => {
      prisma.webhookEvent.updateMany.mockResolvedValue({ count: 1 });
      prisma.webhookEvent.findUnique.mockResolvedValue({
        ...baseEvent,
        leaseToken: 'someone-elses-newer-lease',
      });

      await processor.processEvent(EVENT_ID);

      expect(worker.verify).not.toHaveBeenCalled();
      // Only the claim write happened — no terminal/retry writes.
      expect(prisma.webhookEvent.updateMany).toHaveBeenCalledTimes(1);
    });
  });

  describe('outcomes (lease-fenced writes)', () => {
    beforeEach(() => {
      prisma.webhookEvent.updateMany.mockResolvedValue({ count: 1 });
    });

    it('marks PROCESSED after successful verification, fenced by lease token', async () => {
      prisma.webhookEvent.findUnique.mockResolvedValue({ ...baseEvent });
      prisma.paymentIntent.findUnique.mockResolvedValue({
        id: INTENT_ID,
        orderId: ORDER_ID,
        status: 'AWAITING_VERIFICATION',
        updatedAt: INTENT_UPDATED_AT,
      });
      worker.verify.mockResolvedValue(undefined);

      await processor.processEvent(EVENT_ID);

      expect(worker.verify).toHaveBeenCalledWith(
        INTENT_ID,
        TX_REF,
        ORDER_ID,
        INTENT_UPDATED_AT,
      );
      expect(prisma.webhookEvent.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: EVENT_ID, leaseToken: LEASE },
          data: expect.objectContaining({ processingStatus: 'PROCESSED' }),
        }),
      );
    });

    it('a stale worker cannot overwrite after lease takeover (fenced write count 0)', async () => {
      prisma.webhookEvent.findUnique.mockResolvedValue({ ...baseEvent });
      prisma.paymentIntent.findUnique.mockResolvedValue({
        id: INTENT_ID,
        orderId: ORDER_ID,
        status: 'AWAITING_VERIFICATION',
        updatedAt: INTENT_UPDATED_AT,
      });
      worker.verify.mockResolvedValue(undefined);
      // Claim succeeds, but by the time the terminal write happens the lease
      // has been taken over — the fenced updateMany matches nothing.
      prisma.webhookEvent.updateMany
        .mockResolvedValueOnce({ count: 1 }) // claim
        .mockResolvedValueOnce({ count: 0 }); // fenced terminal write

      await expect(processor.processEvent(EVENT_ID)).resolves.toBeUndefined();

      // The fenced write was attempted with the (stale) token and rejected;
      // no unfenced write ever occurs.
      const calls = prisma.webhookEvent.updateMany.mock.calls;
      expect(calls[1][0].where).toEqual({ id: EVENT_ID, leaseToken: LEASE });
    });

    it('schedules RETRY_PENDING with backoff for unknown tx_ref', async () => {
      prisma.webhookEvent.findUnique.mockResolvedValue({ ...baseEvent });
      prisma.paymentIntent.findUnique.mockResolvedValue(null);

      await processor.processEvent(EVENT_ID);

      expect(prisma.webhookEvent.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: EVENT_ID, leaseToken: LEASE },
          data: expect.objectContaining({
            processingStatus: 'RETRY_PENDING',
            nextRetryAt: new Date(
              NOW.getTime() + ChapaWebhookProcessorService.BACKOFF_MS[0],
            ),
            processingError: expect.stringContaining('Unknown txRef'),
          }),
        }),
      );
    });

    it('permanently FAILS unknown tx_ref after MAX_ATTEMPTS', async () => {
      prisma.webhookEvent.findUnique.mockResolvedValue({
        ...baseEvent,
        retryCount: ChapaWebhookProcessorService.MAX_ATTEMPTS,
      });
      prisma.paymentIntent.findUnique.mockResolvedValue(null);

      await processor.processEvent(EVENT_ID);

      expect(prisma.webhookEvent.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: EVENT_ID, leaseToken: LEASE },
          data: expect.objectContaining({
            processingStatus: 'FAILED',
            processingError: expect.stringContaining('gave up after'),
          }),
        }),
      );
    });

    it('marks SKIPPED when intent already settled', async () => {
      prisma.webhookEvent.findUnique.mockResolvedValue({ ...baseEvent });
      prisma.paymentIntent.findUnique.mockResolvedValue({
        id: INTENT_ID,
        orderId: ORDER_ID,
        status: 'PAID',
        updatedAt: INTENT_UPDATED_AT,
      });

      await processor.processEvent(EVENT_ID);

      expect(worker.verify).not.toHaveBeenCalled();
      expect(prisma.webhookEvent.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ processingStatus: 'SKIPPED' }),
        }),
      );
    });

    it('marks FAILED immediately when payload has no tx_ref', async () => {
      prisma.webhookEvent.findUnique.mockResolvedValue({
        ...baseEvent,
        merchantRef: null,
      });

      await processor.processEvent(EVENT_ID);

      expect(prisma.webhookEvent.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            processingStatus: 'FAILED',
            processingError: 'Missing tx_ref in payload',
          }),
        }),
      );
    });

    it('persists a safe internal code — not raw exception text — on unexpected errors', async () => {
      prisma.webhookEvent.findUnique.mockResolvedValue({ ...baseEvent });
      prisma.paymentIntent.findUnique.mockResolvedValue({
        id: INTENT_ID,
        orderId: ORDER_ID,
        status: 'AWAITING_VERIFICATION',
        updatedAt: INTENT_UPDATED_AT,
      });
      worker.verify.mockRejectedValue(
        new Error('connect ECONNREFUSED 127.0.0.1:5432 (internal details)'),
      );

      await processor.processEvent(EVENT_ID);

      expect(prisma.webhookEvent.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            processingStatus: 'RETRY_PENDING',
            processingError: 'INTERNAL_PROCESSING_ERROR',
          }),
        }),
      );
    });

    it('passes through our own safe CHAPA_ error codes', async () => {
      prisma.webhookEvent.findUnique.mockResolvedValue({ ...baseEvent });
      prisma.paymentIntent.findUnique.mockResolvedValue({
        id: INTENT_ID,
        orderId: ORDER_ID,
        status: 'AWAITING_VERIFICATION',
        updatedAt: INTENT_UPDATED_AT,
      });
      worker.verify.mockRejectedValue(new Error('CHAPA_HTTP_503'));

      await processor.processEvent(EVENT_ID);

      expect(prisma.webhookEvent.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            processingError: 'CHAPA_HTTP_503',
          }),
        }),
      );
    });

    it('caps backoff at the last configured delay', async () => {
      const highAttempt = ChapaWebhookProcessorService.MAX_ATTEMPTS - 1;
      prisma.webhookEvent.findUnique.mockResolvedValue({
        ...baseEvent,
        retryCount: highAttempt,
      });
      prisma.paymentIntent.findUnique.mockResolvedValue(null);

      await processor.processEvent(EVENT_ID);

      const backoffs = ChapaWebhookProcessorService.BACKOFF_MS;
      expect(prisma.webhookEvent.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            nextRetryAt: new Date(
              NOW.getTime() + backoffs[backoffs.length - 1],
            ),
          }),
        }),
      );
    });
  });

  describe('WebhookRetryWorker sweep', () => {
    it('selects due RETRY_PENDING, stale PENDING, and expired PROCESSING events', async () => {
      prisma.webhookEvent.findMany.mockResolvedValue([
        { id: 'a' },
        { id: 'b' },
      ]);
      const spy = jest
        .spyOn(processor, 'processEvent')
        .mockResolvedValue(undefined);

      await retryWorker.sweep();

      expect(prisma.webhookEvent.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            provider: 'chapa',
            OR: [
              { processingStatus: 'RETRY_PENDING', nextRetryAt: { lte: NOW } },
              {
                processingStatus: 'PENDING',
                createdAt: {
                  lte: new Date(
                    NOW.getTime() - WebhookRetryWorker.PENDING_GRACE_MS,
                  ),
                },
              },
              { processingStatus: 'PROCESSING', leaseExpiresAt: { lt: NOW } },
            ],
          }),
          take: WebhookRetryWorker.BATCH_SIZE,
        }),
      );
      expect(spy).toHaveBeenCalledWith('a');
      expect(spy).toHaveBeenCalledWith('b');
    });

    it('continues the batch when one event throws', async () => {
      prisma.webhookEvent.findMany.mockResolvedValue([
        { id: 'a' },
        { id: 'b' },
      ]);
      const spy = jest
        .spyOn(processor, 'processEvent')
        .mockRejectedValueOnce(new Error('boom'))
        .mockResolvedValueOnce(undefined);

      await retryWorker.sweep();

      expect(spy).toHaveBeenCalledTimes(2);
    });

    it('does nothing when no events are due', async () => {
      prisma.webhookEvent.findMany.mockResolvedValue([]);
      const spy = jest.spyOn(processor, 'processEvent');

      await retryWorker.sweep();

      expect(spy).not.toHaveBeenCalled();
    });
  });
});

describe('toSafeProcessingError', () => {
  it('keeps internal ALL_CAPS codes', () => {
    expect(toSafeProcessingError(new Error('CHAPA_TIMEOUT'))).toBe(
      'CHAPA_TIMEOUT',
    );
    expect(toSafeProcessingError(new Error('CHAPA_HTTP_502'))).toBe(
      'CHAPA_HTTP_502',
    );
  });

  it('replaces arbitrary exception text with INTERNAL_PROCESSING_ERROR', () => {
    expect(
      toSafeProcessingError(
        new Error(
          'PrismaClientKnownRequestError: connection refused at db:5432',
        ),
      ),
    ).toBe('INTERNAL_PROCESSING_ERROR');
    expect(toSafeProcessingError('raw string')).toBe(
      'INTERNAL_PROCESSING_ERROR',
    );
    expect(toSafeProcessingError(undefined)).toBe('INTERNAL_PROCESSING_ERROR');
  });
});
