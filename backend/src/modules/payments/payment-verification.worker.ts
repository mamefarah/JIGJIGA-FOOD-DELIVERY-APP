import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { OrderStatus, PaymentStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma.service';
import { AuditService } from '../audit/audit.service';
import { PaymentProviderPort } from './providers/payment-provider.port';
import { CustomerNotificationService } from '../notifications/customer-notification.service';
import { RestaurantNotificationService } from '../notifications/restaurant-notification.service';
import { AdminNotificationService } from '../notifications/admin-notification.service';

/**
 * Escalating verification worker (PRD §5.5).
 *
 * Schedule:
 *   - First 2 minutes: every 5 seconds
 *   - Next 5 minutes: every 30 seconds
 *   - Until timeout: every 2 minutes
 *
 * Uses per-intent age to decide polling frequency.
 * Concurrency: uses conditional update to claim intents atomically,
 * preventing duplicate processing across multiple backend instances.
 */
@Injectable()
export class PaymentVerificationWorker {
  private readonly logger = new Logger(PaymentVerificationWorker.name);
  private readonly TIMEOUT_MS = Number(
    process.env.PAYMENT_VERIFICATION_TIMEOUT_MS ?? 30 * 60 * 1000,
  );
  // Admin "verification stuck" alert (PRD-v2.1 §10) fires once an intent
  // outlives the fast + medium polling phases (2m + 5m) without resolving.
  private readonly STUCK_MS = Number(
    process.env.PAYMENT_VERIFICATION_STUCK_MS ?? 7 * 60 * 1000,
  );

  constructor(
    private readonly prisma: PrismaService,
    private readonly provider: PaymentProviderPort,
    private readonly audit: AuditService,
    private readonly customerNotification: CustomerNotificationService,
    private readonly restaurantNotification: RestaurantNotificationService,
    private readonly adminNotification: AdminNotificationService,
  ) {}

  @Interval(5000)
  async runVerificationCycle() {
    const pending = await this.prisma.paymentIntent.findMany({
      where: {
        status: 'AWAITING_VERIFICATION',
        merchantReference: { not: null },
      },
    });

    for (const intent of pending) {
      const ageMs = Date.now() - intent.createdAt.getTime();
      if (ageMs > this.TIMEOUT_MS) {
        await this.expire(intent.id, intent.orderId);
        continue;
      }
      if (ageMs > this.STUCK_MS && !intent.stuckAlertSentAt) {
        await this.flagStuck(intent.id, intent.orderId, ageMs);
      }
      if (!this.shouldPollNow(intent.id, ageMs)) continue;

      try {
        await this.verify(
          intent.id,
          intent.merchantReference ?? intent.providerRef!,
          intent.orderId,
        );
      } catch (err) {
        this.logger.error(`Verification error for intent ${intent.id}:`, err);
      }
    }
  }

  private shouldPollNow(intentId: string, ageMs: number): boolean {
    if (ageMs < 2 * 60 * 1000) return true;
    if (ageMs < 7 * 60 * 1000) return ageMs % 30000 < 6000;
    return ageMs % 120000 < 6000;
  }

  async verify(
    intentId: string,
    merchantReference: string,
    orderId: string,
  ): Promise<void> {
    // Atomic claim: only process if still AWAITING_VERIFICATION
    const claimed = await this.prisma.paymentIntent.updateMany({
      where: { id: intentId, status: 'AWAITING_VERIFICATION' },
      data: { updatedAt: new Date() },
    });
    if (claimed.count === 0) return; // another worker already processed this

    const result = await this.provider.getTransactionStatus(merchantReference);

    await this.prisma.paymentVerificationAttempt.create({
      data: {
        paymentIntentId: intentId,
        providerStatus: result.status,
        rawResponse: result.rawResponse as Prisma.InputJsonValue,
      },
    });

    // Amount and currency guard for Chapa
    const intent = await this.prisma.paymentIntent.findUnique({
      where: { id: intentId },
    });
    if (intent && result.status === 'PAID') {
      if (
        result.amount !== undefined &&
        Math.abs(result.amount - Number(intent.amount)) > 0.01
      ) {
        this.logger.error(
          `Amount mismatch for intent ${intentId}: expected ${String(intent.amount)}, got ${String(result.amount)}. Marking PAYMENT_FAILED.`,
        );
        await this.failWithMismatch(intentId, orderId, 'AMOUNT_MISMATCH');
        return;
      }
      if (result.currency && result.currency !== 'ETB') {
        this.logger.error(
          `Currency mismatch for intent ${intentId}: expected ETB, got ${result.currency}. Marking PAYMENT_FAILED.`,
        );
        await this.failWithMismatch(intentId, orderId, 'CURRENCY_MISMATCH');
        return;
      }
    }

    const newPaymentStatus: PaymentStatus | null = this.mapProviderStatus(
      result.status,
    );
    if (!newPaymentStatus) return;

    const newOrderStatus: OrderStatus =
      newPaymentStatus === 'PAID' ? 'CONFIRMED' : 'PAYMENT_FAILED';

    await this.prisma.$transaction(async (tx) => {
      await tx.paymentIntent.update({
        where: { id: intentId },
        data: {
          status: newPaymentStatus,
          verifiedAt: newPaymentStatus === 'PAID' ? new Date() : undefined,
          failedAt: newPaymentStatus !== 'PAID' ? new Date() : undefined,
        },
      });
      await tx.foodOrder.update({
        where: { id: orderId },
        data: { status: newOrderStatus },
      });
    });

    await this.audit.log({
      action:
        newPaymentStatus === 'PAID' ? 'PAYMENT_VERIFIED' : 'PAYMENT_FAILED',
      orderId,
      resourceId: intentId,
      resourceType: 'PaymentIntent',
      after: { paymentStatus: newPaymentStatus, orderStatus: newOrderStatus },
    });

    this.logger.log(
      `Intent ${intentId}: ${newPaymentStatus} → order ${newOrderStatus}`,
    );

    await this.customerNotification.notifyOrderStatusChange(
      orderId,
      newOrderStatus,
    );

    if (newPaymentStatus === 'PAID') {
      await this.restaurantNotification.notifyRestaurant(orderId);
    }
  }

  private async failWithMismatch(
    intentId: string,
    orderId: string,
    code: string,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.paymentIntent.update({
        where: { id: intentId },
        data: {
          status: 'PAYMENT_FAILED',
          failedAt: new Date(),
          failureCode: code,
        },
      });
      await tx.foodOrder.update({
        where: { id: orderId },
        data: { status: 'PAYMENT_FAILED' },
      });
    });
    await this.audit.log({
      action: 'PAYMENT_FAILED',
      orderId,
      resourceId: intentId,
      resourceType: 'PaymentIntent',
      after: { paymentStatus: 'PAYMENT_FAILED', failureCode: code },
    });
  }

  private async flagStuck(
    intentId: string,
    orderId: string,
    ageMs: number,
  ): Promise<void> {
    // Atomic claim so only one worker instance sends the alert.
    const claimed = await this.prisma.paymentIntent.updateMany({
      where: { id: intentId, stuckAlertSentAt: null },
      data: { stuckAlertSentAt: new Date() },
    });
    if (claimed.count === 0) return;

    const order = await this.prisma.foodOrder.findUnique({
      where: { id: orderId },
      select: { orderNumber: true },
    });
    if (!order) return;

    await this.adminNotification.notifyVerificationStuck(
      orderId,
      order.orderNumber,
      Math.round(ageMs / 60000),
    );
  }

  private async expire(intentId: string, orderId: string): Promise<void> {
    const result = await this.prisma.paymentIntent.updateMany({
      where: { id: intentId, status: 'AWAITING_VERIFICATION' },
      data: { status: 'EXPIRED', failedAt: new Date() },
    });
    if (result.count === 0) return;

    await this.prisma.foodOrder.update({
      where: { id: orderId },
      data: { status: 'EXPIRED' },
    });
    await this.audit.log({
      action: 'PAYMENT_FAILED',
      orderId,
      resourceId: intentId,
      resourceType: 'PaymentIntent',
      after: { paymentStatus: 'EXPIRED' },
      metadata: { reason: 'verification_timeout' },
    });
    this.logger.warn(`Intent ${intentId} expired for order ${orderId}`);
  }

  private mapProviderStatus(s: string): PaymentStatus | null {
    switch (s) {
      case 'PAID':
        return 'PAID';
      case 'FAILED':
      case 'CANCELLED':
        return 'PAYMENT_FAILED';
      case 'EXPIRED':
        return 'EXPIRED';
      default:
        return null;
    }
  }
}
