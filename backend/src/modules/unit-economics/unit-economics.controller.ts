import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { UnitEconomicsService } from './unit-economics.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';

@Controller('unit-economics')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'SUPER_ADMIN')
export class UnitEconomicsController {
  constructor(private readonly service: UnitEconomicsService) {}

  @Get('pilot-summary')
  async getPilotSummary() {
    return this.service.getPilotSummary();
  }

  @Get('rolling-weekly')
  async getRollingWeeklyAverage(@Query('weeks') weeks?: string) {
    const weeksBack = weeks ? parseInt(weeks, 10) : 3;
    return this.service.getRollingWeeklyAverage(weeksBack);
  }
}
