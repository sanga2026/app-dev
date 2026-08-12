import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Query,
  Body,
  Res,
  UseGuards,
  ParseUUIDPipe,
  DefaultValuePipe,
  ParseIntPipe,
  HttpCode,
  HttpStatus,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import type { Response } from 'express';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../access-control/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { UserEntity } from '../users/entities/user.entity';
import { AccountsService } from './accounts.service';
import { InterestCreditingService } from './interest-crediting.service';
import { DepositRenewalService } from './deposit-renewal.service';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import {
  transactionsToCsv,
  renderAccountReportPdf,
  ReportType,
  PASSBOOK_ELIGIBLE_ACCOUNT_TYPES,
} from './report.util';
import {
  CreateAccountDto,
  UpdateAccountDto,
  UpdateAccountStatusDto,
  CreateTransactionDto,
  RenewDepositDto,
} from './dto/account.dto';
import {
  SetInterestScheduleDto,
  SetRenewalScheduleDto,
} from './dto/schedule.dto';

// A report/export is expected to cover its whole requested range rather than
// a UI page — this caps runaway queries (e.g. a global export with no date
// filter on a huge dataset) without imposing real pagination on the file.
const EXPORT_MAX_ROWS = 10000;

/**
 * Branch-wide account list — every account at this branch across all
 * customers. Separate controller (rather than a method on AccountsController
 * below) because it doesn't have a :customerId segment in its path.
 */
@ApiTags('Branch Accounts')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('banks/:bankId/branches/:branchId/accounts')
export class BranchAccountsController {
  constructor(private readonly svc: AccountsService) {}

  @Get()
  @RequirePermissions('accounting', 'read')
  @ApiOperation({
    summary: 'List all accounts at this branch across all customers',
  })
  findAllForBranch(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @CurrentUser() user: UserEntity,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset: number,
    @Query('search') search?: string,
    @Query('accountType') accountType?: string,
    @Query('status') status?: string,
  ) {
    return this.svc.findAllForBranch(bankId, branchId, user, {
      limit,
      offset,
      search,
      accountType,
      status,
    });
  }

  @Get(':accountId')
  @RequirePermissions('accounting', 'read')
  @ApiOperation({
    summary: 'Get a single account, by branch (no customerId needed)',
  })
  findOneForBranch(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.findOneForBranchWithPreview(
      bankId,
      branchId,
      accountId,
      user,
    );
  }

  @Get(':accountId/transactions')
  @RequirePermissions('accounting', 'read')
  @ApiOperation({
    summary: "One account's transaction history, most recent first",
  })
  getAccountTransactions(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: UserEntity,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset: number,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
    @Query('search') search?: string,
  ) {
    return this.svc.getAccountTransactions(bankId, branchId, accountId, user, {
      limit,
      offset,
      dateFrom,
      dateTo,
      search,
    });
  }

  @Get(':accountId/transactions/export')
  @RequirePermissions('accounting', 'read')
  @ApiOperation({
    summary: "Download one account's transaction history as CSV",
  })
  async exportAccountTransactions(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: UserEntity,
    @Res() res: Response,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
    @Query('search') search?: string,
  ) {
    const account = await this.svc.findOneForBranch(
      bankId,
      branchId,
      accountId,
      user,
    );
    const { data } = await this.svc.getAccountTransactions(
      bankId,
      branchId,
      accountId,
      user,
      { limit: EXPORT_MAX_ROWS, offset: 0, dateFrom, dateTo, search },
    );
    const csv = transactionsToCsv(data);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="transactions-${account.accountNumber}.csv"`,
    );
    res.send(csv);
  }

  @Get(':accountId/statement')
  @RequirePermissions('accounting', 'read')
  @ApiOperation({
    summary: 'Download a Statement or Passbook PDF for this account',
  })
  async getAccountStatementPdf(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: UserEntity,
    @Res() res: Response,
    @Query('type') type?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
  ) {
    const reportType: ReportType =
      type === 'PASSBOOK' ? 'PASSBOOK' : 'STATEMENT';
    // A passbook is a continuous ledger from account opening, never a
    // period-bound document — ignore any date-range query params for it
    // rather than erroring, since a stale frontend state (e.g. leftover
    // dateFrom from a prior Statement download) shouldn't block the request.
    const effectiveDateFrom = reportType === 'PASSBOOK' ? undefined : dateFrom;
    const effectiveDateTo = reportType === 'PASSBOOK' ? undefined : dateTo;

    const { account, transactions } = await this.svc.getAccountStatementData(
      bankId,
      branchId,
      accountId,
      user,
      { dateFrom: effectiveDateFrom, dateTo: effectiveDateTo },
    );

    // Real banks only ever issue a passbook for a running deposit/current-type
    // account (never a Fixed Deposit or a loan, which get a Statement
    // instead) — enforced here rather than trusting the frontend menu's own
    // eligibility check, same defense-in-depth as every other guard in this
    // controller.
    if (
      reportType === 'PASSBOOK' &&
      !PASSBOOK_ELIGIBLE_ACCOUNT_TYPES.includes(account.accountType)
    ) {
      throw new BadRequestException(
        'A passbook is only available for savings, current, RD, CC/OD accounts. Use a Statement for this account type.',
      );
    }

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${reportType.toLowerCase()}-${account.accountNumber}.pdf"`,
    );
    renderAccountReportPdf(res, {
      reportType,
      bank: account.bank,
      branch: account.branch,
      customer: account.customer,
      account,
      transactions,
      dateFrom: effectiveDateFrom,
      dateTo: effectiveDateTo,
    });
  }
}

