import { Controller, Get, Post, Param, Query, UseGuards, ParseUUIDPipe, DefaultValuePipe, ParseIntPipe } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../access-control/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import { UserEntity } from '../users/entities/user.entity';
import { LoanReminderService } from './loan-reminder.service';

/**
 * Per-ACCOUNT reminder endpoints — a separate controller (not folded into
 * AccountsController) specifically so LoansModule never needs to import
 * AccountingModule to reach AccountsService, which AccountsService's own
 * constructor comment already flags as a circular-dependency risk (loans
 * already imports accounting entities the other way). Same route prefix
 * shape as AccountsController's own nested routes (banks/:bankId/
 * branches/:branchId/accounts/:accountId/...) purely for URL consistency —
 * NestJS matches each controller's routes independently, so an overlapping
 * prefix with a different controller class is fine as long as the full
 * paths (prefix + method path) never collide, which they don't here.
 * Backs account-detail's risk banner: "last sent on X" (getLast) and the
 * "Send Reminder"/"Resend" button (send).
 */
@ApiTags('Loan Reminders')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('banks/:bankId/branches/:branchId/accounts/:accountId/loan-reminders')
export class LoanReminderAccountController {
  constructor(private readonly loanReminderService: LoanReminderService) {}

  @Get('last')
  @RequirePermissions('accounting', 'read')
  @ApiOperation({ summary: "Most recent overdue-loan reminder sent/attempted for this account, if any" })
  async getLast(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: UserEntity,
  ) {
    TenantScope.assertBranchAccess(user, bankId, branchId, 'these account records');
    const data = await this.loanReminderService.getLastReminder(bankId, branchId, accountId);
    return { success: true, data };
  }

  @Get()
  @RequirePermissions('accounting', 'read')
  @ApiOperation({ summary: 'Every overdue-loan reminder sent/attempted for this account, most recent first, paginated' })
  async list(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: UserEntity,
    @Query('limit', new DefaultValuePipe(10), ParseIntPipe) limit: number,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset: number,
  ) {
    TenantScope.assertBranchAccess(user, bankId, branchId, 'these account records');
    const { data, total } = await this.loanReminderService.listReminders(bankId, branchId, accountId, { limit, offset });
    return { success: true, data, total };
  }

  @Post('send')
  @RequirePermissions('loans', 'repay')
  @ApiOperation({ summary: "Manually (re)send an overdue-loan reminder for this account right now — the account-detail 'Send Reminder'/'Resend' button" })
  async send(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: UserEntity,
  ) {
    TenantScope.assertBranchAccess(user, bankId, branchId, 'these account records');
    const data = await this.loanReminderService.sendReminderForAccount(bankId, branchId, accountId, user.id);
    return { success: true, data };
  }
}
