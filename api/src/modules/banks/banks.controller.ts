import { PlatformMoney } from '../../common/decorators/platform-money.decorator';
import { PaymentTermsDto } from './dto/payment-terms.dto';
import { PlanLimitsService } from '../../common/billing/plan-limits.service';
import { SkipPermissionCheck } from '../../common/decorators/skip-permission-check.decorator';
import { SubscriptionBillingService } from './subscription-billing.service';
// src/modules/banks/banks.controller.ts

import {
  Controller,
  Post,
  Body,
  Get,
  Param,
  Patch,
  Query,
  Logger,
  HttpCode,
  HttpStatus,
  UseGuards,
  ParseUUIDPipe,
  ParseBoolPipe,
  ParseEnumPipe,
  DefaultValuePipe,
  ParseIntPipe,
  Headers,
  UseInterceptors,
  ClassSerializerInterceptor,
  Inject,
  forwardRef,
  Delete,
} from '@nestjs/common';
import {
  CodedForbiddenException,
  CodedNotFoundException,
  CodedBadRequestException,
} from '../../common/utils/coded-exception.util';
import { BanksService } from './banks.service';
import {
  BankDeploymentStatus, BranchBillingMode, TransliterationMode,
} from './entities/bank.entity';
import { BankSubscriptionService } from './bank-subscription.service';
import { BillingReminderService } from './billing-reminder.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../access-control/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import { codedMessage } from '../../common/utils/coded-message.util';
import { UserEntity } from '../users/entities/user.entity';
import { OnboardBankDto, OnboardCheckDto } from './dto/onboard-bank.dto';
import { BankStatusDto, ChangeHostingDto, ResetAdminPasswordDto } from './dto/bank-lifecycle.dto';
import { LifecycleReasonDto } from '../tenant-lifecycle/dto/lifecycle-reason.dto';
import { TenantLifecycleService } from '../tenant-lifecycle/tenant-lifecycle.service';
import { UpdateBankDto } from './dto/update-bank.dto';
import { UpdateBankSubscriptionDto } from './dto/update-bank-subscription.dto';
import { BillingCycle } from './entities/bank-subscription.entity';
import { RecordPaymentDto } from './dto/record-payment.dto';
import { SetBillingReminderScheduleDto } from './dto/billing-reminder-schedule.dto';
import { UsersService } from '../users/users.service';
import { SystemMessageService } from '../system-messages/system-message.service';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CreateUserDto } from '../users/dto/create-user.dto';
import { UpdateProfileDto } from '../users/dto/update-profile.dto';

@ApiTags('Tenant Banks')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@UseInterceptors(ClassSerializerInterceptor)
@Controller('banks')
export class BanksController {
  private readonly logger = new Logger(BanksController.name);

  constructor(
    private readonly bankService: BanksService,
    private readonly subscriptionService: BankSubscriptionService,
    private readonly billingReminderService: BillingReminderService,
    private readonly billing: SubscriptionBillingService,
    @Inject(forwardRef(() => UsersService)) // 👈 Prevents Circular Dependency
    private readonly usersService: UsersService,
    private readonly lifecycle: TenantLifecycleService,
    private readonly planLimits: PlanLimitsService,
    private readonly systemMessages: SystemMessageService,
  ) {}

  private assertPlatformStaff(user: UserEntity) {
    if (!TenantScope.isPlatformUser(user))
      throw new CodedForbiddenException('BANKS.PLATFORM_ONLY', 'Only platform staff can do this.');
  }

  private assertPlatform(user: UserEntity) {
    if (!TenantScope.isPlatformUser(user)) {
      throw new CodedForbiddenException(
        'BANKS.PLATFORM_ONLY_SCHEDULE',
        'Only platform staff can manage the billing-reminder job schedule.',
      );
    }
  }

  // ── TENANT LIFECYCLE ──────────────────────────────────────────────────

  @Post('onboard')
  @RequirePermissions('banks', 'create')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Onboard a new institutional tenant' })
  async onboardBank(
    @Body() dto: OnboardBankDto,
    @CurrentUser() user: UserEntity,
  ) {
    this.logger.log(
      `[REGULATORY]: ${user.email} onboarding new Bank: ${dto.name}`,
    );
    return await this.bankService.onboardTenant(dto, user);
  }

  /** Duplicate checks for the onboarding window, run step by step. */
  @Post('onboard-check')
  @RequirePermissions('banks', 'create')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Check onboarding answers against existing banks and users' })
  async onboardCheck(@Body() dto: OnboardCheckDto, @CurrentUser() user: UserEntity, @Headers('x-language') xLang?: string) {
    this.assertPlatformStaff(user);
    const res = await this.bankService.onboardCheck(dto);
    const lang = this.systemMessages.resolveRequestLanguage(user, xLang);
    const tr = <T extends { code: string; message: string; params?: Record<string, unknown> }>(c: T): T => ({
      ...c, message: this.systemMessages.translate(c.code, lang, c.params as Record<string, string | number>, c.message),
    });
    res.data.conflicts = res.data.conflicts.map(tr);
    res.data.warnings = res.data.warnings.map(tr);
    return res;
  }

  /** Summary counts for the Banks page cards. */
  @Get('counts')
  @RequirePermissions('banks', 'read')
  async counts(@CurrentUser() user: UserEntity) {
    this.assertPlatformStaff(user);
    return this.bankService.listCounts();
  }

