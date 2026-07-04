import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma.service';
import { FcmNotificationService } from './fcm-notification.service';

const STATUS_MESSAGES: Record<string, { title: string; body: string }> = {
  CONFIRMED: {
    title: 'Order Confirmed',
    body: 'Your order has been confirmed and sent to the restaurant.',
  },
  RESTAURANT_NOTIFIED: {
    title: 'Restaurant Notified',
    body: 'The restaurant has been notified of your order.',
  },
  RESTAURANT_PREPARING: {
    title: 'Preparing Your Order',
    body: 'The restaurant is preparing your food.',
  },
  READY_FOR_PICKUP: {
    title: 'Ready for Pickup',
    body: 'Your order is ready and waiting for a rider.',
  },
  RIDER_ASSIGNED: {
    title: 'Rider Assigned',
    body: 'A rider has been assigned to pick up your order.',
  },
  RIDER_ACCEPTED: {
    title: 'Rider On The Way',
    body: 'Your rider is heading to the restaurant.',
  },
  PICKED_UP: {
    title: 'Order Picked Up',
    body: 'Your rider has picked up your order.',
  },
  ON_THE_WAY: { title: 'On The Way', body: 'Your order is on the way to you.' },
  DELIVERED: {
    title: 'Order Delivered',
    body: 'Your order has been delivered. Enjoy your meal!',
  },
  PAYMENT_FAILED: {
    title: 'Payment Failed',
    body: 'Your payment could not be processed. Please try again.',
  },
  EXPIRED: {
    title: 'Order Expired',
    body: 'Your payment session expired. Please place a new order.',
  },
  REFUND_REQUIRED: {
    title: 'Refund Initiated',
    body: 'A refund has been initiated for your order.',
  },
  REFUNDED: {
    title: 'Refund Processed',
    body: 'Your refund has been processed successfully.',
  },
  CANCELLED: {
    title: 'Order Cancelled',
    body: 'Your order has been cancelled.',
  },
};

@Injectable()
export class CustomerNotificationService {
  private readonly logger = new Logger(CustomerNotificationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly fcm: FcmNotificationService,
  ) {}

  async notifyOrderStatusChange(
    orderId: string,
    status: string,
  ): Promise<void> {
    const msg = STATUS_MESSAGES[status];
    if (!msg) return;

    const order = await this.prisma.foodOrder.findUnique({
      where: { id: orderId },
      select: { customerId: true, orderNumber: true },
    });
    if (!order) return;

    // FoodOrder.customerId references CustomerProfile.id, not User.id.
    const profile = await this.prisma.customerProfile.findUnique({
      where: { id: order.customerId },
      select: { fcmToken: true },
    });
    if (!profile?.fcmToken) return;

    // Token value itself is never logged (CLAUDE.md §10 redaction rule).
    this.logger.debug(
      `FCM token retrieved for order ${order.orderNumber} (customer profile ${order.customerId})`,
    );

    const sent = await this.fcm.sendToDevice(profile.fcmToken, {
      title: msg.title,
      body: msg.body,
      data: { orderId, orderNumber: order.orderNumber, status },
    });

    if (!sent) {
      this.logger.debug(
        `FCM not sent for order ${order.orderNumber} status ${status}`,
      );
    }
  }

  async notifyRiderNewDelivery(
    riderId: string,
    orderId: string,
    orderNumber: string,
  ): Promise<void> {
    const riderProfile = await this.prisma.riderProfile.findUnique({
      where: { userId: riderId },
      select: { fcmToken: true },
    });
    if (!riderProfile?.fcmToken) return;

    await this.fcm.sendToDevice(riderProfile.fcmToken, {
      title: 'New Delivery Available',
      body: `Order #${orderNumber} is ready for pickup near you.`,
      data: { orderId, orderNumber, type: 'NEW_DELIVERY' },
    });
  }
}
