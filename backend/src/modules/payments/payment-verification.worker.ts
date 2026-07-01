import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { OrderStatus, PaymentStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma.service';
import { AuditService } from '../audit/audit.service';
import { EbirrProviderPort } from './ebirr/ebirr-provider.port';
import { CustomerNotificationService } from '../notifications/customer-notification.service';
import { RestaurantNotificationService } from '../notifications/restaurant-notification.service';

/**
 * Escalating verification worker (PRD §5.5).
 *
 * Schedule:
 *   - First 2 minutes: every 5 seconds
 *   - Next 5 minutes: every 30 seconds
 *   - Until timeout: every 2 minutes
 *
 * This single 5-second interval fires the worker; it checks
 * per-intent age to decide polling frequency.
 */
@Injectable()
export class PaymentVerificationWorker {
  private readonly logger = new Logger(PaymentVerificationWorker.name);
  private readonly TIMEOUT_MS = Number(
    process.env.PAYMENT_VERIFICATION_TIMEOUT_MS ?? 30 * 60 * 1000,
  );

  constructor(
    private readonly prisma: PrismaService,
    private readonly provider: EbirrProviderPort,
    private readonly audit: AuditService,
    private readonly customerNotification: CustomerNotificationService,
    private readonly restaurantNotification: RestaurantNotificationService,
  ) {}

  @Interval(5000)
  async runVerificationCycle() {
    const pending = await this.prisma.paymentIntent.findMany({
      where: { status: 'AWAITING_VERIFICATION', providerRef: { not: null } },
    });

    for (const intent of pending) {
      const ageMs = Date.now() - intent.createdAt.getTime();
      if (ageMs > this.TIMEOUT_MS) {
        await this.expire(intent.id, intent.orderId);
        continue;
      }
      if (!this.shouldPollNow(intent.id, ageMs)) continue;

      try {
        await this.verify(intent.id, intent.providerRef!, intent.orderId);
      } catch (err) {
        this.logger.error(`Verification error for intent ${intent.id}:`, err);
      }
    }
  }

  private shouldPollNow(intentId: string, ageMs: number): boolean {
    if (ageMs < 2 * 60 * 1000) return true; // every 5s tick = always poll
    if (ageMs < 7 * 60 * 1000) {
      // 30s intervals: only poll if age is divisible by 30s (approx)
      return ageMs % 30000 < 6000;
    }
    // 2-minute intervals
    return ageMs % 120000 < 6000;
  }

  async verify(
    intentId: string,
    providerRef: string,
    orderId: string,
  ): Promise<void> {
    const result = await this.provider.getTransactionStatus(providerRef);

    await this.prisma.paymentVerificationAttempt.create({
      data: {
        paymentIntentId: intentId,
        providerStatus: result.status,
        rawResponse: result.rawResponse as Prisma.InputJsonValue,
      },
    });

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

    // Every PAID+CONFIRMED order must notify the restaurant (PRD §5.8)
    if (newPaymentStatus === 'PAID') {
      await this.restaurantNotification.notifyRestaurant(orderId);
    }
  }

  private async expire(intentId: string, orderId: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.paymentIntent.update({
        where: { id: intentId },
        data: { status: 'EXPIRED', failedAt: new Date() },
      });
      await tx.foodOrder.update({
        where: { id: orderId },
        data: { status: 'EXPIRED' },
      });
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
        return 'PAYMENT_FAILED';
      case 'EXPIRED':
        return 'EXPIRED';
      default:
        return null;
    }
  }
}
