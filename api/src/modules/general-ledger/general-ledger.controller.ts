import {
  Controller, Get, Post, Patch, Delete, Body, Param, Query,
  UseGuards, ParseUUIDPipe, HttpCode, HttpStatus,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../access-control/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { UserEntity } from '../users/entities/user.entity';
import { GeneralLedgerService } from './general-ledger.service';
import { PeriodCloseService } from './period-close.service';
import { VoucherApprovalService } from './voucher-approval.service';
import { GlHeadRequestService } from './gl-head-request.service';
import {
  CreateGlHeadRequestDto, ApproveGlHeadRequestDto, RejectGlHeadRequestDto,
} from './dto/gl-head-request.dto';
import { LedgerSchedulesService } from './ledger-schedules.service';
import { PeriodType } from './entities/ledger-period-close.entity';
import { LedgerReportsService } from './ledger-reports.service';
import { JournalService } from './journal.service';
import { CashBankService } from './cash-bank.service';
import { CashBankTransferDto } from './dto/cash-bank.dto';
import { VoucherType, JournalSource } from './entities/journal-entry.entity';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import { CodedForbiddenException } from '../../common/utils/coded-exception.util';
import { LedgerPostingService } from './ledger-posting.service';
import { DataSource } from 'typeorm';
import { runInTransaction } from 'typeorm-transactional';
import { CreateGlAccountDto, UpdateGlAccountDto, PostVoucherDto, PostOpeningBalancesDto, RejectVoucherDto, ImportChartDto, ClosePeriodDto } from './dto/general-ledger.dto';

import { BusinessClock } from '../../common/business-date/business-clock';
/**
 * The society's books.
 *
 * Every route is gated on the `general-ledger` resource, and the actions are
 * split by consequence rather than by CRUD shape:
 *
 *  - `read` — see the chart and the statements. The widest, given to anyone
 *    who needs to answer "where does this money sit".
 *  - `manageChart` — change what the statements will say in future.
 *  - `postVoucher` — add entries by hand.
 *  - `reverseEntry` — correct a posted entry (never edit or delete one).
 *  - `reconcile` — run the control-vs-members check.
 *
 * Deliberately NOT reusing `accounting`: a teller who posts counter
 * transactions all day has no business restructuring the chart of accounts,
 * and a bookkeeper who does has no business opening customer accounts.
 */
@ApiTags('General Ledger')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('banks/:bankId/ledger')
export class GeneralLedgerController {
  constructor(
    private readonly svc: GeneralLedgerService,
    private readonly reports: LedgerReportsService,
    private readonly journal: JournalService,
    private readonly periods: PeriodCloseService,
    private readonly vouchers: VoucherApprovalService,
    private readonly schedules: LedgerSchedulesService,
    private readonly headRequests: GlHeadRequestService,
    private readonly cashBank: CashBankService,
    private readonly posting: LedgerPostingService,
    private readonly dataSource: DataSource,
  ) {}

  // ── Chart of accounts ────────────────────────────────────────────────

  @Post('setup')
  @RequirePermissions('general-ledger', 'manageChart')
  @ApiOperation({
    summary: "Provision this bank's opening chart of accounts (idempotent — re-running tops up newly added heads without touching renamed ones)",
  })
  setup(@Param('bankId', ParseUUIDPipe) bankId: string, @CurrentUser() user: UserEntity) {
    return this.svc.setupChart(bankId, user);
  }

  @Get('status')
  @RequirePermissions('general-ledger', 'read')
  @ApiOperation({ summary: 'Whether this bank keeps books yet, and how big its chart is' })
  async status(@Param('bankId', ParseUUIDPipe) bankId: string, @CurrentUser() user: UserEntity) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");
    const groups = await this.svc.listGroups(bankId, user);
    const accounts = await this.svc.listAccounts(bankId, user);
    // Carried on the status probe rather than its own endpoint: the promise
    // is that an unresolvable posting is RAISED, and a warning nobody fetches
    // is not raised. This way every visit to the ledger sees it.
    const suspense = accounts.data.length ? await this.svc.suspenseStatus(bankId) : null;
    // Whose books these are, named. A branch user has no other way to learn
    // it — their profile carries only an id — and their software names the
    // branch on every screen, so the ledger should too. Served from here
    // rather than /branches because a teller may not hold that permission.
    const scopedBranchId = this.branchScope(user);
    const branch = scopedBranchId
      ? await this.svc.branchName(bankId, scopedBranchId)
      : null;
    // Whether THESE books are already open. Carried here so the screen can
    // say so up front, rather than letting someone fill in the opening form
    // and discover on submit that it was done months ago.
    const opening = accounts.data.length
      ? await this.svc.openingStatus(bankId, scopedBranchId)
      : null;
    return {
      success: true,
      data: {
        enabled: accounts.data.length > 0,
        groupCount: groups.data.length,
        accountCount: accounts.data.length,
        suspense,
        branchId: scopedBranchId,
        branchName: branch,
        opening,
      },
    };
  }

  @Post('chart/import')
  @RequirePermissions('general-ledger', 'manageChart')
  @ApiOperation({
    summary: "Load a bank's own chart of accounts from a list — reports what it would do unless dryRun is false",
  })
  importChart(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Body() dto: ImportChartDto,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.importChart(bankId, user, dto.rows, {
      dryRun: dto.dryRun,
      renameExisting: dto.renameExisting,
    });
  }

  @Get('groups')
  @RequirePermissions('general-ledger', 'read')
  @ApiOperation({ summary: 'Balance-sheet and P&L groups, in print order' })
  groups(@Param('bankId', ParseUUIDPipe) bankId: string, @CurrentUser() user: UserEntity) {
    return this.svc.listGroups(bankId, user);
  }

  @Get('accounts')
  @RequirePermissions('general-ledger', 'read')
  @ApiOperation({ summary: 'Ledger heads, optionally filtered by group, kind or name/code' })
  accounts(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @CurrentUser() user: UserEntity,
    @Query('groupId') groupId?: string,
    @Query('kind') kind?: string,
    @Query('search') search?: string,
  ) {
    return this.svc.listAccounts(bankId, user, { groupId, kind, search });
  }

  /**
   * What number a new head should get, and where the bank's own band starts.
   * Read-level, not manageChart: the chart screen shows the boundary to
   * everyone who can look at the chart, so the rule is visible before
   * somebody runs into it as an error.
   */
  /**
   * What this society's control heads can usefully point at. Read-level: the
   * chart screen shows it to anyone who can look at the chart, so the
   * consequence of a choice is visible before it is made.
   */
  @Get('control-account-types')
  @RequirePermissions('general-ledger', 'read')
  @ApiOperation({ summary: "Account types this bank runs, with product/account counts, for wiring a control head" })
  controlAccountTypes(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.controlAccountTypes(bankId, user);
  }

  @Get('accounts/next-code')
  @RequirePermissions('general-ledger', 'read')
  @ApiOperation({ summary: "The next head number this bank may use, and where the platform band stops" })
  nextHeadCode(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.nextHeadCode(bankId, user);
  }

  /**
   * Take the platform catalogue's wording for the heads this bank adopted,
   * in every language it has no name of its own for yet.
   */
  @Post('sync-translations')
  @RequirePermissions('general-ledger', 'manageChart')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Fill in missing chart translations from the platform catalogue" })
  syncTranslations(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.syncCatalogueTranslations(bankId, user);
  }

  @Post('accounts')
  @RequirePermissions('general-ledger', 'manageChart')
  @ApiOperation({ summary: 'Add a ledger head' })
  createAccount(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Body() dto: CreateGlAccountDto,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.createAccount(bankId, dto, user);
  }

  @Patch('accounts/:id')
  @RequirePermissions('general-ledger', 'manageChart')
  @ApiOperation({ summary: 'Rename, regroup or deactivate a ledger head' })
  updateAccount(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateGlAccountDto,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.updateAccount(bankId, id, dto, user);
  }

  @Delete('accounts/:id')
  @RequirePermissions('general-ledger', 'manageChart')
  @ApiOperation({ summary: 'Remove a ledger head — refused once anything has been posted to it' })
  deleteAccount(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.deleteAccount(bankId, id, user);
  }

  // ── Opening balances ─────────────────────────────────────────────────

  @Get('opening-balances/preview')
  @RequirePermissions('general-ledger', 'openBooks')
  @ApiOperation({
    summary: 'What the opening entry would post, without writing it — including the unexplained difference',
  })
  previewOpening(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @CurrentUser() user: UserEntity,
    @Query('asOn') asOn?: string,
    @Query('branchId') branchId?: string,
  ) {
    return this.svc.previewOpeningBalances(bankId, user, asOn, this.branchScope(user, branchId) ?? undefined);
  }

  @Post('opening-balances')
  @RequirePermissions('general-ledger', 'openBooks')
  @ApiOperation({
    summary: 'Open the books: one balanced entry bringing the ledger up to the position the member records already describe',
  })
  postOpening(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    // A typed DTO, not an inline shape: the global ValidationPipe runs on
    // declared classes, so an inline body type is unvalidated - anything at
    // all could arrive in manualLines and reach the ledger.
    @Body() body: PostOpeningBalancesDto,
    @CurrentUser() user: UserEntity,
  ) {
    // A branch user opens their own books and only their own — the body's
    // branchId cannot widen or redirect that.
    return this.svc.postOpeningBalances(bankId, user, {
      ...(body ?? {}),
      branchId: this.branchScope(user, body?.branchId) ?? undefined,
    });
  }

  // ── Manual vouchers ──────────────────────────────────────────────────

  @Post('vouchers')
  @RequirePermissions('general-ledger', 'postVoucher')
  @ApiOperation({
    summary: 'Raise a manual voucher — posted straight away, or queued for approval, depending on the bank\'s policy and the raiser\'s own rights',
  })
  postVoucher(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Body() dto: PostVoucherDto,
    @CurrentUser() user: UserEntity,
  ) {
    // Manual vouchers carried no branch at all until now, which left them
    // out of every branch's books.
    return this.vouchers.submit(
      bankId, user,
      { ...(dto as any), branchId: this.branchScope(user, (dto as any).branchId) ?? (dto as any).branchId ?? null },
      this.canApprove(user),
    );
  }

  /**
   * Whether this user could pass their own voucher if policy allowed it.
   *
   * Read straight off the role rather than through the guard, because the
   * guard answers "may this request proceed" and the question here is a
   * different one: does the person raising the voucher also hold the passing
   * right. A role with only postVoucher has everything it raises queued.
   */
  /**
   * Whose books this request is about.
   *
   * Their own software runs one installation per branch: the title bar names
   * the branch you logged into and every screen below it is that branch's.
   * The equivalent here is that a branch user's ledger IS their branch's
   * ledger — not a filtered view they could widen by omitting a query param.
   * TenantScope forces that; a bank-level user may ask for one branch, or for
   * none and get the society consolidated.
   */
  private branchScope(user: UserEntity, requested?: string): string | null {
    return TenantScope.resolveBranchScope(user, requested || null);
  }

  private canApprove(user: UserEntity): boolean {
    const perms: any = (user as any)?.role?.permissions?.['general-ledger'];
    return !!perms?.approveVoucher;
  }

  // ── The approval queue ───────────────────────────────────────────────

  @Get('voucher-policy')
  @RequirePermissions('general-ledger', 'postVoucher')
  @ApiOperation({ summary: "Whether this user's vouchers will post or queue, and why" })
  voucherPolicy(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @CurrentUser() user: UserEntity,
  ) {
    return this.vouchers.policy(
      bankId, user, this.canApprove(user), this.branchScope(user) ?? undefined,
    );
  }

  @Get('voucher-requests')
  @RequirePermissions('general-ledger', 'read')
  @ApiOperation({ summary: 'Manual vouchers waiting for a second pair of eyes' })
  listVoucherRequests(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @CurrentUser() user: UserEntity,
    @Query('status') status?: string,
    @Query('branchId') branchId?: string,
  ) {
    return this.vouchers.list(
      bankId, user, status, this.branchScope(user, branchId) ?? undefined,
    );
  }

  @Get('my-voucher-tasks')
  @RequirePermissions('general-ledger', 'read')
  @ApiOperation({ summary: 'Vouchers waiting on me, and the ones I decided' })
  myVoucherTasks(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @CurrentUser() user: UserEntity,
    @Query('status') status?: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
    @Query('search') search?: string,
  ) {
    return this.vouchers.myTasks(
      bankId, user, status ?? 'PENDING',
      Number(limit ?? 10), Number(offset ?? 0), search ?? '',
      this.branchScope(user) ?? undefined,
    );
  }

  @Get('direct-entries')
  @RequirePermissions('general-ledger', 'read')
  @ApiOperation({
    summary: 'Hand-entered vouchers that posted without approval — who entered what, and whether it has been reversed',
  })
  directEntries(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @CurrentUser() user: UserEntity,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    return this.vouchers.directEntries(
      bankId, user, Number(limit ?? 25), Number(offset ?? 0),
      this.branchScope(user) ?? undefined,
    );
  }

  @Post('voucher-requests/:id/approve')
  @RequirePermissions('general-ledger', 'approveVoucher')
  @ApiOperation({ summary: "Pass somebody else's voucher into the books" })
  approveVoucher(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
  ) {
    return this.vouchers.approve(bankId, id, user, this.branchScope(user) ?? undefined);
  }

  @Post('voucher-requests/:id/reject')
  @RequirePermissions('general-ledger', 'approveVoucher')
  @ApiOperation({ summary: 'Send a voucher back, with a reason the raiser can act on' })
  rejectVoucher(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: RejectVoucherDto,
    @CurrentUser() user: UserEntity,
  ) {
    return this.vouchers.reject(
      bankId, id, body?.reason ?? '', user, this.branchScope(user) ?? undefined,
    );
  }

  @Post('voucher-requests/:id/cancel')
  @RequirePermissions('general-ledger', 'postVoucher')
  @ApiOperation({ summary: 'Withdraw a voucher you raised, before anyone acts on it' })
  cancelVoucher(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
  ) {
    return this.vouchers.cancel(bankId, id, user);
  }

  // ── Head requests ────────────────────────────────────────────────────
  //
  // A branch cannot create a head — the chart is the society's and one
  // branch's new head shows up in every branch. This is the other half of
  // that rule: the branch describes what it needs, the bank decides, and the
  // bank assigns the number.

  @Post('head-requests')
  @RequirePermissions('general-ledger', 'requestHead')
  @ApiOperation({ summary: 'Ask the bank for a ledger head this branch needs' })
  submitHeadRequest(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Body() dto: CreateGlHeadRequestDto,
    @CurrentUser() user: UserEntity,
  ) {
    return this.headRequests.submit(bankId, user, dto);
  }

  @Get('head-requests')
  @RequirePermissions('general-ledger', 'read')
  @ApiOperation({ summary: "Head requests — a branch sees its own, the bank sees the society's" })
  listHeadRequests(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @CurrentUser() user: UserEntity,
    @Query('status') status?: string,
    @Query('branchId') branchId?: string,
  ) {
    return this.headRequests.list(
      bankId, user, status, this.branchScope(user, branchId) ?? undefined,
    );
  }

  @Get('my-head-request-tasks')
  @RequirePermissions('general-ledger', 'read')
  @ApiOperation({ summary: 'Head requests waiting on me to decide' })
  myHeadRequestTasks(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @CurrentUser() user: UserEntity,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    return this.headRequests.myTasks(bankId, user, {
      limit: limit ? Number(limit) : undefined,
      offset: offset ? Number(offset) : undefined,
    });
  }

  // Gated on manageChart, not on a new action: approving a request literally
  // creates a head, so the permission that gates creating one must gate this.
  @Post('head-requests/:id/approve')
  @RequirePermissions('general-ledger', 'manageChart')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Approve a head request and create the head' })
  approveHeadRequest(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ApproveGlHeadRequestDto,
    @CurrentUser() user: UserEntity,
  ) {
    return this.headRequests.approve(bankId, id, user, dto?.code);
  }

  @Post('head-requests/:id/reject')
  @RequirePermissions('general-ledger', 'manageChart')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Send a head request back, with a reason' })
  rejectHeadRequest(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectGlHeadRequestDto,
    @CurrentUser() user: UserEntity,
  ) {
    return this.headRequests.reject(bankId, id, dto.reason, user);
  }

  @Post('head-requests/:id/cancel')
  @RequirePermissions('general-ledger', 'requestHead')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Withdraw a head request you raised, before anyone acts on it' })
  cancelHeadRequest(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
  ) {
    return this.headRequests.cancel(bankId, id, user);
  }

  @Post('entries/:id/reverse')
  @RequirePermissions('general-ledger', 'reverseEntry')
  @ApiOperation({ summary: 'Write the reversal of a posted entry — the original is never edited or deleted' })
  async reverse(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: { reason: string },
    @CurrentUser() user: UserEntity,
  ) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");
    const entry = await this.journal.reverse(id, body?.reason ?? 'Correction', user.id);
    return { success: true, data: entry };
  }

  // ── Closing the books ────────────────────────────────────────────────

  @Get('periods')
  @RequirePermissions('general-ledger', 'read')
  @ApiOperation({ summary: 'Closed periods and the date the books are currently locked to' })
  listPeriods(@Param('bankId', ParseUUIDPipe) bankId: string, @CurrentUser() user: UserEntity) {
    return this.periods.list(bankId, user);
  }

  @Get('periods/year-end-preview')
  @RequirePermissions('general-ledger', 'closePeriod')
  @ApiOperation({ summary: "The year's surplus and the reserve heads it can be appropriated into" })
  yearEndPreview(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @CurrentUser() user: UserEntity,
    @Query('asOn') asOn?: string,
  ) {
    return this.periods.previewYearEnd(bankId, user, asOn);
  }

  @Post('periods/close')
  @RequirePermissions('general-ledger', 'closePeriod')
  @ApiOperation({
    summary: 'Close a day, month or financial year — a year close also appropriates the surplus into reserves',
  })
  closePeriod(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Body() body: ClosePeriodDto,
    @CurrentUser() user: UserEntity,
  ) {
    return this.periods.closePeriod(bankId, user, { ...body, periodType: body.periodType as PeriodType });
  }

  @Post('periods/:id/reopen')
  @RequirePermissions('general-ledger', 'closePeriod')
  @ApiOperation({ summary: 'Reopen a closed period — the close is kept and marked, never deleted' })
  reopenPeriod(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: { reason: string },
    @CurrentUser() user: UserEntity,
  ) {
    return this.periods.reopen(bankId, id, body?.reason ?? '', user);
  }

  @Get('balance-check')
  @RequirePermissions('general-ledger', 'read')
  @ApiOperation({ summary: 'Where a balance-sheet difference is coming from' })
  async balanceCheck(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Query('asOn') asOn: string,
    @Query('branchId') branchId: string | undefined,
    @CurrentUser() user: UserEntity,
  ) {
    return this.reports.balanceCheck(bankId, user, {
      asOn: asOn || BusinessClock.today(),
      branchId: branchId || null,
    });
  }

  // ── Cash and bank: the contra voucher ────────────────────────────────
  //
  // Its own permission, not postVoucher. A teller banking the day's surplus
  // is doing a routine operational job on two of the society's own asset
  // heads; raising a free-form voucher against any head in the chart is a
  // bookkeeper's job. Granting the second to get the first would be a real
  // widening of what a counter clerk can touch.

  @Get('cash-bank')
  @RequirePermissions('general-ledger', 'read')
  @ApiOperation({
    summary: 'The cash book and the bank book side by side, with recent movements between them',
  })
  cashBankOverview(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @CurrentUser() user: UserEntity,
    @Query('branchId') branchId?: string,
  ) {
    return this.cashBank.overview(bankId, user, branchId);
  }

  @Post('cash-bank/transfer')
  @RequirePermissions('general-ledger', 'bankTransfer')
  @ApiOperation({
    summary: 'Bank the cash, or draw it — posts a CONTRA voucher between Cash in Hand and a bank head',
    description:
      'Nothing is earned and no member is involved, so it posts as CONTRA and the day book counts '
      + 'it separately from money taken over the counter. Neither head may be driven negative.',
  })
  cashBankTransfer(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Body() dto: CashBankTransferDto,
    @CurrentUser() user: UserEntity,
  ) {
    return this.cashBank.transfer(bankId, user, dto);
  }

  // ── The balance rollup ───────────────────────────────────────────────

  @Get('rollup-health')
  @RequirePermissions('general-ledger', 'read')
  @ApiOperation({ summary: 'Whether the daily balance rollup still agrees with the journal' })
  async rollupHealth(@Param('bankId', ParseUUIDPipe) bankId: string, @CurrentUser() user: UserEntity) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");
    return { success: true, data: await this.journal.verifyRollup(bankId) };
  }

  @Post('rebuild-rollup')
  @RequirePermissions('general-ledger', 'manageChart')
  @ApiOperation({
    summary: 'Re-derive the daily balance rollup from the journal — always safe, the journal is the source of truth',
  })
  async rebuildRollup(@Param('bankId', ParseUUIDPipe) bankId: string, @CurrentUser() user: UserEntity) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");
    return { success: true, data: await this.journal.rebuildRollup(bankId) };
  }

  // ── Schedules: the evidence behind each balance-sheet line ───────────

  @Get('schedule-summary')
  @RequirePermissions('general-ledger', 'read')
  @ApiOperation({ summary: 'Every control head with its member count, member total and the ledger figure it must prove' })
  scheduleSummary(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @CurrentUser() user: UserEntity,
    @Query('branchId') branchId?: string,
  ) {
    return this.schedules.summary(bankId, user, this.branchScope(user, branchId) ?? undefined);
  }

  @Get('schedule/:glAccountId')
  @RequirePermissions('general-ledger', 'read')
  @ApiOperation({
    summary: "The member accounts that make up one head's balance — their Schedule, in the reader's own language",
  })
  schedule(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('glAccountId', ParseUUIDPipe) glAccountId: string,
    @CurrentUser() user: UserEntity,
    @Query('branchId') branchId?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('includeZero') includeZero?: string,
    @Query('search') search?: string,
  ) {
    return this.schedules.schedule(bankId, user, {
      glAccountId,
      branchId: this.branchScope(user, branchId) ?? undefined,
      page: page ? Number(page) : 1,
      limit: limit ? Number(limit) : 50,
      includeZero: includeZero === 'true',
      search: search || undefined,
    });
  }

  @Get('subsidiary-day-book/:glAccountId')
  @RequirePermissions('general-ledger', 'read')
  @ApiOperation({ summary: "One day's member movement under a single head — the branch's own cash check" })
  subsidiaryDayBook(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('glAccountId', ParseUUIDPipe) glAccountId: string,
    @CurrentUser() user: UserEntity,
    @Query('date') date?: string,
    @Query('branchId') branchId?: string,
  ) {
    return this.schedules.subsidiaryDayBook(bankId, user, {
      glAccountId,
      date: date ?? BusinessClock.today(),
      branchId: this.branchScope(user, branchId) ?? undefined,
    });
  }

  // ── Reconciliation ───────────────────────────────────────────────────

  @Get('reconciliation')
  @RequirePermissions('general-ledger', 'reconcile')
  @ApiOperation({
    summary: "Each control head's ledger balance against the sum of the member accounts beneath it, and where the two disagree",
  })
  reconcile(@Param('bankId', ParseUUIDPipe) bankId: string, @CurrentUser() user: UserEntity) {
    return this.svc.reconcile(bankId, user);
  }

  // ── Statements ───────────────────────────────────────────────────────

  @Get('day-book')
  @RequirePermissions('general-ledger', 'read')
  @ApiOperation({ summary: "One day's vouchers, grouped by ledger head with subtotals" })
  dayBook(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @CurrentUser() user: UserEntity,
    @Query('date') date: string,
    @Query('branchId') branchId?: string,
  ) {
    return this.reports.dayBook(bankId, user, {
      date: date ?? BusinessClock.today(),
      branchId: this.branchScope(user, branchId) ?? undefined,
    });
  }

  @Get('trial-balance')
  @RequirePermissions('general-ledger', 'read')
  @ApiOperation({ summary: 'Every head with its debit and credit totals' })
  trialBalance(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @CurrentUser() user: UserEntity,
    @Query('asOn') asOn: string,
    @Query('from') from?: string,
    @Query('branchId') branchId?: string,
  ) {
    return this.reports.trialBalance(bankId, user, {
      asOn: asOn ?? BusinessClock.today(),
      from,
      branchId: this.branchScope(user, branchId),
    });
  }

  @Get('profit-and-loss')
  @RequirePermissions('general-ledger', 'read')
  @ApiOperation({ summary: 'Income against expenditure for the period, with Net Profit' })
  profitAndLoss(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @CurrentUser() user: UserEntity,
    @Query('to') to: string,
    @Query('from') from?: string,
    @Query('compare') compare?: string,
    @Query('compareTo') compareTo?: string,
    @Query('branchId') branchId?: string,
  ) {
    return this.reports.profitAndLoss(bankId, user, {
      to: to ?? BusinessClock.today(),
      from,
      compare: compare === 'true',
      compareTo: compareTo || null,
      branchId: this.branchScope(user, branchId),
    });
  }

  @Get('balance-sheet')
  @RequirePermissions('general-ledger', 'read')
  @ApiOperation({ summary: 'Liabilities against assets as at a date, with the period Net Profit carried in' })
  balanceSheet(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @CurrentUser() user: UserEntity,
    @Query('asOn') asOn: string,
    @Query('compare') compare?: string,
    @Query('compareTo') compareTo?: string,
    @Query('branchId') branchId?: string,
  ) {
    return this.reports.balanceSheet(bankId, user, {
      asOn: asOn ?? BusinessClock.today(),
      compare: compare === 'true',
      compareTo: compareTo || null,
      branchId: this.branchScope(user, branchId),
    });
  }

  /**
   * Repair loan interest that was counted twice (see
   * LedgerPostingService.correctLoanInterestDoubleCount()). `dryRun=true`
   * (the default) only reports what would be posted. Bank-level book-keepers
   * only: it moves income, so it needs the same authority as closing a period.
   */
  @Post('repair/loan-interest')
  @RequirePermissions('general-ledger', 'closePeriod')
  @ApiOperation({ summary: 'Take double-counted loan interest back out of income (dry run by default)' })
  repairLoanInterest(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @CurrentUser() user: UserEntity,
    @Query('dryRun') dryRun?: string,
  ) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");
    if (user.branchId) {
      throw new CodedForbiddenException('LEDGER.REPAIR_BANK_LEVEL_ONLY', 'Only bank-level staff can repair the books.');
    }
    return runInTransaction(() => this.posting.correctLoanInterestDoubleCount(bankId, this.dataSource.manager, {
      dryRun: dryRun !== 'false',
      userId: user.id,
    }));
  }

  @Get('accounts/:id/ledger')
  @RequirePermissions('general-ledger', 'read')
  @ApiOperation({ summary: "One head's entries with a running balance — the drill-down from any statement line" })
  ledgerDetails(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
    @Query('to') to: string,
    @Query('from') from?: string,
    @Query('branchId') branchId?: string,
  ) {
    return this.reports.ledgerDetails(bankId, user, {
      glAccountId: id,
      to: to ?? BusinessClock.today(),
      from,
      // A branch user is always held to their own branch (the request
      // cannot widen it); a bank user may pick one.
      branchId: this.branchScope(user, branchId),
    });
  }
}
