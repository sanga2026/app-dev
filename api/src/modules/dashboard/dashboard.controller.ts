import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiBearerAuth,
  ApiQuery,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../access-control/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { UserEntity } from '../users/entities/user.entity';
import { DashboardService } from './dashboard.service';
import { DashboardBreakdownService } from './dashboard-breakdown.service';

@ApiTags('Dashboard')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('dashboard')
export class DashboardController {
  constructor(
    private readonly service: DashboardService,
    private readonly breakdowns: DashboardBreakdownService,
  ) {}

  /**
   * How a dashboard figure is made up: the exact rows behind it, a total
   * equal to the tile, and where else in the app it can be confirmed.
   * Same scoping as /charts (branch users see their branch only).
   */
  @Get('breakdown/:key')
  @RequirePermissions('dashboard', 'read')
  @ApiOperation({ summary: 'The rows behind one dashboard figure, with matching total and cross-checks' })
  getBreakdown(
    @CurrentUser() user: UserEntity,
    @Param('key') key: string,
    @Query('period') period?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('bankId') bankId?: string,
    @Query('branchId') branchId?: string,
    @Query('type') type?: string,
    @Query('bucket') bucket?: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
    @Query('search') search?: string,
    @Query('status') status?: string,
  ) {
    return this.breakdowns.breakdown(user, String(key).toUpperCase(), { period, from, to, bankId, branchId, type, bucket, limit, offset, search, status });
  }

  @Get('stats')
  @RequirePermissions('dashboard', 'read')
  @ApiOperation({ summary: 'Get role-scoped dashboard statistics' })
  @ApiQuery({
    name: 'bankId',
    required: false,
    description:
      'Drill-down: Platform Owner only, view a specific bank instead of the platform aggregate',
  })
  @ApiQuery({
    name: 'branchId',
    required: false,
    description:
      'Drill-down: view a specific branch (Bank Admin: within their own bank; Platform Owner: requires bankId too)',
  })
  getStats(
    @CurrentUser() user: UserEntity,
    @Query('bankId') bankId?: string,
    @Query('branchId') branchId?: string,
  ) {
    return this.service.getStats(user, bankId, branchId);
  }

  @Get('charts')
  @RequirePermissions('dashboard', 'read')
  @ApiOperation({
    summary:
      'Get time-series chart data with period filter, or an explicit from/to custom range',
  })
  @ApiQuery({
    name: 'period',
    enum: ['1D', '1W', '1M', '3M', '6M', '1Y', '2Y', '3Y'],
    required: false,
  })
  @ApiQuery({
    name: 'from',
    required: false,
    description: 'ISO date — with `to`, overrides `period` with a custom range',
  })
  @ApiQuery({
    name: 'to',
    required: false,
    description:
      'ISO date — with `from`, overrides `period` with a custom range',
  })
  @ApiQuery({
    name: 'bankId',
    required: false,
    description:
      'Drill-down: Platform Owner only, view a specific bank instead of the platform aggregate',
  })
  @ApiQuery({
    name: 'branchId',
    required: false,
    description:
      'Drill-down: view a specific branch (Bank Admin: within their own bank; Platform Owner: requires bankId too)',
  })
  getCharts(
    @CurrentUser() user: UserEntity,
    @Query('period') period = '1M',
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('bankId') bankId?: string,
    @Query('branchId') branchId?: string,
  ) {
    return this.service.getCharts(user, period, from, to, bankId, branchId);
  }

  @Get('platform-pulse')
  @RequirePermissions('dashboard', 'read')
  @ApiOperation({
    summary:
      'Platform-owner-only: system health, ticket flow, and revenue widgets',
  })
  getPlatformPulse(@CurrentUser() user: UserEntity) {
    return this.service.getPlatformPulse(user);
  }
}
