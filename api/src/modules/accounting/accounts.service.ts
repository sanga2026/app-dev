import { Injectable, Logger } from '@nestjs/common';
import {
  CodedNotFoundException,
  CodedConflictException,
  CodedBadRequestException,
} from '../../common/utils/coded-exception.util';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository, MoreThanOrEqual } from 'typeorm';
import { runInTransaction } from 'typeorm-transactional';
import { AccountEntity, AccountStatus, AccountType } from './entities/account.entity';
import {
  TransactionEntity,
  TransactionChannel,
} from './entities/transaction.entity';
import {
  CustomerEntity,
  KycStatus,
} from '../customers/entities/customer.entity';
import { AccountProductEntity } from '../account-products/entities/account-product.entity';
import { NumberRangeService } from '../number-ranges/number-range.service';
import { UserEntity } from '../users/entities/user.entity';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import { generateReference } from '../../common/utils/reference-generator.util';
import { codedMessage } from '../../common/utils/coded-message.util';
import {
  computeDepositAccrual,
  INTEREST_BEARING_ACCOUNT_TYPES,
  RENEWABLE_DEPOSIT_TYPES,
} from './deposit-interest.util';
import { LoanApplicationEntity } from '../loans/entities/loan-application.entity';
import {
  resolveLoanProduct,
  computeAccrual,
} from '../loans/loan-interest.util';
import {
  realizeDepositInterest as realizeDepositInterestCore,
  realizeLoanAccrual,
  renewDeposit,
  toLocalDateString,
} from './interest-realization.util';
import { RecordLockService } from '../record-locks/record-lock.service';
import { NotificationsService } from '../notifications/notifications.service';
import { SystemLoggingService } from '../system-logs/system-logging.service';
import { BankEntity } from '../banks/entities/bank.entity';
import { BranchEntity } from '../branches/entities/branch.entity';
import { BankDeployment } from '../../common/utils/bank-deployment.util';
import {
  CreateAccountDto,
  UpdateAccountDto,
  UpdateAccountStatusDto,
  CreateTransactionDto,
  RenewDepositDto,
} from './dto/account.dto';

// INTEREST_BEARING_ACCOUNT_TYPES and RENEWABLE_DEPOSIT_TYPES now both live in
// deposit-interest.util.ts — the ONE shared lists interest-crediting.service.ts
// and deposit-renewal.service.ts's scheduled jobs also import, so the manual
// apply/renew paths here and the automatic jobs can never silently drift
// onto different sets of account types.

@Injectable()
export class AccountsService {
  private readonly logger = new Logger(AccountsService.name);

  constructor(
    @InjectRepository(AccountEntity)
    private readonly repo: Repository<AccountEntity>,
    @InjectRepository(TransactionEntity)
    private readonly txnRepo: Repository<TransactionEntity>,
    @InjectRepository(CustomerEntity)
    private readonly customerRepo: Repository<CustomerEntity>,
    @InjectRepository(AccountProductEntity)
    private readonly productRepo: Repository<AccountProductEntity>,
    private readonly nrService: NumberRangeService,
    // Used only to look up LoanApplicationEntity for the "opened under a
    // loan" display extras below — dataSource.manager.findOne() reaches any
    // entity registered in the app's root TypeORM config without needing
    // this module to import LoansModule (which would risk a circular
    // module dependency, since loans already imports accounting entities).
    private readonly dataSource: DataSource,
    private readonly recordLockService: RecordLockService,
    private readonly notificationsService: NotificationsService,
    private readonly systemLogging: SystemLoggingService,
  ) {}

  // ── Helpers ──────────────────────────────────────────────────────────────

  // Single chokepoint nearly every method routes through — logging here once
  // covers every cross-tenant attempt across the whole module instead of
  // duplicating a try/catch into a dozen call sites. Never blocks the throw;
  // best-effort like every other logSecurityEvent() in the app.
  private assertScope(user: UserEntity, bankId: string, branchId?: string) {
    try {
      TenantScope.assertBranchAccess(
        user,
        bankId,
        branchId,
        'these account records',
      );
    } catch (e) {
      this.systemLogging
        .logError({
          severity: 'WARNING',
          category: 'BUSINESS_LOGIC',
          message:
            'Tenant bypass attempt: user tried to access account/transaction records outside their own scope.',
          operation: 'AccountsService.assertScope',
          bankId: user.bankId ?? undefined,
          userId: user.id,
          statusCode: 403,
          context: { attemptedBankId: bankId, attemptedBranchId: branchId },
        })
        .catch(() => {});
      throw e;
    }
  }

  // Every dateFrom/dateTo query param below used to reach a raw
  // `andWhere('txn.createdAt >= :dateFrom', ...)` unvalidated — a malformed
  // value (garbage string, non-ISO format) produced an uncaught 500 from
  // Postgres's own "invalid input syntax for type timestamp" rather than a
  // clean 400. Same class of bug already closed in Reports/System Logs/
  // Billing (see reports.service.ts's identical helper) — this module was
  // explicitly flagged there as still having the gap, now closed here too.
  private assertValidDateString(value: string | undefined, fieldName: string): void {
    if (value === undefined || value === '') return;
    if (Number.isNaN(new Date(value).getTime())) {
      throw new CodedBadRequestException('ACCOUNTS.INVALID_DATE', `${fieldName} must be a valid date.`, { fieldName });
    }
  }

