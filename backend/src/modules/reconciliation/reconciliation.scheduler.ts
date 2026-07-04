import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma.service';
import { AuditService } from '../audit/audit.service';
import { PaymentProviderPort } from '../payments/providers/payment-provider.port';
import { CustomerNotificationService } from '../notifications/customer-notification.service';
import { AdminNotificationService } from '../notifications/admin-notification.service';

const UNRESOLVED_STATUSES = ['PAYMENT_FAILED', 'EXPIRED', 'UNKNOWN'] as const;

/**
 * Reconciliation scheduler (PRD §5.6).
 *
 * Schedules:
 *   - Every 2 hours during business hours (0 6-22/2 * * *)
 *   - Nightly at 23:59 (59 23 * * *)
 *
 * Checks unresolved transactions from the previous 24 hours.
 * Late-confirmed payments enter the refund workflow automatically.
 */
@Injectable()
export class ReconciliationScheduler {
  private readonly logger = new Logger(ReconciliationScheduler.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly provider: PaymentProviderPort,
    private readonly audit: AuditService,
    private readonly customerNotification: CustomerNotificationService,
    private readonly adminNotification: AdminNotificationService,
  ) {}

  @Cron('0 6-22/2 * * *', { name: 'reconciliation-bihourly' })
  async runBiHourly() {
    this.logger.log('Reconciliation: bi-hourly sweep starting');
    await this.sweep();
  }

  @Cron('59 23 * * *', { name: 'reconciliation-nightly' })
  async runNightly() {
    this.logger.log('Reconciliation: nightly sweep starting');
    await this.sweep();
  }

  async sweep(): Promise<{ checked: number; lateConfirmed: number }> {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);

    const unresolved = await this.prisma.paymentIntent.findMany({
      where: {
        status: {
          in: UNRESOLVED_STATUSES as unknown as (
            | 'PAYMENT_FAILED'
            | 'EXPIRED'
            | 'UNKNOWN'
          )[],
        },
        createdAt: { gte: since },
        providerRef: { not: null },
      },
      include: { order: true },
    });

    this.logger.log(
      `Reconciliation: found ${unresolved.length} unresolved intents`,
    );

    let lateConfirmed = 0;
    for (const intent of unresolved) {
      try {
        const result = await this.provider.getTransactionStatus(
          intent.providerRef!,
        );

        await this.prisma.paymentVerificationAttempt.create({
          data: {
            paymentIntentId: intent.id,
            providerStatus: result.status,
            rawResponse: result.rawResponse as Prisma.InputJsonValue,
          },
        });

        if (result.status === 'PAID') {
          await this.handleLateConfirmed(
            intent.id,
            intent.orderId,
            intent.order.orderNumber,
          );
          lateConfirmed++;
          await this.customerNotification.notifyOrderStatusChange(
            intent.orderId,
            'REFUND_REQUIRED',
          );
        }
      } catch (err) {
        this.logger.error(`Reconciliation error for intent ${intent.id}:`, err);
      }
    }

    await this.audit.log({
      action: 'RECONCILIATION_RUN',
      metadata: { checked: unresolved.length, lateConfirmed },
    });

    this.logger.log(
      `Reconciliation complete: ${unresolved.length} checked, ${lateConfirmed} late-confirmed`,
    );
    return { checked: unresolved.length, lateConfirmed };
  }

  private async handleLateConfirmed(
    intentId: string,
    orderId: string,
    orderNumber: string,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.paymentIntent.update({
        where: { id: intentId },
        data: { status: 'LATE_CONFIRMED', verifiedAt: new Date() },
      });
      await tx.foodOrder.update({
        where: { id: orderId },
        data: { status: 'REFUND_REQUIRED' },
      });
    });

    await this.audit.log({
      action: 'PAYMENT_LATE_CONFIRMED',
      orderId,
      resourceId: intentId,
      resourceType: 'PaymentIntent',
      after: {
        paymentStatus: 'LATE_CONFIRMED',
        orderStatus: 'REFUND_REQUIRED',
      },
      metadata: { autoRefundQueued: true },
    });

    this.logger.warn(
      `LATE_CONFIRMED: intent ${intentId} order ${orderId} → REFUND_REQUIRED`,
    );

    await this.adminNotification.notifyLateConfirmedPayment(
      orderId,
      orderNumber,
    );
  }
}
