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
import { PaymentVerificationWorker } from '../../payment-verification.worker';

@Controller('payments/chapa')
export class ChapaWebhookController {
  private readonly logger = new Logger(ChapaWebhookController.name);
  private readonly webhookSecret =
    process.env.CHAPA_WEBHOOK_SECRET || undefined;

  constructor(
    private readonly prisma: PrismaService,
    private readonly sig: ChapaSignatureService,
    private readonly worker: PaymentVerificationWorker,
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

    await this.prisma.webhookEvent.create({
      data: {
        provider: 'chapa',
        eventType: payload.event ?? 'payment',
        merchantRef: txRef,
        providerRef: payload.reference,
        payloadHash,
        signatureValid: true,
        processingStatus: 'PROCESSING',
      },
    });

    // Respond quickly — do verification work asynchronously
    setImmediate(() => {
      void this.processWebhook(txRef, payloadHash);
    });

    return { received: true };
  }

  private async processWebhook(
    txRef: string | undefined,
    payloadHash: string,
  ): Promise<void> {
    if (!txRef) {
      await this.markWebhookStatus(payloadHash, 'FAILED', 'Missing tx_ref');
      return;
    }

    const intent = await this.prisma.paymentIntent.findUnique({
      where: { merchantReference: txRef },
    });

    if (!intent) {
      await this.markWebhookStatus(
        payloadHash,
        'FAILED',
        `Unknown txRef: ${txRef}`,
      );
      this.logger.warn(`Chapa webhook: no intent found for txRef=${txRef}`);
      return;
    }

    if (intent.status !== 'AWAITING_VERIFICATION') {
      await this.markWebhookStatus(
        payloadHash,
        'SKIPPED',
        `Intent already ${intent.status}`,
      );
      return;
    }

    try {
      await this.worker.verify(
        intent.id,
        txRef,
        intent.orderId,
        intent.updatedAt,
      );
      await this.markWebhookStatus(payloadHash, 'PROCESSED');
    } catch (err) {
      await this.markWebhookStatus(
        payloadHash,
        'FAILED',
        (err as Error).message,
      );
      this.logger.error(
        `Chapa webhook verification error for txRef=${txRef}: ${(err as Error).message}`,
      );
    }
  }

  private async markWebhookStatus(
    payloadHash: string,
    status: string,
    error?: string,
  ): Promise<void> {
    await this.prisma.webhookEvent.update({
      where: { provider_payloadHash: { provider: 'chapa', payloadHash } },
      data: {
        processingStatus: status,
        processedAt: new Date(),
        processingError: error,
      },
    });
  }
}