  // Read-only display extras — never persisted here. FD/RD accounts get the
  // live (unpersisted) accrued-interest preview (see computeDepositAccrual's
  // own doc comment); any account opened under a product gets that
  // product's name/terms attached so the detail page can show what it was
  // actually opened under, not just the account's own copied-down fields.
  // A disbursed loan account additionally gets its live principal/interest
  // breakdown and the loan application id, so the account-detail page (which
  // staff may reach via the branch's Accounts list, not just Manage Loans)
  // can show "what do I owe to close this" without a second navigation.
  private async attachDisplayExtras(account: AccountEntity): Promise<
    AccountEntity & {
      accruedInterest?: number;
      currentValue?: number;
      nextAccrualAt?: Date | null;
      product?: {
        productName: string;
        interestPayoutFreq: string | null;
        compoundingFreq: string | null;
      } | null;
      loanApplicationId?: string;
      loanNumber?: string | null;
      loanProductName?: string | null;
      loanAmount?: number | null;
      disbursedAmount?: number | null;
      disbursedAt?: Date | null;
      emiAmount?: number | null;
      principalOutstanding?: number;
      interestOutstanding?: number;
      totalOutstanding?: number;
      interestRate?: number | null;
      interestAccrualFrequency?: string | null;
      dueDate?: Date | null;
      processingFeeCharged?: number | null;
      shareCreditAmount?: number | null;
      penalInterestRate?: number | null;
      foreclosureChargePercent?: number | null;
      isOverdue?: boolean;
      accrualTimingMode?: string | null; // loans only — deposits already carry this as a real column on `account` itself
      // Small { id, accountNumber, status } summaries (never a bare uuid) so
      // the frontend can render a real, informative link straight away
      // instead of a mystery "View Account" button — same shape the
      // loan-detail endpoint's `linkedDeposit` already uses.
      shareAccount?: { id: string; accountNumber: string; status: string } | null;
      linkedDepositAccount?: { id: string; accountNumber: string; status: string; currentBalance: number; lienAmount: number } | null;
      disbursementAccount?: { id: string; accountNumber: string; status: string } | null;
    }
  > {
    let extras: any = {};
    if (INTEREST_BEARING_ACCOUNT_TYPES.includes(account.accountType)) {
      const { accruedInterest, nextAccrualAt } = computeDepositAccrual(
        account,
        new Date(),
      );
      extras = {
        accruedInterest,
        nextAccrualAt,
        currentValue: Number(
          (Number(account.currentBalance) + accruedInterest).toFixed(2),
        ),
      };
    }
    if (account.productId) {
      const product = await this.productRepo.findOne({
        where: { id: account.productId },
      });
      extras.product = product
        ? {
            productName: product.productName,
            interestPayoutFreq: product.interestPayoutFreq,
            compoundingFreq: product.compoundingFreq,
          }
        : null;
    }

    const loan = await this.dataSource
      .getRepository(LoanApplicationEntity)
      .findOne({ where: { loanAccountId: account.id } });
    if (
      loan &&
      loan.status === 'DISBURSED' &&
      loan.principalOutstanding != null
    ) {
      // foreclosureChargePercent alone is still read live — it's a one-time
      // charge that only ever applies AT settlement time, unlike the accrual
      // terms below which must stay locked to whatever was true at
      // disbursement (see the entity's field comments on why).
      const loanProduct = await resolveLoanProduct(
        this.dataSource.manager,
        loan.productId,
      );
      const accrual = computeAccrual(loan, new Date());
      const principalOutstanding = Number(loan.principalOutstanding);
      extras.loanApplicationId = loan.id;
      extras.loanNumber = loan.loanNumber ?? null;
      extras.loanProductName = loanProduct?.productName ?? null;
      extras.loanAmount = loan.loanAmount != null ? Number(loan.loanAmount) : null;
      extras.disbursedAmount = loan.disbursedAmount != null ? Number(loan.disbursedAmount) : null;
      extras.disbursedAt = loan.disbursedAt;
      extras.emiAmount = loan.emiAmount != null ? Number(loan.emiAmount) : null;
      extras.principalOutstanding = principalOutstanding;
      extras.interestOutstanding = accrual.newInterestOutstanding;
      extras.totalOutstanding = Number(
        (principalOutstanding + accrual.newInterestOutstanding).toFixed(2),
      );
      extras.nextAccrualAt = accrual.nextAccrualAt;
      // Terms actually charged/configured — all snapshot fields from the
      // loan itself (locked at disbursement), never the live product.
      extras.interestRate = loan.interestRate;
      extras.interestAccrualFrequency = loan.interestAccrualFrequency ?? null;
      extras.accrualTimingMode = loan.accrualTimingMode ?? null;
      extras.dueDate = loan.dueDate;
      extras.processingFeeCharged = loan.processingFeeCharged;
      extras.shareCreditAmount = loan.shareCreditAmount;
      extras.penalInterestRate = loan.penalInterestRate ?? null;
      extras.foreclosureChargePercent =
        loanProduct?.foreclosureChargePercent ?? null;
      extras.isOverdue =
        !!loan.dueDate &&
        new Date().getTime() > new Date(loan.dueDate).getTime();

      // Small { id, accountNumber, status } summaries for every account this
      // loan is linked to — lets the frontend render a real "View Account"
      // link with the actual account number, not just a bare uuid it has to
      // guess how to label.
      const accountRepo = this.dataSource.getRepository(AccountEntity);
      const [shareAcct, disbAcctStored, linkedDep] = await Promise.all([
        loan.shareAccountId
          ? accountRepo.findOne({ where: { id: loan.shareAccountId } })
          : Promise.resolve(null),
        loan.disbursementAccountId
          ? accountRepo.findOne({ where: { id: loan.disbursementAccountId } })
          : Promise.resolve(null),
        loan.linkedDepositAccountId
          ? accountRepo.findOne({ where: { id: loan.linkedDepositAccountId } })
          : Promise.resolve(null),
      ]);
      // disbursementAccountId is only ever set going forward (see
      // maker-checker.service.ts's recordDisbursement()) — a loan disbursed
      // before that column existed has it stored as null forever, since
      // there's no reliable way to backdate it. Rather than leave the
      // Linked Accounts link permanently missing for every pre-existing
      // loan, best-effort reconstruct it for DISPLAY ONLY using the exact
      // same "customer's active SAVINGS wallet in this bank" rule the
      // disbursement flow itself uses — this never writes back to the
      // loan row, so a customer who's since closed/replaced that wallet
      // just shows nothing again, same as before.
      const disbAcct = disbAcctStored ?? (await accountRepo.findOne({
        where: { customerId: loan.customerId, bankId: loan.bankId, accountType: AccountType.SAVINGS, status: AccountStatus.ACTIVE },
      }));
      extras.shareAccount = shareAcct
        ? { id: shareAcct.id, accountNumber: shareAcct.accountNumber, status: shareAcct.status }
        : null;
      extras.disbursementAccount = disbAcct
        ? { id: disbAcct.id, accountNumber: disbAcct.accountNumber, status: disbAcct.status }
        : null;
      extras.linkedDepositAccount = linkedDep
        ? {
            id: linkedDep.id,
            accountNumber: linkedDep.accountNumber,
            status: linkedDep.status,
            currentBalance: Number(linkedDep.currentBalance),
            lienAmount: Number(linkedDep.lienAmount),
          }
        : null;
    }

    return { ...account, ...extras };
  }

  /** Recomputes this deposit account's accrued interest fresh (never trusts
   * a caller-supplied/previously-displayed figure) and, if any is due,
   * persists it — real balance update + a real CREDIT transaction. Shared by
   * every place that realizes deposit interest on demand: a withdrawal/
   * deposit touching the account (postTransaction), maturity renewal
   * (renew), and the manual "Calculate & Apply Interest" action on
   * account-detail (applyInterest) — previously duplicated between the
   * first two. Returns the amount actually credited (0 if nothing was due).
   * Caller is responsible for the account already being ACTIVE and an
   * interest-bearing type. */
  private async realizeDepositInterest(
    account: AccountEntity,
    user: UserEntity,
    note = 'Interest credited',
  ): Promise<number> {
    return realizeDepositInterestCore(
      this.dataSource.manager,
      account,
      user.id,
      note,
    );
  }

  private async assertCustomerExists(
    bankId: string,
    branchId: string,
    customerId: string,
  ) {
    const customer = await this.customerRepo.findOne({
      where: { id: customerId, bankId, branchId },
    });
    if (!customer)
      throw new CodedNotFoundException('ACCOUNTS.CUSTOMER_NOT_FOUND_IN_BRANCH', 'Customer not found in this branch.');
    return customer;
  }

  // ── CRUD ─────────────────────────────────────────────────────────────────

  async findAll(
    bankId: string,
    branchId: string,
    customerId: string,
    user: UserEntity,
  ): Promise<AccountEntity[]> {
    this.assertScope(user, bankId, branchId);
    await this.assertCustomerExists(bankId, branchId, customerId);
    const accounts = await this.repo.find({
      where: { bankId, branchId, customerId },
      order: { createdAt: 'DESC' },
      // Defensive cap — one customer's own accounts, not a transactional
      // table; realistically single/low-double digits per person or business.
      take: 200,
    });
    // Same loan/deposit display extras findOneWithPreview() attaches — the
    // customer's own account/loan-facility cards need principalOutstanding,
    // dueDate, processingFeeCharged etc. too, not just the single-account view.
    return Promise.all(accounts.map((a) => this.attachDisplayExtras(a)));
  }

  /**
   * Branch-wide account list — every account at this branch across all
   * customers, with optional type filter and search by account number or
   * customer name. Backs the branch dashboard's "Accounts" page, which
   * previously called this exact route with no matching backend endpoint
   * (a silent 404 the frontend swallowed as "no accounts found").
   */
  async findAllForBranch(
    bankId: string,
    branchId: string,
    user: UserEntity,
    filters: {
      limit: number;
      offset: number;
      search?: string;
      accountType?: string;
      status?: string;
    },
  ): Promise<{ data: AccountEntity[]; total: number }> {
    this.assertScope(user, bankId, branchId);

    const query = this.repo
      .createQueryBuilder('account')
      .leftJoinAndSelect('account.customer', 'customer')
      .where('account.bankId = :bankId', { bankId })
      .andWhere('account.branchId = :branchId', { branchId });

    if (filters.accountType) {
      query.andWhere('account.accountType = :accountType', {
        accountType: filters.accountType,
      });
    }
    if (filters.status) {
      query.andWhere('account.status = :status', { status: filters.status });
    }
    if (filters.search) {
      const term = `%${filters.search.trim()}%`;
      query.andWhere(
        '(account.accountNumber ILIKE :term OR customer.firstName ILIKE :term OR customer.lastName ILIKE :term)',
        { term },
      );
    }

    const [data, total] = await query
      .orderBy('account.createdAt', 'DESC')
      .skip(filters.offset)
      .take(filters.limit)
      .getManyAndCount();

    return { data, total };
  }

