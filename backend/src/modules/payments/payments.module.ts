import { Module } from '@nestjs/common';
import { PaymentIntentService } from './payment-intent.service';
import { PaymentVerificationWorker } from './payment-verification.worker';
import { PaymentsController } from './payments.controller';
import { MockPayController } from './mock-pay.controller';
import { EbirrProviderPort } from './ebirr/ebirr-provider.port';
import { MockEbirrAdapter } from './ebirr/mock-ebirr.adapter';
import { KillSwitchModule } from '../kill-switch/kill-switch.module';
import { AuditModule } from '../audit/audit.module';
import { FeatureFlagsModule } from '../feature-flags/feature-flags.module';
import { NotificationsModule } from '../notifications/notifications.module';

@Module({
  imports: [
    KillSwitchModule,
    AuditModule,
    FeatureFlagsModule,
    NotificationsModule,
  ],
  providers: [
    PaymentIntentService,
    PaymentVerificationWorker,
    MockEbirrAdapter,
    { provide: EbirrProviderPort, useExisting: MockEbirrAdapter },
  ],
  controllers: [PaymentsController, MockPayController],
  exports: [PaymentIntentService, EbirrProviderPort],
})
export class PaymentsModule {}
