import { Module } from '@nestjs/common';
import { ReconciliationScheduler } from './reconciliation.scheduler';
import { ReconciliationController } from './reconciliation.controller';
import { AuditModule } from '../audit/audit.module';
import { PaymentsModule } from '../payments/payments.module';

@Module({
  imports: [AuditModule, PaymentsModule],
  providers: [ReconciliationScheduler],
  controllers: [ReconciliationController],
  exports: [ReconciliationScheduler],
})
export class ReconciliationModule {}