  /**
   * Single-account lookup by branch (no :customerId segment needed) — backs
   * the Account Detail page reached from the branch-wide Accounts list, where
   * the caller only knows the account, not which customer owns it.
   */
  async findOneForBranch(
    bankId: string,
    branchId: string,
    accountId: string,
    user: UserEntity,
  ): Promise<AccountEntity> {
    this.assertScope(user, bankId, branchId);
    const account = await this.repo.findOne({
      where: { id: accountId, bankId, branchId },
      relations: ['branch', 'customer'],
    });
    if (!account) throw new CodedNotFoundException('ACCOUNTS.NOT_FOUND', 'Account not found.');
    return account;
  }

  /** Same as findOneForBranch(), but with the live (unpersisted) FD/RD
   * accrued-interest preview attached — for the GET route only. Internal
   * callers that go on to save() the account use the plain entity above. */
  async findOneForBranchWithPreview(
    bankId: string,
    branchId: string,
    accountId: string,
    user: UserEntity,
  ): Promise<AccountEntity> {
    const account = await this.findOneForBranch(
      bankId,
      branchId,
      accountId,
      user,
    );
    return this.attachDisplayExtras(account) as any;
  }

  /**
   * Everything a Statement/Passbook PDF needs in one call: the account (with
   * bank/branch/customer loaded for the header) plus its transactions in
   * chronological order (oldest first, so the running-balance column reads
   * top-to-bottom the way a real passbook does — the opposite order from
   * every other transaction listing above, which is newest-first for a UI feed).
   * No pagination — a report is expected to cover its whole requested range,
   * capped at REPORT_MAX_ROWS as a sanity ceiling rather than a real limit.
   */
  async getAccountStatementData(
    bankId: string,
    branchId: string,
    accountId: string,
    user: UserEntity,
    filters: { dateFrom?: string; dateTo?: string },
  ): Promise<{ account: AccountEntity; transactions: TransactionEntity[] }> {
    this.assertScope(user, bankId, branchId);
    this.assertValidDateString(filters.dateFrom, 'dateFrom');
    this.assertValidDateString(filters.dateTo, 'dateTo');
    const account = await this.repo.findOne({
      where: { id: accountId, bankId, branchId },
      relations: ['branch', 'customer', 'bank'],
    });
    if (!account) throw new CodedNotFoundException('ACCOUNTS.NOT_FOUND', 'Account not found.');

    const query = this.txnRepo
      .createQueryBuilder('txn')
      .where('txn.accountId = :accountId', { accountId })
      .andWhere('txn.bankId = :bankId', { bankId });
    if (filters.dateFrom)
      query.andWhere('txn.createdAt >= :dateFrom', {
        dateFrom: filters.dateFrom,
      });
    if (filters.dateTo)
      query.andWhere('txn.createdAt < :dateTo', { dateTo: filters.dateTo });

    const REPORT_MAX_ROWS = 10000;
    const transactions = await query
      .orderBy('txn.createdAt', 'ASC')
      .take(REPORT_MAX_ROWS)
      .getMany();

    return { account, transactions };
  }

  /** One account's transaction history, most recent first. */
  async getAccountTransactions(
    bankId: string,
    branchId: string,
    accountId: string,
    user: UserEntity,
    filters: {
      limit: number;
      offset: number;
      dateFrom?: string;
      dateTo?: string;
      search?: string;
    },
  ): Promise<{ data: TransactionEntity[]; total: number }> {
    await this.findOneForBranch(bankId, branchId, accountId, user);
    this.assertValidDateString(filters.dateFrom, 'dateFrom');
    this.assertValidDateString(filters.dateTo, 'dateTo');

    const query = this.txnRepo
      .createQueryBuilder('txn')
      .where('txn.accountId = :accountId', { accountId })
      .andWhere('txn.bankId = :bankId', { bankId });

    // dateTo is exclusive — see getBranchTransactions for the rationale.
    if (filters.dateFrom)
      query.andWhere('txn.createdAt >= :dateFrom', {
        dateFrom: filters.dateFrom,
      });
    if (filters.dateTo)
      query.andWhere('txn.createdAt < :dateTo', { dateTo: filters.dateTo });
    if (filters.search) {
      const term = `%${filters.search.trim()}%`;
      query.andWhere(
        `(txn.transactionNumber ILIKE :term OR txn.note ILIKE :term OR txn.reference ILIKE :term)`,
        { term },
      );
    }

    const [data, total] = await query
      .orderBy('txn.createdAt', 'DESC')
      .skip(filters.offset)
      .take(filters.limit)
      .getManyAndCount();

    return { data, total };
  }

  /**
   * Every transaction posted at this branch, across all accounts/customers —
   * backs the branch-wide "Transactions" page. Joins account + customer so
   * the list can show whose account and what type it was without N+1 fetches.
   */
  async getBranchTransactions(
    bankId: string,
    branchId: string,
    user: UserEntity,
    filters: {
      limit: number;
      offset: number;
      search?: string;
      type?: string;
      dateFrom?: string;
      dateTo?: string;
    },
  ): Promise<{ data: TransactionEntity[]; total: number }> {
    this.assertScope(user, bankId, branchId);
    this.assertValidDateString(filters.dateFrom, 'dateFrom');
    this.assertValidDateString(filters.dateTo, 'dateTo');

    const query = this.txnRepo
      .createQueryBuilder('txn')
      .leftJoinAndSelect('txn.account', 'account')
      .leftJoinAndSelect('account.customer', 'customer')
      .where('txn.bankId = :bankId', { bankId })
      .andWhere('account.branchId = :branchId', { branchId });

    if (filters.type) {
      query.andWhere('txn.type = :type', { type: filters.type });
    }
    // dateTo is treated as an exclusive upper bound — matches the dashboard
    // chart's bucketEnd (bucketStart + one bucket width), so clicking a
    // chart point filters to exactly that bucket's rows, no double-counting
    // at the boundary.
    if (filters.dateFrom)
      query.andWhere('txn.createdAt >= :dateFrom', {
        dateFrom: filters.dateFrom,
      });
    if (filters.dateTo)
      query.andWhere('txn.createdAt < :dateTo', { dateTo: filters.dateTo });
    if (filters.search) {
      const term = `%${filters.search.trim()}%`;
      query.andWhere(
        `(txn.transactionNumber ILIKE :term OR account.accountNumber ILIKE :term
          OR customer.firstName ILIKE :term OR customer.lastName ILIKE :term)`,
        { term },
      );
    }

    const [data, total] = await query
      .orderBy('txn.createdAt', 'DESC')
      .skip(filters.offset)
      .take(filters.limit)
      .getManyAndCount();

    return { data, total };
  }

  /**
   * Every transaction posted against ANY of one customer's accounts — the
   * customer detail page's Transactions tab. Same query shape as
   * getBranchTransactions, just scoped down one more level to a single
   * customerId instead of the whole branch.
   */
  async getCustomerTransactions(
    bankId: string,
    branchId: string,
    customerId: string,
    user: UserEntity,
    filters: { limit: number; offset: number; search?: string; type?: string },
  ): Promise<{ data: TransactionEntity[]; total: number }> {
    this.assertScope(user, bankId, branchId);

    const query = this.txnRepo
      .createQueryBuilder('txn')
      .leftJoinAndSelect('txn.account', 'account')
      .where('txn.bankId = :bankId', { bankId })
      .andWhere('account.branchId = :branchId', { branchId })
      .andWhere('account.customerId = :customerId', { customerId });

    if (filters.type) {
      query.andWhere('txn.type = :type', { type: filters.type });
    }
    if (filters.search) {
      const term = `%${filters.search.trim()}%`;
      query.andWhere(
        `(txn.transactionNumber ILIKE :term OR account.accountNumber ILIKE :term)`,
        { term },
      );
    }

    const [data, total] = await query
      .orderBy('txn.createdAt', 'DESC')
      .skip(filters.offset)
      .take(filters.limit)
      .getManyAndCount();

    return { data, total };
  }

