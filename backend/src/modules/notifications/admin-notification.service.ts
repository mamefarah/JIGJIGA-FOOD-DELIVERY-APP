import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma.service';
import { FcmNotificationService, FcmPayload } from './fcm-notification.service';

/**
 * Admin/Super Admin FCM alert channel (PRD-v2.1 §10). Every alert here is a
 * heads-up push, not a state transition — the backend has already decided
 * the payment/order/refund outcome by the time any of these fire.
 */
@Injectable()
export class AdminNotificationService {
  private readonly logger = new Logger(AdminNotificationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly fcm: FcmNotificationService,
  ) {}

  async notifyVerificationStuck(
    orderId: string,
    orderNumber: string,
    ageMinutes: number,
  ): Promise<void> {
    await this.broadcast({
      title: 'Payment Verification Stuck',
      body: `Order #${orderNumber} has been awaiting verification for ${ageMinutes} minutes.`,
      data: { orderId, orderNumber, type: 'VERIFICATION_STUCK' },
    });
  }

  async notifyLateConfirmedPayment(
    orderId: string,
    orderNumber: string,
  ): Promise<void> {
    await this.broadcast({
      title: 'Late-Confirmed Payment',
      body: `Order #${orderNumber} was confirmed late by the provider and has been queued for refund.`,
      data: { orderId, orderNumber, type: 'LATE_CONFIRMED' },
    });
  }

  async notifyRefundFailed(
    orderId: string,
    orderNumber: string,
    refundId: string,
  ): Promise<void> {
    await this.broadcast({
      title: 'Refund Failed',
      body: `Refund for order #${orderNumber} failed after retries. Manual review required.`,
      data: { orderId, orderNumber, refundId, type: 'REFUND_FAILED' },
    });
  }

  async notifyRefundRiskThreshold(
    adminId: string,
    refundCountToday: number,
  ): Promise<void> {
    await this.broadcast({
      title: 'Refund Risk Threshold Exceeded',
      body: `An admin has processed ${refundCountToday} refunds today, exceeding the daily threshold.`,
      data: {
        adminId,
        refundCountToday: String(refundCountToday),
        type: 'REFUND_RISK_THRESHOLD',
      },
    });
  }

  async notifySuspiciousRefund(
    orderId: string,
    orderNumber: string,
    orderStatus: string,
  ): Promise<void> {
    await this.broadcast({
      title: 'Suspicious Refund Pattern',
      body: `Refund requested for order #${orderNumber} after status ${orderStatus}.`,
      data: { orderId, orderNumber, orderStatus, type: 'SUSPICIOUS_REFUND' },
    });
  }

  async notifyKillSwitchActivated(
    feature: string,
    adminId: string,
    reason: string,
  ): Promise<void> {
    await this.broadcast({
      title: 'Kill Switch Activated',
      body: `${feature} has been disabled by an admin. Reason: ${reason}`,
      data: { feature, adminId, type: 'KILL_SWITCH_ACTIVATED' },
    });
  }

  private async broadcast(payload: FcmPayload): Promise<void> {
    const admins = await this.prisma.user.findMany({
      where: {
        role: { in: ['ADMIN', 'SUPER_ADMIN'] },
        isActive: true,
        fcmToken: { not: null },
      },
      select: { fcmToken: true },
    });
    const tokens = admins
      .map((a) => a.fcmToken)
      .filter((t): t is string => !!t);

    if (tokens.length === 0) {
      this.logger.warn(
        `No admin FCM tokens registered — could not deliver: ${payload.title}`,
      );
      return;
    }

    const result = await this.fcm.sendToMultiple(tokens, payload);
    this.logger.log(
      `Admin alert "${payload.title}" sent: ${result.success} succeeded, ${result.failure} failed`,
    );
  }
}
