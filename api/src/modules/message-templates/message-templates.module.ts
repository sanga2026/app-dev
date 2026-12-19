import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MessageTemplateEntity } from './entities/message-template.entity';
import { MessageTemplateDefaultEntity } from './entities/message-template-default.entity';
import { MessageSettingEntity } from './entities/message-setting.entity';
import { MessagePreferenceEntity } from './entities/message-preference.entity';
import { MessageLogEntity } from './entities/message-log.entity';
import { BankEntity } from '../banks/entities/bank.entity';
import { BankSubscriptionEntity } from '../banks/entities/bank-subscription.entity';
import { MessageTemplatesService } from './message-templates.service';
import { MessageCenterService } from './message-center.service';
import { BankingMessagesService } from './banking-messages.service';
import { MessageTemplatesController } from './message-templates.controller';
import { GlobalSettingsModule } from '../global-settings/global-settings.module';
import { NotificationsModule } from '../notifications/notifications.module';

/** @Global so any feature can send a message through MessageCenterService. */
@Global()
@Module({
  imports: [
    GlobalSettingsModule,
    NotificationsModule,
    TypeOrmModule.forFeature([
      MessageTemplateEntity,
      MessageTemplateDefaultEntity,
      MessageSettingEntity,
      MessagePreferenceEntity,
      MessageLogEntity,
      BankEntity,
      BankSubscriptionEntity,
    ]),
  ],
  controllers: [MessageTemplatesController],
  providers: [MessageTemplatesService, MessageCenterService, BankingMessagesService],
  exports: [MessageCenterService, BankingMessagesService],
})
export class MessageTemplatesModule {}
