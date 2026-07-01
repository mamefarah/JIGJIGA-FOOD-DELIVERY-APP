import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { GpsService } from './gps.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthUser } from '../auth/auth.types';

@Controller('gps')
@UseGuards(JwtAuthGuard)
export class GpsController {
  constructor(private readonly svc: GpsService) {}

  @Post('location/:orderId')
  @UseGuards(RolesGuard)
  @Roles('RIDER')
  updateLocation(
    @Param('orderId') orderId: string,
    @Body('lat') lat: number,
    @Body('lng') lng: number,
    @Body('accuracy') accuracy: number,
    @CurrentUser() user: AuthUser,
  ) {
    return this.svc.updateRiderLocation(user.sub, orderId, lat, lng, accuracy);
  }

  @Get('orders/:orderId/rider-location')
  @UseGuards(RolesGuard)
  @Roles('CUSTOMER')
  getOrderRiderLocation(
    @Param('orderId') orderId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.svc.getOrderRiderLocation(orderId, user.sub);
  }

  @Get('active-riders')
  @UseGuards(RolesGuard)
  @Roles('ADMIN', 'SUPER_ADMIN')
  getActiveRiders() {
    return this.svc.getActiveRiders();
  }
}
