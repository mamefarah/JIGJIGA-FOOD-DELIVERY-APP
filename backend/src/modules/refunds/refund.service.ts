import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma.service';
import { AuditService } from '../audit/audit.service';
import { PaymentProviderPort } from '../payments/providers/payment-provider.port';
import {
  FeatureFlagsService,
  FLAGS,
} from '../feature-flags/feature-flags.service';
import { AdminNotificationService } from '../notifications/admin-notification.service';

const REFUNDABLE_STATUSES = [
  'CONFIRMED',
  'RESTAURANT_NOTIFIED',
  'RESTAURANT_PREPARING',
  'READY_FOR_PICKUP',
  'RIDER_ASSIGNED',
  'RIDER_ACCEPTED',
  'PICKED_UP',
  'ON_THE_WAY',
  'REJECTED_BY_RESTAURANT',
  'REFUND_REQUIRED',
];
const SUSPICIOUS_POST_PICKUP = ['PICKED_UP', 'ON_THE_WAY', 'DELIVERED'];
const MAX_REFUND_RETRIES = 3;
// Admin refund-risk alert threshold (CLAUDE.md §12 / PRD-v2.1 §10): more than
// three refunds by one admin in a day is flagged.
const DAILY_REFUND_RISK_THRESHOLD = 3;

@Injectable()
export class RefundService {
  private readonly logger = new Logger(RefundService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly provider: PaymentProviderPort,
    private readonly audit: AuditService,
    private readonly flags: FeatureFlagsService,
    private readonly adminNotification: AdminNotificationService,
  ) {}

  /**
   * Initiate a refund for a paid order.
   *
   * Lifecycle:
   *   1. Validate eligibility.
   *   2. Create REFUND_PENDING record (idempotent).
   *   3. Call provider initiateRefund.
   *   4. Mark REFUNDED only on confirmed success, REFUND_FAILED otherwise.
   *
   * Chapa refund status requires a separate verification step. For now
   * the provider returns REFUND_PENDING on initiation; complete verification
   * is a documented blocker (see PILOT_BLOCKERS.md).
   */
  async initiateRefund(
    orderId: string,
    adminId: string,
    reason: string,
  ): Promise<{ refundId: string }> {
    await this.flags.requireEnabled(FLAGS.REFUND_FLOW_ENABLED);

    const order = await this.prisma.foodOrder.findUnique({
      where: { id: orderId },
      include: { paymentIntents: { orderBy: { createdAt: 'desc' }, take: 1 } },
    });
    if (!order) throw new NotFoundException('Order not found.');

    if (!REFUNDABLE_STATUSES.includes(order.status)) {
      throw new BadRequestException(
        `Order in status ${order.status} is not eligible for refund.`,
      );
    }

    const intent = order.paymentIntents[0];
    if (!intent)
      throw new BadRequestException('No payment intent found for this order.');
    if (intent.status !== 'PAID')
      throw new BadRequestException('Only PAID orders can be refunded.');
    if (Number(intent.amount) <= 0)
      throw new BadRequestException(
        'Payment intent has no paid amount to refund.',
      );

    const idempotencyKey = `refund:${orderId}:${adminId}`;
    const existing = await this.prisma.refund.findUnique({
      where: { idempotencyKey },
    });
    if (existing) {
      this.logger.log(`Idempotent refund return for order ${orderId}`);
      return { refundId: existing.id };
    }

    if (SUSPICIOUS_POST_PICKUP.includes(order.status)) {
      this.logger.warn(
        `SUSPICIOUS: refund requested after ${order.status} for order ${orderId} by admin ${adminId}`,
      );
    }

    const refund = await this.prisma.refund.create({
      data: {
        paymentIntentId: intent.id,
        adminId,
        reason,
        amount: intent.amount,
        idempotencyKey,
        status: 'REFUND_PENDING',
      },
    });

    let refundStatus: 'REFUND_PENDING' | 'REFUNDED' | 'REFUND_FAILED' =
      'REFUND_FAILED';
    let providerRef: string | undefined;

    let attempt = 0;
    while (attempt < MAX_REFUND_RETRIES) {
      attempt++;
      try {
        const result = await this.provider.initiateRefund({
          providerRef: intent.providerRef ?? intent.merchantReference ?? '',
          merchantReference:
            intent.merchantReference ?? intent.providerRef ?? '',
          amount: Number(intent.amount),
          reason,
          idempotencyKey,
        });

        await this.prisma.refundAttempt.create({
          data: {
            refundId: refund.id,
            rawRequest: {
              merchantReference: intent.merchantReference,
              amount: Number(intent.amount),
            },
            rawResponse: result.rawResponse as Prisma.InputJsonValue,
          },
        });

        if (result.success) {
          refundStatus = result.status;
          providerRef = result.refundRef;
          break;
        }
      } catch (err) {
        await this.prisma.refundAttempt.create({
          data: {
            refundId: refund.id,
            error: `attempt ${attempt}: ${String(err)}`,
          },
        });
        if (attempt >= MAX_REFUND_RETRIES) {
          this.logger.error(
            `Refund exhausted retries for order ${orderId}: ${String(err)}`,
          );
        }
      }
    }

    const orderStatus =
      refundStatus === 'REFUNDED'
        ? 'REFUNDED'
        : refundStatus === 'REFUND_PENDING'
          ? 'REFUND_PENDING'
          : 'REFUND_FAILED';

    await this.prisma.$transaction(async (tx) => {
      await tx.refund.update({
        where: { id: refund.id },
        data: {
          status: refundStatus,
          providerRef,
          processedAt: refundStatus === 'REFUNDED' ? new Date() : undefined,
          failedAt: refundStatus === 'REFUND_FAILED' ? new Date() : undefined,
        },
      });
      await tx.foodOrder.update({
        where: { id: orderId },
        data: { status: orderStatus },
      });
    });

    const flagSuspicious = SUSPICIOUS_POST_PICKUP.includes(order.status);
    await this.audit.log({
      action:
        refundStatus === 'REFUNDED' ? 'REFUND_COMPLETED' : 'REFUND_FAILED',
      actorId: adminId,
      orderId,
      resourceId: refund.id,
      resourceType: 'Refund',
      after: { status: refundStatus, suspicious: flagSuspicious },
      metadata: { reason, adminId },
    });

    if (refundStatus === 'REFUND_FAILED') {
      await this.adminNotification.notifyRefundFailed(
        orderId,
        order.orderNumber,
        refund.id,
      );
    }

    if (flagSuspicious) {
      await this.adminNotification.notifySuspiciousRefund(
        orderId,
        order.orderNumber,
        order.status,
      );
    }

    const refundCountToday = await this.countAdminRefundsToday(adminId);
    if (refundCountToday > DAILY_REFUND_RISK_THRESHOLD) {
      await this.adminNotification.notifyRefundRiskThreshold(
        adminId,
        refundCountToday,
      );
    }

    return { refundId: refund.id };
  }