@ApiTags('Customer Accounts')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('banks/:bankId/branches/:branchId/customers/:customerId/accounts')
export class AccountsController {
  constructor(private readonly svc: AccountsService) {}

  @Get()
  @RequirePermissions('accounting', 'read')
  @ApiOperation({ summary: 'List all accounts for a customer' })
  findAll(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('customerId', ParseUUIDPipe) customerId: string,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.findAll(bankId, branchId, customerId, user);
  }

  @Get(':accountId')
  @RequirePermissions('accounting', 'read')
  @ApiOperation({ summary: 'Get a single account' })
  findOne(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('customerId', ParseUUIDPipe) customerId: string,
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.findOneWithPreview(
      bankId,
      branchId,
      customerId,
      accountId,
      user,
    );
  }

  @Post()
  @RequirePermissions('accounting', 'create')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Open a new account for a customer' })
  create(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('customerId', ParseUUIDPipe) customerId: string,
    @Body() dto: CreateAccountDto,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.create(bankId, branchId, customerId, dto, user);
  }

  @Post(':accountId/transactions')
  @RequirePermissions('accounting', 'create')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Post a CREDIT or DEBIT transaction on an account' })
  postTransaction(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('customerId', ParseUUIDPipe) customerId: string,
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Body() dto: CreateTransactionDto,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.postTransaction(
      bankId,
      branchId,
      customerId,
      accountId,
      dto,
      user,
    );
  }

  @Patch(':accountId')
  @RequirePermissions('accounting', 'update')
  @ApiOperation({
    summary: 'Update account details (limits, interest, metadata)',
  })
  update(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('customerId', ParseUUIDPipe) customerId: string,
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Body() dto: UpdateAccountDto,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.update(bankId, branchId, customerId, accountId, dto, user);
  }

  @Patch(':accountId/status')
  @RequirePermissions('accounting', 'update')
  @ApiOperation({
    summary: 'Update account status (Freeze, Close, Activate, etc.)',
  })
  updateStatus(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('customerId', ParseUUIDPipe) customerId: string,
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Body() dto: UpdateAccountStatusDto,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.updateStatus(
      bankId,
      branchId,
      customerId,
      accountId,
      dto,
      user,
    );
  }

  @Patch(':accountId/renew')
  @RequirePermissions('accounting', 'update')
  @ApiOperation({
    summary: 'Renew a matured Fixed/Recurring Deposit at a new rate and tenure',
  })
  renew(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('customerId', ParseUUIDPipe) customerId: string,
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Body() dto: RenewDepositDto,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.renew(bankId, branchId, customerId, accountId, dto, user);
  }

  // Manual "Calculate & Apply Interest" — same permission tier as
  // Credit/Debit above (not 'system-jobs'), deliberately, so Branch Staff
  // can use it regardless of whether any automatic schedule is configured
  // for their bank/branch — see AccountsService.applyInterest()'s doc comment.
  @Post(':accountId/apply-interest')
  @RequirePermissions('accounting', 'create')
  @ApiOperation({
    summary:
      "Recompute and persist this account's due interest right now (deposit credit or loan accrual)",
  })
  applyInterest(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('customerId', ParseUUIDPipe) customerId: string,
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.applyInterest(
      bankId,
      branchId,
      customerId,
      accountId,
      user,
    );
  }

