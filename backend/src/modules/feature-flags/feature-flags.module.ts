import { Module } from '@nestjs/common';
import { FeatureFlagsService } from './feature-flags.service';
import { FeatureFlagsController } from './feature-flags.controller';

@Module({
  providers: [FeatureFlagsService],
  exports: [FeatureFlagsService],
  controllers: [FeatureFlagsController],
})
export class FeatureFlagsModule {}