  private async countAdminRefundsToday(adminId: string): Promise<number> {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const end = new Date();
    end.setHours(23, 59, 59, 999);
    return this.prisma.refund.count({
      where: { adminId, createdAt: { gte: start, lte: end } },
    });
  }

  async getDailyRiskSummary(date?: Date): Promise<Record<string, unknown>> {
    const day = date ?? new Date();
    const start = new Date(day);
    start.setHours(0, 0, 0, 0);
    const end = new Date(day);
    end.setHours(23, 59, 59, 999);

    const refunds = await this.prisma.refund.findMany({
      where: { createdAt: { gte: start, lte: end } },
      include: {
        paymentIntent: {
          include: {
            order: {
              include: { restaurant: true, rider: true, customer: true },
            },
          },
        },
      },
    });

    const byAdmin: Record<string, number> = {};
    const riderIds: string[] = [];
    const restaurantIds: string[] = [];
    const customerIds: string[] = [];
    const flags: string[] = [];

    for (const r of refunds) {
      byAdmin[r.adminId] = (byAdmin[r.adminId] ?? 0) + 1;
      const order = r.paymentIntent.order;
      if (order.riderId) riderIds.push(order.riderId);
      restaurantIds.push(order.restaurantId);
      customerIds.push(order.customerId);
      if (SUSPICIOUS_POST_PICKUP.includes(order.status)) {
        flags.push(`Refund after ${order.status} for order ${order.id}`);
      }
    }

    const suspiciousAdmins = Object.entries(byAdmin)
      .filter(([, count]) => count > 3)
      .map(([adminId, count]) => ({ adminId, count }));

    const repeated = (ids: string[]) =>
      Object.entries(
        ids.reduce<Record<string, number>>((acc, id) => {
          acc[id] = (acc[id] ?? 0) + 1;
          return acc;
        }, {}),
      )
        .filter(([, c]) => c > 1)
        .map(([id, count]) => ({ id, count }));

    return {
      date: start.toISOString(),
      totalRefunds: refunds.length,
      suspiciousAdmins,
      repeatedRiders: repeated(riderIds),
      repeatedRestaurants: repeated(restaurantIds),
      repeatedCustomers: repeated(customerIds),
      postPickupFlags: flags,
    };
  }
}
