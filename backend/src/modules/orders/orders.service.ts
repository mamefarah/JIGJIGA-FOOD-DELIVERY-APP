import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma.service';
import { AuditService } from '../audit/audit.service';
import {
  FeatureFlagsService,
  FLAGS,
} from '../feature-flags/feature-flags.service';
import { RestaurantNotificationService } from '../notifications/restaurant-notification.service';
import { CustomerNotificationService } from '../notifications/customer-notification.service';
import { CreateOrderDto } from './dto/create-order.dto';
import { AdminUpdateOrderStatusDto } from './dto/admin-update-order-status.dto';

@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly flags: FeatureFlagsService,
    private readonly restaurantNotification: RestaurantNotificationService,
    private readonly customerNotification: CustomerNotificationService,
  ) {}

  async createOrder(
    customerUserId: string,
    dto: CreateOrderDto,
  ): Promise<{ orderId: string; orderNumber: string }> {
    await this.flags.requireEnabled(FLAGS.FOOD_DELIVERY_ENABLED);

    const customer = await this.prisma.customerProfile.findUnique({
      where: { userId: customerUserId },
    });
    if (!customer) throw new NotFoundException('Customer profile not found.');

    const restaurant = await this.prisma.restaurant.findUnique({
      where: { id: dto.restaurantId },
    });
    if (!restaurant || !restaurant.isActive)
      throw new BadRequestException('Restaurant is not available.');
    if (!restaurant.isOpen)
      throw new BadRequestException('Restaurant is currently closed.');

    const menuItems = await this.prisma.menuItem.findMany({
      where: {
        id: { in: dto.items.map((i) => i.menuItemId) },
        isAvailable: true,
      },
    });

    if (menuItems.length !== dto.items.length) {
      throw new BadRequestException('One or more menu items are unavailable.');
    }

    let subtotal = 0;
    const orderItems = dto.items.map((cartItem) => {
      const item = menuItems.find((m) => m.id === cartItem.menuItemId)!;
      const totalPrice = Number(item.price) * cartItem.quantity;
      subtotal += totalPrice;
      return {
        menuItemId: item.id,
        name: item.name,
        quantity: cartItem.quantity,
        unitPrice: Number(item.price),
        totalPrice,
      };
    });

    const deliveryFee = this.calculateDeliveryFee(dto.distanceKm);
    const totalAmount = subtotal + deliveryFee;
    const orderNumber = `JFD-${Date.now()}`;

    const order = await this.prisma.foodOrder.create({
      data: {
        orderNumber,
        customerId: customer.id,
        restaurantId: dto.restaurantId,
        status: 'PENDING_PAYMENT',
        deliveryAddress: dto.deliveryAddress,
        deliveryLat: dto.deliveryLat,
        deliveryLng: dto.deliveryLng,
        subtotal,
        deliveryFee,
        totalAmount,
        notes: dto.notes,
        items: { create: orderItems },
      },
    });

    await this.audit.log({
      action: 'ORDER_CREATED',
      orderId: order.id,
      after: { status: 'PENDING_PAYMENT', totalAmount, orderNumber },
    });

    return { orderId: order.id, orderNumber };
  }

  async getAllOrders() {
    return this.prisma.foodOrder.findMany({
      orderBy: { createdAt: 'desc' },
      include: { restaurant: { select: { name: true } } },
      take: 200,
    });
  }

  async getRiderActiveOrders(riderUserId: string) {
    const rider = await this.prisma.riderProfile.findUnique({
      where: { userId: riderUserId },
    });
    if (!rider) throw new NotFoundException('Rider not found.');
    return this.prisma.foodOrder.findMany({
      where: {
        riderId: rider.id,
        status: {
          in: ['RIDER_ASSIGNED', 'RIDER_ACCEPTED', 'PICKED_UP', 'ON_THE_WAY'],
        },
      },
      include: {
        restaurant: { select: { name: true, address: true } },
        items: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getRiderHistory(riderUserId: string) {
    const rider = await this.prisma.riderProfile.findUnique({
      where: { userId: riderUserId },
    });
    if (!rider) throw new NotFoundException('Rider not found.');
    return this.prisma.foodOrder.findMany({
      where: { riderId: rider.id, status: 'DELIVERED' },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  async getMyOrder(orderId: string, customerUserId: string) {
    const customer = await this.prisma.customerProfile.findUnique({
      where: { userId: customerUserId },
    });
    if (!customer) throw new NotFoundException('Customer not found.');

    const order = await this.prisma.foodOrder.findUnique({
      where: { id: orderId },
      include: {
        items: true,
        restaurant: { select: { name: true, address: true } },
        paymentIntents: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
    });
    if (!order) throw new NotFoundException('Order not found.');
    if (order.customerId !== customer.id)
      throw new ForbiddenException('Access denied.');
    return order;
  }

  async getMyOrders(customerUserId: string) {
    const customer = await this.prisma.customerProfile.findUnique({
      where: { userId: customerUserId },
    });
    if (!customer) throw new NotFoundException('Customer not found.');

    return this.prisma.foodOrder.findMany({
      where: { customerId: customer.id },
      orderBy: { createdAt: 'desc' },
      include: { restaurant: { select: { name: true } }, items: true },
    });
  }

  async getRiderOrder(orderId: string, riderUserId: string) {
    const rider = await this.prisma.riderProfile.findUnique({
      where: { userId: riderUserId },
    });
    if (!rider) throw new NotFoundException('Rider not found.');

    const order = await this.prisma.foodOrder.findUnique({
      where: { id: orderId },
      include: {
        items: true,
        restaurant: {
          select: { name: true, address: true, lat: true, lng: true },
        },
      },
    });
    if (!order) throw new NotFoundException('Order not found.');
    if (order.riderId !== rider.id)
      throw new ForbiddenException('This order is not assigned to you.');
    return order;
  }

  async assignRider(orderId: string, riderUserId: string, adminId: string) {
    const rider = await this.prisma.riderProfile.findUnique({
      where: { userId: riderUserId },
    });
    if (!rider || !rider.isApproved || rider.isSuspended)
      throw new BadRequestException('Rider not available.');

    const order = await this.prisma.foodOrder.findUnique({
      where: { id: orderId },
    });
    if (!order) throw new NotFoundException('Order not found.');
    if (order.status !== 'READY_FOR_PICKUP')
      throw new BadRequestException('Order is not ready for rider assignment.');

    await this.prisma.foodOrder.update({
      where: { id: orderId },
      data: { riderId: rider.id, status: 'RIDER_ASSIGNED' },
    });

    await this.audit.log({
      action: 'RIDER_ASSIGNED',
      actorId: adminId,
      orderId,
      after: { riderId: rider.id, status: 'RIDER_ASSIGNED' },
    });

    await Promise.all([
      this.customerNotification.notifyOrderStatusChange(
        orderId,
        'RIDER_ASSIGNED',
      ),
      this.customerNotification.notifyRiderNewDelivery(
        riderUserId,
        orderId,
        order.orderNumber,
      ),
    ]);
  }

  async updateOrderStatus(
    orderId: string,
    riderUserId: string,
    newStatus: 'RIDER_ACCEPTED' | 'PICKED_UP' | 'ON_THE_WAY' | 'DELIVERED',
  ) {
    const rider = await this.prisma.riderProfile.findUnique({
      where: { userId: riderUserId },
    });
    if (!rider) throw new NotFoundException('Rider not found.');

    const order = await this.prisma.foodOrder.findUnique({
      where: { id: orderId },
    });
    if (!order) throw new NotFoundException('Order not found.');
    if (order.riderId !== rider.id)
      throw new ForbiddenException('This order is not assigned to you.');

    this.validateStatusTransition(order.status, newStatus);

    await this.prisma.foodOrder.update({
      where: { id: orderId },
      data: { status: newStatus },
    });

    await this.audit.log({
      action: 'ORDER_STATUS_CHANGED',
      orderId,
      before: { status: order.status },
      after: { status: newStatus },
    });

    await this.customerNotification.notifyOrderStatusChange(orderId, newStatus);

    if (newStatus === 'DELIVERED') {
      await this.triggerUnitEconomics(orderId);
    }
  }

  async updateOrderStatusAsAdmin(
    orderId: string,
    dto: AdminUpdateOrderStatusDto,
    adminId: string,
  ): Promise<void> {
    const order = await this.prisma.foodOrder.findUnique({
      where: { id: orderId },
    });
    if (!order) throw new NotFoundException('Order not found.');

    this.validateAdminStatusTransition(order.status, dto.status);

    await this.prisma.foodOrder.update({
      where: { id: orderId },
      data: { status: dto.status },
    });

    await this.audit.log({
      action: 'ADMIN_ORDER_STATUS_CHANGED',
      actorId: adminId,
      orderId,
      before: { status: order.status },
      after: { status: dto.status },
    });

    await this.customerNotification.notifyOrderStatusChange(
      orderId,
      dto.status,
    );

    if (dto.status === 'RESTAURANT_NOTIFIED') {
      await this.restaurantNotification.notifyRestaurant(orderId);
    }
  }

  async triggerRestaurantNotification(orderId: string) {
    await this.restaurantNotification.notifyRestaurant(orderId);
  }

  private calculateDeliveryFee(distanceKm?: number): number {
    const base = Number(process.env.DELIVERY_BASE_FEE ?? 30);
    const perKm = Number(process.env.DELIVERY_PER_KM_FEE ?? 8);
    const minimum = Number(process.env.DELIVERY_MINIMUM_FEE ?? 50);
    const distance = distanceKm ?? 0;
    return Math.max(minimum, base + distance * perKm);
  }

  private validateAdminStatusTransition(current: string, next: string): void {
    const allowed: Record<string, string[]> = {
      CONFIRMED: [
        'RESTAURANT_NOTIFIED',
        'RESTAURANT_PREPARING',
        'REJECTED_BY_RESTAURANT',
      ],
      RESTAURANT_NOTIFIED: ['RESTAURANT_PREPARING', 'REJECTED_BY_RESTAURANT'],
      RESTAURANT_PREPARING: ['READY_FOR_PICKUP', 'REJECTED_BY_RESTAURANT'],
      READY_FOR_PICKUP: ['REJECTED_BY_RESTAURANT'],
      REJECTED_BY_RESTAURANT: ['REFUND_REQUIRED'],
    };
    if (!allowed[current]?.includes(next)) {
      throw new BadRequestException(
        `Admin cannot transition from ${current} to ${next}.`,
      );
    }
  }

  private validateStatusTransition(current: string, next: string): void {
    const allowed: Record<string, string[]> = {
      RIDER_ASSIGNED: ['RIDER_ACCEPTED'],
      RIDER_ACCEPTED: ['PICKED_UP'],
      PICKED_UP: ['ON_THE_WAY'],
      ON_THE_WAY: ['DELIVERED'],
    };
    if (!allowed[current]?.includes(next)) {
      throw new BadRequestException(
        `Cannot transition from ${current} to ${next}.`,
      );
    }
  }

  private async triggerUnitEconomics(orderId: string): Promise<void> {
    const order = await this.prisma.foodOrder.findUnique({
      where: { id: orderId },
      include: { paymentIntents: { orderBy: { createdAt: 'desc' }, take: 1 } },
    });
    if (!order) return;

    const deliveryFee = Number(order.deliveryFee);
    const restaurantCommission = Number(order.subtotal) * 0.08;
    const riderPay = Number(process.env.RIDER_BASE_PAY ?? 25);
    const ebirrCost = Number(order.totalAmount) * 0.015;
    const mapApiCost = Number(process.env.MAP_API_COST_PER_ORDER ?? 0.5);
    const serviceFee = deliveryFee * 0.05;
    const contributionMargin =
      deliveryFee +
      restaurantCommission +
      serviceFee -
      riderPay -
      ebirrCost -
      mapApiCost;

    await this.prisma.unitEconomics.upsert({
      where: { orderId },
      update: { contributionMargin },
      create: {
        orderId,
        deliveryFee,
        restaurantCommission,
        riderPay,
        serviceFee,
        ebirrTransactionCost: ebirrCost,
        mapApiCost,
        contributionMargin,
      },
    });
  }
}
