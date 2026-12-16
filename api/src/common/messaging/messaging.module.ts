import { Global, Module } from '@nestjs/common';
import { NoticeDeliveryService } from './notice-delivery.service';
import { MessagingController } from './messaging.controller';
import { TypeOrmModule } from '@nestjs/typeorm';
import { GlobalSettingsModule } from '../../modules/global-settings/global-settings.module';
import { OutboundMessageEntity } from './entities/outbound-message.entity';
import { OutboundQueueService } from './outbound-queue.service';

/** Outbound email/SMS/WhatsApp notices + the platform owner's
 * "is messaging working?" status and test-send endpoints. */
@Global()
@Module({
  imports: [GlobalSettingsModule, TypeOrmModule.forFeature([OutboundMessageEntity])],
  controllers: [MessagingController],
  providers: [NoticeDeliveryService, OutboundQueueService],
  exports: [NoticeDeliveryService, OutboundQueueService],
})
export class MessagingModule {}
