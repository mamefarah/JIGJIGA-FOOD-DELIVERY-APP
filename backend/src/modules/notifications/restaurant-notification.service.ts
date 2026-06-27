import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma.service';
import { AuditService } from '../audit/audit.service';
import {
  FeatureFlagsService,
  FLAGS,
} from '../feature-flags/feature-flags.service';

/**
 * Restaurant notification service (PRD §5.8).
 *
 * Every PAID + CONFIRMED order must notify the restaurant.
 * Primary: WhatsApp. Fallback: SMS. Further fallback: admin phone.
 *
 * WhatsApp/SMS delivery integrations are stubbed — replace
 * sendWhatsApp() and sendSms() bodies with actual provider calls
 * (e.g., Twilio, Africa's Talking) once credentials are available.
 */
@Injectable()
export class RestaurantNotificationService {
  private readonly logger = new Logger(RestaurantNotificationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly flags: FeatureFlagsService,
  ) {}

  async notifyRestaurant(orderId: string): Promise<void> {
    const enabled = await this.flags.isEnabled(
      FLAGS.RESTAURANT_NOTIFICATION_ENABLED,
    );
    if (!enabled) {
      this.logger.warn(
        `Restaurant notification flag disabled — skipping order ${orderId}`,
      );
      return;
    }

    const order = await this.prisma.foodOrder.findUnique({
      where: { id: orderId },
      include: {
        restaurant: true,
        items: true,
      },
    });
    if (!order) return;

    const message = this.buildMessage(order);

    let notifRecord = await this.prisma.restaurantNotification.create({
      data: {
        orderId,
        restaurantId: order.restaurantId,
        channel: order.restaurant.whatsappPhone ? 'WHATSAPP' : 'SMS',
        message,
        status: 'PENDING',
      },
    });

    let sent = false;
    if (order.restaurant.whatsappPhone) {
      sent = await this.sendWhatsApp(order.restaurant.whatsappPhone, message);
    }
    if (!sent) {
      sent = await this.sendSms(order.restaurant.phone, message);
    }

    notifRecord = await this.prisma.restaurantNotification.update({
      where: { id: notifRecord.id },
      data: {
        status: sent ? 'SENT' : 'FAILED',
        sentAt: sent ? new Date() : undefined,
        failedAt: !sent ? new Date() : undefined,
      },
    });

    if (!sent) {
      this.logger.warn(
        `Notification failed for order ${orderId} — admin fallback required`,
      );
    }

    await this.prisma.foodOrder.update({
      where: { id: orderId },
      data: { status: 'RESTAURANT_NOTIFIED' },
    });

    await this.audit.log({
      action: 'RESTAURANT_NOTIFIED',
      orderId,
      resourceId: notifRecord.id,
      resourceType: 'RestaurantNotification',
      after: { status: notifRecord.status, channel: notifRecord.channel },
    });
  }

  private buildMessage(order: {
    orderNumber: string;
    restaurant: { name: string };
    items: { name: string; quantity: number }[];
    deliveryAddress: string;
  }): string {
    const itemLines = order.items
      .map((i) => `  - ${i.name} x${i.quantity}`)
      .join('\n');
    return [
      `📦 NEW ORDER #${order.orderNumber}`,
      `Restaurant: ${order.restaurant.name}`,
      `Items:\n${itemLines}`,
      `Delivery area: ${order.deliveryAddress}`,
      `Reply READY when prepared or UNAVAILABLE if you cannot fulfill.`,
      `Admin contact: ${process.env.ADMIN_CONTACT_PHONE ?? 'Contact admin'}`,
    ].join('\n');
  }

  private sendWhatsApp(phone: string, message: string): Promise<boolean> {
    // TODO: Integrate WhatsApp Business API / Twilio WhatsApp
    this.logger.log(`[STUB] WhatsApp to ${phone}: ${message.slice(0, 60)}...`);
    return Promise.resolve(false);
  }

  private sendSms(phone: string, message: string): Promise<boolean> {
    // TODO: Integrate SMS provider (Africa's Talking / Twilio)
    this.logger.log(`[STUB] SMS to ${phone}: ${message.slice(0, 60)}...`);
    return Promise.resolve(false);
  }
}
