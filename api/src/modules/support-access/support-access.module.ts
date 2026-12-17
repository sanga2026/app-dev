import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SupportAccessGrantEntity } from './entities/support-access-grant.entity';
import { SupportAccessViewEntity } from './entities/support-access-view.entity';
import { RoleEntity } from '../access-control/entities/role.entity';
import { UserEntity } from '../users/entities/user.entity';
import { BankEntity } from '../banks/entities/bank.entity';
import { TicketEntity } from '../tickets/entities/ticket.entity';
import { BranchEntity } from '../branches/entities/branch.entity';
import { SupportAccessService } from './support-access.service';
import { SupportAccessController } from './support-access.controller';
import { NotificationsModule } from '../notifications/notifications.module';
import { GlobalSettingsModule } from '../global-settings/global-settings.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([SupportAccessGrantEntity, SupportAccessViewEntity, UserEntity, BankEntity, TicketEntity, BranchEntity, RoleEntity]),
    NotificationsModule,
    GlobalSettingsModule,
  ],
  controllers: [SupportAccessController],
  providers: [SupportAccessService],
  exports: [SupportAccessService],
})
export class SupportAccessModule {}
