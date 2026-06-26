import { Module } from '@nestjs/common';
import { UnitEconomicsService } from './unit-economics.service';
import { UnitEconomicsController } from './unit-economics.controller';

@Module({
  providers: [UnitEconomicsService],
  controllers: [UnitEconomicsController],
  exports: [UnitEconomicsService],
})
export class UnitEconomicsModule {}
