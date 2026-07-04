import { Module } from '@nestjs/common';
import { KillSwitchService } from './kill-switch.service';
import { KillSwitchController } from './kill-switch.controller';
import { NotificationsModule } from '../notifications/notifications.module';

@Module({
  imports: [NotificationsModule],
  providers: [KillSwitchService],
  controllers: [KillSwitchController],
  exports: [KillSwitchService],
})
export class KillSwitchModule {}
