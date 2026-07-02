import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { PrismaService } from '../../../../prisma.service';
import { ChapaWebhookProcessorService } from './chapa-webhook-processor.service';

/**
 * Scheduled database-backed sweep that makes webhook processing durable.
 *
 * The controller's in-process fast path can be lost on crash/restart between
 * the HTTP 200 and processing. This worker recovers by picking up:
 *  - RETRY_PENDING events whose nextRetryAt has passed,
 *  - PENDING events older than the fast-path grace window (fast path died),
 *  - PROCESSING events whose lease expired (claimer crashed mid-processing).
 *
 * Batch-limited so a backlog cannot monopolise a cycle.
 */
@Injectable()
export class WebhookRetryWorker {
  private readonly logger = new Logger(WebhookRetryWorker.name);

  static readonly BATCH_SIZE = 20;
  /** How long the controller fast path gets before the sweep takes over. */
  static readonly PENDING_GRACE_MS = 60_000;

  constructor(
    private readonly prisma: PrismaService,
    private readonly processor: ChapaWebhookProcessorService,
  ) {}

  @Interval(30_000)
  async sweep(): Promise<void> {
    const now = new Date();
    const graceCutoff = new Date(
      now.getTime() - WebhookRetryWorker.PENDING_GRACE_MS,
    );

    const due = await this.prisma.webhookEvent.findMany({
      where: {
        provider: 'chapa',
        OR: [
          { processingStatus: 'RETRY_PENDING', nextRetryAt: { lte: now } },
          { processingStatus: 'PENDING', createdAt: { lte: graceCutoff } },
          { processingStatus: 'PROCESSING', leaseExpiresAt: { lt: now } },
        ],
      },
      orderBy: { createdAt: 'asc' },
      take: WebhookRetryWorker.BATCH_SIZE,
      select: { id: true },
    });

    if (due.length === 0) return;

    this.logger.log(`Webhook sweep: ${due.length} event(s) due for processing`);
    for (const { id } of due) {
      try {
        await this.processor.processEvent(id);
      } catch (err) {
        this.logger.error(
          `Webhook sweep error for event ${id}: ${(err as Error).message}`,
        );
      }
    }
  }
}
