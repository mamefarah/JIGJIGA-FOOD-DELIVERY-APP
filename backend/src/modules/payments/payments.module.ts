import { Module } from '@nestjs/common';
import { PaymentIntentService } from './payment-intent.service';
import { PaymentVerificationWorker } from './payment-verification.worker';
import { PaymentsController } from './payments.controller';
import { MockPayController } from './mock-pay.controller';
import { PaymentProviderPort } from './providers/payment-provider.port';
import { MockPaymentAdapter } from './providers/mock-payment.adapter';
import { ChapaAdapter } from './providers/chapa/chapa.adapter';
import { ChapaWebhookController } from './providers/chapa/chapa-webhook.controller';
import { ChapaSignatureService } from './providers/chapa/chapa-signature.service';
import { ChapaWebhookProcessorService } from './providers/chapa/chapa-webhook-processor.service';
import { WebhookRetryWorker } from './providers/chapa/webhook-retry.worker';
import { loadChapaConfig } from './providers/chapa/chapa.config';
import { KillSwitchModule } from '../kill-switch/kill-switch.module';
import { AuditModule } from '../audit/audit.module';
import { FeatureFlagsModule } from '../feature-flags/feature-flags.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { Logger } from '@nestjs/common';

const logger = new Logger('PaymentsModule');

function createPaymentProvider() {
  const providerName = process.env.PAYMENT_PROVIDER ?? 'mock';

  if (providerName === 'chapa') {
    const config = loadChapaConfig();
    return new ChapaAdapter(config);
  }

  if (providerName !== 'mock') {
    throw new Error(
      `PAYMENT_PROVIDER="${providerName}" is not valid. Use "mock" or "chapa".`,
    );
  }

  logger.log('Payment provider: mock (demo mode)');
  return new MockPaymentAdapter();
}

const paymentProviderFactory = {
  provide: PaymentProviderPort,
  useFactory: createPaymentProvider,
};

@Module({
  imports: [
    KillSwitchModule,
    AuditModule,
    FeatureFlagsModule,
    NotificationsModule,
  ],
  providers: [
    MockPaymentAdapter,
    ChapaSignatureService,
    ChapaWebhookProcessorService,
    WebhookRetryWorker,
    paymentProviderFactory,
    PaymentIntentService,
    PaymentVerificationWorker,
  ],
  controllers: [PaymentsController, MockPayController, ChapaWebhookController],
  exports: [PaymentIntentService, PaymentProviderPort],
})
export class PaymentsModule {}
