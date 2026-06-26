import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { KillSwitchService } from './kill-switch.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthUser } from '../auth/auth.types';

@Controller('kill-switch')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'SUPER_ADMIN')
export class KillSwitchController {
  constructor(private readonly svc: KillSwitchService) {}

  @Get('status')
  async status() {
    return { ebirrKilled: await this.svc.isEbirrKilled() };
  }

  @Get('history')
  history() {
    return this.svc.getHistory();
  }

  @Post('enable')
  async enable(
    @Body('reason') reason: string,
    @Body('customerMessage') customerMessage: string,
    @CurrentUser() user: AuthUser,
  ) {
    await this.svc.enable(user.sub, reason, customerMessage);
    return { ok: true, action: 'enabled' };
  }

  @Post('disable')
  async disable(@Body('reason') reason: string, @CurrentUser() user: AuthUser) {
    await this.svc.disable(user.sub, reason);
    return { ok: true, action: 'disabled' };
  }
}