  @Delete(':accountId')
  @RequirePermissions('accounting', 'delete')
  @ApiOperation({ summary: 'Delete a CLOSED zero-balance account' })
  remove(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('customerId', ParseUUIDPipe) customerId: string,
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.remove(bankId, branchId, customerId, accountId, user);
  }
}

/**
 * Branch-wide transaction history — every CREDIT/DEBIT posted at this branch,
 * across every account and customer. Its own controller (rather than a method
 * on BranchAccountsController) so the route is a sibling of /accounts
 * (banks/:bankId/branches/:branchId/transactions), not nested under it.
 */
@ApiTags('Branch Transactions')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('banks/:bankId/branches/:branchId/transactions')
export class BranchTransactionsController {
  constructor(private readonly svc: AccountsService) {}

  @Get()
  @RequirePermissions('accounting', 'read')
  @ApiOperation({
    summary:
      'List every transaction posted at this branch, across all accounts',
  })
  getBranchTransactions(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @CurrentUser() user: UserEntity,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset: number,
    @Query('search') search?: string,
    @Query('type') type?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
  ) {
    return this.svc.getBranchTransactions(bankId, branchId, user, {
      limit,
      offset,
      search,
      type,
      dateFrom,
      dateTo,
    });
  }

  @Get('export')
  @RequirePermissions('accounting', 'read')
  @ApiOperation({
    summary: 'Download every transaction posted at this branch as CSV',
  })
  async exportBranchTransactions(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @CurrentUser() user: UserEntity,
    @Res() res: Response,
    @Query('search') search?: string,
    @Query('type') type?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
  ) {
    const { data } = await this.svc.getBranchTransactions(
      bankId,
      branchId,
      user,
      { limit: EXPORT_MAX_ROWS, offset: 0, search, type, dateFrom, dateTo },
    );
    const csv = transactionsToCsv(data, {
      includeAccount: true,
      includeCustomer: true,
    });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="branch-transactions.csv"',
    );
    res.send(csv);
  }
}

/**
 * A single customer's transaction history across ALL of their accounts —
 * own controller (sibling of .../customers/:customerId/accounts, not nested
 * under it) for the same reason BranchTransactionsController is a sibling of
 * .../accounts: a bare "transactions" segment would otherwise collide with
 * AccountsController's :accountId param if declared inside that class.
 */
@ApiTags('Customer Transactions')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller(
  'banks/:bankId/branches/:branchId/customers/:customerId/transactions',
)
export class CustomerTransactionsController {
  constructor(private readonly svc: AccountsService) {}

  @Get()
  @RequirePermissions('accounting', 'read')
  @ApiOperation({
    summary: "List every transaction posted against this customer's accounts",
  })
  getCustomerTransactions(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('customerId', ParseUUIDPipe) customerId: string,
    @CurrentUser() user: UserEntity,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset: number,
    @Query('search') search?: string,
    @Query('type') type?: string,
  ) {
    return this.svc.getCustomerTransactions(
      bankId,
      branchId,
      customerId,
      user,
      { limit, offset, search, type },
    );
  }

  @Get('export')
  @RequirePermissions('accounting', 'read')
  @ApiOperation({
    summary:
      "Download every transaction posted against this customer's accounts as CSV",
  })
  async exportCustomerTransactions(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('customerId', ParseUUIDPipe) customerId: string,
    @CurrentUser() user: UserEntity,
    @Res() res: Response,
    @Query('search') search?: string,
    @Query('type') type?: string,
  ) {
    const { data } = await this.svc.getCustomerTransactions(
      bankId,
      branchId,
      customerId,
      user,
      { limit: EXPORT_MAX_ROWS, offset: 0, search, type },
    );
    const csv = transactionsToCsv(data, { includeAccount: true });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="customer-transactions.csv"',
    );
    res.send(csv);
  }
}

