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
import { CustomerNotificationService } from '../notifications/customer-notification.service';
import {
  FeatureFlagsService,
  FLAGS,
} from '../feature-flags/feature-flags.service';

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
  // A failed refund initiation leaves the money with us — retry is allowed.
  'REFUND_FAILED',
];
const SUSPICIOUS_POST_PICKUP = ['PICKED_UP', 'ON_THE_WAY', 'DELIVERED'];
const MAX_REFUND_RETRIES = 3;

export type RefundResolutionOutcome = 'REFUNDED' | 'REFUND_FAILED';

@Injectable()
export class RefundService {
  private readonly logger = new Logger(RefundService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly provider: PaymentProviderPort,
    private readonly audit: AuditService,
    private readonly flags: FeatureFlagsService,
    private readonly customerNotification: CustomerNotificationService,
  ) {}

  /**
   * Initiate a refund for a paid order.
   *
   * Lifecycle:
   *   1. Validate eligibility.
   *   2. Block duplicates across ALL admins: at most one active (REFUND_PENDING)
   *      or completed (REFUNDED) refund may exist per payment intent.
   *   3. Create the REFUND_PENDING record (or reuse this admin's failed one —
   *      a retry after REFUND_FAILED reuses the same record and key).
   *   4. Call provider initiateRefund with bounded retries.
   *   5. A refund is REFUNDED only when the provider confirms it. Initiation
   *      success alone yields REFUND_PENDING, which must be settled either by
   *      provider verification or by auditable manual reconciliation
   *      (resolveRefund).
   *
   * Payment-intent status mirrors the refund (CLAUDE.md §6):
   *   REFUNDED → REFUNDED; REFUND_PENDING → REFUND_PENDING;
   *   failed initiation keeps the intent at PAID (funds confirmed still ours).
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

    // Duplicate/excess prevention across ALL admins — not just this key.
    const activeOrCompleted = await this.prisma.refund.findFirst({
      where: {
        paymentIntentId: intent.id,
        status: { in: ['REFUND_PENDING', 'REFUNDED'] },
      },
    });
    if (activeOrCompleted) {
      if (activeOrCompleted.status === 'REFUNDED') {
        throw new BadRequestException('This order has already been refunded.');
      }
      if (activeOrCompleted.idempotencyKey === idempotencyKey) {
        this.logger.log(`Idempotent refund return for order ${orderId}`);
        return { refundId: activeOrCompleted.id };
      }
      throw new BadRequestException(
        'An active refund already exists for this order (initiated by another admin).',
      );
    }

    // Same-admin repeat: reuse a failed record for retry; return any other.
    const existing = await this.prisma.refund.findUnique({
      where: { idempotencyKey },
    });
    let refundId: string;
    if (existing && existing.status === 'REFUND_FAILED') {
      await this.prisma.refund.update({
        where: { id: existing.id },
        data: { status: 'REFUND_PENDING', failedAt: null, reason },
      });
      refundId = existing.id;
      this.logger.log(
        `Retrying previously failed refund ${refundId} for order ${orderId}`,
      );
    } else if (existing) {
      this.logger.log(`Idempotent refund return for order ${orderId}`);
      return { refundId: existing.id };
    } else {
      const created = await this.prisma.refund.create({
        data: {
          paymentIntentId: intent.id,
          adminId,
          reason,
          amount: intent.amount,
          idempotencyKey,
          status: 'REFUND_PENDING',
        },
      });
      refundId = created.id;
    }

    if (SUSPICIOUS_POST_PICKUP.includes(order.status)) {
      this.logger.warn(
        `SUSPICIOUS: refund requested after ${order.status} for order ${orderId} by admin ${adminId}`,
      );
    }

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
            refundId,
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
            refundId,
            error: `attempt ${attempt}: ${toSafeRefundError(err)}`,
          },
        });
        if (attempt >= MAX_REFUND_RETRIES) {
          this.logger.error(
            `Refund exhausted retries for order ${orderId}: ${toSafeRefundError(err)}`,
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
        where: { id: refundId },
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
      // Mirror the refund on the payment intent. A failed initiation keeps
      // the intent PAID — the money is confirmed still with us, retry stays open.
      if (refundStatus !== 'REFUND_FAILED') {
        await tx.paymentIntent.update({
          where: { id: intent.id },
          data: { status: refundStatus },
        });
      }
    });

    const flagSuspicious = SUSPICIOUS_POST_PICKUP.includes(order.status);
    await this.audit.log({
      action:
        refundStatus === 'REFUNDED'
          ? 'REFUND_COMPLETED'
          : refundStatus === 'REFUND_PENDING'
            ? 'REFUND_INITIATED'
            : 'REFUND_FAILED',
      actorId: adminId,
      orderId,
      resourceId: refundId,
      resourceType: 'Refund',
      after: { status: refundStatus, suspicious: flagSuspicious },
      metadata: { reason, adminId },
    });

    if (refundStatus === 'REFUNDED' || refundStatus === 'REFUND_FAILED') {
      await this.customerNotification.notifyOrderStatusChange(
        orderId,
        orderStatus,
      );
    }

    return { refundId };
  }

  /**
   * Auditable manual reconciliation for a REFUND_PENDING refund.
   *
   * Chapa Test Mode does not expose a confirmed refund-status endpoint, so an
   * authorized admin records the outcome verified in the provider dashboard.
   * Every resolution writes a RefundAttempt evidence row, an immutable audit
   * record with the operator id and note, and notifies the customer.
   *
   * REFUNDED: refund/intent/order all become REFUNDED.
   * REFUND_FAILED: the provider did not pay out — the intent returns to PAID
   * and the order to REFUND_FAILED so the refund can be retried.
   */
  async resolveRefund(
    refundId: string,
    adminId: string,
    outcome: RefundResolutionOutcome,
    note: string,
  ): Promise<{ refundId: string; status: RefundResolutionOutcome }> {
    await this.flags.requireEnabled(FLAGS.REFUND_FLOW_ENABLED);

    if (!note || note.trim().length < 5) {
      throw new BadRequestException(
        'A resolution note describing the provider-dashboard verification is required.',
      );
    }

    const refund = await this.prisma.refund.findUnique({
      where: { id: refundId },
      include: { paymentIntent: true },
    });
    if (!refund) throw new NotFoundException('Refund not found.');
    if (refund.status !== 'REFUND_PENDING') {
      throw new BadRequestException(
        `Only REFUND_PENDING refunds can be resolved. Current status: ${refund.status}.`,
      );
    }

    const orderId = refund.paymentIntent.orderId;
    const refunded = outcome === 'REFUNDED';

    await this.prisma.$transaction(async (tx) => {
      await tx.refund.update({
        where: { id: refundId },
        data: {
          status: outcome,
          processedAt: refunded ? new Date() : undefined,
          failedAt: refunded ? undefined : new Date(),
        },
      });
      await tx.refundAttempt.create({
        data: {
          refundId,
          rawResponse: {
            manualResolution: outcome,
            resolvedBy: adminId,
          },
        },
      });
      await tx.paymentIntent.update({
        where: { id: refund.paymentIntentId },
        // Failed payout: money is still ours — intent returns to PAID
        // so a retry remains possible.
        data: { status: refunded ? 'REFUNDED' : 'PAID' },
      });
      await tx.foodOrder.update({
        where: { id: orderId },
        data: { status: refunded ? 'REFUNDED' : 'REFUND_FAILED' },
      });
    });

    await this.audit.log({
      action: refunded ? 'REFUND_COMPLETED' : 'REFUND_FAILED',
      actorId: adminId,
      orderId,
      resourceId: refundId,
      resourceType: 'Refund',
      after: { status: outcome },
      metadata: {
        manualReconciliation: true,
        note,
        resolvedBy: adminId,
      },
    });

    await this.customerNotification.notifyOrderStatusChange(
      orderId,
      refunded ? 'REFUNDED' : 'REFUND_FAILED',
    );

    this.logger.log(
      `Refund ${refundId} manually resolved as ${outcome} by admin ${adminId}`,
    );

    return { refundId, status: outcome };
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

/**
 * RefundAttempt.error must never carry raw provider/database exception text.
 * Our adapters throw ALL_CAPS internal codes; anything else is replaced.
 */
export function toSafeRefundError(err: unknown): string {
  if (err instanceof Error && /^[A-Z][A-Z0-9_]*$/.test(err.message)) {
    return err.message;
  }
  return 'REFUND_PROVIDER_ERROR';
}
