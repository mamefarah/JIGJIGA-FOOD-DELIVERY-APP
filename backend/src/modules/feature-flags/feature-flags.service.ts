import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from '../../prisma.service';

export const FLAGS = {
  FOOD_DELIVERY_ENABLED: 'FOOD_DELIVERY_ENABLED',
  PAYMENT_ENABLED: 'PAYMENT_ENABLED',
  /** @deprecated use PAYMENT_ENABLED */
  EBIRR_PAYMENT_ENABLED: 'PAYMENT_ENABLED',
  GPS_TRACKING_ENABLED: 'GPS_TRACKING_ENABLED',
  REFUND_FLOW_ENABLED: 'REFUND_FLOW_ENABLED',
  RESTAURANT_NOTIFICATION_ENABLED: 'RESTAURANT_NOTIFICATION_ENABLED',
} as const;

export type FlagName = (typeof FLAGS)[keyof typeof FLAGS];

const FLAG_USER_MESSAGES: Record<FlagName, string> = {
  FOOD_DELIVERY_ENABLED:
    'Food delivery is temporarily unavailable. Please try again later.',
  PAYMENT_ENABLED:
    'Online payment is temporarily unavailable. Existing orders continue normally.',
  GPS_TRACKING_ENABLED: 'GPS tracking is temporarily unavailable.',
  REFUND_FLOW_ENABLED:
    'Refund processing is temporarily unavailable. Please contact support.',
  RESTAURANT_NOTIFICATION_ENABLED:
    'Restaurant notifications are temporarily unavailable.',
};

@Injectable()
export class FeatureFlagsService {
  constructor(private readonly prisma: PrismaService) {}

  async isEnabled(flag: FlagName): Promise<boolean> {
    const record = await this.prisma.featureFlag.findUnique({
      where: { name: flag },
    });
    return record?.isEnabled ?? false;
  }

  async requireEnabled(flag: FlagName): Promise<void> {
    const enabled = await this.isEnabled(flag);
    if (!enabled) {
      throw new ServiceUnavailableException(FLAG_USER_MESSAGES[flag]);
    }
  }

  async setFlag(
    flag: FlagName,
    enabled: boolean,
    updatedBy: string,
  ): Promise<void> {
    await this.prisma.featureFlag.upsert({
      where: { name: flag },
      update: { isEnabled: enabled, updatedBy },
      create: { name: flag, isEnabled: enabled, updatedBy },
    });
  }

  async getAllFlags(): Promise<Record<string, boolean>> {
    const flags = await this.prisma.featureFlag.findMany();
    return Object.fromEntries(flags.map((f) => [f.name, f.isEnabled]));
  }

  async seedRequiredFlags(): Promise<void> {
    const allFlags = [...new Set(Object.values(FLAGS))];
    for (const flag of allFlags) {
      await this.prisma.featureFlag.upsert({
        where: { name: flag },
        update: {},
        create: { name: flag, isEnabled: false },
      });
    }
  }
}
