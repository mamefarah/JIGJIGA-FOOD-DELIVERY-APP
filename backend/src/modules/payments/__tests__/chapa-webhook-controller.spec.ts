import { Prisma } from '@prisma/client';
import type { Request } from 'express';
import { ChapaWebhookController } from '../providers/chapa/chapa-webhook.controller';
import { ChapaSignatureService } from '../providers/chapa/chapa-signature.service';
import { ChapaWebhookProcessorService } from '../providers/chapa/chapa-webhook-processor.service';
import { PrismaService } from '../../../prisma.service';
import { deriveLogicalEventKey } from '../providers/chapa/chapa-logical-key';

const makePrisma = () => ({
  webhookEvent: { create: jest.fn() },
});

const makeSig = () => ({
  isValidSignature: jest.fn().mockReturnValue(true),
  payloadHash: jest.fn(),
});

const makeProcessor = () => ({
  processEvent: jest.fn().mockResolvedValue(undefined),
});

const p2002 = () =>
  new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
    code: 'P2002',
    clientVersion: 'test',
  });

const reqWith = (body: object): Request =>
  ({ rawBody: Buffer.from(JSON.stringify(body)) }) as unknown as Request;

describe('ChapaWebhookController — atomic deduplication', () => {
  let controller: ChapaWebhookController;
  let prisma: ReturnType<typeof makePrisma>;
  let sig: ReturnType<typeof makeSig>;
  let processor: ReturnType<typeof makeProcessor>;
  let originalSecret: string | undefined;

  const payload = {
    event: 'charge.success',
    tx_ref: 'JFD-abc-def',
    reference: 'CHP-1',
    status: 'success',
  };

  beforeEach(() => {
    originalSecret = process.env.CHAPA_WEBHOOK_SECRET;
    process.env.CHAPA_WEBHOOK_SECRET = 'unit-test-webhook-secret';

    prisma = makePrisma();
    sig = makeSig();
    sig.payloadHash.mockReturnValue('hash-1');
    processor = makeProcessor();

    controller = new ChapaWebhookController(
      prisma as unknown as PrismaService,
      sig,
      processor as unknown as ChapaWebhookProcessorService,
    );
  });

  afterEach(() => {
    if (originalSecret === undefined) delete process.env.CHAPA_WEBHOOK_SECRET;
    else process.env.CHAPA_WEBHOOK_SECRET = originalSecret;
  });

  it('returns 200 for the first delivery and creates the event as PENDING', async () => {
    prisma.webhookEvent.create.mockResolvedValue({ id: 'evt-1' });

    const res = await controller.handleWebhook(reqWith(payload), 'sig');

    expect(res).toEqual({ received: true });
    expect(prisma.webhookEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          provider: 'chapa',
          processingStatus: 'PENDING',
          payloadHash: 'hash-1',
          logicalEventKey: deriveLogicalEventKey(payload),
        }),
      }),
    );
  });

  it('returns 200 (not 500) when a concurrent request inserted the same event first', async () => {
    // Simulates the check-then-create race: both requests reach create();
    // the second hits the unique constraint.
    prisma.webhookEvent.create
      .mockResolvedValueOnce({ id: 'evt-1' })
      .mockRejectedValueOnce(p2002());

    const first = await controller.handleWebhook(reqWith(payload), 'sig');
    const second = await controller.handleWebhook(reqWith(payload), 'sig');

    expect(first).toEqual({ received: true });
    expect(second).toEqual({ received: true });
  });

  it('rethrows non-P2002 database errors', async () => {
    prisma.webhookEvent.create.mockRejectedValue(new Error('db down'));

    await expect(
      controller.handleWebhook(reqWith(payload), 'sig'),
    ).rejects.toThrow('db down');
  });
});

describe('deriveLogicalEventKey', () => {
  it('produces the same key for semantically identical payloads regardless of field order/extras', () => {
    const a = {
      event: 'charge.success',
      tx_ref: 'JFD-abc',
      reference: 'CHP-1',
      status: 'success',
    };
    const b = {
      status: 'SUCCESS ', // different case + whitespace
      reference: 'CHP-1',
      tx_ref: 'JFD-abc',
      event: 'charge.success',
      extra_metadata: { delivered_at: 'later' }, // extras must not matter
    };

    expect(deriveLogicalEventKey(a)).toBe(deriveLogicalEventKey(b));
  });

  it('produces different keys for different statuses of the same transaction', () => {
    const pending = { event: 'charge', tx_ref: 'JFD-abc', status: 'pending' };
    const success = { event: 'charge', tx_ref: 'JFD-abc', status: 'success' };

    expect(deriveLogicalEventKey(pending)).not.toBe(
      deriveLogicalEventKey(success),
    );
  });

  it('prefers a provider event id when present', () => {
    const withId = {
      event_id: 'chapa-evt-42',
      tx_ref: 'JFD-abc',
      status: 'success',
    };
    expect(deriveLogicalEventKey(withId)).toBe('evt:chapa-evt-42');

    const withPlainId = { id: 'evt-7', tx_ref: 'JFD-abc' };
    expect(deriveLogicalEventKey(withPlainId)).toBe('evt:evt-7');
  });

  it('falls back to the semantic hash when the provider id is empty', () => {
    const key = deriveLogicalEventKey({
      event_id: '  ',
      event: 'charge',
      tx_ref: 'JFD-abc',
      status: 'success',
    });
    expect(key).toMatch(/^[a-f0-9]{64}$/);
  });
});
