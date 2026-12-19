import { Module, OnModuleInit, OnModuleDestroy, Logger } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { NotificationEntity } from './entities/notification.entity';
import { UserEntity } from '../users/entities/user.entity';
import { NotificationsService } from './notifications.service';
import { NotificationsController } from './notifications.controller';
import { GlobalSettingsModule } from '../global-settings/global-settings.module';
import { MessageTemplateEntity } from '../message-templates/entities/message-template.entity';
import { MessageTemplateDefaultEntity } from '../message-templates/entities/message-template-default.entity';
import { MessageSettingEntity } from '../message-templates/entities/message-setting.entity';
import { MessagePreferenceEntity } from '../message-templates/entities/message-preference.entity';
import { BankEntity } from '../banks/entities/bank.entity';
import { BranchEntity } from '../branches/entities/branch.entity';

// Same cadence as ChatModule's retention sweep — a Platform Owner changing
// NOTIFICATION_RETENTION_DAYS takes effect on the next tick, not instantly.
const RETENTION_SWEEP_INTERVAL_MS = 6 * 60 * 60 * 1000; // 6 hours

@Module({
  imports: [
    TypeOrmModule.forFeature([
      NotificationEntity, UserEntity, MessageTemplateEntity, MessageTemplateDefaultEntity, MessageSettingEntity,
      MessagePreferenceEntity, BankEntity, BranchEntity,
    ]),
    GlobalSettingsModule,
  ],
  controllers: [NotificationsController],
  providers: [NotificationsService],
  exports: [NotificationsService],
})
export class NotificationsModule implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NotificationsModule.name);
  private sweepTimer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly notificationsService: NotificationsService) {}

  onModuleInit() {
    setTimeout(() => this.runSweep(), 30_000);
    this.sweepTimer = setInterval(
      () => this.runSweep(),
      RETENTION_SWEEP_INTERVAL_MS,
    );
  }

  onModuleDestroy() {
    if (this.sweepTimer) clearInterval(this.sweepTimer);
  }

  private runSweep() {
    this.notificationsService.purgeOldNotifications().catch((err) => {
      this.logger.error(
        `Notification retention sweep failed: ${err instanceof Error ? err.message : err}`,
      );
    });
  }
}
