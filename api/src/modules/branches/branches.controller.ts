import { PlatformMoney } from '../../common/decorators/platform-money.decorator';
import { SubscriptionBillingService } from '../banks/subscription-billing.service';
import {
  Controller,
  Post,
  Body,
  Param,
  Get,
  Patch,
  Delete,
  Query,
  ParseBoolPipe,
  DefaultValuePipe,
  ParseIntPipe,
  ParseUUIDPipe,
  Logger,
  HttpStatus,
  HttpCode,
  UseGuards,
  Inject,
  forwardRef,
  Headers,
} from '@nestjs/common';
import { CodedForbiddenException } from '../../common/utils/coded-exception.util';
import { SkipPermissionCheck } from '../../common/decorators/skip-permission-check.decorator';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { BranchesService } from './branches.service';
import { BranchSubscriptionService } from './branch-subscription.service';
import { UsersService } from '../users/users.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../access-control/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import { UserEntity } from '../users/entities/user.entity';
import { CreateBranchDto } from './dto/create-branch.dto';
import { UpdateBranchDto } from './dto/update-branch.dto';
import { UpdateBranchDataEntryDto } from './dto/update-branch-data-entry.dto';
import { CreateUserDto } from '../users/dto/create-user.dto';
import { RecordPaymentDto } from '../banks/dto/record-payment.dto';
import { ApplyOfferDto, RemoveOfferDto } from '../banks/dto/branch-offer.dto';
import { UpdateBankSubscriptionDto } from '../banks/dto/update-bank-subscription.dto';

import { BranchStatusDto } from './dto/branch-status.dto';
import { BranchOnboardCheckDto } from './dto/branch-onboard-check.dto';
import { SystemMessageService } from '../system-messages/system-message.service';
@ApiTags('Branch Management')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('banks/:bankId/branches')
export class BranchesController {
  private readonly logger = new Logger(BranchesController.name);

  constructor(
    private readonly branchService: BranchesService,
    private readonly branchSubscriptionService: BranchSubscriptionService,
    private readonly billing: SubscriptionBillingService,
    @Inject(forwardRef(() => UsersService))
    private readonly usersService: UsersService,
    private readonly systemMessages: SystemMessageService,
  ) {}

  /** Bank-tier responsibility for a branch's own lifecycle — subscription/
   * payments, deploy, and suspend/resume all funnel through this same
   * shape: platform staff can always act on any branch (oversight); this
   * bank's own admins (bankId set, branchId NOT set) can act on their own
   * branches; a branch's OWN staff (branchId set — e.g. its Branch
   * Manager) can never act on themselves, only view. Mirrors real
   * back-office separation-of-duties reasoning, not a technical default —
   * see BranchesService.getDeployChecklist()'s STAFF requirement for why a
   * branch always has a manager, and why that manager still isn't the
   * right actor for the branch's own deploy/suspend switch (same reasoning
   * the platform-only gate on BanksController.deploy()/undeploy() uses one
   * tier up).
   *
   * `code`/`message` default to the original subscription/payment denial
   * text (unchanged for those 2 call sites); deploy/status pass their own
   * distinct text so a caller sees an accurate reason instead of a
   * generic-but-wrong "manage a subscription/payment" message. */
  private assertBankTierOrPlatform(
    user: UserEntity,
    bankId: string,
    code = 'BRANCHES.SUBSCRIPTION_MANAGE_DENIED',
    message = 'Only this bank\'s own admins (or platform staff) can manage a branch subscription/payment.',
  ) {
    if (TenantScope.isPlatformUser(user)) return;
    if (!user.branchId && user.bankId === bankId) return;
    throw new CodedForbiddenException(code, message);
  }

  @Post()
  @RequirePermissions('branches', 'create')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Provision a new physical or digital branch' })
  async create(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Body() dto: CreateBranchDto,
    @CurrentUser() user: UserEntity,
  ) {
    this.logger.log(`[BRANCH_ONBOARDING] ${user.email} for Bank: ${bankId}`);
    return await this.branchService.create(bankId, dto, user);
  }

