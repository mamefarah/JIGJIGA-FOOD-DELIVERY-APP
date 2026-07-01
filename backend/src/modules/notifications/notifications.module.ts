import { Module } from '@nestjs/common';
import { RestaurantNotificationService } from './restaurant-notification.service';
import { FcmNotificationService } from './fcm-notification.service';
import { CustomerNotificationService } from './customer-notification.service';
import { AuditModule } from '../audit/audit.module';
import { FeatureFlagsModule } from '../feature-flags/feature-flags.module';

@Module({
  imports: [AuditModule, FeatureFlagsModule],
  providers: [
    RestaurantNotificationService,
    FcmNotificationService,
    CustomerNotificationService,
  ],
  exports: [
    RestaurantNotificationService,
    FcmNotificationService,
    CustomerNotificationService,
  ],
})
export class NotificationsModule {}
