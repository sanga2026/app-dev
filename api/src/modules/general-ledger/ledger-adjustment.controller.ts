import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../access-control/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { UserEntity } from '../users/entities/user.entity';
import { LedgerAdjustmentService } from './ledger-adjustment.service';
import {
  PreviewLedgerAdjustmentDto,
  AddAdjustmentApproverDto, CreateLedgerAdjustmentDto, DecideLedgerAdjustmentDto,
  LedgerAdjustmentListQueryDto, SetAdjustmentApproverActiveDto,
} from './dto/ledger-adjustment.dto';

/**
 * Financial years and year-end adjustments. See LedgerAdjustmentService for
 * the rules; docs/ledger-adjustments.md for the screens.
 */
@ApiTags('General Ledger')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('banks/:bankId/ledger')
export class LedgerAdjustmentController {
  constructor(private readonly svc: LedgerAdjustmentService) {}

  @Get('financial-years')
  @RequirePermissions('general-ledger', 'read')
  @ApiOperation({ summary: "The books' financial years, newest first, with which are closed" })
  async years(@Param('bankId', ParseUUIDPipe) bankId: string, @CurrentUser() user: UserEntity) {
    return { success: true, data: await this.svc.financialYears(bankId, user) };
  }

  @Get('adjustments')
  @RequirePermissions('general-ledger', 'read')
  @ApiOperation({ summary: 'The adjustment register for one financial year, paged' })
  async list(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Query() q: LedgerAdjustmentListQueryDto,
    @CurrentUser() user: UserEntity,
  ) {
    return { success: true, data: await this.svc.list(bankId, user, q) };
  }

  @Get('adjustments/my-tasks')
  @RequirePermissions('general-ledger', 'approveAdjustment')
  @ApiOperation({ summary: 'Adjustments waiting on the caller' })
  async tasks(@Param('bankId', ParseUUIDPipe) bankId: string, @CurrentUser() user: UserEntity) {
    return { success: true, data: await this.svc.myTasks(bankId, user) };
  }

  @Get('adjustments/adjustable-entries')
  @RequirePermissions('general-ledger', 'adjustEntries')
  @ApiOperation({ summary: 'Vouchers of a year that can be changed or removed (suggestions for the entry number)' })
  adjustableEntries(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @CurrentUser() user: UserEntity,
    @Query('financialYear') financialYear: string,
    @Query('search') search?: string,
  ) {
    return this.svc.adjustableEntries(bankId, user, financialYear, search).then((data) => ({ success: true, data }));
  }

  @Get('adjustments/lookup-entry')
  @RequirePermissions('general-ledger', 'adjustEntries')
  @ApiOperation({ summary: 'Find an entry by number and say whether it can be changed or removed' })
  async lookup(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Query('ref') ref: string,
    @CurrentUser() user: UserEntity,
  ) {
    return { success: true, data: await this.svc.lookupEntry(bankId, user, String(ref ?? '').slice(0, 60)) };
  }

  @Get('adjustments/:id')
  @RequirePermissions('general-ledger', 'read')
  async one(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
  ) {
    return { success: true, data: await this.svc.findOne(bankId, id, user) };
  }

  @Post('adjustments/preview')
  @RequirePermissions('general-ledger', 'adjustEntries')
  @ApiOperation({ summary: 'Show what an adjustment would do to the books, without saving it' })
  preview(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Body() dto: PreviewLedgerAdjustmentDto,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.preview(bankId, user, dto as any);
  }

  @Post('adjustments')
  @RequirePermissions('general-ledger', 'adjustEntries')
  @ApiOperation({ summary: 'Raise an adjustment (add / change / remove a voucher) for an open financial year' })
  submit(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Body() dto: CreateLedgerAdjustmentDto,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.submit(bankId, user, dto as any);
  }

  @Post('adjustments/:id/approve')
  @RequirePermissions('general-ledger', 'approveAdjustment')
  approve(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DecideLedgerAdjustmentDto,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.approve(bankId, id, user, dto?.note);
  }

  @Post('adjustments/:id/reject')
  @RequirePermissions('general-ledger', 'approveAdjustment')
  reject(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DecideLedgerAdjustmentDto,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.reject(bankId, id, user, dto?.note ?? '');
  }

  @Post('adjustments/:id/cancel')
  @RequirePermissions('general-ledger', 'adjustEntries')
  cancel(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.cancel(bankId, id, user);
  }

  // ── Who approves: same rights as the loan, KYC and voucher approver tables ──

  @Get('branches/:branchId/adjustment-approvers')
  @RequirePermissions('general-ledger', 'read')
  async approvers(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @CurrentUser() user: UserEntity,
  ) {
    return { success: true, data: await this.svc.listApprovers(bankId, branchId, user) };
  }

  @Get('branches/:branchId/adjustment-approvers/eligible')
  @RequirePermissions('loan-approval-limits', 'read')
  async eligible(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @CurrentUser() user: UserEntity,
  ) {
    return { success: true, data: await this.svc.eligibleApprovers(bankId, branchId, user) };
  }

  @Post('branches/:branchId/adjustment-approvers')
  @RequirePermissions('loan-approval-limits', 'create')
  add(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Body() dto: AddAdjustmentApproverDto,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.addApprover(bankId, branchId, dto.approverId, user, dto.maxAmount ?? null);
  }

  @Patch('adjustment-approvers/:id')
  @RequirePermissions('loan-approval-limits', 'update')
  setActive(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetAdjustmentApproverActiveDto,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.setApproverActive(bankId, id, { isActive: dto.isActive, maxAmount: dto.maxAmount }, user);
  }

  @Delete('adjustment-approvers/:id')
  @RequirePermissions('loan-approval-limits', 'delete')
  remove(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.removeApprover(bankId, id, user);
  }
}