  /**
   * Global "all accounts" surface for a platform/bank-wide viewer — a Super
   * Admin sees every bank's accounts (optionally narrowed to one bank), a
   * Bank Admin sees their own bank's accounts across every branch. Never
   * called for a branch-scoped viewer (the controller refuses those before
   * reaching here — this query only scopes down to a whole bank, which would
   * over-expose sibling branches to a Branch Manager/Staff).
   */
  async findAllGlobal(
    user: UserEntity,
    filters: {
      limit: number;
      offset: number;
      search?: string;
      accountType?: string;
      status?: string;
      bankId?: string;
      branchId?: string;
    },
  ): Promise<{ data: AccountEntity[]; total: number }> {
    const query = this.repo
      .createQueryBuilder('account')
      .leftJoinAndSelect('account.customer', 'customer')
      .leftJoinAndSelect('account.branch', 'branch')
      .leftJoinAndSelect('account.bank', 'bank');

    // `accounting` is a PLATFORM_RESTRICTED_RESOURCE — a platform caller
    // only reaches this method under an active SupportAccessGrant;
    // resolveGrantedBankScope requires filters.bankId to be present and
    // cross-checks it against that grant, so an omitted filter can never
    // mean "every bank's accounts" here.
    const scopedBankId = TenantScope.isPlatformUser(user)
      ? TenantScope.resolveGrantedBankScope(user, filters.bankId)
      : user.bankId;
    query.where('account.bankId = :bankId', { bankId: scopedBankId });

    if (filters.branchId)
      query.andWhere('account.branchId = :branchId', {
        branchId: filters.branchId,
      });
    if (filters.accountType)
      query.andWhere('account.accountType = :accountType', {
        accountType: filters.accountType,
      });
    if (filters.status)
      query.andWhere('account.status = :status', { status: filters.status });
    if (filters.search) {
      const term = `%${filters.search.trim()}%`;
      query.andWhere(
        '(account.accountNumber ILIKE :term OR customer.firstName ILIKE :term OR customer.lastName ILIKE :term)',
        { term },
      );
    }

    const [data, total] = await query
      .orderBy('account.createdAt', 'DESC')
      .skip(filters.offset)
      .take(filters.limit)
      .getManyAndCount();

    return { data, total };
  }

  /** Global "all transactions" surface — same platform/bank-wide scoping as findAllGlobal(). */
  async getAllTransactionsGlobal(
    user: UserEntity,
    filters: {
      limit: number;
      offset: number;
      search?: string;
      type?: string;
      bankId?: string;
      branchId?: string;
      dateFrom?: string;
      dateTo?: string;
    },
  ): Promise<{ data: TransactionEntity[]; total: number }> {
    this.assertValidDateString(filters.dateFrom, 'dateFrom');
    this.assertValidDateString(filters.dateTo, 'dateTo');
    const query = this.txnRepo
      .createQueryBuilder('txn')
      .leftJoinAndSelect('txn.account', 'account')
      .leftJoinAndSelect('account.customer', 'customer')
      .leftJoinAndSelect('account.branch', 'branch')
      .leftJoinAndSelect('account.bank', 'bank');

    // `accounting` is a PLATFORM_RESTRICTED_RESOURCE — same reasoning as
    // findAllGlobal() above.
    const scopedTxnBankId = TenantScope.isPlatformUser(user)
      ? TenantScope.resolveGrantedBankScope(user, filters.bankId)
      : user.bankId;
    query.where('txn.bankId = :bankId', { bankId: scopedTxnBankId });

    if (filters.branchId)
      query.andWhere('account.branchId = :branchId', {
        branchId: filters.branchId,
      });
    if (filters.type)
      query.andWhere('txn.type = :type', { type: filters.type });
    // dateTo is exclusive — see getBranchTransactions for why (matches the
    // dashboard chart's bucketEnd boundary).
    if (filters.dateFrom)
      query.andWhere('txn.createdAt >= :dateFrom', {
        dateFrom: filters.dateFrom,
      });
    if (filters.dateTo)
      query.andWhere('txn.createdAt < :dateTo', { dateTo: filters.dateTo });
    if (filters.search) {
      const term = `%${filters.search.trim()}%`;
      query.andWhere(
        `(txn.transactionNumber ILIKE :term OR account.accountNumber ILIKE :term
          OR customer.firstName ILIKE :term OR customer.lastName ILIKE :term)`,
        { term },
      );
    }

    const [data, total] = await query
      .orderBy('txn.createdAt', 'DESC')
      .skip(filters.offset)
      .take(filters.limit)
      .getManyAndCount();

    return { data, total };
  }

  async findOne(
    bankId: string,
    branchId: string,
    customerId: string,
    accountId: string,
    user: UserEntity,
  ): Promise<AccountEntity> {
    this.assertScope(user, bankId, branchId);
    // No explicit `select` here — TypeORM treats any `select` object as a
    // whitelist of the WHOLE query, not just these relations, which would
    // silently drop every other account column (accountNumber, balance,
    // status, ...). Loading creator/updater's full UserEntity is safe: the
    // global AuditIdentityInterceptor trims/masks it before it ever reaches
    // the response.
    const account = await this.repo.findOne({
      where: { id: accountId, bankId, branchId, customerId },
      relations: ['branch', 'customer', 'creator', 'updater'],
    });
    if (!account) throw new CodedNotFoundException('ACCOUNTS.NOT_FOUND', 'Account not found.');
    return account;
  }

  /** Same as findOne(), but with the live (unpersisted) FD/RD accrued-interest
   * preview attached — for the GET route only. */
  async findOneWithPreview(
    bankId: string,
    branchId: string,
    customerId: string,
    accountId: string,
    user: UserEntity,
  ): Promise<AccountEntity> {
    const account = await this.findOne(
      bankId,
      branchId,
      customerId,
      accountId,
      user,
    );
    return this.attachDisplayExtras(account) as any;
  }