  @Get()
  @RequirePermissions('banks', 'read')
  @ApiOperation({ summary: 'List all tenant banks' })
  async findAll(
    @Query('limit', new DefaultValuePipe(10), ParseIntPipe) limit: number,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset: number,
    @CurrentUser() user: UserEntity,
    @Query('search') search?: string,
    @Query('isActive', new ParseBoolPipe({ optional: true }))
    isActive?: boolean,
    @Query(
      'deploymentStatus',
      new ParseEnumPipe(BankDeploymentStatus, { optional: true }),
    )
    deploymentStatus?: BankDeploymentStatus,
    @Query('hostingModel', new ParseEnumPipe({ CLOUD: 'CLOUD', ON_PREMISE: 'ON_PREMISE' }, { optional: true }))
    hostingModel?: 'CLOUD' | 'ON_PREMISE',
  ) {
    return await this.bankService.findAll(
      limit,
      offset,
      user,
      search,
      isActive,
      deploymentStatus,
      hostingModel,
    );
  }

  /**
   * PLATFORM-WIDE ROLLUP: every bank's plan, live usage, and charged-so-far/
   * projected figures in one call — the source for the platform Billing
   * overview page. Platform-only: a Bank/Branch Admin has no legitimate
   * reason to see every OTHER bank's billing figures, only their own (via
   * :id/subscription above). Declared before the ':id' route below so
   * "billing-overview" is matched literally rather than swallowed by
   * ParseUUIDPipe as an attempted bank id.
   */
  @Get('billing-overview')
  @PlatformMoney('read')
  @RequirePermissions('banks', 'read')
  @ApiOperation({
    summary:
      'Platform-wide billing rollup across every bank (platform staff only)',
  })
  async getPlatformBillingOverview(
    @CurrentUser() user: UserEntity,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset: number,
    @Query('search') search?: string,
  ) {
    if (!TenantScope.isPlatformUser(user)) {
      throw new CodedForbiddenException(
        'BANKS.PLATFORM_ONLY_BILLING_OVERVIEW',
        'Only platform staff can view the platform-wide billing overview.',
      );
    }
    const data = await this.subscriptionService.getPlatformBillingOverview(
      limit,
      offset,
      search,
    );
    return { success: true, data };
  }

  /**
   * REAL platform revenue trend — see BankSubscriptionService.
   * getPlatformRevenueTrend()'s class comment for why this is genuinely
   * live (driven by actual recorded payments) unlike billing-overview's
   * chargedSoFar/projectedTotal estimates. Platform-only, same reasoning
   * as billing-overview above.
   */
  @Get('platform-revenue-trend')
  @PlatformMoney('read')
  @RequirePermissions('banks', 'read')
  @ApiOperation({
    summary:
      'Daily real-payment revenue trend across every bank (platform staff only)',
  })
  async getPlatformRevenueTrend(
    @CurrentUser() user: UserEntity,
    @Query('days', new DefaultValuePipe(30), ParseIntPipe) days: number,
  ) {
    if (!TenantScope.isPlatformUser(user)) {
      throw new CodedForbiddenException(
        'BANKS.PLATFORM_ONLY_REVENUE_TREND',
        'Only platform staff can view the platform revenue trend.',
      );
    }
    const data = await this.subscriptionService.getPlatformRevenueTrend(days);
    return { success: true, data };
  }

  // ── Billing Reminder job (System Jobs page) — platform-tier only, no
  // bank-tier variant; see BillingReminderService's class comment for why.
  // Placed BEFORE the :id catch-all route below — NestJS matches routes in
  // declaration order, so a static-segment route like
  // 'billing-reminder-schedule' registered AFTER a same-arity ':id' route
  // would be silently shadowed by it (the :id param would greedily match
  // the literal string 'billing-reminder-schedule' first, then fail
  // ParseUUIDPipe). ──

  @Post('run-billing-reminders')
  @RequirePermissions('platform-billing', 'create')
  @ApiOperation({
    summary:
      'Manually run the platform-wide billing-reminder sweep (L1/Platform Owner only)',
  })
  async runBillingReminders(
    @CurrentUser() user: UserEntity,
    @Query('bankId', new ParseUUIDPipe({ optional: true })) bankId?: string,
  ) {
    this.assertPlatform(user);
    const result = await this.billingReminderService.run('MANUAL', user.id, bankId ?? null);
    return { success: true, data: result };
  }

  @Get('billing-reminder-schedule')
  @RequirePermissions('platform-billing', 'read')
  @ApiOperation({
    summary:
      'Current platform-wide billing-reminder schedule (L1/Platform Owner only)',
  })
  async getBillingReminderSchedule(@CurrentUser() user: UserEntity) {
    this.assertPlatform(user);
    const schedule = await this.billingReminderService.getPlatformSchedule();
    return { success: true, data: schedule };
  }

  @Patch('billing-reminder-schedule')
  @RequirePermissions('platform-billing', 'update')
  @ApiOperation({
    summary:
      'Schedule (or reschedule) the platform-wide billing-reminder sweep (L1/Platform Owner only)',
  })
  async setBillingReminderSchedule(
    @Body() body: SetBillingReminderScheduleDto,
    @CurrentUser() user: UserEntity,
  ) {
    this.assertPlatform(user);
    const schedule = await this.billingReminderService.setPlatformSchedule(
      Number(body.hour),
      Number(body.minute),
      user.id,
      body as any,
    );
    return { success: true, data: schedule };
  }

