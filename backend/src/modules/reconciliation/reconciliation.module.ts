import { Module } from '@nestjs/common';
import { ReconciliationScheduler } from './reconciliation.scheduler';
import { ReconciliationController } from './reconciliation.controller';
import { AuditModule } from '../audit/audit.module';
import { PaymentsModule } from '../payments/payments.module';
import { NotificationsModule } from '../notifications/notifications.module';

@Module({
  imports: [AuditModule, PaymentsModule, NotificationsModule],
  providers: [ReconciliationScheduler],
  controllers: [ReconciliationController],
  exports: [ReconciliationScheduler],
})
export class ReconciliationModule {}