/**
 * Global "all accounts" surface — no bankId/branchId in the path. A Super
 * Admin sees every bank's accounts (optionally narrowed with ?bankId=), a
 * Bank Admin sees their own bank's accounts across every branch (optionally
 * narrowed with ?branchId=). A branch-scoped viewer is refused — they already
 * have `accounting:read` for their own branch via the nested route above,
 * but this endpoint's query only ever scopes down to a whole bank.
 */
@ApiTags('Accounts (Global)')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('accounts')
export class AccountsGlobalController {
  constructor(
    private readonly svc: AccountsService,
    private readonly interestCreditingSvc: InterestCreditingService,
    private readonly depositRenewalSvc: DepositRenewalService,
  ) {}

  @Get()
  @RequirePermissions('accounting', 'read')
  @ApiOperation({
    summary:
      'List accounts across banks/branches (platform + bank-wide viewers only)',
  })
  findAllGlobal(
    @CurrentUser() user: UserEntity,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset: number,
    @Query('bankId') bankId?: string,
    @Query('branchId') branchId?: string,
    @Query('search') search?: string,
    @Query('accountType') accountType?: string,
    @Query('status') status?: string,
  ) {
    TenantScope.assertBankOrPlatformStaff(user, 'The cross-bank accounts view');
    return this.svc.findAllGlobal(user, {
      limit,
      offset,
      search,
      accountType,
      status,
      bankId,
      branchId,
    });
  }

  // ── Platform tier (Super Admin only) ──────────────────────────────────────
  // Hardcoded platform-only regardless of matrix — same defense-in-depth
  // pattern SubscriptionPlansController/FeatureAccessController already use.
  // Necessary because BANK_ADMIN now holds real 'system-jobs' matrix
  // permission too (for the bank-scoped routes below), so the matrix grant
  // alone is no longer a sufficient gate for these platform-wide ones.
  private assertPlatform(user: UserEntity) {
    if (!TenantScope.isPlatformUser(user)) {
      throw new ForbiddenException(
        'Only platform staff can manage the platform-wide job schedule.',
      );
    }
  }

  @Post('run-interest-crediting')
  @RequirePermissions('system-jobs', 'create')
  @ApiOperation({
    summary:
      'Manually run the platform-wide automatic interest-crediting job (L1/Super Admin only)',
  })
  async runInterestCrediting(@CurrentUser() user: UserEntity) {
    this.assertPlatform(user);
    const result = await this.interestCreditingSvc.run('MANUAL', user.id);
    return { success: true, data: result };
  }

  @Get('interest-crediting-schedule')
  @RequirePermissions('system-jobs', 'read')
  @ApiOperation({
    summary:
      'Current platform-wide interest-crediting schedule, or null if not scheduled (L1/Super Admin only)',
  })
  async getInterestCreditingSchedule(@CurrentUser() user: UserEntity) {
    this.assertPlatform(user);
    const schedule = await this.interestCreditingSvc.getPlatformSchedule();
    return { success: true, data: schedule };
  }

  @Patch('interest-crediting-schedule')
  @RequirePermissions('system-jobs', 'update')
  @ApiOperation({
    summary:
      'Schedule (or reschedule) the platform-wide job — no default, opt-in only (L1/Super Admin only)',
  })
  async setInterestCreditingSchedule(
    @Body() body: SetInterestScheduleDto,
    @CurrentUser() user: UserEntity,
  ) {
    this.assertPlatform(user);
    const schedule = await this.interestCreditingSvc.setPlatformSchedule(
      Number(body.hour),
      Number(body.minute),
      user.id,
      body as any,
    );
    return { success: true, data: schedule };
  }

  @Patch('interest-crediting-schedule/pause')
  @RequirePermissions('system-jobs', 'update')
  @ApiOperation({
    summary:
      'Pause the platform-wide job — keeps the configured time (L1/Super Admin only)',
  })
  async pauseInterestCreditingSchedule(@CurrentUser() user: UserEntity) {
    this.assertPlatform(user);
    const schedule = await this.interestCreditingSvc.setPlatformPaused(
      true,
      user.id,
    );
    return { success: true, data: schedule };
  }

  @Patch('interest-crediting-schedule/resume')
  @RequirePermissions('system-jobs', 'update')
  @ApiOperation({
    summary:
      'Resume a previously paused platform-wide job (L1/Super Admin only)',
  })
  async resumeInterestCreditingSchedule(@CurrentUser() user: UserEntity) {
    this.assertPlatform(user);
    const schedule = await this.interestCreditingSvc.setPlatformPaused(
      false,
      user.id,
    );
    return { success: true, data: schedule };
  }