  @Get()
  @RequirePermissions('branches', 'read')
  @ApiOperation({ summary: 'List all branches under a specific tenant bank' })
  async findAllByBank(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Query('limit', new DefaultValuePipe(10), ParseIntPipe) limit: number,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset: number,
    @Query('search') search: string,
    @CurrentUser() user: UserEntity,
    @Query('isActive', new ParseBoolPipe({ optional: true }))
    isActive?: boolean,
    @Query('state') state?: string,
  ) {
    return await this.branchService.findAllByBank(bankId, user, {
      limit,
      offset,
      search,
      isActive,
      state: ['ACTIVE', 'SUSPENDED', 'PENDING'].includes(String(state)) ? String(state) : undefined,
    });
  }

  /** Checks Onboard Branch answers (name, IFSC, MICR, manager email) before anything is created. */
  @Post('onboard-check')
  @RequirePermissions('branches', 'create')
  @HttpCode(HttpStatus.OK)
  async onboardCheck(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Body() dto: BranchOnboardCheckDto,
    @CurrentUser() user: UserEntity,
    @Headers('x-language') xLang?: string,
  ) {
    this.assertBankTierOrPlatform(user, bankId, 'BRANCHES.ONBOARD_DENIED', 'Only head office can onboard branches.');
    const res = await this.branchService.onboardCheck(bankId, dto);
    const lang = this.systemMessages.resolveRequestLanguage(user, xLang);
    res.data.conflicts = res.data.conflicts.map((c) => ({
      ...c, message: this.systemMessages.translate(c.code, lang, c.params as Record<string, string | number>, c.message),
    }));
    return res;
  }

  /** Counts for the branch list cards. */
  @Get('counts')
  @RequirePermissions('branches', 'read')
  async counts(@Param('bankId', ParseUUIDPipe) bankId: string, @CurrentUser() user: UserEntity) {
    this.assertBankTierOrPlatform(user, bankId, 'BRANCHES.HEAD_OFFICE_ONLY', 'Only head office can see every branch.');
    return this.branchService.listCounts(bankId);
  }

  /**
   * Read-only directory for the platform's bank page (branch code, name,
   * place, live or not, staff count). Read under 'banks' so it needs no
   * support grant: it carries no customer or money data.
   */
  @Get('directory')
  @RequirePermissions('banks', 'read')
  async directory(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @CurrentUser() user: UserEntity,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset: number,
    @Query('search') search?: string,
    @Query('state') state?: string,
  ) {
    if (!TenantScope.isPlatformUser(user)) {
      throw new CodedForbiddenException('BANKS.PLATFORM_ONLY', 'Only platform staff can do this.');
    }
    const st = ['ACTIVE', 'SUSPENDED', 'PENDING'].includes(String(state)) ? String(state) : undefined;
    return this.branchService.directory(bankId, { search: search?.slice(0, 100), state: st, limit, offset });
  }

  /** Every branch's plan and what it owes — for head office and the platform (plans per branch). */
  @Get('billing/overview')
  @PlatformMoney('read')
  // Billing is the platform's own business, not bank data: read under
  // 'banks' (no support-access grant needed). Who may act is checked below.
  @RequirePermissions('billing', 'read')
  @ApiOperation({ summary: "Each branch's plan, next due date and what it owes" })
  async billingOverview(@Param('bankId', ParseUUIDPipe) bankId: string, @CurrentUser() user: UserEntity) {
    this.assertBankTierOrPlatform(user, bankId, 'BRANCHES.BILLING_OVERVIEW_DENIED',
      "Only the bank's head office or the platform team can see every branch's bills.");
    return { success: true, data: await this.branchSubscriptionService.listForBank(bankId) };
  }

  /** The billing notice at the top of the screen: stopped, overdue or due soon (head office and branch staff). */
  @Get('billing/alert')
  @SkipPermissionCheck()
  @ApiOperation({ summary: 'Branches of this bank that are stopped, overdue or due soon (for the signed-in user)' })
  async billingAlert(@Param('bankId', ParseUUIDPipe) bankId: string, @CurrentUser() user: UserEntity) {
    // Only the bank's own staff; the platform sees this on its dashboards.
    if (TenantScope.isPlatformUser(user) || user.bankId !== bankId) return { success: true, data: [] };
    return { success: true, data: await this.branchSubscriptionService.alertFor(bankId, user.branchId ?? null) };
  }

