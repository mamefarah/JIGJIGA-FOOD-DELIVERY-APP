import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma.service';
import {
  FeatureFlagsService,
  FLAGS,
} from '../feature-flags/feature-flags.service';
import { CreateRestaurantDto } from './dto/create-restaurant.dto';
import { CreateMenuItemDto } from './dto/create-menu-item.dto';

@Injectable()
export class RestaurantsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly flags: FeatureFlagsService,
  ) {}

  async listRestaurants() {
    await this.flags.requireEnabled(FLAGS.FOOD_DELIVERY_ENABLED);
    return this.prisma.restaurant.findMany({
      where: { isActive: true },
      include: {
        categories: {
          where: { isActive: true },
          include: { menuItems: { where: { isAvailable: true } } },
        },
      },
    });
  }

  async getRestaurant(id: string) {
    await this.flags.requireEnabled(FLAGS.FOOD_DELIVERY_ENABLED);
    const r = await this.prisma.restaurant.findUnique({
      where: { id },
      include: {
        categories: {
          where: { isActive: true },
          include: { menuItems: { where: { isAvailable: true } } },
        },
      },
    });
    if (!r) throw new NotFoundException('Restaurant not found.');
    return r;
  }

  async createRestaurant(dto: CreateRestaurantDto) {
    return this.prisma.restaurant.create({ data: dto });
  }

  async updateRestaurant(id: string, dto: Partial<CreateRestaurantDto>) {
    return this.prisma.restaurant.update({ where: { id }, data: dto });
  }

  async createMenuItem(
    restaurantId: string,
    categoryId: string,
    dto: CreateMenuItemDto,
  ) {
    const category = await this.prisma.restaurantCategory.findFirst({
      where: { id: categoryId, restaurantId },
    });
    if (!category) throw new NotFoundException('Category not found.');
    return this.prisma.menuItem.create({ data: { ...dto, categoryId } });
  }
}