  @Delete('interest-crediting-schedule')
  @RequirePermissions('system-jobs', 'delete')
  @ApiOperation({
    summary: 'Cancel the platform-wide schedule entirely (L1/Super Admin only)',
  })
  async cancelInterestCreditingSchedule(@CurrentUser() user: UserEntity) {
    this.assertPlatform(user);
    await this.interestCreditingSvc.cancelPlatformSchedule(user.id);
    return { success: true, message: 'Platform-wide schedule cancelled.' };
  }

  // ── Bank tier (Bank Admin — own bank only; Super Admin — oversight) ───────
  // Feature-Access-gated (see InterestCreditingService.assertBankFeatureAvailable) —
  // a bank excluded from 'system-jobs' can still pause/cancel an existing
  // schedule (never blocked), just can't create a new one or resume a paused one.

  @Get('interest-crediting-schedule/bank/:bankId')
  @RequirePermissions('system-jobs', 'read')
  @ApiOperation({
    summary:
      "This bank's interest-crediting schedule, or null if not scheduled (Bank Admin/Super Admin)",
  })
  async getBankInterestCreditingSchedule(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @CurrentUser() user: UserEntity,
  ) {
    TenantScope.assertBankAccess(user, bankId, "this bank's job schedule");
    const schedule = await this.interestCreditingSvc.getBankSchedule(bankId);
    return { success: true, data: schedule };
  }

  @Patch('interest-crediting-schedule/bank/:bankId')
  @RequirePermissions('system-jobs', 'update')
  @ApiOperation({
    summary:
      "Schedule (or reschedule) this bank's own job, covering every branch under it (Bank Admin/Super Admin)",
  })
  async setBankInterestCreditingSchedule(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Body() body: SetInterestScheduleDto,
    @CurrentUser() user: UserEntity,
  ) {
    TenantScope.assertBankAccess(user, bankId, "this bank's job schedule");
    const schedule = await this.interestCreditingSvc.setBankSchedule(
      bankId,
      Number(body.hour),
      Number(body.minute),
      user.id,
      body as any,
    );
    return { success: true, data: schedule };
  }

  @Patch('interest-crediting-schedule/bank/:bankId/pause')
  @RequirePermissions('system-jobs', 'update')
  @ApiOperation({
    summary:
      "Pause this bank's job — keeps the configured time (Bank Admin/Super Admin)",
  })
  async pauseBankInterestCreditingSchedule(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @CurrentUser() user: UserEntity,
  ) {
    TenantScope.assertBankAccess(user, bankId, "this bank's job schedule");
    const schedule = await this.interestCreditingSvc.setBankPaused(
      bankId,
      true,
      user.id,
    );
    return { success: true, data: schedule };
  }

  @Patch('interest-crediting-schedule/bank/:bankId/resume')
  @RequirePermissions('system-jobs', 'update')
  @ApiOperation({
    summary:
      "Resume this bank's previously paused job (Bank Admin/Super Admin)",
  })
  async resumeBankInterestCreditingSchedule(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @CurrentUser() user: UserEntity,
  ) {
    TenantScope.assertBankAccess(user, bankId, "this bank's job schedule");
    const schedule = await this.interestCreditingSvc.setBankPaused(
      bankId,
      false,
      user.id,
    );
    return { success: true, data: schedule };
  }

  @Delete('interest-crediting-schedule/bank/:bankId')
  @RequirePermissions('system-jobs', 'delete')
  @ApiOperation({
    summary: "Cancel this bank's schedule entirely (Bank Admin/Super Admin)",
  })
  async cancelBankInterestCreditingSchedule(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @CurrentUser() user: UserEntity,
  ) {
    TenantScope.assertBankAccess(user, bankId, "this bank's job schedule");
    await this.interestCreditingSvc.cancelBankSchedule(bankId, user.id);
    return { success: true, message: 'Bank schedule cancelled.' };
  }

