import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerModule, ThrottlerGuard } from '@nestjs/throttler';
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
    // Global rate limiting: 60 requests per minute per IP by default.
    // Auth routes use a tighter limit applied via @Throttle() decorator.
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 60 }]),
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
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
