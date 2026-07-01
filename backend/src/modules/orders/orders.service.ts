import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { OrderStatus } from '@prisma/client';
import { PrismaService } from '../../prisma.service';
import { AuditService } from '../audit/audit.service';
import {
  FeatureFlagsService,
  FLAGS,
} from '../feature-flags/feature-flags.service';
import { RestaurantNotificationService } from '../notifications/restaurant-notification.service';
import { CustomerNotificationService } from '../notifications/customer-notification.service';
import { CreateOrderDto } from './dto/create-order.dto';
import {
  AdminOrderStatus,
  AdminUpdateOrderStatusDto,
} from './dto/admin-update-order-status.dto';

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

    const requestedMenuItemIds = dto.items.map((i) => i.menuItemId);
    const uniqueRequestedItemIds = new Set(requestedMenuItemIds);
    if (uniqueRequestedItemIds.size !== requestedMenuItemIds.length) {
      throw new BadRequestException('Duplicate menu items are not allowed.');
    }

    const menuItems = await this.prisma.menuItem.findMany({
      where: {
        id: { in: requestedMenuItemIds },
        isAvailable: true,
        category: { is: { restaurantId: dto.restaurantId } },
      },
    });

    if (menuItems.length !== dto.items.length) {
      throw new BadRequestException(
        'One or more menu items are unavailable for the selected restaurant.',
      );
    }

    // Use integer minor-unit arithmetic to avoid IEEE-754 accumulation errors.
    // ETB has 2 decimal places; multiply to centimes, sum as integers, divide back.
    let subtotalCentimes = 0;
    const orderItems = dto.items.map((cartItem) => {
      const item = menuItems.find((m) => m.id === cartItem.menuItemId)!;
      const unitCentimes = Math.round(Number(item.price) * 100);
      const itemTotalCentimes = unitCentimes * cartItem.quantity;
      subtotalCentimes += itemTotalCentimes;
      return {
        menuItemId: item.id,
        name: item.name,
        quantity: cartItem.quantity,
        unitPrice: unitCentimes / 100,
        totalPrice: itemTotalCentimes / 100,
      };
    });

    const subtotal = subtotalCentimes / 100;
    const deliveryFee = this.calculateDeliveryFee();
    const totalAmount =
      Math.round(subtotalCentimes + Math.round(deliveryFee * 100)) / 100;
    const orderNumber = `JFD-${Date.now()}`;

    // Wrap order creation and audit log in one transaction so a failed audit
    // does not leave a phantom order with no history.
    const order = await this.prisma.$transaction(async (tx) => {
      const created = await tx.foodOrder.create({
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
      await this.audit.log(
        {
          action: 'ORDER_CREATED',
          orderId: created.id,
          after: { status: 'PENDING_PAYMENT', totalAmount, orderNumber },
        },
        tx,
      );
      return created;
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

    const result = await this.prisma.foodOrder.updateMany({
      where: { id: orderId, status: 'READY_FOR_PICKUP', riderId: null },
      data: { riderId: rider.id, status: 'RIDER_ASSIGNED' },
    });

    if (result.count !== 1) {
      throw new BadRequestException(
        'Order is not ready for rider assignment or was already assigned.',
      );
    }

    const order = await this.prisma.foodOrder.findUnique({
      where: { id: orderId },
      select: { orderNumber: true },
    });
    if (!order) throw new NotFoundException('Order not found.');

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

    const result = await this.prisma.foodOrder.updateMany({
      where: { id: orderId, riderId: rider.id, status: order.status },
      data: { status: newStatus },
    });

    if (result.count !== 1) {
      throw new BadRequestException('Order status changed. Please refresh.');
    }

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
      include: { paymentIntents: { orderBy: { createdAt: 'desc' }, take: 1 } },
    });
    if (!order) throw new NotFoundException('Order not found.');

    this.validateAdminStatusTransition(order.status, dto.status);

    if (dto.status === 'REJECTED_BY_RESTAURANT') {
      await this.markRejectedOrderRefundRequired(
        orderId,
        order.status,
        adminId,
      );
      return;
    }

    const result = await this.prisma.foodOrder.updateMany({
      where: { id: orderId, status: order.status },
      data: { status: dto.status },
    });

    if (result.count !== 1) {
      throw new BadRequestException('Order status changed. Please refresh.');
    }

    await this.audit.log({
      action: 'ORDER_STATUS_CHANGED',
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

  private calculateDeliveryFee(): number {
    // Demo-safe default: do not trust client-provided distance for pricing.
    // Until server-side distance calculation is implemented, use a configured fixed fee.
    return Number(
      process.env.DEMO_FIXED_DELIVERY_FEE ??
        process.env.DELIVERY_MINIMUM_FEE ??
        50,
    );
  }

  private async markRejectedOrderRefundRequired(
    orderId: string,
    currentStatus: string,
    adminId: string,
  ): Promise<void> {
    const paidIntent = await this.prisma.paymentIntent.findFirst({
      where: { orderId, status: 'PAID' },
      orderBy: { createdAt: 'desc' },
    });

    if (!paidIntent) {
      throw new BadRequestException(
        'Rejected order has no paid payment intent to refund.',
      );
    }

    await this.prisma.$transaction(async (tx) => {
      const orderUpdate = await tx.foodOrder.updateMany({
        where: { id: orderId, status: currentStatus as OrderStatus },
        data: { status: 'REFUND_REQUIRED' },
      });

      if (orderUpdate.count !== 1) {
        throw new BadRequestException('Order status changed. Please refresh.');
      }

      await tx.paymentIntent.update({
        where: { id: paidIntent.id },
        data: { status: 'REFUND_REQUIRED' },
      });
    });

    await this.audit.log({
      action: 'ORDER_STATUS_CHANGED',
      actorId: adminId,
      orderId,
      before: { status: currentStatus },
      after: {
        status: 'REFUND_REQUIRED',
        reason: 'REJECTED_BY_RESTAURANT',
        paymentIntentId: paidIntent.id,
      },
    });

    await this.customerNotification.notifyOrderStatusChange(
      orderId,
      'REFUND_REQUIRED',
    );
  }

  private validateAdminStatusTransition(
    current: string,
    next: AdminOrderStatus,
  ): void {
    const allowed: Record<string, AdminOrderStatus[]> = {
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
      include: {
        paymentIntents: { orderBy: { createdAt: 'desc' }, take: 1 },
        // Fetch restaurant so we use its actual commission rate, not a hardcoded default.
        restaurant: { select: { commissionRate: true } },
      },
    });
    if (!order) return;

    const deliveryFee = Number(order.deliveryFee);
    const commissionRate = Number(order.restaurant.commissionRate);
    const restaurantCommission = Number(order.subtotal) * commissionRate;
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
      update: { contributionMargin, appliedCommissionRate: commissionRate },
      create: {
        orderId,
        deliveryFee,
        restaurantCommission,
        appliedCommissionRate: commissionRate,
        riderPay,
        serviceFee,
        ebirrTransactionCost: ebirrCost,
        mapApiCost,
        contributionMargin,
      },
    });
  }
}
