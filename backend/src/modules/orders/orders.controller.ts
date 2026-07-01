import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { OrdersService } from './orders.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthUser } from '../auth/auth.types';
import { CreateOrderDto } from './dto/create-order.dto';
import { AdminUpdateOrderStatusDto } from './dto/admin-update-order-status.dto';

@Controller('orders')
@UseGuards(JwtAuthGuard)
export class OrdersController {
  constructor(private readonly svc: OrdersService) {}

  @Post()
  @UseGuards(RolesGuard)
  @Roles('CUSTOMER')
  createOrder(@Body() dto: CreateOrderDto, @CurrentUser() user: AuthUser) {
    return this.svc.createOrder(user.sub, dto);
  }

  @Get('admin')
  @UseGuards(RolesGuard)
  @Roles('ADMIN', 'SUPER_ADMIN')
  allOrders() {
    return this.svc.getAllOrders();
  }

  @Get('rider/assigned')
  @UseGuards(RolesGuard)
  @Roles('RIDER')
  riderAssigned(@CurrentUser() user: AuthUser) {
    return this.svc.getRiderActiveOrders(user.sub);
  }

  @Get('rider/history')
  @UseGuards(RolesGuard)
  @Roles('RIDER')
  riderHistory(@CurrentUser() user: AuthUser) {
    return this.svc.getRiderHistory(user.sub);
  }

  @Get('my')
  @UseGuards(RolesGuard)
  @Roles('CUSTOMER')
  myOrders(@CurrentUser() user: AuthUser) {
    return this.svc.getMyOrders(user.sub);
  }

  @Get(':id')
  @UseGuards(RolesGuard)
  @Roles('CUSTOMER')
  myOrder(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.svc.getMyOrder(id, user.sub);
  }

  @Get('rider/:id')
  @UseGuards(RolesGuard)
  @Roles('RIDER')
  riderOrder(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.svc.getRiderOrder(id, user.sub);
  }

  @Patch(':id/status')
  @UseGuards(RolesGuard)
  @Roles('RIDER')
  updateStatus(
    @Param('id') id: string,
    @Body('status')
    status: 'RIDER_ACCEPTED' | 'PICKED_UP' | 'ON_THE_WAY' | 'DELIVERED',
    @CurrentUser() user: AuthUser,
  ) {
    return this.svc.updateOrderStatus(id, user.sub, status);
  }

  @Patch(':id/assign-rider')
  @UseGuards(RolesGuard)
  @Roles('ADMIN', 'SUPER_ADMIN')
  assignRider(
    @Param('id') id: string,
    @Body('riderUserId') riderUserId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.svc.assignRider(id, riderUserId, user.sub);
  }

  @Patch(':id/admin-status')
  @UseGuards(RolesGuard)
  @Roles('ADMIN', 'SUPER_ADMIN')
  adminUpdateStatus(
    @Param('id') id: string,
    @Body() dto: AdminUpdateOrderStatusDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.svc.updateOrderStatusAsAdmin(id, dto, user.sub);
  }

  @Post(':id/notify-restaurant')
  @UseGuards(RolesGuard)
  @Roles('ADMIN', 'SUPER_ADMIN')
  notifyRestaurant(@Param('id') id: string) {
    return this.svc.triggerRestaurantNotification(id);
  }
}