  @Get(':branchId')
  @RequirePermissions('branches', 'read')
  @ApiOperation({ summary: 'Fetch specific branch metadata' })
  async findOne(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @CurrentUser() user: UserEntity,
  ) {
    return await this.branchService.findOne(bankId, branchId, user);
  }

  @Patch(':branchId')
  @RequirePermissions('branches', 'update')
  @ApiOperation({ summary: 'Update branch address or contact details' })
  async update(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Body() dto: UpdateBranchDto,
    @CurrentUser() user: UserEntity,
  ) {
    // bankId/ifsc are immutable for every caller — see BranchesService
    // .update()'s `immutableFields` check, which is the sole enforcement
    // point now (nothing pre-stripped here — see update-branch.dto.ts for
    // why stripping fields before the service ran made the service's own
    // check unreachable).
    return await this.branchService.update(bankId, branchId, dto, user);
  }

  /**
   * The branch's data entry language and transliteration engine.
   *
   * Deliberately open to the Branch Manager (who holds branches:update for
   * their own branch): how this branch's book is written is the branch's own
   * call. The service adds the branch-scope check and the bank's Google cap.
   */
  @Patch(':branchId/data-entry')
  @RequirePermissions('branches', 'update')
  @ApiOperation({ summary: 'Choose the script member names are kept in, and offline vs Google conversion' })
  async updateDataEntry(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Body() dto: UpdateBranchDataEntryDto,
    @CurrentUser() user: UserEntity,
  ) {
    return await this.branchService.updateDataEntry(bankId, branchId, dto, user);
  }

  @Patch(':branchId/status')
  @RequirePermissions('branches', 'update')
  @ApiOperation({
    summary:
      'Suspend or resume branch operations (bank admin or platform staff only)',
  })
  async toggleStatus(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Body('isActive', ParseBoolPipe) isActive: boolean,
    @CurrentUser() user: UserEntity,
    @Body() reason: BranchStatusDto,
  ) {
    // 🛡️ 'branches:update' is also held by Branch Manager (see
    // 05-system-roles.seed.ts) — without this, a branch's own manager could
    // independently suspend/resume their own branch, the same over-grant
    // this whole change closes one tier up for banks. Deploy/undeploy is a
    // bank-tier (or platform) responsibility, never the branch's own staff.
    this.assertBankTierOrPlatform(
      user,
      bankId,
      'BRANCHES.STATUS_MANAGE_DENIED',
      'Only this bank\'s own admins (or platform staff) can suspend or resume a branch.',
    );
    return await this.branchService.updateStatus(
      bankId,
      branchId,
      isActive,
      user,
      { reasonCode: reason.reasonCode, note: reason.note },
    );
  }

  @Get(':branchId/change-log')
  @RequirePermissions('branches', 'read')
  @ApiOperation({ summary: "This branch's own field-level edit/status-change history" })
  async getChangeLog(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @CurrentUser() user: UserEntity,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset: number,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
  ) {
    // Branch staff read only their own branch's history; head office its own bank's.
    if (!TenantScope.isPlatformUser(user) && (user.bankId !== bankId || (user.branchId && user.branchId !== branchId))) {
      throw new CodedForbiddenException('BRANCHES.CHANGE_LOG_OTHER_BRANCH', "You can only see your own branch's change history.");
    }
    const { data, total } = await this.branchService.getChangeLog(branchId, { limit, offset, dateFrom, dateTo });
    return { success: true, data, total };
  }

  @Delete(':branchId')
  @RequirePermissions('branches', 'delete')
  @ApiOperation({ summary: 'Permanently delete a branch' })
  async delete(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @CurrentUser() user: UserEntity,
  ) {
    return await this.branchService.delete(bankId, branchId, user);
  }