  async create(
    bankId: string,
    branchId: string,
    customerId: string,
    dto: CreateAccountDto,
    user: UserEntity,
  ): Promise<AccountEntity> {
    this.assertScope(user, bankId, branchId);

    // 🛡️ Bank+branch operational gate — account creation had NO enforcement
    // here at all before the 2026-08 deployment redesign (only tenant-scope
    // authorization via assertScope() above). Reuses the dataSource.manager
    // pattern already established elsewhere in this file (line ~76) to
    // reach BankEntity/BranchEntity without this module importing
    // BanksModule/BranchesModule.
    const [bank, branch] = await Promise.all([
      this.dataSource.manager.findOne(BankEntity, { where: { id: bankId } }),
      this.dataSource.manager.findOne(BranchEntity, { where: { id: branchId } }),
    ]);
    if (!bank) {
      throw new CodedNotFoundException('ACCOUNTS.BANK_NOT_FOUND', 'Parent bank was not found.');
    }
    if (!branch) {
      throw new CodedNotFoundException('ACCOUNTS.BRANCH_NOT_FOUND', 'Branch was not found.');
    }
    BankDeployment.assertBranchOperational(bank, branch);

    // 🛡️ See BankDeployment.assertBranchStaffed()'s own doc comment — a
    // branch's activation is permanent even after it loses all its staff,
    // so this is checked separately from assertBranchOperational() above.
    const activeStaffCount = await this.dataSource.manager.count(UserEntity, {
      where: { branchId: branch.id, isActive: true },
    });
    BankDeployment.assertBranchStaffed(branch, activeStaffCount > 0);

    const customer = await this.assertCustomerExists(
      bankId,
      branchId,
      customerId,
    );

    if (customer.kycStatus !== KycStatus.VERIFIED) {
      throw new CodedBadRequestException(
        'ACCOUNTS.KYC_NOT_VERIFIED',
        `Account Opening Blocked: Customer's KYC is ${customer.kycStatus}. An account cannot be opened until KYC is verified.`,
        { kycStatus: customer.kycStatus },
      );
    }

    let product: AccountProductEntity | null = null;
    let isSeniorCitizen = false;
    if (dto.productId) {
      product = await this.productRepo.findOne({
        where: [
          { id: dto.productId, bankId },
          { id: dto.productId, bankId: null as any },
        ],
      });
      if (!product) {
        throw new CodedNotFoundException(
          'ACCOUNTS.PRODUCT_NOT_FOUND',
          'Selected account product was not found for this bank.',
        );
      }
      if (!product.isActive) {
        throw new CodedBadRequestException(
          'ACCOUNTS.PRODUCT_DISABLED',
          `Cannot open an account under a disabled product (${product.productName}).`,
          { productName: product.productName },
        );
      }

      // One ACTIVE account per product, per customer — a second "Prime Savings
      // Account" for the same person is almost always a mis-click, not intent.
      // Blocked only while the earlier one is still ACTIVE: once it's closed,
      // frozen, dormant, etc. the same product is free to be opened again.
      const duplicate = await this.repo.findOne({
        where: {
          customerId,
          productId: dto.productId,
          status: AccountStatus.ACTIVE,
        },
      });
      if (duplicate) {
        throw new CodedConflictException(
          'ACCOUNTS.DUPLICATE_ACTIVE_PRODUCT',
          `This customer already has an active account under this product (${duplicate.accountNumber}). Close or freeze it first if you need to open another one against the same product.`,
          { accountNumber: duplicate.accountNumber },
        );
      }

      // Eligibility gate — a product marked senior-citizen-only can't be
      // opened for a customer under 60.
      const age = Math.floor(
        (Date.now() - new Date(customer.dateOfBirth).getTime()) /
          (365.25 * 86400000),
      );
      isSeniorCitizen = age >= 60;
      if (product.seniorCitizenOnly && !isSeniorCitizen) {
        throw new CodedBadRequestException(
          'ACCOUNTS.SENIOR_CITIZEN_ONLY',
          `${product.productName} is restricted to senior citizens (60+). This customer is ${age}.`,
          { productName: product.productName, age },
        );
      }
      if (product.nriOnly && !customer.isNRI) {
        throw new CodedBadRequestException(
          'ACCOUNTS.NRI_ONLY',
          `${product.productName} is restricted to NRI customers.`,
          { productName: product.productName },
        );
      }
    }

    // Generate account number from number range (SAVINGS type)
    const accountNumberType = `ACCOUNT_${dto.accountType}`;
    let accountNumber: string;
    try {
      accountNumber = await this.nrService.getNextNumber(
        bankId,
        accountNumberType,
      );
    } catch {
      // Fallback: try generic SAVINGS range or generate one
      try {
        accountNumber = await this.nrService.getNextNumber(bankId, 'SAVINGS');
      } catch {
        // Last resort: timestamp-based number
        accountNumber = `${Date.now()}`.slice(-14);
      }
    }

    // Terms below are set authoritatively FROM THE PRODUCT (not trusted from
    // dto) whenever one is selected — the frontend already patches these
    // into its form for a good live preview, but a client is never the
    // source of truth for what a product actually charges/allows; mirrors
    // how loan disbursement fee/share-credit are always server-recomputed
    // rather than trusting whatever the caller sent.
    const productTerms = product
      ? {
          interestRate:
            isSeniorCitizen && product.seniorCitizenExtraRate
              ? Number(
                  (
                    Number(product.interestRate ?? 0) +
                    Number(product.seniorCitizenExtraRate)
                  ).toFixed(4),
                )
              : product.interestRate,
          interestRateType: product.interestRateType,
          interestPayoutFreq: product.interestPayoutFreq,
          compoundingFreq: product.compoundingFreq,
          accrualTimingMode: product.accrualTimingMode,
          minimumBalance: product.minimumBalance,
          maximumBalance: product.maximumBalance,
          minimumOpeningAmount: product.minimumOpeningAmount,
          dailyWithdrawalLimit: product.dailyWithdrawalLimit,
          atmDailyLimit: product.atmDailyLimit,
          onlineTxnDailyLimit: product.onlineTxnDailyLimit,
        }
      : {};

    const openedAt = dto.openedAt ? new Date(dto.openedAt) : new Date();

    // FD/RD only: the frontend collects a maturity DATE, not a tenure in
    // months, so this derives the term length DepositRenewalService needs to
    // know how long to auto-renew for later — whole months between opening
    // and maturity, rounded to the nearest month rather than floored, so a
    // maturity date landing a day or two either side of an exact month
    // boundary still resolves to the intended round-number tenure.
    let tenureMonths: number | null = null;
    if (RENEWABLE_DEPOSIT_TYPES.includes(dto.accountType) && dto.maturityDate) {
      const maturity = new Date(dto.maturityDate);
      const wholeMonths =
        (maturity.getFullYear() - openedAt.getFullYear()) * 12 +
        (maturity.getMonth() - openedAt.getMonth());
      const dayAdjustment = maturity.getDate() >= openedAt.getDate() ? 0 : -1;
      tenureMonths = Math.max(1, Math.round(wholeMonths + dayAdjustment));
      // Mirrors the loan side's tenure gate (maker-checker.service.ts) —
      // previously only enforced by the simulation preview and the
      // frontend's live-clamping, never by the real account-opening path.
      if (product?.minTenureMonths != null && tenureMonths < product.minTenureMonths) {
        throw new CodedBadRequestException(
          'ACCOUNTS.TENURE_BELOW_MINIMUM',
          `${product.productName} requires a minimum tenure of ${product.minTenureMonths} months. Requested: ${tenureMonths}.`,
          { productName: product.productName, min: product.minTenureMonths, requested: tenureMonths },
        );
      }
      if (product?.maxTenureMonths != null && tenureMonths > product.maxTenureMonths) {
        throw new CodedBadRequestException(
          'ACCOUNTS.TENURE_ABOVE_MAXIMUM',
          `${product.productName} allows a maximum tenure of ${product.maxTenureMonths} months. Requested: ${tenureMonths}.`,
          { productName: product.productName, max: product.maxTenureMonths, requested: tenureMonths },
        );
      }
    }

    // Opening deposit — the lump-sum principal funded in at the moment of
    // creation. Required for FD/RD (see RENEWABLE_DEPOSIT_TYPES: a Fixed
    // Deposit's whole reason for existing is a known principal locked in for
    // a fixed term; there's no real-world "open it empty, fund it later"
    // variant of that product). Optional for every other type — a Savings/
    // Current account can still open at ₹0 and be funded whenever, exactly
    // as before this field existed.
    const openingDeposit = Number(dto.openingDeposit) || 0;
    if (RENEWABLE_DEPOSIT_TYPES.includes(dto.accountType) && openingDeposit <= 0) {
      throw new CodedBadRequestException(
        'ACCOUNTS.OPENING_DEPOSIT_REQUIRED',
        `${product?.productName ?? 'This deposit product'} requires an opening deposit amount to be provided — a Fixed/Recurring Deposit cannot be opened without its principal.`,
        { productName: product?.productName ?? 'This deposit product' },
      );
    }
    if (openingDeposit > 0) {
      // Same rules postTransaction() enforces on an account's first-ever
      // credit — checked here too so a bad amount is rejected up front
      // instead of creating the account and only then failing to fund it.
      if (
        productTerms.minimumOpeningAmount != null &&
        openingDeposit < Number(productTerms.minimumOpeningAmount)
      ) {
        throw new CodedBadRequestException(
          'ACCOUNTS.OPENING_DEPOSIT_BELOW_MINIMUM',
          `This account's product requires a minimum opening deposit of ₹${productTerms.minimumOpeningAmount}. Requested: ₹${openingDeposit}.`,
          { min: productTerms.minimumOpeningAmount, requested: openingDeposit },
        );
      }
      if (
        productTerms.maximumBalance != null &&
        openingDeposit > Number(productTerms.maximumBalance)
      ) {
        throw new CodedBadRequestException(
          'ACCOUNTS.OPENING_DEPOSIT_ABOVE_MAXIMUM',
          `This account's product caps the balance at ₹${productTerms.maximumBalance}. Requested opening deposit: ₹${openingDeposit}.`,
          { max: productTerms.maximumBalance, requested: openingDeposit },
        );
      }
    }

    // Inherit IFSC + MICR from branch
    const account = this.repo.create({
      ...dto,
      ...productTerms,
      accountNumber,
      bankId,
      branchId,
      customerId,
      currency: dto.currency ?? customer.metadata?.['currency'] ?? 'INR',
      currentBalance: openingDeposit,
      availableBalance: openingDeposit,
      lienAmount: 0,
      openedAt,
      tenureMonths,
      lastTransactionDate: openingDeposit > 0 ? openedAt : null,
      nomineeRegistered: dto.nomineeRegistered ?? !!dto.nomineeName,
      createdBy: user.id,
      updatedBy: user.id,
    });

    // Account row + its opening-deposit transaction are created atomically —
    // a caller (or the DB) should never be able to observe an account that
    // exists but is short its funding, or a "phantom" transaction against an
    // account that doesn't exist.
    // runInTransaction() joins the ambient per-request transaction
    // TenantTransactionInterceptor already opened (see its doc comment) —
    // `this.dataSource.manager` inside it resolves to that SAME
    // transactional manager rather than opening a second connection.
    const saved = await runInTransaction(async () => {
      const manager = this.dataSource.manager;
      const savedAccount = await manager.save(AccountEntity, account);
      if (openingDeposit > 0) {
        const txn = new TransactionEntity();
        txn.accountId = savedAccount.id;
        txn.bankId = bankId;
        txn.transactionNumber = generateReference('TXN');
        txn.type = 'CREDIT' as any;
        txn.amount = openingDeposit;
        txn.note = 'Opening deposit';
        txn.channel = TransactionChannel.BRANCH;
        txn.valueDate = openedAt;
        txn.runningBalanceSnapshot = openingDeposit;
        txn.createdBy = user.id;
        txn.updatedBy = user.id;
        await manager.save(TransactionEntity, txn);
      }
      return savedAccount;
    });

    this.logger.log(
      `[ACCOUNT_OPENED] ${saved.accountNumber} (${saved.accountType}) for Customer ${customerId} by ${user.email}` +
        (openingDeposit > 0 ? ` | Opening deposit: ₹${openingDeposit}` : ''),
    );
    return saved;
  }

