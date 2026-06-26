import { Module } from '@nestjs/common';
import { RefundService } from './refund.service';
import { RefundController } from './refund.controller';
import { AuditModule } from '../audit/audit.module';
import { PaymentsModule } from '../payments/payments.module';
import { FeatureFlagsModule } from '../feature-flags/feature-flags.module';

@Module({
  imports: [AuditModule, PaymentsModule, FeatureFlagsModule],
  providers: [RefundService],
  controllers: [RefundController],
  exports: [RefundService],
})
export class RefundsModule {}