  @Get(':branchId/staff')
  @RequirePermissions('users', 'read')
  @ApiOperation({ summary: 'Fetch personnel assigned to this branch' })
  async getBranchStaff(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @CurrentUser() user: UserEntity,
    @Query('limit', new DefaultValuePipe(10), ParseIntPipe) limit: number,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset: number,
    @Query('search') search?: string,
    @Query('isManager') isManager?: string,
    @Query('isActive', new ParseBoolPipe({ optional: true }))
    isActive?: boolean,
  ) {
    TenantScope.assertBranchAccess(
      user,
      bankId,
      branchId,
      'staff for this branch',
    );
    return await this.usersService.findBranchUsers(bankId, branchId, {
      limit,
      offset,
      search,
      isManager: isManager === 'true' ? true : undefined,
      isActive,
    });
  }

  @Get(':branchId/primary-manager')
  @RequirePermissions('branches', 'viewManager')
  @ApiOperation({ summary: "Identity-only lookup of this branch's original manager — see BranchesService.getPrimaryManager()'s own doc comment for why this bypasses the usual support-access-grant requirement" })
  async getPrimaryManager(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @CurrentUser() user: UserEntity,
  ) {
    TenantScope.assertBranchAccess(user, bankId, branchId, 'the primary manager for this branch');
    return await this.branchService.getPrimaryManager(bankId, branchId);
  }

  @Post(':branchId/primary-manager/resend-welcome')
  @RequirePermissions('branches', 'viewManager')
  @ApiOperation({ summary: "Resend this branch's original manager their welcome/setup email" })
  async resendPrimaryManagerWelcome(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @CurrentUser() user: UserEntity,
  ) {
    TenantScope.assertBranchAccess(user, bankId, branchId, 'the primary manager for this branch');
    return await this.branchService.resendPrimaryManagerWelcome(bankId, branchId, user);
  }

  @Post(':branchId/primary-manager/reset-password')
  @RequirePermissions('branches', 'viewManager')
  @ApiOperation({ summary: "Reset this branch's original manager's password (companion to resend-welcome, for a manager who completed setup but is now locked out)" })
  async resetPrimaryManagerPassword(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @CurrentUser() user: UserEntity,
  ) {
    TenantScope.assertBranchAccess(user, bankId, branchId, 'the primary manager for this branch');
    return await this.branchService.resetPrimaryManagerPassword(bankId, branchId, user);
  }

  @Post(':branchId/staff')
  @RequirePermissions('users', 'create')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Provision a new staff member at the branch level' })
  async provisionBranchStaff(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Body() dto: CreateUserDto,
    @CurrentUser() requester: UserEntity,
  ) {
    TenantScope.assertBranchAccess(
      requester,
      bankId,
      branchId,
      'staff for this branch',
    );
    dto.bankId = bankId;
    (dto as any).branchId = branchId;
    return await this.usersService.createUser(dto, requester);
  }

  // ── Branch Subscription (Billing) — see BranchSubscriptionEntity's class
  // comment for why each branch carries its own independent plan/payment
  // gate rather than inheriting the bank's. ──

  @Get(':branchId/subscription')
  @PlatformMoney('read')
  // Billing is the platform's own business, not bank data: read under
  // 'banks' (no support-access grant needed). Who may act is checked below.
  @RequirePermissions('billing', 'read')
  @ApiOperation({ summary: "View a branch's subscription plan and charge" })
  async getSubscription(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @CurrentUser() user: UserEntity,
  ) {
    TenantScope.assertBranchAccess(
      user,
      bankId,
      branchId,
      "this branch's subscription",
    );
    return await this.branchSubscriptionService.getForBranch(branchId);
  }

  @Get(':branchId/plan-summary')
  @PlatformMoney('read')
  @SkipPermissionCheck()
  @ApiOperation({ summary: "The branch's own plan, for any user of that branch or its head office" })
  async branchPlanSummary(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @CurrentUser() user: UserEntity,
  ) {
    TenantScope.assertBranchAccess(user, bankId, branchId, "this branch's plan");
    return { success: true, data: await this.branchSubscriptionService.summary(branchId, bankId) };
  }

  @Get(':branchId/subscription/payment-status')
  @PlatformMoney('read')
  // Billing is the platform's own business, not bank data: read under
  // 'banks' (no support-access grant needed). Who may act is checked below.
  @RequirePermissions('billing', 'read')
  @ApiOperation({ summary: "A branch's current bill: period, due date, unpaid bills, reminder and suspension dates" })
  async getSubscriptionPaymentStatus(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @CurrentUser() user: UserEntity,
  ) {
    TenantScope.assertBranchAccess(user, bankId, branchId, "this branch's bill");
    return await this.branchSubscriptionService.getPaymentStatus(branchId, bankId);
  }

