import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from '../../prisma.service';

@Injectable()
export class KillSwitchService {
  constructor(private readonly prisma: PrismaService) {}

  async isEbirrKilled(): Promise<boolean> {
    const latest = await this.prisma.killSwitchHistory.findFirst({
      where: { feature: 'EBIRR_PAYMENT' },
      orderBy: { startedAt: 'desc' },
    });
    return latest?.newState === true && !latest.endedAt;
  }

  async requireEbirrActive(): Promise<void> {
    const killed = await this.isEbirrKilled();
    if (killed) {
      const latest = await this.prisma.killSwitchHistory.findFirst({
        where: { feature: 'EBIRR_PAYMENT', endedAt: null, newState: true },
        orderBy: { startedAt: 'desc' },
      });
      throw new ServiceUnavailableException(
        latest?.customerFacingMessage ??
          'eBirr payment is temporarily unavailable. Existing paid orders continue. Please try again later.',
      );
    }
  }

  async enable(
    adminId: string,
    reason: string,
    customerMessage?: string,
  ): Promise<void> {
    const current = await this.isEbirrKilled();
    if (current) return;
    await this.prisma.killSwitchHistory.create({
      data: {
        feature: 'EBIRR_PAYMENT',
        adminId,
        reason,
        previousState: false,
        newState: true,
        customerFacingMessage: customerMessage,
      },
    });
  }

  async disable(adminId: string, reason: string): Promise<void> {
    const current = await this.isEbirrKilled();
    if (!current) return;

    const activeRecord = await this.prisma.killSwitchHistory.findFirst({
      where: { feature: 'EBIRR_PAYMENT', endedAt: null, newState: true },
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
        feature: 'EBIRR_PAYMENT',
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
}
