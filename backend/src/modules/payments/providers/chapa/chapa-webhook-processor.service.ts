import { Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { PrismaService } from '../../../../prisma.service';
import { PaymentVerificationWorker } from '../../payment-verification.worker';

/**
 * Durable webhook processing engine.
 *
 * Events are persisted as PENDING before the HTTP 200 is returned, then
 * processed here — either immediately (fast path from the controller) or by
 * the scheduled WebhookRetryWorker. Processing is crash-safe:
 *
 * - Claiming an event is an atomic conditional update that moves it to
 *   PROCESSING with a lease and a unique lease token. A second worker (or a
 *   restarted process) can only reclaim it after the lease expires.
 * - Every terminal, retry, and failure write is fenced by the lease token:
 *   a stale worker whose lease was taken over cannot overwrite the newer
 *   worker's result.
 * - RETRY_PENDING events are only claimable once nextRetryAt has passed —
 *   enforced here, not just in the sweep query.
 * - Transient failures (unknown tx_ref, provider errors) move the event to
 *   RETRY_PENDING with bounded exponential backoff; only after MAX_ATTEMPTS
 *   is it marked FAILED with an actionable reason.
 * - Persisted processingError values are internal codes or internally
 *   generated reasons — never raw provider/database exception text.
 * - Terminal outcomes: PROCESSED, SKIPPED (intent already settled), FAILED.
 */
@Injectable()
export class ChapaWebhookProcessorService {
  private readonly logger = new Logger(ChapaWebhookProcessorService.name);

  static readonly MAX_ATTEMPTS = 8;
  static readonly LEASE_MS = 60_000;
  /** Backoff per completed attempt, capped at the last entry. */
  static readonly BACKOFF_MS = [
    30_000, 60_000, 120_000, 300_000, 600_000, 900_000, 900_000,
  ];

  constructor(
    private readonly prisma: PrismaService,
    private readonly worker: PaymentVerificationWorker,
  ) {}

  /**
   * Attempt to process one persisted webhook event by id.
   * Safe to call concurrently from multiple workers — only one claim wins.
   */
  async processEvent(eventId: string): Promise<void> {
    const now = new Date();
    const leaseToken = randomUUID();

    // Atomic claim: PENDING, RETRY_PENDING that is actually due, or
    // PROCESSING with an expired lease (stale claim from a crashed worker).
    const claimed = await this.prisma.webhookEvent.updateMany({
      where: {
        id: eventId,
        OR: [
          { processingStatus: 'PENDING' },
          { processingStatus: 'RETRY_PENDING', nextRetryAt: { lte: now } },
          { processingStatus: 'PROCESSING', leaseExpiresAt: { lt: now } },
        ],
      },
      data: {
        processingStatus: 'PROCESSING',
        processingStartedAt: now,
        leaseExpiresAt: new Date(
          now.getTime() + ChapaWebhookProcessorService.LEASE_MS,
        ),
        lastAttemptAt: now,
        retryCount: { increment: 1 },
        leaseToken,
      },
    });
    if (claimed.count === 0) return; // not claimable (busy, not due, terminal)

    const event = await this.prisma.webhookEvent.findUnique({
      where: { id: eventId },
    });
    // If another worker took the lease over between our claim and this read,
    // its token — not ours — is current; stop rather than race it.
    if (!event || event.leaseToken !== leaseToken) return;

    try {
      await this.handle(
        eventId,
        event.merchantRef,
        event.retryCount,
        leaseToken,
      );
    } catch (err) {
      await this.scheduleRetryOrFail(
        eventId,
        event.retryCount,
        toSafeProcessingError(err),
        leaseToken,
      );
    }
  }

  private async handle(
    eventId: string,
    txRef: string | null,
    attempt: number,
    leaseToken: string,
  ): Promise<void> {
    if (!txRef) {
      // A payload with no tx_ref can never be matched — permanent failure.
      await this.markTerminal(
        eventId,
        'FAILED',
        leaseToken,
        'Missing tx_ref in payload',
      );
      return;
    }

    const intent = await this.prisma.paymentIntent.findUnique({
      where: { merchantReference: txRef },
    });

    if (!intent) {
      // The webhook may have raced ahead of our initiatePayment write —
      // retry for a bounded window before failing permanently.
      await this.scheduleRetryOrFail(
        eventId,
        attempt,
        `Unknown txRef: ${txRef} — intent not found yet`,
        leaseToken,
      );
      return;
    }

    if (intent.status !== 'AWAITING_VERIFICATION') {
      await this.markTerminal(
        eventId,
        'SKIPPED',
        leaseToken,
        `Intent already ${intent.status}`,
      );
      return;
    }

    await this.worker.verify(
      intent.id,
      txRef,
      intent.orderId,
      intent.updatedAt,
    );
    await this.markTerminal(eventId, 'PROCESSED', leaseToken);
  }

  private async scheduleRetryOrFail(
    eventId: string,
    attempt: number,
    reason: string,
    leaseToken: string,
  ): Promise<void> {
    if (attempt >= ChapaWebhookProcessorService.MAX_ATTEMPTS) {
      await this.markTerminal(
        eventId,
        'FAILED',
        leaseToken,
        `${reason} (gave up after ${attempt} attempts)`,
      );
      this.logger.error(
        `Webhook event ${eventId} permanently failed after ${attempt} attempts: ${reason}`,
      );
      return;
    }

    const backoffs = ChapaWebhookProcessorService.BACKOFF_MS;
    const delay =
      backoffs[Math.min(attempt - 1, backoffs.length - 1)] ??
      backoffs[backoffs.length - 1];

    const updated = await this.prisma.webhookEvent.updateMany({
      where: { id: eventId, leaseToken },
      data: {
        processingStatus: 'RETRY_PENDING',
        nextRetryAt: new Date(Date.now() + delay),
        processingError: reason,
      },
    });
    if (updated.count === 0) {
      this.logger.warn(
        `Stale lease: retry scheduling for event ${eventId} skipped — lease taken over.`,
      );
      return;
    }
    this.logger.warn(
      `Webhook event ${eventId} scheduled for retry #${attempt + 1} in ${delay / 1000}s: ${reason}`,
    );
  }

  private async markTerminal(
    eventId: string,
    status: 'PROCESSED' | 'SKIPPED' | 'FAILED',
    leaseToken: string,
    error?: string,
  ): Promise<void> {
    const updated = await this.prisma.webhookEvent.updateMany({
      where: { id: eventId, leaseToken },
      data: {
        processingStatus: status,
        processedAt: new Date(),
        processingError: error,
        nextRetryAt: null,
      },
    });
    if (updated.count === 0) {
      this.logger.warn(
        `Stale lease: terminal write ${status} for event ${eventId} skipped — lease taken over.`,
      );
    }
  }
}

/**
 * Persisted processing errors must be internal codes or internally generated
 * reasons — never raw provider/database exception text.
 */
export function toSafeProcessingError(err: unknown): string {
  if (err instanceof Error && /^[A-Z][A-Z0-9_]*$/.test(err.message)) {
    return err.message; // our own safe internal codes (e.g. CHAPA_HTTP_500)
  }
  return 'INTERNAL_PROCESSING_ERROR';
}