  @Patch('billing-reminder-schedule/pause')
  @RequirePermissions('platform-billing', 'update')
  @ApiOperation({
    summary:
      'Pause the billing-reminder sweep — keeps the configured time (L1/Platform Owner only)',
  })
  async pauseBillingReminderSchedule(@CurrentUser() user: UserEntity) {
    this.assertPlatform(user);
    const schedule = await this.billingReminderService.setPlatformPaused(
      true,
      user.id,
    );
    return { success: true, data: schedule };
  }

  @Patch('billing-reminder-schedule/resume')
  @RequirePermissions('platform-billing', 'update')
  @ApiOperation({
    summary:
      'Resume a previously paused billing-reminder sweep (L1/Platform Owner only)',
  })
  async resumeBillingReminderSchedule(@CurrentUser() user: UserEntity) {
    this.assertPlatform(user);
    const schedule = await this.billingReminderService.setPlatformPaused(
      false,
      user.id,
    );
    return { success: true, data: schedule };
  }

  @Delete('billing-reminder-schedule')
  @RequirePermissions('platform-billing', 'delete')
  @ApiOperation({
    summary:
      'Cancel the billing-reminder schedule entirely — the sweep will not run again until rescheduled (L1/Platform Owner only)',
  })
  async cancelBillingReminderSchedule(@CurrentUser() user: UserEntity) {
    this.assertPlatform(user);
    await this.billingReminderService.cancelPlatformSchedule(user.id);
    return { success: true, ...codedMessage('BILLING.REMINDER_SCHEDULE_CANCELLED', 'Billing-reminder schedule cancelled.') };
  }

  @Get('billing-reminder-runs')
  @RequirePermissions('platform-billing', 'read')
  @ApiOperation({
    summary:
      'Recent billing-reminder job runs, paginated + filterable (L1 sees any tier; Bank Admin sees only their own bank)',
  })
  async listBillingReminderRuns(
    @CurrentUser() user: UserEntity,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset: number,
    @Query('bankId') bankId?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
  ) {
    const isPlatform = TenantScope.isPlatformUser(user);
    const effectiveBankId = (isPlatform ? bankId : user.bankId) ?? undefined;
    const { data, total } = await this.billingReminderService.listRuns({
      limit,
      offset,
      bankId: effectiveBankId,
      dateFrom,
      dateTo,
    });
    return { success: true, data, total };
  }

  @Get('billing-reminder-runs/:id')
  @RequirePermissions('platform-billing', 'read')
  @ApiOperation({
    summary:
      "Full detail for one billing-reminder run (L1 any run; Bank Admin only their own bank's rows)",
  })
  async getBillingReminderRun(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
  ) {
    const run = await this.billingReminderService.getRun(id);
    if (!run) throw new CodedNotFoundException('BANKS.BILLING_RUN_NOT_FOUND', 'Run not found.');
    // A platform-total row (bankId null) mixes every bank's data together —
    // never shown to a non-platform caller, not just a different-bank one.
    if (!TenantScope.isPlatformUser(user) && run.bankId !== user.bankId) {
      throw new CodedNotFoundException('BANKS.BILLING_RUN_NOT_FOUND', 'Run not found.');
    }
    return { success: true, data: run };
  }

