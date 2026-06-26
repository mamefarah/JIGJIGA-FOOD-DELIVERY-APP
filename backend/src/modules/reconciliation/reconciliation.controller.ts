import { Controller, Get, Post, UseGuards } from '@nestjs/common';
import { ReconciliationScheduler } from './reconciliation.scheduler';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';

@Controller('reconciliation')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'SUPER_ADMIN')
export class ReconciliationController {
  constructor(private readonly scheduler: ReconciliationScheduler) {}

  @Post('run')
  async runManual() {
    const result = await this.scheduler.sweep();
    return { ok: true, ...result };
  }
}