  @Post('run-interest-crediting/bank/:bankId')
  @RequirePermissions('system-jobs', 'create')
  @ApiOperation({
    summary:
      "Manually run this bank's job right now, scoped to just its own accounts/loans (Bank Admin/Super Admin)",
  })
  async runBankInterestCrediting(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @CurrentUser() user: UserEntity,
  ) {
    TenantScope.assertBankAccess(user, bankId, "this bank's job schedule");
    const result = await this.interestCreditingSvc.run(
      'MANUAL',
      user.id,
      bankId,
    );
    return { success: true, data: result };
  }

  // ── Run history — bank-scoped callers only ever see their own bank's rows,
  // even if they somehow pass a different bankId/branchId query param. ──

  @Get('interest-crediting-runs')
  @RequirePermissions('system-jobs', 'read')
  @ApiOperation({
    summary:
      'Recent interest-crediting job runs, paginated + filterable (L1 sees any tier; Bank Admin sees only their own bank)',
  })
  async listInterestCreditingRuns(
    @CurrentUser() user: UserEntity,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset: number,
    @Query('bankId') bankId?: string,
    @Query('branchId') branchId?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
  ) {
    const isPlatform = TenantScope.isPlatformUser(user);
    const effectiveBankId = (isPlatform ? bankId : user.bankId) ?? undefined;
    const effectiveBranchId =
      (isPlatform ? branchId : (user.branchId ?? branchId)) ?? undefined;
    const { data, total } = await this.interestCreditingSvc.listRuns({
      limit,
      offset,
      bankId: effectiveBankId,
      branchId: effectiveBranchId,
      dateFrom,
      dateTo,
    });
    return { success: true, data, total };
  }

  // Single run's full detail (line-item breakdown of every account/loan this
  // row actually touched, plus the full error list) — kept out of the list
  // endpoint above to keep that payload light; fetched only when an admin
  // actually opens a run's "View Details" panel.
  @Get('interest-crediting-runs/:id')
  @RequirePermissions('system-jobs', 'read')
  @ApiOperation({
    summary:
      "Full line-item detail for one interest-crediting run (L1 any run; Bank Admin only their own bank's rows)",
  })
  async getInterestCreditingRun(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
  ) {
    const run = await this.interestCreditingSvc.getRun(id);
    if (!run) throw new NotFoundException('Run not found.');
    // A platform-total row (bankId null) mixes every bank's data together —
    // never shown to a non-platform caller, not just a different-bank one.
    if (!TenantScope.isPlatformUser(user) && run.bankId !== user.bankId) {
      throw new NotFoundException('Run not found.');
    }
    return { success: true, data: run };
  }

  // ═══════════════════ Deposit Renewal job (dedicated, mirrors interest-crediting above) ═══════════════════

  @Post('run-deposit-renewal')
  @RequirePermissions('system-jobs', 'create')
  @ApiOperation({
    summary:
      'Manually run the platform-wide automatic deposit-renewal job (L1/Super Admin only)',
  })
  async runDepositRenewal(@CurrentUser() user: UserEntity) {
    this.assertPlatform(user);
    const result = await this.depositRenewalSvc.run('MANUAL', user.id);
    return { success: true, data: result };
  }

  @Get('deposit-renewal-schedule')
  @RequirePermissions('system-jobs', 'read')
  @ApiOperation({
    summary:
      'Current platform-wide deposit-renewal schedule, or null if not scheduled (L1/Super Admin only)',
  })
  async getDepositRenewalSchedule(@CurrentUser() user: UserEntity) {
    this.assertPlatform(user);
    const schedule = await this.depositRenewalSvc.getPlatformSchedule();
    return { success: true, data: schedule };
  }

  @Patch('deposit-renewal-schedule')
  @RequirePermissions('system-jobs', 'update')
  @ApiOperation({
    summary:
      'Schedule (or reschedule) the platform-wide job — no default, opt-in only (L1/Super Admin only)',
  })
  async setDepositRenewalSchedule(
    @Body() body: SetRenewalScheduleDto,
    @CurrentUser() user: UserEntity,
  ) {
    this.assertPlatform(user);
    const schedule = await this.depositRenewalSvc.setPlatformSchedule(
      Number(body.hour),
      Number(body.minute),
      user.id,
      body as any,
    );
    return { success: true, data: schedule };
  }

