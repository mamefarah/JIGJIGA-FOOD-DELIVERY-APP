import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { KillSwitchFeature } from '@prisma/client';
import { PrismaService } from '../../prisma.service';
import { AdminNotificationService } from '../notifications/admin-notification.service';

@Injectable()
export class KillSwitchService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly adminNotification: AdminNotificationService,
  ) {}

  async isPaymentKilled(): Promise<boolean> {
    return this.isFeatureKilled('PAYMENT');
  }

  /** @deprecated use isPaymentKilled */
  async isEbirrKilled(): Promise<boolean> {
    return this.isPaymentKilled();
  }

  async requirePaymentActive(): Promise<void> {
    const killed = await this.isPaymentKilled();
    if (killed) {
      const latest = await this.prisma.killSwitchHistory.findFirst({
        where: {
          feature: { in: ['PAYMENT', 'EBIRR_PAYMENT'] as KillSwitchFeature[] },
          endedAt: null,
          newState: true,
        },
        orderBy: { startedAt: 'desc' },
      });
      throw new ServiceUnavailableException(
        latest?.customerFacingMessage ??
          'Payment is temporarily unavailable. Existing paid orders continue. Please try again later.',
      );
    }
  }

  /** @deprecated use requirePaymentActive */
  async requireEbirrActive(): Promise<void> {
    return this.requirePaymentActive();
  }

  async enable(
    adminId: string,
    reason: string,
    customerMessage?: string,
  ): Promise<void> {
    const current = await this.isPaymentKilled();
    if (current) return;
    await this.prisma.killSwitchHistory.create({
      data: {
        feature: 'PAYMENT',
        adminId,
        reason,
        previousState: false,
        newState: true,
        customerFacingMessage: customerMessage,
      },
    });
    await this.adminNotification.notifyKillSwitchActivated(
      'PAYMENT',
      adminId,
      reason,
    );
  }

  async disable(adminId: string, reason: string): Promise<void> {
    const current = await this.isPaymentKilled();
    if (!current) return;

    const activeRecord = await this.prisma.killSwitchHistory.findFirst({
      where: {
        feature: { in: ['PAYMENT', 'EBIRR_PAYMENT'] as KillSwitchFeature[] },
        endedAt: null,
        newState: true,
      },
      orderBy: { startedAt: 'desc' },
    });
    if (activeRecord) {
      await this.prisma.killSwitchHistory.update({
        where: { id: activeRecord.id },
        data: { endedAt: new Date() },
      });
    }
    await this.prisma.killSwitchHistory.create({
      data: {
        feature: 'PAYMENT',
        adminId,
        reason,
        previousState: true,
        newState: false,
      },
    });
  }

  async getHistory() {
    return this.prisma.killSwitchHistory.findMany({
      orderBy: { startedAt: 'desc' },
      take: 50,
    });
  }

  private async isFeatureKilled(feature: KillSwitchFeature): Promise<boolean> {
    const latest = await this.prisma.killSwitchHistory.findFirst({
      where: { feature },
      orderBy: { startedAt: 'desc' },
    });
    return latest?.newState === true && !latest.endedAt;
  }
}