  @Get(':id')
  @RequirePermissions('banks', 'read')
  @ApiOperation({ summary: 'Fetch specific bank profile' })
  async findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
  ) {
    const targetBankId = TenantScope.resolveBankScope(user, id);
    if (!targetBankId)
      throw new CodedForbiddenException(
        'BANKS.NO_INSTITUTIONAL_LINK',
        'Access Denied: No institutional link found.',
      );
    return await this.bankService.findOne(targetBankId, user);
  }

  @Get(':id/primary-admin')
  @RequirePermissions('banks', 'viewAdmin')
  @ApiOperation({ summary: "Identity-only lookup of this bank's original admin — see BanksService.getPrimaryAdmin()'s own doc comment for why this bypasses the usual support-access-grant requirement" })
  async getPrimaryAdmin(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
  ) {
    const targetBankId = TenantScope.resolveBankScope(user, id);
    if (!targetBankId)
      throw new CodedForbiddenException(
        'BANKS.NO_INSTITUTIONAL_LINK',
        'Access Denied: No institutional link found.',
      );
    return await this.bankService.getPrimaryAdmin(targetBankId);
  }

  @Post(':id/primary-admin/resend-welcome')
  @RequirePermissions('banks', 'viewAdmin')
  @ApiOperation({ summary: "Resend this bank's original admin their welcome/setup email" })
  async resendPrimaryAdminWelcome(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
  ) {
    const targetBankId = TenantScope.resolveBankScope(user, id);
    if (!targetBankId)
      throw new CodedForbiddenException(
        'BANKS.NO_INSTITUTIONAL_LINK',
        'Access Denied: No institutional link found.',
      );
    return await this.bankService.resendPrimaryAdminWelcome(targetBankId, user);
  }

  @Post(':id/primary-admin/reset-password')
  @RequirePermissions('banks', 'viewAdmin')
  @ApiOperation({ summary: "Reset this bank's original admin's password (companion to resend-welcome, for an admin who completed setup but is now locked out)" })
  async resetPrimaryAdminPassword(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
    @Body() dto: ResetAdminPasswordDto,
  ) {
    const targetBankId = TenantScope.resolveBankScope(user, id);
    if (!targetBankId)
      throw new CodedForbiddenException(
        'BANKS.NO_INSTITUTIONAL_LINK',
        'Access Denied: No institutional link found.',
      );
    return await this.bankService.resetPrimaryAdminPassword(targetBankId, user, dto?.deliver ?? 'email');
  }

  @Patch(':id/update')
  @RequirePermissions('banks', 'update')
  @ApiOperation({ summary: 'Update bank profile metadata' })
  async updateBank(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateBankDto,
    @CurrentUser() user: UserEntity,
  ) {
    // Regulatory identifiers (IFSC/GSTIN/PAN/CIN/RBI license/base currency/
    // timezone/sector category) are immutable for EVERY caller, platform
    // staff included — see BanksService.update()'s `immutableFields` check,
    // which is the sole enforcement point (no platform-user exemption
    // exists there, intentionally, so there's nothing for this controller
    // to strip pre-emptively for non-platform callers either).
    const targetBankId = TenantScope.resolveBankScope(user, id);
    if (!targetBankId)
      throw new CodedBadRequestException('BANKS.IDENTIFICATION_FAILED', 'Bank identification failed.');
    return await this.bankService.update(targetBankId, dto, user);
  }

  @Patch(':id/status')
  @RequirePermissions('banks', 'update')
  @ApiOperation({ summary: 'Suspend or activate a tenant bank' })
  async toggleStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body('isActive', ParseBoolPipe) isActive: boolean,
    @CurrentUser() user: UserEntity,
    @Body() reason: BankStatusDto,
  ) {
    const targetBankId = TenantScope.resolveBankScope(user, id);
    if (!targetBankId)
      throw new CodedForbiddenException(
        'BANKS.NO_INSTITUTIONAL_LINK',
        'Access Denied: No institutional link found.',
      );
    return await this.bankService.updateStatus(targetBankId, isActive, user, { reasonCode: reason.reasonCode, note: reason.note });
  }

  // Soft-deletes a bank — only reachable at all while it's still DRAFT with
  // no branches/users under it. See BanksService.remove()'s doc comment for
  // the full guard. Deployed/populated tenants must be suspended (above)
  // instead of deleted, so `delete` staying limited to PLATFORM_OWNER in the
  // permission matrix (05-system-roles.seed.ts) is intentional — nobody
  // needs day-to-day access to a destructive action this narrow in scope.
  @Delete(':id')
  @RequirePermissions('banks', 'delete')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Delete a DRAFT bank that has no branches or users under it yet',
  })
  async removeBank(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
  ) {
    return await this.bankService.remove(id, user);
  }

  @Get(':id/change-log')
  @RequirePermissions('banks', 'read')
  @ApiOperation({ summary: "This bank's own field-level edit/status-change history" })
  async getBankChangeLog(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset: number,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
  ) {
    const targetBankId = TenantScope.resolveBankScope(user, id);
    if (!targetBankId)
      throw new CodedBadRequestException('BANKS.IDENTIFICATION_FAILED', 'Bank identification failed.');
    const { data, total } = await this.bankService.getChangeLog(targetBankId, { limit, offset, dateFrom, dateTo });
    return { success: true, data, total };
  }

  @Get(':id/deploy-checklist')
  @RequirePermissions('banks', 'read')
  @ApiOperation({
    summary: 'Check whether a bank has the minimum setup required to go live',
  })
  async getDeployChecklist(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
  ) {
    return await this.bankService.getDeployChecklist(id, user);
  }

  @Post(':id/deploy')
  @RequirePermissions('banks', 'update')
  @ApiOperation({
    summary: 'Deploy a DRAFT bank to ACTIVE once its setup checklist passes',
  })
  async deploy(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
  ) {
    // 🛡️ Platform-only — a Bank Admin can see and act on every OTHER
    // checklist item (branches/staff/products/number ranges), but the
    // deploy/undeploy switch itself is reserved for the platform team, the
    // same way the platform team retains sole authority over a bank's
    // subscription plan and billing mode. Without this, a Bank Admin could
    // silently redeploy a bank the platform deliberately moved back to
    // Draft for cause (compliance hold, unpaid invoice, etc.).
    if (!TenantScope.isPlatformUser(user)) {
      throw new CodedForbiddenException(
        'BANKS.PLATFORM_ONLY_DEPLOY',
        'Only platform staff can deploy a bank.',
      );
    }
    return await this.bankService.deploy(id, user);
  }

  @Post(':id/undeploy')
  @RequirePermissions('banks', 'update')
  @ApiOperation({
    summary: 'Move an ACTIVE bank back to Draft, blocking new banking activity',
  })
  async undeploy(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
    @Body() reason: LifecycleReasonDto,
  ) {
    // 🛡️ Platform-only — see deploy()'s comment above; the same reasoning
    // applies symmetrically to undeploy.
    if (!TenantScope.isPlatformUser(user)) {
      throw new CodedForbiddenException(
        'BANKS.PLATFORM_ONLY_UNDEPLOY',
        'Only platform staff can undeploy a bank.',
      );
    }
    return await this.bankService.undeploy(id, user, reason);
  }

  @Patch(':id/hosting')
  @RequirePermissions('banks', 'update')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({ summary: 'Move a bank between the cloud and its own office server (platform only, with a reason)' })
  async changeHosting(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
    @Body() dto: ChangeHostingDto,
  ) {
    if (!TenantScope.isPlatformUser(user)) {
      throw new CodedForbiddenException('BANKS.PLATFORM_ONLY_HOSTING', 'Only platform staff can change where a bank runs.');
    }
    return await this.bankService.changeHosting(id, dto.hostingModel, user, dto);
  }

  /** The bank's life on the platform: onboarded, deployed, suspended (why), … */
  @Get(':id/lifecycle')
  @RequirePermissions('banks', 'read')
  @ApiOperation({ summary: "This bank's lifecycle history with reasons" })
  async getLifecycle(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
    @Query('limit', new DefaultValuePipe(50), ParseIntPipe) limit: number,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset: number,
  ) {
    const targetBankId = TenantScope.resolveBankScope(user, id);
    if (!targetBankId)
      throw new CodedForbiddenException('BANKS.NO_INSTITUTIONAL_LINK', 'Access Denied: No institutional link found.');
    const { data, total } = await this.lifecycle.listForBank(targetBankId, limit, offset);
    return { success: true, data, total };
  }

  @Patch(':id/branch-billing-mode')
  @PlatformMoney('update')
  @RequirePermissions('banks', 'update')
  @ApiOperation({
    summary:
      "Switch whether this bank's branches require their own plan/deposit gate (L1/Platform Owner only)",
  })
  async setBranchBillingMode(
    @Param('id', ParseUUIDPipe) id: string,
    @Body('mode', new ParseEnumPipe(BranchBillingMode)) mode: BranchBillingMode,
    @CurrentUser() user: UserEntity,
  ) {
    this.assertPlatform(user);
    return await this.bankService.setBranchBillingMode(id, mode, user);
  }

  /**
   * Turn the online transliteration aid on or off for this society.
   *
   * Unlike branch-billing-mode above this is deliberately NOT platform-only:
   * whether member names may be sent to Google is the co-operative's own
   * decision about its own members, and a platform operator should not be
   * making it on their behalf. It is gated on `banks.update`, which a society's
   * own Bank Admin holds for its own institution — and on the tenant check
   * below, so no bank can ever set it for another.
   */
  @Patch(':id/transliteration-mode')
  @RequirePermissions('banks', 'update')
  @ApiOperation({
    summary:
      'Choose whether English-to-Kannada typing help runs offline only, or may also consult Google',
  })
  async setTransliterationMode(
    @Param('id', ParseUUIDPipe) id: string,
    @Body('mode', new ParseEnumPipe(TransliterationMode)) mode: TransliterationMode,
    @CurrentUser() user: UserEntity,
  ) {
    if (!TenantScope.isPlatformUser(user) && user.bankId !== id) {
      throw new CodedForbiddenException(
        'BANKS.CROSS_TENANT_SETTING',
        'You can only change this setting for your own institution.',
      );
    }
    return await this.bankService.setTransliterationMode(id, mode, user);
  }

  // ── BILLING / SUBSCRIPTION ────────────────────────────────────────────
  // Deliberately reuses the `banks` read/update permissions rather than
  // introducing new matrix actions (keeps the permission-matrix UI's
  // uniform 4-action-per-resource model intact — see role-general.
  // component.ts). What actually restricts changePlan() to platform staff
  // is the explicit isPlatformUser() check inside it, not a separate
  // permission row: a tenant's own Bank Admin holds `banks.update` for
  // their own institution's profile, but must never be able to grant
  // itself a cheaper plan or unlock usage caps it hasn't paid for.

  @Get(':id/subscription')
  @PlatformMoney('read')
  @RequirePermissions('billing', 'read')
  @ApiOperation({
    summary:
      "View a bank's current subscription plan, live usage, and calculated monthly charge",
  })
  async getSubscription(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
  ) {
    const targetBankId = TenantScope.resolveBankScope(user, id);
    if (!targetBankId)
      throw new CodedForbiddenException(
        'BANKS.NO_INSTITUTIONAL_LINK',
        'Access Denied: No institutional link found.',
      );
    return await this.subscriptionService.getForBank(targetBankId);
  }

  @Patch(':id/subscription')
  @PlatformMoney('update')
  @RequirePermissions('banks', 'update')
  @ApiOperation({
    summary: "Change a bank's subscription plan (platform staff only)",
  })
  async updateSubscription(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateBankSubscriptionDto,
    @CurrentUser() user: UserEntity,
  ) {
    // Platform staff, or the bank's own admin choosing from the catalogue
    // at its listed price (docs/plans.md). Branch staff never.
    const byBank = !TenantScope.isPlatformUser(user);
    if (byBank) this.assertOwnBankAdmin(user, id);
    return await this.subscriptionService.changePlan(
      id,
      dto.planId,
      dto.billingCycle,
      user.id,
      dto.promoCode,
      dto.when ?? (byBank ? 'RENEWAL' : 'NOW'),
      byBank,
    );
  }

  /**
   * The bank's plan as every user of the bank may see it (branch staff
   * included): plan, frequency, features, branch and user limits and the
   * branch quote. No bills or payments.
   */
  @Get(':id/plan-summary')
  @PlatformMoney('read')
  @SkipPermissionCheck()
  @ApiOperation({ summary: "The bank's plan, features and limits, for any user of that bank" })
  async planSummary(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: UserEntity) {
    if (!TenantScope.isPlatformUser(user) && user.bankId !== id) {
      throw new CodedForbiddenException('BANKS.NO_INSTITUTIONAL_LINK', 'Access Denied: No institutional link found.');
    }
    const res: any = await this.subscriptionService.getForBank(id);
    const d = res?.data;
    if (!d?.subscription) return { success: true, data: null };
    const s = d.subscription;
    return {
      success: true,
      data: {
        planName: s.plan?.name ?? '', planCode: s.plan?.code ?? '', billingModel: s.plan?.billingModel ?? null,
        billingCycle: s.billingCycle, nextBillingDate: s.nextBillingDate, cycleTotal: d.cycleTotal,
        features: d.features, limits: d.limits,
        branchQuote: await this.planLimits.branchQuote(id),
        pending: d.pending ? { planName: d.pending.planName, billingCycle: d.pending.billingCycle, from: d.pending.from } : null,
      },
    };
  }

  @Get(':id/subscription/plans')
  @PlatformMoney('read')
  @RequirePermissions('billing', 'read')
  @ApiOperation({ summary: 'Plans this bank can choose from, with features and prices per billing frequency' })
  async plansForBank(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: UserEntity) {
    const bankId = TenantScope.resolveBankScope(user, id);
    if (!bankId) throw new CodedForbiddenException('BANKS.NO_INSTITUTIONAL_LINK', 'Access Denied: No institutional link found.');
    return this.subscriptionService.plansForBank(bankId);
  }

  @Get(':id/subscription/switch-preview')
  @PlatformMoney('read')
  @RequirePermissions('billing', 'read')
  @ApiOperation({ summary: 'What a plan change would mean: the part-period bill, the start date, features gained or lost' })
  async previewSwitch(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('planId', ParseUUIDPipe) planId: string,
    @Query('billingCycle') billingCycle: string | undefined,
    @Query('when') when: string | undefined,
    @CurrentUser() user: UserEntity,
  ) {
    const bankId = TenantScope.resolveBankScope(user, id);
    if (!bankId) throw new CodedForbiddenException('BANKS.NO_INSTITUTIONAL_LINK', 'Access Denied: No institutional link found.');
    if (billingCycle && !Object.values(BillingCycle).includes(billingCycle as BillingCycle)) {
      throw new CodedBadRequestException('BILLING.BAD_CYCLE', 'Unknown billing frequency.');
    }
    return this.subscriptionService.previewSwitch(bankId, planId, billingCycle as BillingCycle | undefined, when === 'NOW' ? 'NOW' : 'RENEWAL');
  }

  @Delete(':id/subscription/pending')
  @PlatformMoney('update')
  @RequirePermissions('banks', 'update')
  @ApiOperation({ summary: 'Cancel a plan change planned for the end of the period' })
  async cancelPendingSwitch(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: UserEntity) {
    if (!TenantScope.isPlatformUser(user)) this.assertOwnBankAdmin(user, id);
    return this.subscriptionService.cancelPendingSwitch(id, user.id);
  }

  /** The bank's own admin (bank-level user of that bank), for plan choices. */
  private assertOwnBankAdmin(user: UserEntity, bankId: string) {
    if (user.bankId !== bankId || user.branchId) {
      throw new CodedForbiddenException('BANKS.PLAN_CHANGE_BANK_ADMIN_ONLY',
        "Only the bank's own admin or the platform team can change the bank's plan.");
    }
  }

  /**
   * Records that a payment/deposit was actually received from a bank —
   * see SubscriptionPaymentEntity's class comment. Platform-only, same
   * reasoning as updateSubscription() just above: confirming money was
   * received is a back-office billing action, never something a tenant's
   * own Bank Admin can do for themselves.
   */
  @Post(':id/subscription/payments')
  @PlatformMoney('update')
  @RequirePermissions('banks', 'update')
  @ApiOperation({
    summary:
      'Record a payment/deposit received for a bank (platform staff only)',
  })
  async recordPayment(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RecordPaymentDto,
    @CurrentUser() user: UserEntity,
  ) {
    if (!TenantScope.isPlatformUser(user)) {
      throw new CodedForbiddenException(
        'BANKS.PLATFORM_ONLY_RECORD_PAYMENT',
        'Only platform staff can record a payment.',
      );
    }
    return await this.subscriptionService.recordPayment(id, dto, user.id);
  }

  /** Platform: payment terms and extra time to pay, without ending the
   * subscription (docs/plans.md, "Paying later"). */
  @Patch(':id/subscription/payment-terms')
  @PlatformMoney('update')
  @RequirePermissions('banks', 'update')
  @ApiOperation({ summary: 'Set payment terms or give a bank more time to pay (platform staff only)' })
  async setPaymentTerms(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PaymentTermsDto,
    @CurrentUser() user: UserEntity,
  ) {
    if (!TenantScope.isPlatformUser(user)) {
      throw new CodedForbiddenException('BILLING.PAY_BY_PLATFORM_ONLY', 'Only the platform team can change when a bank pays.');
    }
    return await this.subscriptionService.setPaymentTerms(id, dto, user.id);
  }

  @Get(':id/subscription/bills')
  @PlatformMoney('read')
  @RequirePermissions('billing', 'read')
  @ApiOperation({ summary: "A bank's bills: each billing period, what it cost, what's paid and what's outstanding" })
  async listBills(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
    @Query('limit', new DefaultValuePipe(12), ParseIntPipe) limit?: number,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset?: number,
  ) {
    const targetBankId = TenantScope.resolveBankScope(user, id);
    if (!targetBankId)
      throw new CodedForbiddenException('BANKS.NO_INSTITUTIONAL_LINK', 'Access Denied: No institutional link found.');
    const r = await this.billing.listBills(targetBankId, null, limit, offset);
    return {
      success: true,
      data: r.bills,
      summary: r.summary,
      meta: { total: r.total, limit, offset, hasMore: (offset ?? 0) + r.bills.length < r.total },
    };
  }

  @Get(':id/subscription/payments')
  @PlatformMoney('read')
  @RequirePermissions('billing', 'read')
  @ApiOperation({ summary: "View a bank's payment history" })
  async listPayments(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
    @Query('search') search?: string,
    @Query('limit', new DefaultValuePipe(10), ParseIntPipe) limit?: number,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset?: number,
  ) {
    const targetBankId = TenantScope.resolveBankScope(user, id);
    if (!targetBankId)
      throw new CodedForbiddenException(
        'BANKS.NO_INSTITUTIONAL_LINK',
        'Access Denied: No institutional link found.',
      );
    const { payments, total } = await this.subscriptionService.listPayments(
      targetBankId,
      { search, limit, offset },
    );
    return {
      success: true,
      data: payments,
      meta: { total, limit, offset, hasMore: (offset ?? 0) + payments.length < total },
    };
  }

  /**
   * TRANSPARENCY: resource × action usage breakdown for this bank, this
   * month — what the Subscription tab's "usage by feature" view renders.
   * A branch-scoped caller (Branch Manager/Staff) always gets THEIR OWN
   * branch's numbers regardless of what `branchId` they pass — this is a
   * read endpoint, not a mutation, but seeing a sibling branch's usage
   * figures is still internal-to-another-team data a branch user has no
   * business reading.
   */
  @Get(':id/subscription/usage-breakdown')
  @PlatformMoney('read')
  @RequirePermissions('billing', 'read')
  @ApiOperation({
    summary:
      "View this month's API usage broken down by feature (resource) and operation",
  })
  async getUsageBreakdown(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
    @Query('branchId', new ParseUUIDPipe({ optional: true })) branchId?: string,
  ) {
    const targetBankId = TenantScope.resolveBankScope(user, id);
    if (!targetBankId)
      throw new CodedForbiddenException(
        'BANKS.NO_INSTITUTIONAL_LINK',
        'Access Denied: No institutional link found.',
      );
    const effectiveBranchId = user.branchId ?? branchId;
    const data = await this.subscriptionService.getUsageBreakdown(
      targetBankId,
      effectiveBranchId,
    );
    return { success: true, data };
  }

  /**
   * BANK-LEVEL DRILL-DOWN: per-branch usage totals, so a Bank Admin can see
   * which branches are actually driving the bill. Restricted to bank-level
   * (no branchId) and platform callers — a single branch's own manager has
   * no legitimate reason to see every OTHER branch's usage figures too;
   * they get their own via usage-breakdown above.
   */
  @Get(':id/subscription/usage-by-branch')
  @PlatformMoney('read')
  @RequirePermissions('billing', 'read')
  @ApiOperation({
    summary:
      "View this month's API usage grouped by branch (bank/platform staff only)",
  })
  async getUsageByBranch(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
  ) {
    if (user.branchId) {
      throw new CodedForbiddenException(
        'BANKS.BRANCH_USER_CANNOT_VIEW_BANKWIDE_BREAKDOWN',
        "Branch-level users cannot view the bank-wide branch breakdown — see your own branch's usage via usage-breakdown instead.",
      );
    }
    const targetBankId = TenantScope.resolveBankScope(user, id);
    if (!targetBankId)
      throw new CodedForbiddenException(
        'BANKS.NO_INSTITUTIONAL_LINK',
        'Access Denied: No institutional link found.',
      );
    const data = await this.subscriptionService.getUsageByBranch(targetBankId);
    return { success: true, data };
  }

  /**
   * "How much have we accrued this cycle vs. what will it likely cost by
   * cycle-end" — the monetary counterpart to the usage-vs-cap progress
   * bars. Bank-wide only (billing is a bank-level construct, no branch has
   * its own plan/cap), but still readable by branch-scoped staff for
   * context — same reasoning as showing them the bank's current plan.
   */
  @Get(':id/subscription/billing-progress')
  @PlatformMoney('read')
  @RequirePermissions('billing', 'read')
  @ApiOperation({
    summary:
      "View how much of this cycle's bill has accrued so far vs. the projected total",
  })
  async getBillingProgress(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
  ) {
    const targetBankId = TenantScope.resolveBankScope(user, id);
    if (!targetBankId)
      throw new CodedForbiddenException(
        'BANKS.NO_INSTITUTIONAL_LINK',
        'Access Denied: No institutional link found.',
      );
    const data =
      await this.subscriptionService.getBillingProgress(targetBankId);
    return { success: true, data };
  }

  /** What is owed and by when: period, amount so far, due date, unpaid
   * bills, reminder and suspension dates. Same access as billing-progress. */
  @Get(':id/subscription/payment-status')
  @PlatformMoney('read')
  @RequirePermissions('billing', 'read')
  @ApiOperation({ summary: 'View the current bill, its due date and anything still unpaid' })
  async getPaymentStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
  ) {
    const targetBankId = TenantScope.resolveBankScope(user, id);
    if (!targetBankId)
      throw new CodedForbiddenException(
        'BANKS.NO_INSTITUTIONAL_LINK',
        'Access Denied: No institutional link found.',
      );
    return await this.subscriptionService.getPaymentStatus(targetBankId);
  }

  /**
   * Daily Read/Write/Workflow call-volume trend — powers the usage trend
   * chart. Same branch-forcing rule as usage-breakdown: a branch-scoped
   * caller always gets THEIR OWN branch's trend regardless of any
   * `branchId` they pass.
   */
  @Get(':id/subscription/usage-trend')
  @PlatformMoney('read')
  @RequirePermissions('billing', 'read')
  @ApiOperation({
    summary:
      'View daily API call volume (Reads/Writes/Workflow) over a recent window',
  })
  async getUsageTrend(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
    @Query('days') days?: string,
    @Query('branchId', new ParseUUIDPipe({ optional: true })) branchId?: string,
  ) {
    const targetBankId = TenantScope.resolveBankScope(user, id);
    if (!targetBankId)
      throw new CodedForbiddenException(
        'BANKS.NO_INSTITUTIONAL_LINK',
        'Access Denied: No institutional link found.',
      );
    const effectiveBranchId = user.branchId ?? branchId;
    const parsedDays = Math.min(90, Math.max(1, Number(days) || 30));
    const data = await this.subscriptionService.getUsageTrend(
      targetBankId,
      parsedDays,
      effectiveBranchId,
    );
    return { success: true, data };
  }

  // ── TENANT USER MANAGEMENT ────────────────────────────────────────────
  // These delegate straight to UsersService — they exist as `/banks/:bankId/
  // users/...` routes (rather than living solely under `/users`) so a
  // platform admin managing a specific tenant can stay in one nested URL
  // space. Every one of them calls TenantScope.assertBankAccess() first so
  // a non-platform caller can never reach into another bank's users by
  // guessing a bankId in the URL.

  @Post(':bankId/users/onboard')
  @RequirePermissions('users', 'create')
  async onboardTenantAdmin(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Body() dto: CreateUserDto,
    @CurrentUser() requester: UserEntity,
  ) {
    dto.bankId = bankId;
    return await this.usersService.createUser(dto, requester);
  }

  @Patch(':bankId/users/:userId/status')
  @RequirePermissions('users', 'update')
  async toggleUserStatus(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body('isActive', ParseBoolPipe) isActive: boolean,
    @CurrentUser() requester: UserEntity,
  ) {
    TenantScope.assertBankAccess(requester, bankId);
    return await this.usersService.toggleStatus(userId, isActive, requester);
  }

  @Patch(':bankId/users/:userId/reset-password')
  @RequirePermissions('users', 'changepassword')
  async resetTenantUserPassword(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @CurrentUser() requester: UserEntity,
  ) {
    TenantScope.assertBankAccess(requester, bankId);
    return await this.usersService.resetPasswordForUser(
      userId,
      requester,
      'bank-context',
      'bank-context',
    );
  }

  @Patch(':bankId/users/:userId/update')
  @RequirePermissions('users', 'update')
  async updateUserProfile(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() dto: UpdateProfileDto,
    @CurrentUser() requester: UserEntity,
  ) {
    TenantScope.assertBankAccess(requester, bankId);
    return await this.usersService.update(userId, dto, requester);
  }

  @Get(':bankId/users/:userId/change-log')
  @RequirePermissions('users', 'read')
  async getTenantUserChangeLog(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @CurrentUser() requester: UserEntity,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset: number,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
  ) {
    TenantScope.assertBankAccess(requester, bankId);
    const { data, total } = await this.usersService.getChangeLog(userId, { limit, offset, dateFrom, dateTo });
    return { success: true, data, total };
  }

  @Delete(':bankId/users/:userId/delete')
  @RequirePermissions('users', 'delete')
  async removeTenantAdmin(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @CurrentUser() requester: UserEntity,
  ) {
    TenantScope.assertBankAccess(requester, bankId);
    return await this.usersService.remove(userId, requester);
  }

  @Get(':bankId/users')
  @RequirePermissions('users', 'read')
  @ApiOperation({ summary: 'Fetch users for a specific bank' })
  async getBankUsers(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @CurrentUser() user: UserEntity,
    @Query('limit', new DefaultValuePipe(10), ParseIntPipe) limit: number,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset: number,
    @Query('search') search?: string,
    @Query('isManager') isManager?: string,
    @Query('hierarchyLevel') hierarchyLevel?: string,
    @Query('isActive', new ParseBoolPipe({ optional: true }))
    isActive?: boolean,
  ) {
    const targetBankId = TenantScope.resolveBankScope(user, bankId);
    if (!targetBankId)
      throw new CodedForbiddenException('BANKS.NO_INSTITUTIONAL_LINK', 'No institutional link found.');
    return await this.usersService.findBankUsers(targetBankId, {
      limit,
      offset,
      search,
      isManager: isManager === 'true' ? true : undefined,
      hierarchyLevel,
      isActive,
    });
  }

  @Get('/:bankId/users/:userId')
  @RequirePermissions('users', 'read')
  @ApiOperation({ summary: 'Fetch specific user profile' })
  async fetchAdminDetails(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @CurrentUser() currentUser: UserEntity,
  ) {
    return await this.usersService.findBankUser(bankId, userId, currentUser);
  }
}
