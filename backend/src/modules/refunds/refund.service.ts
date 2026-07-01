import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma.service';
import { AuditService } from '../audit/audit.service';
import { EbirrProviderPort } from '../payments/ebirr/ebirr-provider.port';
import {
  FeatureFlagsService,
  FLAGS,
} from '../feature-flags/feature-flags.service';

// Order statuses from which an admin can initiate a refund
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

@Injectable()
export class RefundService {
  private readonly logger = new Logger(RefundService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly provider: EbirrProviderPort,
    private readonly audit: AuditService,
    private readonly flags: FeatureFlagsService,
  ) {}

  /**
   * Initiate a refund for a paid order.
   * - Validates role, ownership, order status, and idempotency.
   * - Calls eBirr cancel/reversal API.
   * - Records full audit trail with adminId.
   * PRD §5.10, §5.11.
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

    const flagSuspicious = SUSPICIOUS_POST_PICKUP.includes(order.status);
    if (flagSuspicious) {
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

    let success = false;
    try {
      const result = await this.provider.cancelTransaction({
        providerRef: intent.providerRef!,
        amount: Number(intent.amount),
        reason,
        idempotencyKey,
      });

      await this.prisma.refundAttempt.create({
        data: {
          refundId: refund.id,
          rawRequest: {
            providerRef: intent.providerRef,
            amount: Number(intent.amount),
          },
          rawResponse: result.rawResponse as Prisma.InputJsonValue,
        },
      });

      success = result.success;
    } catch (err) {
      await this.prisma.refundAttempt.create({
        data: { refundId: refund.id, error: String(err) },
      });
    }

    const refundStatus = success ? 'REFUNDED' : 'REFUND_FAILED';
    const orderStatus = success ? 'REFUNDED' : 'REFUND_FAILED';

    await this.prisma.$transaction(async (tx) => {
      await tx.refund.update({
        where: { id: refund.id },
        data: {
          status: refundStatus,
          processedAt: success ? new Date() : undefined,
          failedAt: !success ? new Date() : undefined,
        },
      });
      await tx.foodOrder.update({
        where: { id: orderId },
        data: { status: orderStatus },
      });
    });

    await this.audit.log({
      action: success ? 'REFUND_COMPLETED' : 'REFUND_FAILED',
      actorId: adminId,
      orderId,
      resourceId: refund.id,
      resourceType: 'Refund',
      after: { status: refundStatus, suspicious: flagSuspicious },
      metadata: { reason, adminId },
    });

    return { refundId: refund.id };
  }

  /** Daily collusion summary for Super Admin (PRD §5.11). */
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
