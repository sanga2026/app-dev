import { Module } from '@nestjs/common';
import { DashboardService } from './dashboard.service';
import { DashboardController } from './dashboard.controller';
import { DashboardBreakdownService } from './dashboard-breakdown.service';
import { BanksModule } from '../banks/banks.module';

@Module({
  imports: [BanksModule],
  controllers: [DashboardController],
  providers: [DashboardService, DashboardBreakdownService],
})
export class DashboardModule {}