  @Patch(':branchId/subscription')
  @PlatformMoney('update')
  // Billing is the platform's own business, not bank data: read under
  // 'banks' (no support-access grant needed). Who may act is checked below.
  @RequirePermissions('billing', 'changePlan')
  @ApiOperation({ summary: "Change a branch's subscription plan/cycle" })
  async changeSubscription(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Body() dto: UpdateBankSubscriptionDto,
    @CurrentUser() user: UserEntity,
  ) {
    TenantScope.assertBranchAccess(user, bankId, branchId, "this branch's plan");
    return await this.branchSubscriptionService.changePlan(
      branchId,
      bankId,
      dto.planId,
      dto.billingCycle,
      user.id,
      dto.promoCode,
      dto.when ?? 'RENEWAL',
    );
  }

  @Delete(':branchId/subscription/pending')
  @PlatformMoney('update')
  @RequirePermissions('billing', 'changePlan')
  @ApiOperation({ summary: "Cancel a branch's plan change planned for the end of the period" })
  async cancelPlannedSwitch(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @CurrentUser() user: UserEntity,
  ) {
    TenantScope.assertBranchAccess(user, bankId, branchId, "this branch's plan");
    TenantScope.assertBranchAccess(user, bankId, branchId, "this branch's plan");
    return await this.branchSubscriptionService.cancelPendingSwitch(branchId, user.id);
  }

  @Post(':branchId/subscription/offer')
  @PlatformMoney('update')
  @RequirePermissions('billing', 'changePlan')
  @ApiOperation({ summary: "Add an offer to a branch's plan by code (platform, head office, or the branch's manager)" })
  async applyOffer(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Body() dto: ApplyOfferDto,
    @CurrentUser() user: UserEntity,
  ) {
    TenantScope.assertBranchAccess(user, bankId, branchId, "this branch's plan");
    return await this.branchSubscriptionService.applyOffer(branchId, bankId, dto.code, dto.reason ?? null,
      { id: user.id, platform: TenantScope.isPlatformUser(user) });
  }

  @Delete(':branchId/subscription/offer')
  @PlatformMoney('update')
  @RequirePermissions('billing', 'changePlan')
  @ApiOperation({ summary: "Take the offer off a branch's plan from its next bill (platform team only)" })
  async removeOffer(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Body() dto: RemoveOfferDto,
    @CurrentUser() user: UserEntity,
  ) {
    if (!TenantScope.isPlatformUser(user)) {
      throw new CodedForbiddenException('PROMOTIONS.REMOVE_PLATFORM_ONLY', 'Only the platform team can remove an offer from a branch.');
    }
    return await this.branchSubscriptionService.removeOffer(branchId, bankId, dto.reason, user.id);
  }

  @Post(':branchId/subscription/payments')
  @PlatformMoney('update')
  // Billing is the platform's own business, not bank data: read under
  // 'banks' (no support-access grant needed). Who may act is checked below.
  @RequirePermissions('banks', 'read')
  @ApiOperation({
    summary:
      "Record a payment/deposit received for a branch (bank admin or platform staff only)",
  })
  async recordBranchPayment(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Body() dto: RecordPaymentDto,
    @CurrentUser() user: UserEntity,
  ) {
    if (!TenantScope.isPlatformUser(user)) {
      throw new CodedForbiddenException('BILLING.RECORD_PAYMENT_PLATFORM_ONLY',
        'Only the platform team records money it received. Use Pay bill to pay online.');
    }
    return await this.branchSubscriptionService.recordPayment(
      branchId,
      bankId,
      dto,
      user.id,
    );
  }