  @Patch('deposit-renewal-schedule/pause')
  @RequirePermissions('system-jobs', 'update')
  @ApiOperation({
    summary:
      'Pause the platform-wide job — keeps the configured time (L1/Super Admin only)',
  })
  async pauseDepositRenewalSchedule(@CurrentUser() user: UserEntity) {
    this.assertPlatform(user);
    const schedule = await this.depositRenewalSvc.setPlatformPaused(
      true,
      user.id,
    );
    return { success: true, data: schedule };
  }

  @Patch('deposit-renewal-schedule/resume')
  @RequirePermissions('system-jobs', 'update')
  @ApiOperation({
    summary:
      'Resume a previously paused platform-wide job (L1/Super Admin only)',
  })
  async resumeDepositRenewalSchedule(@CurrentUser() user: UserEntity) {
    this.assertPlatform(user);
    const schedule = await this.depositRenewalSvc.setPlatformPaused(
      false,
      user.id,
    );
    return { success: true, data: schedule };
  }

  @Delete('deposit-renewal-schedule')
  @RequirePermissions('system-jobs', 'delete')
  @ApiOperation({
    summary: 'Cancel the platform-wide schedule entirely (L1/Super Admin only)',
  })
  async cancelDepositRenewalSchedule(@CurrentUser() user: UserEntity) {
    this.assertPlatform(user);
    await this.depositRenewalSvc.cancelPlatformSchedule(user.id);
    return { success: true, message: 'Platform-wide schedule cancelled.' };
  }

  @Get('deposit-renewal-schedule/bank/:bankId')
  @RequirePermissions('system-jobs', 'read')
  @ApiOperation({
    summary:
      "This bank's deposit-renewal schedule, or null if not scheduled (Bank Admin/Super Admin)",
  })
  async getBankDepositRenewalSchedule(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @CurrentUser() user: UserEntity,
  ) {
    TenantScope.assertBankAccess(user, bankId, "this bank's job schedule");
    const schedule = await this.depositRenewalSvc.getBankSchedule(bankId);
    return { success: true, data: schedule };
  }

  @Patch('deposit-renewal-schedule/bank/:bankId')
  @RequirePermissions('system-jobs', 'update')
  @ApiOperation({
    summary:
      "Schedule (or reschedule) this bank's own job, covering every branch under it (Bank Admin/Super Admin)",
  })
  async setBankDepositRenewalSchedule(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Body() body: SetRenewalScheduleDto,
    @CurrentUser() user: UserEntity,
  ) {
    TenantScope.assertBankAccess(user, bankId, "this bank's job schedule");
    const schedule = await this.depositRenewalSvc.setBankSchedule(
      bankId,
      Number(body.hour),
      Number(body.minute),
      user.id,
      body as any,
    );
    return { success: true, data: schedule };
  }

  @Patch('deposit-renewal-schedule/bank/:bankId/pause')
  @RequirePermissions('system-jobs', 'update')
  @ApiOperation({
    summary:
      "Pause this bank's job — keeps the configured time (Bank Admin/Super Admin)",
  })
  async pauseBankDepositRenewalSchedule(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @CurrentUser() user: UserEntity,
  ) {
    TenantScope.assertBankAccess(user, bankId, "this bank's job schedule");
    const schedule = await this.depositRenewalSvc.setBankPaused(
      bankId,
      true,
      user.id,
    );
    return { success: true, data: schedule };
  }

  @Patch('deposit-renewal-schedule/bank/:bankId/resume')
  @RequirePermissions('system-jobs', 'update')
  @ApiOperation({
    summary:
      "Resume this bank's previously paused job (Bank Admin/Super Admin)",
  })
  async resumeBankDepositRenewalSchedule(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @CurrentUser() user: UserEntity,
  ) {
    TenantScope.assertBankAccess(user, bankId, "this bank's job schedule");
    const schedule = await this.depositRenewalSvc.setBankPaused(
      bankId,
      false,
      user.id,
    );
    return { success: true, data: schedule };
  }

  @Delete('deposit-renewal-schedule/bank/:bankId')
  @RequirePermissions('system-jobs', 'delete')
  @ApiOperation({
    summary: "Cancel this bank's schedule entirely (Bank Admin/Super Admin)",
  })
  async cancelBankDepositRenewalSchedule(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @CurrentUser() user: UserEntity,
  ) {
    TenantScope.assertBankAccess(user, bankId, "this bank's job schedule");
    await this.depositRenewalSvc.cancelBankSchedule(bankId, user.id);
    return { success: true, message: 'Bank schedule cancelled.' };
  }

