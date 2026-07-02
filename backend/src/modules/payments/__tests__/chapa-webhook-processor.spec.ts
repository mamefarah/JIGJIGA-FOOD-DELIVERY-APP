import { Test, TestingModule } from '@nestjs/testing';
import { ChapaWebhookProcessorService } from '../providers/chapa/chapa-webhook-processor.service';
import { WebhookRetryWorker } from '../providers/chapa/webhook-retry.worker';
import { PrismaService } from '../../../prisma.service';
import { PaymentVerificationWorker } from '../payment-verification.worker';

const makePrisma = () => ({
  webhookEvent: {
    updateMany: jest.fn(),
    update: jest.fn(),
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
    it('claims with lease and increments retryCount', async () => {
      prisma.webhookEvent.updateMany.mockResolvedValue({ count: 1 });
      prisma.webhookEvent.findUnique.mockResolvedValue({ ...baseEvent });
      prisma.paymentIntent.findUnique.mockResolvedValue({
        id: INTENT_ID,
        orderId: ORDER_ID,
        status: 'AWAITING_VERIFICATION',
        updatedAt: INTENT_UPDATED_AT,
      });
      worker.verify.mockResolvedValue(undefined);
      prisma.webhookEvent.update.mockResolvedValue({});

      await processor.processEvent(EVENT_ID);

      expect(prisma.webhookEvent.updateMany).toHaveBeenCalledWith({
        where: {
          id: EVENT_ID,
          OR: [
            { processingStatus: 'PENDING' },
            { processingStatus: 'RETRY_PENDING' },
            { processingStatus: 'PROCESSING', leaseExpiresAt: { lt: NOW } },
          ],
        },
        data: expect.objectContaining({
          processingStatus: 'PROCESSING',
          retryCount: { increment: 1 },
          leaseExpiresAt: new Date(
            NOW.getTime() + ChapaWebhookProcessorService.LEASE_MS,
          ),
        }),
      });
    });

    it('skips when another worker holds the claim (count 0)', async () => {
      prisma.webhookEvent.updateMany.mockResolvedValue({ count: 0 });

      await processor.processEvent(EVENT_ID);

      expect(prisma.webhookEvent.findUnique).not.toHaveBeenCalled();
      expect(worker.verify).not.toHaveBeenCalled();
    });
  });

  describe('outcomes', () => {
    beforeEach(() => {
      prisma.webhookEvent.updateMany.mockResolvedValue({ count: 1 });
      prisma.webhookEvent.update.mockResolvedValue({});
    });

    it('marks PROCESSED after successful verification', async () => {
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
      expect(prisma.webhookEvent.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ processingStatus: 'PROCESSED' }),
        }),
      );
    });

    it('schedules RETRY_PENDING with backoff for unknown tx_ref', async () => {
      prisma.webhookEvent.findUnique.mockResolvedValue({ ...baseEvent });
      prisma.paymentIntent.findUnique.mockResolvedValue(null);

      await processor.processEvent(EVENT_ID);

      expect(prisma.webhookEvent.update).toHaveBeenCalledWith(
        expect.objectContaining({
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

      expect(prisma.webhookEvent.update).toHaveBeenCalledWith(
        expect.objectContaining({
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
      expect(prisma.webhookEvent.update).toHaveBeenCalledWith(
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

      expect(prisma.webhookEvent.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            processingStatus: 'FAILED',
            processingError: 'Missing tx_ref in payload',
          }),
        }),
      );
    });

    it('schedules retry when verification throws', async () => {
      prisma.webhookEvent.findUnique.mockResolvedValue({ ...baseEvent });
      prisma.paymentIntent.findUnique.mockResolvedValue({
        id: INTENT_ID,
        orderId: ORDER_ID,
        status: 'AWAITING_VERIFICATION',
        updatedAt: INTENT_UPDATED_AT,
      });
      worker.verify.mockRejectedValue(new Error('provider timeout'));

      await processor.processEvent(EVENT_ID);

      expect(prisma.webhookEvent.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            processingStatus: 'RETRY_PENDING',
            processingError: expect.stringContaining('provider timeout'),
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
      expect(prisma.webhookEvent.update).toHaveBeenCalledWith(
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