  @Get(':branchId/subscription/bills')
  @PlatformMoney('read')
  // Billing is the platform's own business, not bank data: read under
  // 'banks' (no support-access grant needed). Who may act is checked below.
  @RequirePermissions('billing', 'read')
  @ApiOperation({ summary: "A branch's bills, with what's paid and what's outstanding" })
  async listBranchBills(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @CurrentUser() user: UserEntity,
    @Query('limit', new DefaultValuePipe(12), ParseIntPipe) limit?: number,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset?: number,
  ) {
    TenantScope.assertBranchAccess(user, bankId, branchId, "this branch's bills");
    const r = await this.billing.listBills(bankId, branchId, limit, offset);
    return {
      success: true,
      data: r.bills,
      summary: r.summary,
      meta: { total: r.total, limit, offset, hasMore: (offset ?? 0) + r.bills.length < r.total },
    };
  }

  @Get(':branchId/subscription/payments')
  @PlatformMoney('read')
  // Billing is the platform's own business, not bank data: read under
  // 'banks' (no support-access grant needed). Who may act is checked below.
  @RequirePermissions('billing', 'read')
  @ApiOperation({ summary: "View a branch's payment history" })
  async listBranchPayments(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @CurrentUser() user: UserEntity,
    @Query('search') search?: string,
    @Query('limit', new DefaultValuePipe(10), ParseIntPipe) limit?: number,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset?: number,
  ) {
    TenantScope.assertBranchAccess(
      user,
      bankId,
      branchId,
      "this branch's payment history",
    );
    const { payments, total } = await this.branchSubscriptionService.listPayments(
      branchId,
      { search, limit, offset },
    );
    return {
      success: true,
      data: payments,
      meta: { total, limit, offset, hasMore: (offset ?? 0) + payments.length < total },
    };
  }

  @Get(':branchId/deploy-checklist')
  @RequirePermissions('branches', 'read')
  @ApiOperation({
    summary: "View a branch's activation checklist (subscription deposit)",
  })
  async getBranchDeployChecklist(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @CurrentUser() user: UserEntity,
  ) {
    TenantScope.assertBranchAccess(
      user,
      bankId,
      branchId,
      "this branch's activation checklist",
    );
    return await this.branchService.getDeployChecklist(bankId, branchId, user);
  }

  @Post(':branchId/deploy')
  @RequirePermissions('branches', 'update')
  @ApiOperation({
    summary:
      'Activate a branch once its deploy checklist passes (bank admin or platform staff only)',
  })
  async deployBranch(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @CurrentUser() user: UserEntity,
  ) {
    this.assertBankTierOrPlatform(
      user,
      bankId,
      'BRANCHES.DEPLOY_MANAGE_DENIED',
      'Only this bank\'s own admins (or platform staff) can deploy a branch.',
    );
    return await this.branchService.deploy(bankId, branchId, user);
  }
}

/**
 * Global "all branches" surface — no bankId in the path. A Platform Owner sees
 * every bank's branches (optionally narrowed with ?bankId=), a Bank Admin
 * sees their own bank's branches. A branch-scoped viewer (Branch Manager/
 * Staff) is refused here — they only ever have the one branch they're
 * already assigned to, so a cross-branch list has nothing to offer them.
 * Branch creation itself still goes through the nested
 * `POST /banks/:bankId/branches` route above — the frontend picks a bank
 * first, then submits there — so this controller stays read-only.
 */
@ApiTags('Branch Management (Global)')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('branches')
export class BranchesGlobalController {
  constructor(private readonly branchService: BranchesService) {}

  @Get()
  @RequirePermissions('branches', 'read')
  @ApiOperation({
    summary:
      'List branches across banks (platform) or across one bank (bank admin)',
  })
  async findAll(
    @CurrentUser() user: UserEntity,
    @Query('bankId') bankId?: string,
    @Query('search') search?: string,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit?: number,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset?: number,
    @Query('isActive', new ParseBoolPipe({ optional: true }))
    isActive?: boolean,
    @Query('state') state?: string,
  ) {
    TenantScope.assertBankOrPlatformStaff(user, 'The cross-bank branches view');
    return await this.branchService.findAllGlobal(user, {
      limit: limit ?? 20,
      offset: offset ?? 0,
      search,
      bankIdFilter: bankId,
      isActive,
      state: ['ACTIVE', 'SUSPENDED', 'PENDING'].includes(String(state)) ? String(state) : undefined,
    });
  }
}