  async update(
    bankId: string,
    branchId: string,
    customerId: string,
    accountId: string,
    dto: UpdateAccountDto,
    user: UserEntity,
  ): Promise<AccountEntity> {
    this.assertScope(user, bankId, branchId);
    const account = await this.findOne(
      bankId,
      branchId,
      customerId,
      accountId,
      user,
    );

    // 🛡️ EDIT-LOCK GUARD: someone else has this account open for editing
    // right now. (No frontend edit form uses this route yet — wired for
    // defense in depth so it's already correct if/when one is added.)
    await this.recordLockService.checkLock(
      'accounts',
      accountId,
      user,
      account.accountNumber,
    );

    if (account.status === AccountStatus.CLOSED)
      throw new CodedBadRequestException('ACCOUNTS.CANNOT_MODIFY_CLOSED', 'Cannot modify a closed account.');

    Object.assign(account, {
      ...dto,
      nomineeRegistered:
        dto.nomineeRegistered ??
        (dto.nomineeName ? true : account.nomineeRegistered),
      updatedBy: user.id,
    });
    // findOne() above now loads the `updater` relation; left attached,
    // save() derives updated_by's FK from that STALE object instead of the
    // updatedBy scalar just set (same bug class fixed in Banks/Branches/
    // Roles/Customers).
    delete (account as any).updater;
    const saved = await this.repo.save(account);
    await this.recordLockService.release('accounts', accountId, user);
    return saved;
  }

  async updateStatus(
    bankId: string,
    branchId: string,
    customerId: string,
    accountId: string,
    dto: UpdateAccountStatusDto,
    user: UserEntity,
  ): Promise<AccountEntity> {
    this.assertScope(user, bankId, branchId);
    const account = await this.findOne(
      bankId,
      branchId,
      customerId,
      accountId,
      user,
    );

    if (
      account.status === AccountStatus.CLOSED &&
      dto.status !== AccountStatus.CLOSED
    )
      throw new CodedBadRequestException('ACCOUNTS.CANNOT_REOPEN_CLOSED', 'Cannot reopen a closed account.');

    // Real-world banking rule: an account can only be closed once its balance
    // is paid out — never with money still sitting in it. The teller withdraws
    // (Debit) or transfers out the remaining balance first, then closes.
    if (
      dto.status === AccountStatus.CLOSED &&
      Number(account.availableBalance) !== 0
    ) {
      throw new CodedBadRequestException(
        'ACCOUNTS.CANNOT_CLOSE_WITH_BALANCE',
        `Cannot close this account — it still has an available balance of ₹${account.availableBalance}. Debit or transfer out the remaining balance first, then close it.`,
        { availableBalance: account.availableBalance },
      );
    }

    account.status = dto.status;
    account.statusReasonCode = dto.statusReasonCode ?? null;
    account.freezeReference = dto.freezeReference ?? null;
    account.updatedBy = user.id;

    if (dto.status === AccountStatus.CLOSED) {
      account.closedAt = new Date();
    }

    // Same stale-relation fix as update() above.
    delete (account as any).updater;
    const saved = await this.repo.save(account);
    this.logger.warn(
      `[ACCOUNT_STATUS] ${account.accountNumber} → ${dto.status} by ${user.email}`,
    );
    return saved;
  }

  /**
   * Renew a matured FD/RD at a new rate/tenure — the manual, branch-staff-
   * triggered counterpart to DepositRenewalService's automatic job. Both
   * paths call the exact same renewDeposit() (interest-realization.util.ts)
   * so a manual renewal and an automatic one always apply identical rules:
   * interest realized as of the ORIGINAL maturity date (not today), new term
   * starting the day after maturity (not today) so a late manual renewal
   * never costs the customer any days of interest.
   */
  async renew(
    bankId: string,
    branchId: string,
    customerId: string,
    accountId: string,
    dto: RenewDepositDto,
    user: UserEntity,
  ): Promise<AccountEntity> {
    this.assertScope(user, bankId, branchId);
    const account = await this.findOne(
      bankId,
      branchId,
      customerId,
      accountId,
      user,
    );

    if (!RENEWABLE_DEPOSIT_TYPES.includes(account.accountType)) {
      throw new CodedBadRequestException(
        'ACCOUNTS.NOT_RENEWABLE_TYPE',
        `Only Fixed/Recurring Deposit accounts can be renewed (this is a ${account.accountType} account).`,
        { accountType: account.accountType },
      );
    }
    if (account.status !== AccountStatus.ACTIVE) {
      throw new CodedBadRequestException(
        'ACCOUNTS.CANNOT_RENEW_STATUS',
        `Cannot renew an account with status: ${account.status}.`,
        { status: account.status },
      );
    }
    const now = new Date();
    const maturityDate = account.maturityDate
      ? new Date(account.maturityDate)
      : null;
    if (!maturityDate || maturityDate.getTime() > now.getTime()) {
      throw new CodedBadRequestException(
        'ACCOUNTS.NOT_YET_MATURED',
        `This account has not matured yet (maturity date: ${maturityDate ? toLocalDateString(maturityDate) : 'not set'}). It can only be renewed on or after maturity.`,
        { maturityDate: maturityDate ? toLocalDateString(maturityDate) : 'not set' },
      );
    }

    const result = await runInTransaction(() =>
      renewDeposit(
        this.dataSource.manager,
        account,
        dto.newInterestRate,
        dto.newTenureMonths,
        user.id,
      ),
    );

    this.logger.log(
      `[ACCOUNT_RENEWED] ${account.accountNumber} renewed at ${dto.newInterestRate}% for ${dto.newTenureMonths}mo ` +
        `(effective ${toLocalDateString(result.renewalStartDate)}) by ${user.email}`,
    );

    // Transparency: the account's own creator (typically the branch staff who
    // opened it, or a prior renewal's actor) gets notified even though this
    // was a manual action they themselves may not have performed — e.g. a
    // different staff member renewing on their colleague's customer. notify()
    // no-ops silently when recipientId === actorId, so the common case of
    // renewing your own customer's deposit doesn't self-notify.
    if (account.createdBy) {
      await this.notificationsService.notify(
        account.createdBy,
        {
          type: 'DEPOSIT_RENEWED',
          title: 'Deposit renewed',
          message: `${account.accountNumber} was renewed to ${dto.newInterestRate}% until ${toLocalDateString(result.newMaturityDate)}.`,
          link: `/branch/accounts/${account.id}`,
        },
        user.id,
      );
    }

    return account;
  }

