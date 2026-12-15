import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TicketEntity } from './entities/ticket.entity';
import { TicketCommentEntity } from './entities/ticket-comment.entity';
import { UserEntity } from '../users/entities/user.entity';
import { TicketsService } from './tickets.service';
import { TicketsController } from './tickets.controller';
import { GlobalSettingsModule } from '../global-settings/global-settings.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { ReferenceDataModule } from '../reference-data/reference-data.module';

@Module({
  imports: [
    ReferenceDataModule,
    TypeOrmModule.forFeature([TicketEntity, TicketCommentEntity, UserEntity]),
    GlobalSettingsModule,
    NotificationsModule,
  ],
  controllers: [TicketsController],
  providers: [TicketsService],
})
export class TicketsModule {}
