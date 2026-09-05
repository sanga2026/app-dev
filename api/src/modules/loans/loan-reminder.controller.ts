import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  DefaultValuePipe,
  ParseIntPipe,
  ParseUUIDPipe,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { CodedForbiddenException, CodedNotFoundException } from '../../common/utils/coded-exception.util';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../access-control/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import { codedMessage } from '../../common/utils/coded-message.util';
import { UserEntity } from '../users/entities/user.entity';
import { LoanReminderService } from './loan-reminder.service';
import { SetLoanReminderScheduleDto } from './dto/loan-reminder-schedule.dto';

/**
 * Job-management endpoints for the overdue-loan reminder sweep (System Jobs
 * page) — platform-tier only, same reasoning/shape as BillingReminderService's
 * equivalent block on BanksController (this job is one platform-wide sweep,
 * not a per-bank concern — see LoanReminderService's class comment). The
 * per-ACCOUNT endpoints (last reminder / manual send) live on
 * AccountsController instead, alongside that page's other loan-account
 * routes (settlement-adjustments, etc.) — see accounts.controller.ts.
 */
@ApiTags('Loan Reminders')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('loan-reminders')
export class LoanReminderController {
  constructor(private readonly loanReminderService: LoanReminderService) {}

  private assertPlatform(user: UserEntity) {
    if (!TenantScope.isPlatformUser(user)) {
      throw new CodedForbiddenException(
        'LOAN_REMINDER.PLATFORM_ONLY_SCHEDULE',
        'Only platform staff can manage the loan-reminder job schedule.',
      );
    }
  }

  @Post('run')
  @RequirePermissions('system-jobs', 'create')
  @ApiOperation({ summary: 'Manually run the platform-wide overdue-loan reminder sweep (L1/Platform Owner only)' })
  async runNow(@CurrentUser() user: UserEntity) {
    this.assertPlatform(user);
    const result = await this.loanReminderService.run('MANUAL', user.id);
    return { success: true, data: result };
  }

  @Get('schedule')
  @RequirePermissions('system-jobs', 'read')
  @ApiOperation({ summary: 'Current platform-wide loan-reminder schedule (L1/Platform Owner only)' })
  async getSchedule(@CurrentUser() user: UserEntity) {
    this.assertPlatform(user);
    const schedule = await this.loanReminderService.getPlatformSchedule();
    return { success: true, data: schedule };
  }

  @Patch('schedule')
  @RequirePermissions('system-jobs', 'update')
  @ApiOperation({ summary: 'Schedule (or reschedule) the platform-wide loan-reminder sweep (L1/Platform Owner only)' })
  async setSchedule(@Body() body: SetLoanReminderScheduleDto, @CurrentUser() user: UserEntity) {
    this.assertPlatform(user);
    const schedule = await this.loanReminderService.setPlatformSchedule(Number(body.hour), Number(body.minute), user.id, body as any);
    return { success: true, data: schedule };
  }

  @Patch('schedule/pause')
  @RequirePermissions('system-jobs', 'update')
  @ApiOperation({ summary: 'Pause the loan-reminder sweep — keeps the configured time (L1/Platform Owner only)' })
  async pauseSchedule(@CurrentUser() user: UserEntity) {
    this.assertPlatform(user);
    const schedule = await this.loanReminderService.setPlatformPaused(true, user.id);
    return { success: true, data: schedule };
  }

  @Patch('schedule/resume')
  @RequirePermissions('system-jobs', 'update')
  @ApiOperation({ summary: 'Resume a previously paused loan-reminder sweep (L1/Platform Owner only)' })
  async resumeSchedule(@CurrentUser() user: UserEntity) {
    this.assertPlatform(user);
    const schedule = await this.loanReminderService.setPlatformPaused(false, user.id);
    return { success: true, data: schedule };
  }

  @Delete('schedule')
  @RequirePermissions('system-jobs', 'delete')
  @ApiOperation({ summary: 'Cancel the loan-reminder schedule entirely (L1/Platform Owner only)' })
  async cancelSchedule(@CurrentUser() user: UserEntity) {
    this.assertPlatform(user);
    await this.loanReminderService.cancelPlatformSchedule(user.id);
    return { success: true, ...codedMessage('LOAN_REMINDER.SCHEDULE_CANCELLED', 'Loan-reminder schedule cancelled.') };
  }

  @Get('runs')
  @RequirePermissions('system-jobs', 'read')
  @ApiOperation({ summary: 'Recent loan-reminder job runs, paginated + filterable (L1 sees any tier; Bank Admin sees only their own bank)' })
  async listRuns(
    @CurrentUser() user: UserEntity,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset: number,
    @Query('bankId') bankId?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
  ) {
    const isPlatform = TenantScope.isPlatformUser(user);
    const effectiveBankId = (isPlatform ? bankId : user.bankId) ?? undefined;
    const { data, total } = await this.loanReminderService.listRuns({ limit, offset, bankId: effectiveBankId, dateFrom, dateTo });
    return { success: true, data, total };
  }

  @Get('runs/:id')
  @RequirePermissions('system-jobs', 'read')
  @ApiOperation({ summary: "Full detail for one loan-reminder run (L1 any run; Bank Admin only their own bank's rows)" })
  async getRun(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: UserEntity) {
    const run = await this.loanReminderService.getRun(id);
    if (!run) throw new CodedNotFoundException('LOAN_REMINDER.RUN_NOT_FOUND', 'Run not found.');
    if (!TenantScope.isPlatformUser(user) && run.bankId !== user.bankId) {
      throw new CodedNotFoundException('LOAN_REMINDER.RUN_NOT_FOUND', 'Run not found.');
    }
    return { success: true, data: run };
  }
}
