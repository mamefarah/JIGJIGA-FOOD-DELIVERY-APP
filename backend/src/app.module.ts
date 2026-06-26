import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { PrismaModule } from './prisma.module';
import { AuthModule } from './modules/auth/auth.module';
import { FeatureFlagsModule } from './modules/feature-flags/feature-flags.module';
import { AuditModule } from './modules/audit/audit.module';
import { KillSwitchModule } from './modules/kill-switch/kill-switch.module';
import { RestaurantsModule } from './modules/restaurants/restaurants.module';
import { OrdersModule } from './modules/orders/orders.module';
import { PaymentsModule } from './modules/payments/payments.module';
import { RefundsModule } from './modules/refunds/refunds.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { GpsModule } from './modules/gps/gps.module';
import { ReconciliationModule } from './modules/reconciliation/reconciliation.module';
import { UnitEconomicsModule } from './modules/unit-economics/unit-economics.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ScheduleModule.forRoot(),
    PrismaModule,
    AuditModule,
    FeatureFlagsModule,
    KillSwitchModule,
    AuthModule,
    RestaurantsModule,
    OrdersModule,
    PaymentsModule,
    RefundsModule,
    NotificationsModule,
    GpsModule,
    ReconciliationModule,
    UnitEconomicsModule,
  ],
})
export class AppModule {}