  @Post('run-deposit-renewal/bank/:bankId')
  @RequirePermissions('system-jobs', 'create')
  @ApiOperation({
    summary:
      "Manually run this bank's job right now, scoped to just its own accounts (Bank Admin/Super Admin)",
  })
  async runBankDepositRenewal(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @CurrentUser() user: UserEntity,
  ) {
    TenantScope.assertBankAccess(user, bankId, "this bank's job schedule");
    const result = await this.depositRenewalSvc.run('MANUAL', user.id, bankId);
    return { success: true, data: result };
  }

  @Get('deposit-renewal-runs')
  @RequirePermissions('system-jobs', 'read')
  @ApiOperation({
    summary:
      'Recent deposit-renewal job runs, paginated + filterable (L1 sees any tier; Bank Admin sees only their own bank)',
  })
  async listDepositRenewalRuns(
    @CurrentUser() user: UserEntity,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset: number,
    @Query('bankId') bankId?: string,
    @Query('branchId') branchId?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
  ) {
    const isPlatform = TenantScope.isPlatformUser(user);
    const effectiveBankId = (isPlatform ? bankId : user.bankId) ?? undefined;
    const effectiveBranchId =
      (isPlatform ? branchId : (user.branchId ?? branchId)) ?? undefined;
    const { data, total } = await this.depositRenewalSvc.listRuns({
      limit,
      offset,
      bankId: effectiveBankId,
      branchId: effectiveBranchId,
      dateFrom,
      dateTo,
    });
    return { success: true, data, total };
  }

  @Get('deposit-renewal-runs/:id')
  @RequirePermissions('system-jobs', 'read')
  @ApiOperation({
    summary:
      "Full line-item detail for one deposit-renewal run (L1 any run; Bank Admin only their own bank's rows)",
  })
  async getDepositRenewalRun(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
  ) {
    const run = await this.depositRenewalSvc.getRun(id);
    if (!run) throw new NotFoundException('Run not found.');
    if (!TenantScope.isPlatformUser(user) && run.bankId !== user.bankId) {
      throw new NotFoundException('Run not found.');
    }
    return { success: true, data: run };
  }
}

/** Global "all transactions" surface — same platform/bank-wide scoping as AccountsGlobalController. */
@ApiTags('Transactions (Global)')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('transactions')
export class TransactionsGlobalController {
  constructor(private readonly svc: AccountsService) {}

  @Get()
  @RequirePermissions('accounting', 'read')
  @ApiOperation({
    summary:
      'List transactions across banks/branches (platform + bank-wide viewers only)',
  })
  getAllTransactionsGlobal(
    @CurrentUser() user: UserEntity,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset: number,
    @Query('bankId') bankId?: string,
    @Query('branchId') branchId?: string,
    @Query('search') search?: string,
    @Query('type') type?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
  ) {
    TenantScope.assertBankOrPlatformStaff(
      user,
      'The cross-bank transactions view',
    );
    return this.svc.getAllTransactionsGlobal(user, {
      limit,
      offset,
      search,
      type,
      bankId,
      branchId,
      dateFrom,
      dateTo,
    });
  }

  @Get('export')
  @RequirePermissions('accounting', 'read')
  @ApiOperation({
    summary:
      'Download transactions across banks/branches as CSV (platform + bank-wide viewers only)',
  })
  async exportAllTransactionsGlobal(
    @CurrentUser() user: UserEntity,
    @Res() res: Response,
    @Query('bankId') bankId?: string,
    @Query('branchId') branchId?: string,
    @Query('search') search?: string,
    @Query('type') type?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
  ) {
    TenantScope.assertBankOrPlatformStaff(
      user,
      'The cross-bank transactions view',
    );
    const { data } = await this.svc.getAllTransactionsGlobal(user, {
      limit: EXPORT_MAX_ROWS,
      offset: 0,
      search,
      type,
      bankId,
      branchId,
      dateFrom,
      dateTo,
    });
    const csv = transactionsToCsv(data, {
      includeAccount: true,
      includeCustomer: true,
      includeBranch: true,
      includeBank: true,
    });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="transactions.csv"',
    );
    res.send(csv);
  }
}
