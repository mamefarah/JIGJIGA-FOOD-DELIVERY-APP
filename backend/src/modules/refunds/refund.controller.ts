import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { RefundService } from './refund.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthUser } from '../auth/auth.types';

@Controller('refunds')
@UseGuards(JwtAuthGuard, RolesGuard)
export class RefundController {
  constructor(private readonly svc: RefundService) {}

  @Post(':orderId')
  @Roles('ADMIN', 'SUPER_ADMIN')
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  initiateRefund(
    @Param('orderId') orderId: string,
    @Body('reason') reason: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.svc.initiateRefund(orderId, user.sub, reason);
  }

  @Get('risk-summary')
  @Roles('SUPER_ADMIN')
  riskSummary(@Query('date') date?: string) {
    return this.svc.getDailyRiskSummary(date ? new Date(date) : undefined);
  }
}
