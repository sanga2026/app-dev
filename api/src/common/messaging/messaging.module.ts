import { Global, Module } from '@nestjs/common';
import { NoticeDeliveryService } from './notice-delivery.service';
import { MessagingController } from './messaging.controller';
import { GlobalSettingsModule } from '../../modules/global-settings/global-settings.module';

/** Outbound email/SMS/WhatsApp notices + the platform owner's
 * "is messaging working?" status and test-send endpoints. */
@Global()
@Module({
  imports: [GlobalSettingsModule],
  controllers: [MessagingController],
  providers: [NoticeDeliveryService],
  exports: [NoticeDeliveryService],
})
export class MessagingModule {}