  async remove(
    bankId: string,
    branchId: string,
    customerId: string,
    accountId: string,
    user: UserEntity,
  ): Promise<{ message: string }> {
    this.assertScope(user, bankId, branchId);
    const account = await this.findOne(
      bankId,
      branchId,
      customerId,
      accountId,
      user,
    );

    if (account.currentBalance !== 0)
      throw new CodedBadRequestException(
        'ACCOUNTS.CANNOT_DELETE_NONZERO_BALANCE',
        'Cannot delete an account with non-zero balance. Close it first.',
      );
    if (account.status !== AccountStatus.CLOSED)
      throw new CodedBadRequestException('ACCOUNTS.MUST_BE_CLOSED_BEFORE_DELETE', 'Account must be CLOSED before deletion.');

    // 🛡️ Transaction history is regulatory retention data — an account that
    // ever posted so much as one transaction must never be hard-deleted (it
    // stays CLOSED forever instead). Without this check, TransactionEntity's
    // RESTRICT FK on accountId would throw a raw, unhandled DB error instead
    // of a friendly one — this is a real, everyday deletion path (any
    // erroneously-opened CLOSED zero-balance account), not an edge case.
    const txnCount = await this.txnRepo.count({ where: { accountId } });
    if (txnCount > 0) {
      throw new CodedBadRequestException(
        'ACCOUNTS.HAS_TRANSACTIONS',
        `Cannot delete this account — it has ${txnCount} transaction(s) on record, which must be retained. Leave it CLOSED instead of deleting it.`,
        { count: txnCount },
      );
    }

    try {
      await this.repo.remove(account);
    } catch (error: any) {
      if (error?.code === '23503') {
        throw new CodedBadRequestException(
          'ACCOUNTS.REFERENCED_BY_OTHER_RECORDS',
          'Cannot delete this account — other records still reference it.',
        );
      }
      throw error;
    }
    this.logger.warn(
      `[ACCOUNT_DELETED] ${account.accountNumber} deleted by ${user.email}`,
    );
    return codedMessage('ACCOUNTS.DELETED', `Account ${account.accountNumber} deleted.`, { accountNumber: account.accountNumber });
  }

