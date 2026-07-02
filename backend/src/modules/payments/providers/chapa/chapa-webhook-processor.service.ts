import { Injectable, Logger } from '@nestjs/common';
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
 *   PROCESSING with a lease. A second worker (or a restarted process) can
 *   only reclaim it after the lease expires.
 * - Transient failures (unknown tx_ref, provider errors) move the event to
 *   RETRY_PENDING with bounded exponential backoff; only after MAX_ATTEMPTS
 *   is it marked FAILED with an actionable reason.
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

    // Atomic claim: PENDING, RETRY_PENDING (due), or PROCESSING with an
    // expired lease (stale claim from a crashed worker).
    const claimed = await this.prisma.webhookEvent.updateMany({
      where: {
        id: eventId,
        OR: [
          { processingStatus: 'PENDING' },
          { processingStatus: 'RETRY_PENDING' },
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
      },
    });
    if (claimed.count === 0) return; // claimed by another worker or terminal

    const event = await this.prisma.webhookEvent.findUnique({
      where: { id: eventId },
    });
    if (!event) return;

    try {
      await this.handle(eventId, event.merchantRef, event.retryCount);
    } catch (err) {
      await this.scheduleRetryOrFail(
        eventId,
        event.retryCount,
        `Processing error: ${(err as Error).message}`,
      );
    }
  }

  private async handle(
    eventId: string,
    txRef: string | null,
    attempt: number,
  ): Promise<void> {
    if (!txRef) {
      // A payload with no tx_ref can never be matched — permanent failure.
      await this.markTerminal(eventId, 'FAILED', 'Missing tx_ref in payload');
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
      );
      return;
    }

    if (intent.status !== 'AWAITING_VERIFICATION') {
      await this.markTerminal(
        eventId,
        'SKIPPED',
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
    await this.markTerminal(eventId, 'PROCESSED');
  }

  private async scheduleRetryOrFail(
    eventId: string,
    attempt: number,
    reason: string,
  ): Promise<void> {
    if (attempt >= ChapaWebhookProcessorService.MAX_ATTEMPTS) {
      await this.markTerminal(
        eventId,
        'FAILED',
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

    await this.prisma.webhookEvent.update({
      where: { id: eventId },
      data: {
        processingStatus: 'RETRY_PENDING',
        nextRetryAt: new Date(Date.now() + delay),
        processingError: reason,
      },
    });
    this.logger.warn(
      `Webhook event ${eventId} scheduled for retry #${attempt + 1} in ${delay / 1000}s: ${reason}`,
    );
  }

  private async markTerminal(
    eventId: string,
    status: 'PROCESSED' | 'SKIPPED' | 'FAILED',
    error?: string,
  ): Promise<void> {
    await this.prisma.webhookEvent.update({
      where: { id: eventId },
      data: {
        processingStatus: status,
        processedAt: new Date(),
        processingError: error,
        nextRetryAt: null,
      },
    });
  }
}
