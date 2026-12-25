import { Module } from '@nestjs/common';
import { DashboardService } from './dashboard.service';
import { DashboardController } from './dashboard.controller';
import { DashboardBreakdownService } from './dashboard-breakdown.service';
import { DashboardFollowUpsService } from './dashboard-follow-ups.service';
import { BanksModule } from '../banks/banks.module';

@Module({
  imports: [BanksModule],
  controllers: [DashboardController],
  providers: [DashboardService, DashboardBreakdownService, DashboardFollowUpsService],
})
export class DashboardModule {}
