import { Body, Controller, Get, Param, Patch, UseGuards } from '@nestjs/common';
import { FeatureFlagsService, type FlagName } from './feature-flags.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthUser } from '../auth/auth.types';

@Controller('feature-flags')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'SUPER_ADMIN')
export class FeatureFlagsController {
  constructor(private readonly featureFlagsService: FeatureFlagsService) {}

  @Get()
  async getAll() {
    return this.featureFlagsService.getAllFlags();
  }

  @Patch(':flag')
  async setFlag(
    @Param('flag') flag: FlagName,
    @Body('enabled') enabled: boolean,
    @CurrentUser() user: AuthUser,
  ) {
    await this.featureFlagsService.setFlag(flag, enabled, user.sub);
    return { flag, enabled };
  }
}
