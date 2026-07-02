import { Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { PaymentIntentService } from './payment-intent.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthUser } from '../auth/auth.types';

@Controller('payments')
@UseGuards(JwtAuthGuard, RolesGuard)
export class PaymentsController {
  constructor(private readonly svc: PaymentIntentService) {}

  @Post('orders/:orderId/initiate')
  @Roles('CUSTOMER')
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  initiatePayment(
    @Param('orderId') orderId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.svc.initiatePayment(orderId, user.sub);
  }

  @Get('orders/:orderId/payment-status')
  @Roles('CUSTOMER')
  getPaymentStatus(
    @Param('orderId') orderId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.svc.getPaymentStatus(orderId, user.sub);
  }

  @Get('intents/:intentId/status')
  @Roles('CUSTOMER')
  getStatus(
    @Param('intentId') intentId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.svc.getIntentStatus(intentId, user.sub);
  }
}
