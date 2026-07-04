import { Module } from '@nestjs/common';
import { RestaurantNotificationService } from './restaurant-notification.service';
import { FcmNotificationService } from './fcm-notification.service';
import { CustomerNotificationService } from './customer-notification.service';
import { AdminNotificationService } from './admin-notification.service';
import { AuditModule } from '../audit/audit.module';
import { FeatureFlagsModule } from '../feature-flags/feature-flags.module';

@Module({
  imports: [AuditModule, FeatureFlagsModule],
  providers: [
    RestaurantNotificationService,
    FcmNotificationService,
    CustomerNotificationService,
    AdminNotificationService,
  ],
  exports: [
    RestaurantNotificationService,
    FcmNotificationService,
    CustomerNotificationService,
    AdminNotificationService,
  ],
})
export class NotificationsModule {}
