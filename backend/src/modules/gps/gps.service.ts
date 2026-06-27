import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma.service';
import {
  FeatureFlagsService,
  FLAGS,
} from '../feature-flags/feature-flags.service';

const ACTIVE_DELIVERY_STATUSES = ['RIDER_ACCEPTED', 'PICKED_UP', 'ON_THE_WAY'];
const RIDER_VISIBLE_STATUSES = ['PICKED_UP', 'ON_THE_WAY'];

@Injectable()
export class GpsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly flags: FeatureFlagsService,
  ) {}

  async updateRiderLocation(
    riderUserId: string,
    orderId: string,
    lat: number,
    lng: number,
    accuracy?: number,
  ): Promise<void> {
    await this.flags.requireEnabled(FLAGS.GPS_TRACKING_ENABLED);

    const riderProfile = await this.prisma.riderProfile.findUnique({
      where: { userId: riderUserId },
    });
    if (!riderProfile) throw new NotFoundException('Rider profile not found.');

    const order = await this.prisma.foodOrder.findUnique({
      where: { id: orderId },
    });
    if (!order) throw new NotFoundException('Order not found.');
    if (order.riderId !== riderProfile.id)
      throw new ForbiddenException('This order is not assigned to you.');
    if (!ACTIVE_DELIVERY_STATUSES.includes(order.status)) {
      throw new BadRequestException(
        `Cannot share location for order in status ${order.status}.`,
      );
    }

    await this.prisma.riderLocation.create({
      data: { riderId: riderProfile.id, orderId, lat, lng, accuracy },
    });

    await this.prisma.riderProfile.update({
      where: { id: riderProfile.id },
      data: { currentLat: lat, currentLng: lng, lastLocationAt: new Date() },
    });
  }

  async getOrderRiderLocation(orderId: string, customerUserId: string) {
    await this.flags.requireEnabled(FLAGS.GPS_TRACKING_ENABLED);

    const order = await this.prisma.foodOrder.findUnique({
      where: { id: orderId },
      include: { customer: true, rider: true },
    });
    if (!order) throw new NotFoundException('Order not found.');
    if (order.customer.userId !== customerUserId)
      throw new ForbiddenException('Access denied.');
    if (!RIDER_VISIBLE_STATUSES.includes(order.status) || !order.rider) {
      return { available: false, reason: 'Rider location not yet available.' };
    }

    return {
      available: true,
      lat: order.rider.currentLat,
      lng: order.rider.currentLng,
      lastUpdatedAt: order.rider.lastLocationAt,
    };
  }

  async getActiveRiders() {
    return this.prisma.riderProfile.findMany({
      where: {
        isApproved: true,
        isSuspended: false,
        lastLocationAt: { not: null },
      },
      select: {
        id: true,
        currentLat: true,
        currentLng: true,
        lastLocationAt: true,
        userId: true,
      },
    });
  }
}
