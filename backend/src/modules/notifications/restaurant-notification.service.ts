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
 * Primary: WhatsApp (stub — requires WhatsApp Business API approval).
 * Fallback: SMS via Africa's Talking or Twilio.
 * Further fallback: admin phone contact.
 *
 * Set SMS_PROVIDER=africas_talking or SMS_PROVIDER=twilio and provide
 * the corresponding credentials to enable real SMS delivery.
 * Leave SMS_PROVIDER unset (or set to "stub") for local/demo mode.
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

    // Attempt WhatsApp first (stub until WhatsApp Business API is approved).
    // Fall through to SMS regardless.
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

  // WhatsApp Business API requires Facebook Business verification and a
  // dedicated WhatsApp Business number — deferred until credentials are approved.
  private sendWhatsApp(phone: string, message: string): Promise<boolean> {
    this.logger.log(
      `[STUB] WhatsApp to ${phone}: ${message.slice(0, 30)}... (WhatsApp Business API not yet integrated)`,
    );
    return Promise.resolve(false);
  }

  private async sendSms(phone: string, message: string): Promise<boolean> {
    const provider = process.env.SMS_PROVIDER ?? 'stub';

    if (provider === 'africas_talking') {
      return this.sendViaAfricasTalking(phone, message);
    }
    if (provider === 'twilio') {
      return this.sendViaTwilio(phone, message);
    }

    this.logger.log(`[STUB] SMS to ${phone}: ${message.slice(0, 60)}...`);
    return false;
  }

  private async sendViaAfricasTalking(
    phone: string,
    message: string,
  ): Promise<boolean> {
    const apiKey = process.env.AFRICASTALKING_API_KEY;
    const username = process.env.AFRICASTALKING_USERNAME;
    if (!apiKey || !username) {
      this.logger.error(
        "Africa's Talking credentials not configured (AFRICASTALKING_API_KEY, AFRICASTALKING_USERNAME)",
      );
      return false;
    }

    const params = new URLSearchParams({ username, to: phone, message });
    const senderId = process.env.AFRICASTALKING_SENDER_ID;
    if (senderId) params.set('from', senderId);

    try {
      const res = await fetch(
        'https://api.africastalking.com/version1/messaging',
        {
          method: 'POST',
          headers: {
            apiKey,
            Accept: 'application/json',
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: params.toString(),
        },
      );

      if (!res.ok) {
        this.logger.error(`Africa's Talking HTTP ${res.status}`);
        return false;
      }

      const data = (await res.json()) as {
        SMSMessageData?: { Recipients?: { statusCode: number }[] };
      };
      const recipients = data?.SMSMessageData?.Recipients ?? [];
      // statusCode 101 = Success per Africa's Talking API docs
      const success = recipients.some((r) => r.statusCode === 101);
      if (!success) {
        this.logger.warn(
          `Africa's Talking: no successful recipients for ${phone}`,
        );
      }
      return success;
    } catch (err) {
      this.logger.error(
        `Africa's Talking request failed: ${(err as Error).message}`,
      );
      return false;
    }
  }

  private async sendViaTwilio(
    phone: string,
    message: string,
  ): Promise<boolean> {
    const accountSid = process.env.TWILIO_ACCOUNT_SID;
    const authToken = process.env.TWILIO_AUTH_TOKEN;
    const from = process.env.TWILIO_FROM_NUMBER;
    if (!accountSid || !authToken || !from) {
      this.logger.error(
        'Twilio credentials not configured (TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM_NUMBER)',
      );
      return false;
    }

    const params = new URLSearchParams({
      From: from,
      To: phone,
      Body: message,
    });
    const credentials = Buffer.from(`${accountSid}:${authToken}`).toString(
      'base64',
    );

    try {
      const res = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`,
        {
          method: 'POST',
          headers: {
            Authorization: `Basic ${credentials}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: params.toString(),
        },
      );

      if (!res.ok) {
        const body = await res.text();
        this.logger.error(`Twilio HTTP ${res.status}: ${body.slice(0, 200)}`);
        return false;
      }

      const data = (await res.json()) as {
        status?: string;
        error_message?: string;
      };
      const success = ['queued', 'sent', 'delivered'].includes(
        data.status ?? '',
      );
      if (!success) {
        this.logger.warn(
          `Twilio: status ${data.status}, error: ${data.error_message}`,
        );
      }
      return success;
    } catch (err) {
      this.logger.error(`Twilio request failed: ${(err as Error).message}`);
      return false;
    }
  }
}
