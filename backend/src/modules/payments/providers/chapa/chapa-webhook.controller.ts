import {
  BadRequestException,
  Controller,
  Headers,
  Logger,
  Post,
  Req,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Request } from 'express';
import { PrismaService } from '../../../../prisma.service';
import { ChapaSignatureService } from './chapa-signature.service';
import { ChapaWebhookPayload } from './chapa.types';
import { ChapaWebhookProcessorService } from './chapa-webhook-processor.service';

@Controller('payments/chapa')
export class ChapaWebhookController {
  private readonly logger = new Logger(ChapaWebhookController.name);
  private readonly webhookSecret =
    process.env.CHAPA_WEBHOOK_SECRET || undefined;

  constructor(
    private readonly prisma: PrismaService,
    private readonly sig: ChapaSignatureService,
    private readonly processor: ChapaWebhookProcessorService,
  ) {}

  /**
   * Receives Chapa webhook events.
   *
   * Security:
   * - Validates HMAC-SHA256 signature with constant-time comparison.
   * - Rejects unsigned webhooks when CHAPA_WEBHOOK_SECRET is configured.
   * - Deduplicates by SHA-256 hash of raw body.
   * - Never trusts the webhook body alone — always re-verifies with Chapa.
   * - Never logs the raw Authorization / signature header value.
   *
   * Durability:
   * - The event is persisted as PENDING *before* the 200 response, so a
   *   crash after acknowledgement cannot lose it.
   * - setImmediate is only a fast path; the scheduled WebhookRetryWorker
   *   picks up anything the fast path did not finish.
   */
  @Post('webhook')
  async handleWebhook(
    @Req() req: Request,
    @Headers('x-chapa-signature') signature: string,
  ): Promise<{ received: boolean }> {
    if (!this.webhookSecret) {
      this.logger.warn(
        'Webhook received but CHAPA_WEBHOOK_SECRET not configured — rejecting.',
      );
      throw new ServiceUnavailableException(
        'Webhook processing is not configured.',
      );
    }

    const rawBody: Buffer =
      (req as Request & { rawBody?: Buffer }).rawBody ?? Buffer.from('');

    if (!this.sig.isValidSignature(rawBody, signature, this.webhookSecret)) {
      this.logger.warn('Chapa webhook rejected: invalid or missing signature.');
      throw new BadRequestException('Invalid webhook signature.');
    }

    let payload: ChapaWebhookPayload;
    try {
      payload = JSON.parse(rawBody.toString('utf8')) as ChapaWebhookPayload;
    } catch {
      throw new BadRequestException('Webhook body is not valid JSON.');
    }

    const txRef = payload.tx_ref;
    const payloadHash = this.sig.payloadHash(rawBody);

    // Deduplicate — same payload delivered twice is a no-op
    const existing = await this.prisma.webhookEvent.findUnique({
      where: { provider_payloadHash: { provider: 'chapa', payloadHash } },
    });
    if (existing) {
      this.logger.log(
        `Duplicate Chapa webhook for txRef=${txRef ?? 'unknown'} — skipping.`,
      );
      return { received: true };
    }

    // Persist BEFORE acknowledging so a crash cannot lose the event.
    const event = await this.prisma.webhookEvent.create({
      data: {
        provider: 'chapa',
        eventType: payload.event ?? 'payment',
        merchantRef: txRef,
        providerRef: payload.reference,
        payloadHash,
        signatureValid: true,
        processingStatus: 'PENDING',
      },
    });

    // Fast path only — the WebhookRetryWorker sweep guarantees delivery.
    setImmediate(() => {
      void this.processor.processEvent(event.id).catch((err: Error) => {
        this.logger.error(
          `Fast-path webhook processing error for event ${event.id}: ${err.message}`,
        );
      });
    });

    return { received: true };
  }
}