  async postTransaction(
    bankId: string,
    branchId: string,
    customerId: string,
    accountId: string,
    dto: CreateTransactionDto,
    user: UserEntity,
  ): Promise<TransactionEntity> {
    this.assertScope(user, bankId, branchId);

    // Whole balance-check → balance-mutate → transaction-insert sequence
    // runs inside one DB transaction, with the account row pessimistic-write
    // locked for its duration — closes a real race: two concurrent DEBITs on
    // the same account could previously both read the same starting balance
    // (findOne() with no lock), both pass the "sufficient balance" check,
    // and both post, taking the account negative past its actual drawing
    // power. It also guarantees the balance update and its transaction
    // record are never observed apart (a crash between the two separate
    // .save() calls this used to make would have silently left a changed
    // balance with no corresponding ledger entry).
    // Joins the ambient per-request transaction (see the doc comment on the
    // first conversion in this file) — the pessimistic lock below is now
    // held for the rest of the request's transaction lifetime rather than
    // just this brief operation, which is the correct, intended effect of
    // folding this into one consistent per-request transaction.
    return runInTransaction(async () => {
      const manager = this.dataSource.manager;
      // No `relations` here deliberately — Postgres can't combine `FOR
      // UPDATE` with the outer-join/DISTINCT query TypeORM generates once
      // relations are requested (raised a 500 in testing). This method never
      // reads account.branch/account.customer, only findOne()'s generic
      // version (used by other callers) needs them.
      const account = await manager.findOne(AccountEntity, {
        where: { id: accountId, bankId, branchId, customerId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!account) throw new CodedNotFoundException('ACCOUNTS.NOT_FOUND', 'Account not found.');

      if (account.status !== AccountStatus.ACTIVE)
        throw new CodedBadRequestException(
          'ACCOUNTS.CANNOT_TRANSACT_STATUS',
          `Cannot transact on an account with status: ${account.status}.`,
          { status: account.status },
        );

      const amount = Number(dto.amount);

      // Deposit interest is only ever computed live (no cron) — realize it
      // into the real balance the moment something actually touches the
      // account, so a withdrawal is always evaluated against the account's
      // true current value, not a stale principal-only figure. Mirrors
      // exactly how loan repayments realize accrued interest before
      // allocating a payment. Covers every interest-bearing type (savings
      // included, not just FD/RD).
      if (INTEREST_BEARING_ACCOUNT_TYPES.includes(account.accountType)) {
        await realizeDepositInterestCore(manager, account, user.id, 'Interest credited');
      }

      const balanceBeforeTxn = Number(account.availableBalance);
      const channel =
        (dto.channel as TransactionChannel) ?? TransactionChannel.BRANCH;

      if (dto.type === 'DEBIT') {
        // Overdraft/sanction limit — set from the product's overdraftLimit
        // when the account was opened (customer-accounts.component.ts
        // auto-fills it, accepted as-is by create() below). Previously
        // collected end-to-end (product config → account field → statement's
        // "Drawing Power" line) but never actually consulted here, so an
        // account configured with an overdraft facility was blocked at ₹0
        // exactly like one without. A DEBIT may now draw the balance negative,
        // down to -overdraftLimit.
        const overdraftLimit = Number(account.overdraftLimit) || 0;
        const drawingPower = Number(account.availableBalance) + overdraftLimit;
        if (amount > drawingPower)
          throw overdraftLimit > 0
            ? new CodedBadRequestException(
                'ACCOUNTS.INSUFFICIENT_BALANCE_WITH_OVERDRAFT',
                `Insufficient balance. Available: ₹${account.availableBalance} + ₹${overdraftLimit} overdraft = ₹${drawingPower} drawing power, Requested: ₹${amount}.`,
                { available: account.availableBalance, overdraftLimit, drawingPower, requested: amount },
              )
            : new CodedBadRequestException(
                'ACCOUNTS.INSUFFICIENT_BALANCE',
                `Insufficient balance. Available: ₹${account.availableBalance}, Requested: ₹${amount}.`,
                { available: account.availableBalance, requested: amount },
              );

        // Product-configured limits — snapshotted onto the account at open
        // time (see create()). Summed against TODAY's already-posted DEBITs
        // so these are real daily caps, not per-transaction ones.
        if (
          Number(account.dailyWithdrawalLimit) > 0 ||
          Number(account.atmDailyLimit) > 0 ||
          Number(account.onlineTxnDailyLimit) > 0
        ) {
          const todayStart = new Date();
          todayStart.setHours(0, 0, 0, 0);
          const todaysDebits = await manager.find(TransactionEntity, {
            where: {
              accountId,
              type: 'DEBIT' as any,
              valueDate: MoreThanOrEqual(todayStart),
            },
          });
          const todaysTotal = todaysDebits.reduce(
            (s, t) => s + Number(t.amount),
            0,
          );
          if (
            Number(account.dailyWithdrawalLimit) > 0 &&
            todaysTotal + amount > Number(account.dailyWithdrawalLimit)
          ) {
            throw new CodedBadRequestException(
              'ACCOUNTS.DAILY_WITHDRAWAL_LIMIT_EXCEEDED',
              `Daily withdrawal limit exceeded. Limit: ₹${account.dailyWithdrawalLimit}, already withdrawn today: ₹${todaysTotal.toFixed(2)}, requested: ₹${amount}.`,
              { limit: account.dailyWithdrawalLimit, withdrawnToday: todaysTotal.toFixed(2), requested: amount },
            );
          }
          const channelLimit =
            channel === TransactionChannel.ATM
              ? Number(account.atmDailyLimit)
              : channel === TransactionChannel.ONLINE
                ? Number(account.onlineTxnDailyLimit)
                : null;
          if (channelLimit != null && channelLimit > 0) {
            const todaysChannelTotal = todaysDebits
              .filter((t) => t.channel === channel)
              .reduce((s, t) => s + Number(t.amount), 0);
            if (todaysChannelTotal + amount > channelLimit) {
              throw new CodedBadRequestException(
                'ACCOUNTS.DAILY_CHANNEL_LIMIT_EXCEEDED',
                `Daily ${channel} limit exceeded. Limit: ₹${channelLimit}, already used today: ₹${todaysChannelTotal.toFixed(2)}, requested: ₹${amount}.`,
                { channel, limit: channelLimit, usedToday: todaysChannelTotal.toFixed(2), requested: amount },
              );
            }
          }
        }

        account.currentBalance = Number(
          (Number(account.currentBalance) - amount).toFixed(2),
        );
        account.availableBalance = Number(
          (Number(account.availableBalance) - amount).toFixed(2),
        );
      } else {
        if (
          account.maximumBalance != null &&
          Number(account.currentBalance) + amount > Number(account.maximumBalance)
        ) {
          throw new CodedBadRequestException(
            'ACCOUNTS.BALANCE_CAP_EXCEEDED',
            `This account's product caps the balance at ₹${account.maximumBalance}. Current: ₹${account.currentBalance}, deposit would exceed the cap by ₹${(Number(account.currentBalance) + amount - Number(account.maximumBalance)).toFixed(2)}.`,
            { max: account.maximumBalance, current: account.currentBalance, excessBy: (Number(account.currentBalance) + amount - Number(account.maximumBalance)).toFixed(2) },
          );
        }
        // Only the account's very first-ever funding must clear the product's
        // configured minimum opening amount — a ₹0-balance account is always
        // either brand new or has since been fully drawn down, and either way
        // this is the moment that matters for the rule.
        if (
          Number(account.currentBalance) === 0 &&
          account.minimumOpeningAmount != null &&
          amount < Number(account.minimumOpeningAmount)
        ) {
          throw new CodedBadRequestException(
            'ACCOUNTS.MINIMUM_OPENING_DEPOSIT_NOT_MET',
            `This account's product requires a minimum opening deposit of ₹${account.minimumOpeningAmount}. Requested: ₹${amount}.`,
            { min: account.minimumOpeningAmount, requested: amount },
          );
        }
        account.currentBalance = Number(
          (Number(account.currentBalance) + amount).toFixed(2),
        );
        account.availableBalance = Number(
          (Number(account.availableBalance) + amount).toFixed(2),
        );
      }

      account.lastTransactionDate = new Date();
      account.updatedBy = user.id;
      await manager.save(account);

      // Non-maintenance penalty — charged once, the moment a DEBIT crosses the
      // account BELOW its configured MAB (not on every subsequent transaction
      // while it stays below, and not on a CREDIT that doesn't fix it). Product
      // is looked up live here rather than snapshotted onto the account since
      // this only runs on the (rare) threshold-crossing transaction, not the
      // hot path every transaction takes.
      if (
        dto.type === 'DEBIT' &&
        Number(account.minimumBalance) > 0 &&
        balanceBeforeTxn >= Number(account.minimumBalance) &&
        Number(account.availableBalance) < Number(account.minimumBalance) &&
        account.productId
      ) {
        const product = await manager.findOne(AccountProductEntity, {
          where: { id: account.productId },
        });
        if (
          product &&
          product.penaltyChargeType &&
          product.penaltyChargeType !== 'NONE' &&
          Number(product.penaltyChargeValue) > 0
        ) {
          const shortfall =
            Number(account.minimumBalance) - Number(account.availableBalance);
          const penalty =
            product.penaltyChargeType === 'FLAT'
              ? Number(product.penaltyChargeValue)
              : Number(
                  (
                    shortfall *
                    (Number(product.penaltyChargeValue) / 100)
                  ).toFixed(2),
                );
          if (penalty > 0) {
            account.currentBalance = Number(
              (Number(account.currentBalance) - penalty).toFixed(2),
            );
            account.availableBalance = Number(
              (Number(account.availableBalance) - penalty).toFixed(2),
            );
            await manager.save(account);
            const penaltyTxn = new TransactionEntity();
            penaltyTxn.accountId = accountId;
            penaltyTxn.bankId = bankId;
            penaltyTxn.transactionNumber = generateReference('TXN');
            penaltyTxn.type = 'DEBIT' as any;
            penaltyTxn.amount = penalty;
            penaltyTxn.note = `Non-maintenance penalty — balance fell below the ₹${account.minimumBalance} MAB.`;
            penaltyTxn.channel = TransactionChannel.BRANCH;
            penaltyTxn.valueDate = new Date();
            penaltyTxn.runningBalanceSnapshot = account.currentBalance;
            penaltyTxn.createdBy = user.id;
            penaltyTxn.updatedBy = user.id;
            await manager.save(penaltyTxn);
            this.logger.log(
              `[MAB_PENALTY] ₹${penalty} charged on ${account.accountNumber} — balance ₹${account.availableBalance} below MAB ₹${account.minimumBalance}`,
            );
          }
        }
      }

      // Transaction references are purely a display/lookup convenience (see
      // TransactionEntity.transactionNumber) — not a gapless audited sequence
      // the way CIF/loan/account numbers are. Generating it via
      // NumberRangeService would take a pessimistic-write lock on one shared
      // counter row per bank on every single posted transaction — the
      // highest-volume call in the app — serializing concurrent tellers
      // against each other for no real benefit. A lock-free reference avoids
      // that hot-row contention entirely.
      const transactionNumber = generateReference('TXN');

      const txn = new TransactionEntity();
      txn.accountId = accountId;
      txn.bankId = bankId;
      txn.transactionNumber = transactionNumber;
      txn.type = dto.type as any;
      txn.amount = amount;
      txn.note = dto.note ?? null;
      txn.reference = dto.reference ?? null;
      txn.channel = (dto.channel as any) ?? TransactionChannel.BRANCH;
      txn.valueDate = dto.valueDate ? new Date(dto.valueDate) : new Date();
      txn.runningBalanceSnapshot = account.currentBalance;
      txn.createdBy = user.id;
      txn.updatedBy = user.id;

      const saved = await manager.save(txn);
      this.logger.log(
        `[TXN] ${dto.type} ₹${amount} on ${account.accountNumber} by ${user.email} | Bal: ${account.currentBalance}`,
      );
      return saved;
    });
  }

  /**
   * Manual "Calculate & Apply Interest" — the always-available fallback for
   * whenever no automatic schedule (platform or bank tier — see
   * InterestCreditingService) covers this account. Reachable by anyone who
   * already holds Credit/Debit rights on this page (accounting:create/update
   * — same gate, not the 'system-jobs' one, so Branch Staff can use it too;
   * they're the ones actually handling these accounts for customers).
   *
   * Always recomputes fresh server-side — never trusts whatever
   * account-detail's live preview last showed, exactly like every other
   * persist path in this file. No-ops cleanly (type: 'NONE') if nothing is
   * due right now rather than erroring, so the frontend can show a plain
   * "nothing to apply" result instead of a failure.
   */
  async applyInterest(
    bankId: string,
    branchId: string,
    customerId: string,
    accountId: string,
    user: UserEntity,
  ): Promise<{
    type: 'DEPOSIT' | 'LOAN' | 'NONE';
    amountApplied: number;
    newBalance?: number;
    newInterestOutstanding?: number;
  }> {
    this.assertScope(user, bankId, branchId);
    const account = await this.findOne(
      bankId,
      branchId,
      customerId,
      accountId,
      user,
    );

    if (INTEREST_BEARING_ACCOUNT_TYPES.includes(account.accountType)) {
      if (account.status !== AccountStatus.ACTIVE) {
        throw new CodedBadRequestException(
          'ACCOUNTS.CANNOT_APPLY_INTEREST_STATUS',
          `Cannot apply interest to an account with status: ${account.status}.`,
          { status: account.status },
        );
      }
      const credited = await this.realizeDepositInterest(
        account,
        user,
        'Interest credited (manual)',
      );
      return {
        type: 'DEPOSIT',
        amountApplied: credited,
        newBalance: Number(account.currentBalance),
      };
    }

    const loanRepo = this.dataSource.getRepository(LoanApplicationEntity);
    const loan = await loanRepo.findOne({
      where: { loanAccountId: account.id },
    });
    if (
      loan &&
      loan.status === 'DISBURSED' &&
      loan.principalOutstanding != null
    ) {
      const result = await realizeLoanAccrual(
        this.dataSource.manager,
        loan,
        user.id,
      );
      if (result.amountApplied > 0) {
        this.logger.log(
          `[LOAN_INTEREST_APPLIED] ₹${result.amountApplied} on loan ${loan.id} (account ${account.accountNumber}) by ${user.email}`,
        );
      }
      return {
        type: 'LOAN',
        amountApplied: result.amountApplied,
        newInterestOutstanding: result.newInterestOutstanding,
      };
    }

    return { type: 'NONE', amountApplied: 0 };
  }
}
