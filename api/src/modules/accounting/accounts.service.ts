import { Injectable, Logger } from '@nestjs/common';
import { alertDate, alertMoney, personName } from '../notifications/alert-values';
import { sanitizeLocalizedNames } from '../../common/utils/localized-names.util';
import {
  CodedNotFoundException,
  CodedConflictException,
  CodedBadRequestException,
} from '../../common/utils/coded-exception.util';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository, MoreThanOrEqual, SelectQueryBuilder, EntityManager, IsNull, In } from 'typeorm';
import { runInTransaction } from 'typeorm-transactional';
import { LedgerPostingService, fundingHeadForChannel } from '../general-ledger/ledger-posting.service';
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
import { getErrorMessage } from '../../common/utils/error-handler.util';
import { generateReference } from '../../common/utils/reference-generator.util';
import { codedMessage } from '../../common/utils/coded-message.util';
import {
  computeDepositAccrual,
  computePrematureClosureInterest,
  PrematureClosureResult,
  INTEREST_BEARING_ACCOUNT_TYPES,
  RENEWABLE_DEPOSIT_TYPES,
  MATURING_DEPOSIT_TYPES,
  NOMINEE_REQUIRED_ACCOUNT_TYPES,
} from './deposit-interest.util';
import {
  InterestCalculationMethod,
  AccrualTimingMode,
} from '../../common/utils/accrual-period.util';
import { compoundToMaturity } from '../account-products/interest-simulation.util';
import { LoanApplicationEntity } from '../loans/entities/loan-application.entity';
import { LoanSettlementAdjustmentEntity, LoanSettlementMode } from '../loans/entities/loan-settlement-adjustment.entity';
import { roundToRupee, hasRoundingDifference, systemRoundingReason } from '../../common/utils/amount-rounding.util';
import { LoanTermsChangeLogEntity } from '../loans/entities/loan-terms-change-log.entity';
import {
  resolveLoanProduct,
  computeAccrual, computeAccrualToDate,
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
import { CustomFieldsService } from '../custom-fields/custom-fields.service';
import { CustomFieldEntityType } from '../custom-fields/entities/custom-field-definition.entity';
import { EntityChangeLogService } from '../../common/services/entity-change-log.service';
import { BankEntity } from '../banks/entities/bank.entity';
import { BranchEntity } from '../branches/entities/branch.entity';
import { BankDeployment } from '../../common/utils/bank-deployment.util';
import {
  CreateAccountDto,
  UpdateAccountDto,
  UpdateAccountStatusDto,
  CreateTransactionDto,
  RenewDepositDto,
  UpdateLoanTermsDto,
} from './dto/account.dto';
import { UpdateAccountNomineesDto } from './dto/account-nominee.dto';
import { TransferFundsDto } from './dto/transfer-funds.dto';
import { AccountNomineeEntity } from './entities/account-nominee.entity';
import { BusinessClock } from '../../common/business-date/business-clock';
import { BackdatedPostingService } from './backdated-posting.service';
import { loanAsOf } from './backdate.util';
import { BankingMessagesService } from '../message-templates/banking-messages.service';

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
    @InjectRepository(AccountNomineeEntity)
    private readonly nomineeRepo: Repository<AccountNomineeEntity>,
    private readonly nrService: NumberRangeService,
    // Used only to look up LoanApplicationEntity for the "opened under a
    // loan" display extras below — dataSource.manager.findOne() reaches any
    // entity registered in the app's root TypeORM config without needing
    // this module to import LoansModule (which would risk a circular
    // module dependency, since loans already imports accounting entities).
    private readonly dataSource: DataSource,
    private readonly ledger: LedgerPostingService,
    private readonly recordLockService: RecordLockService,
    private readonly notificationsService: NotificationsService,
    private readonly systemLogging: SystemLoggingService,
    private readonly changeLogService: EntityChangeLogService,
    private readonly backdated: BackdatedPostingService,
    private readonly bankingMessages: BankingMessagesService,
    private readonly customFieldsService: CustomFieldsService,
  ) {}

  /** Save the bank's own custom field values on one account. */
  async updateCustomFields(
    bankId: string,
    branchId: string,
    customerId: string,
    accountId: string,
    values: Record<string, any>,
    user: UserEntity,
  ): Promise<{ customFields: Record<string, any> | null }> {
    this.assertScope(user, bankId, branchId);
    const account = await this.findOne(bankId, branchId, customerId, accountId, user);
    if (account.status === AccountStatus.CLOSED)
      throw new CodedBadRequestException('ACCOUNTS.CANNOT_MODIFY_CLOSED', 'Cannot modify a closed account.');
    const before = account.customFields ?? {};
    const merged = await this.customFieldsService.mergeAndValidate(
      bankId, CustomFieldEntityType.ACCOUNT, before, values,
    );
    const next = Object.keys(merged).length ? merged : null;
    await this.repo.update({ id: accountId, bankId }, { customFields: next, updatedBy: user.id } as any);
    await this.changeLogService.record({
      resource: 'account',
      entityId: accountId,
      before: { customFields: before },
      after: { customFields: next ?? {} },
      trackedFields: ['customFields'],
      bankId,
      branchId,
      userId: user.id,
    });
    return { customFields: next };
  }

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
      unpostedInterest?: number;
      lastPostedAt?: Date | null;
      product?: {
        productName: string;
        interestPayoutFreq: string | null;
        compoundingFreq: string | null;
        interestCalculationMethod: InterestCalculationMethod | null;
      } | null;
      maturityAmount?: number;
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
      interestCalculationMethod?: InterestCalculationMethod | null;
      interestAccrualFrequency?: string | null;
      interestAccruingSinceDays?: number | null;
      freshInterestDays?: number;
      dueDate?: Date | null;
      processingFeeCharged?: number | null;
      shareCreditAmount?: number | null;
      penalInterestRate?: number | null;
      foreclosureChargePercent?: number | null;
      isOverdue?: boolean;
      penaltyInterestAccrued?: number;
      penaltyDaysOverdue?: number | null;
      interestEarned?: number;
      roundingRevenue?: number;
      totalRepaid?: number;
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
        BusinessClock.now(),
      );
      extras = {
        accruedInterest,
        nextAccrualAt,
        currentValue: Number(
          (Number(account.currentBalance) + accruedInterest).toFixed(2),
        ),
        // Interest that COMPLETED periods have already earned but which the
        // crediting job has not yet written to the balance. On a deposit
        // there is no accrued-but-unpaid ledger — each period is realized
        // straight into currentBalance — so a non-zero figure here means
        // exactly one thing: at least one full period has elapsed and
        // nothing posted it. That is the account-level fingerprint of a job
        // that did not run, was never scheduled, or skipped this account,
        // and it is what the UI warns on. Free to compute: the accrual walk
        // above already produced it.
        unpostedInterest: accruedInterest,
        lastPostedAt: account.lastInterestAppliedDate ?? account.openedAt ?? null,
      };

      // "How much has this account actually earned" — same SUM(interestComponent)
      // query loans already show (see the loan branch below), now populated
      // for deposits too since realizeDepositInterest()/closeDeposit() tag
      // every real interest credit with interestComponent. Sourced from
      // historical transactions, not the live balance, so this stays correct
      // (and available) for a CLOSED account too, exactly like the loan figure.
      const earnedRow = await this.txnRepo
        .createQueryBuilder('txn')
        .select('COALESCE(SUM(txn.interestComponent), 0)', 'sum')
        .where('txn.accountId = :accountId', { accountId: account.id })
        .andWhere('txn.interestComponent IS NOT NULL')
        .getRawOne<{ sum: string }>();
      extras.interestEarned = Number(Number(earnedRow?.sum ?? 0).toFixed(2));

      // "Total maturity amount" — only a meaningful concept for FD/RD (a
      // fixed term with a real payoff date). CLOSED reads the durable figure
      // frozen at closure (currentBalance is zeroed by then — see
      // AccountEntity.finalPayoutAmount's own doc comment); still-ACTIVE
      // reads a LIVE forward projection to the account's own real
      // maturityDate, using its own real current balance/rate/frequency as
      // the starting point — the exact same compoundToMaturity() walk the
      // product wizard's simulator uses, just anchored to a real account
      // instead of a hypothetical one. Only the single final total is
      // rounded here (compoundToMaturity's own per-period math already
      // rounds each real credit to the paisa, matching how the money
      // actually posts) — never a re-rounding of intermediate steps.
      if (MATURING_DEPOSIT_TYPES.includes(account.accountType)) {
        if (account.status === AccountStatus.CLOSED) {
          if (account.finalPayoutAmount != null) {
            extras.maturityAmount = Number(Number(account.finalPayoutAmount).toFixed(2));
          }
        } else if (account.maturityDate) {
          const anchor = account.lastInterestAppliedDate
            ? new Date(account.lastInterestAppliedDate)
            : account.openedAt
              ? new Date(account.openedAt)
              : BusinessClock.now();
          const maturity = new Date(account.maturityDate);
          if (maturity.getTime() > anchor.getTime()) {
            const projection = compoundToMaturity(
              Number(account.currentBalance),
              Number(account.interestRate ?? 0),
              account.compoundingFreq ?? null,
              account.interestPayoutFreq ?? null,
              (account.accrualTimingMode as AccrualTimingMode) ?? 'ROLLING_24H',
              anchor,
              maturity,
              account.interestCalculationMethod ?? InterestCalculationMethod.COMPOUND,
            );
            extras.maturityAmount = Number(projection.finalBalance.toFixed(2));
          } else {
            // Already past maturity but not yet closed/renewed — nothing left
            // to project forward; today's true value is just the live figure.
            extras.maturityAmount = extras.currentValue;
          }
        }
      }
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
            interestCalculationMethod: product.interestCalculationMethod,
          }
        : null;
    }

    const loan = await this.dataSource
      .getRepository(LoanApplicationEntity)
      .findOne({ where: { loanAccountId: account.id } });
    // CLOSED included alongside DISBURSED — a fully settled loan's identity
    // (loanApplicationId/loanNumber) and final ₹0 figures are still genuine,
    // useful information (and the one thing that gates the account-detail
    // page's Settlement History tab), not something to hide the moment it
    // closes. Every action button that would be wrong to show on a closed
    // loan (Settle, Calculate & Apply Interest) already separately checks
    // account.status === 'ACTIVE' in the template, so this alone can't
    // resurrect any of those.
    if (
      loan &&
      (loan.status === 'DISBURSED' || loan.status === 'CLOSED') &&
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
      // On a past working date: what was owed THAT day, not since.
      // On a past working date every figure below is the loan as it stood
      // THAT day — interest accrued since is taken back out (loanAsOf), so
      // "days since last credit" counts from the right anchor instead of
      // going negative.
      const asOfLoan = loanAsOf(loan, BusinessClock.now());
      const accrual = computeAccrualToDate(asOfLoan, BusinessClock.now(), { forClosure: true });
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
      // Loan counterpart of the deposit `unpostedInterest` above. Loans DO
      // keep an accrued-but-unpaid figure (loan.interestOutstanding), so the
      // gap is the live walk minus what was actually persisted: interest the
      // borrower genuinely owes that the books have not recorded yet. Note
      // the displayed outstanding is the LIVE figure and stays correct
      // either way — which is exactly why a missed run is invisible without
      // this, and why it matters: the ledger, the GL and every report read
      // the persisted number, not this one.
      extras.unpostedInterest = Number(
        (
          accrual.newInterestOutstanding - Number(asOfLoan.interestOutstanding ?? 0)
        ).toFixed(2),
      );
      extras.lastPostedAt =
        asOfLoan.lastInterestAccrualDate ?? loan.disbursedAt ?? null;
      extras.totalOutstanding = Number(
        (principalOutstanding + accrual.newInterestOutstanding).toFixed(2),
      );
      extras.nextAccrualAt = accrual.nextAccrualAt;
      // Terms actually charged/configured — all snapshot fields from the
      // loan itself (locked at disbursement), never the live product.
      extras.interestRate = loan.interestRate;
      extras.interestCalculationMethod = loan.interestCalculationMethod ?? null;
      extras.interestAccrualFrequency = loan.interestAccrualFrequency ?? null;
      // "Interest has been building for N days" — days since the last time
      // it was actually posted (lastInterestAccrualDate, the same anchor
      // computeAccrual() itself reads from above), falling back to
      // disbursement for a loan that's never had a period post yet. Rounded
      // UP, not down — a Calendar Boundary loan whose last credit was at
      // today's midnight has only ~20 hours elapsed by evening, but it's
      // still genuinely into its first day of accruing (interest is already
      // visibly non-zero); floor() would show "0 days" for the entire first
      // day, which reads as "nothing has happened yet" when the opposite is
      // true. Only a loan credited THIS INSTANT (elapsed ~0) actually shows
      // 0. Purely informational, mirrors nextAccrualAt in never being persisted.
      extras.interestAccruingSinceDays = Math.max(0, Math.ceil(
        (BusinessClock.now().getTime() -
          new Date(asOfLoan.lastInterestAccrualDate ?? loan.disbursedAt!).getTime()) /
          86400000,
      ));
      // Whole completed periods reflected in the interestOutstanding figure
      // just above — see AccrualResult.elapsedDays's own comment for why
      // this deliberately differs from interestAccruingSinceDays (ceil'd,
      // for the "still accruing" status line) whenever less than one full
      // period has elapsed beyond the last completed one.
      extras.freshInterestDays = accrual.elapsedDays;
      extras.accrualTimingMode = loan.accrualTimingMode ?? null;
      extras.dueDate = loan.dueDate;
      extras.processingFeeCharged = loan.processingFeeCharged;
      extras.shareCreditAmount = loan.shareCreditAmount;
      extras.penalInterestRate = loan.penalInterestRate ?? null;
      extras.foreclosureChargePercent =
        loanProduct?.foreclosureChargePercent ?? null;
      extras.isOverdue =
        !!loan.dueDate &&
        BusinessClock.now().getTime() > new Date(loan.dueDate).getTime();
      // "Penalty ₹X (N day(s) overdue)" — the persisted running total
      // (accumulated by realizeLoanAccrual() every time a real posting has
      // happened — see LoanApplicationEntity.penaltyInterestAccrued's own
      // doc comment) PLUS whatever's freshly accrued since the last posting
      // but not saved anywhere yet (accrual.penaltyInterestAccrued, the
      // same live-delta computeAccrual() always returns). Using only the
      // live delta here was the original bug: it read back to 0 the moment
      // a real posting had already happened and today's period simply
      // hadn't completed yet, hiding penalty that was genuinely already
      // charged. Mirrors interestOutstanding's own "persisted + live delta"
      // pattern exactly (extras.interestOutstanding above).
      extras.penaltyInterestAccrued = Number(
        (Number(asOfLoan.penaltyInterestAccrued ?? 0) + accrual.penaltyInterestAccrued).toFixed(2),
      );
      // Working on a past date: what was owed that day vs. what closing the
      // loan costs. A loan only closes at TODAY's amount (the society's
      // rule) — a payment recorded on the past date is a part payment.
      if (BusinessClock.isBackdated() && loan.status === 'DISBURSED') {
        const todayAccrual = computeAccrualToDate(loan, new Date(), { forClosure: true });
        const fcPct = Number(loanProduct?.foreclosureChargePercent ?? 0);
        const fc = fcPct > 0 ? Number((principalOutstanding * fcPct / 100).toFixed(2)) : 0;
        const closeToday = Number((principalOutstanding + todayAccrual.newInterestOutstanding + fc).toFixed(2));
        const owedOnDate = Number((principalOutstanding + accrual.newInterestOutstanding + fc).toFixed(2));
        extras.workingDateLoanView = {
          date: BusinessClock.workingDate(),
          owedOnDate,
          interestOnDate: accrual.newInterestOutstanding,
          closeToday,
          interestSince: Number((closeToday - owedOnDate).toFixed(2)),
        };
      }
      // FLOOR, not ceil: the penalty above is charged for COMPLETED days, so
      // ceiling this counted a day that has not been billed — the label read
      // "14 day(s) overdue" beside a ₹1.78 penalty that is exactly 13 days'
      // worth, and beside a header already saying 13. Three figures, one
      // loan, and only the amount was right.
      extras.penaltyDaysOverdue = extras.isOverdue
        ? Math.floor(
            (BusinessClock.now().getTime() - new Date(loan.dueDate!).getTime()) / 86400000,
          )
        : null;

      // Cash actually realized from this loan account — the same two
      // aggregates getSettlementAdjustments() computes for the account-
      // detail page's donut, mirrored here so the customer's own accounts
      // tile can show a compact "Earned" figure without a second round
      // trip. Naturally 0 for a loan that's never had a repayment/
      // settlement (no rows to sum), never negative.
      const [interestEarnedRow, roundingRevenueRow, totalRepaidRow] = await Promise.all([
        this.txnRepo
          .createQueryBuilder('txn')
          .select('COALESCE(SUM(txn.interestComponent), 0)', 'sum')
          .where('txn.accountId = :accountId', { accountId: account.id })
          .andWhere('txn.interestComponent IS NOT NULL')
          .getRawOne<{ sum: string }>(),
        this.dataSource
          .getRepository(LoanSettlementAdjustmentEntity)
          .createQueryBuilder('adj')
          .select('COALESCE(SUM(GREATEST(adj.difference, 0)), 0)', 'sum')
          .where('adj.accountId = :accountId', { accountId: account.id })
          .getRawOne<{ sum: string }>(),
        // Everything ever paid BACK on this loan account. A loan account's
        // ledger is: one CREDIT establishing the debt at disbursement, then a
        // DEBIT per repayment/settlement (see recordRepayment()/settleLoan()),
        // so summing the DEBITs is exactly "what the customer has repaid".
        // Matters most once the loan is CLOSED, where the live figures all
        // correctly read ₹0 and this is the only number left that says what
        // actually happened — see the account-detail header's closed state.
        this.txnRepo
          .createQueryBuilder('txn')
          .select('COALESCE(SUM(txn.amount), 0)', 'sum')
          .where('txn.accountId = :accountId', { accountId: account.id })
          .andWhere('txn.type = :type', { type: 'DEBIT' })
          .getRawOne<{ sum: string }>(),
      ]);
      extras.interestEarned = Number(Number(interestEarnedRow?.sum ?? 0).toFixed(2));
      extras.roundingRevenue = Number(Number(roundingRevenueRow?.sum ?? 0).toFixed(2));
      extras.totalRepaid = Number(Number(totalRepaidRow?.sum ?? 0).toFixed(2));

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

    // Working on a past date: what this account stood at THAT day — the
    // figure a clerk closing it then must pay out — and whether staff have
    // posted to it since (which blocks a back-dated entry).
    if (BusinessClock.isBackdated() && !extras.loanApplicationId) {
      extras.workingDateView = await this.backdated.depositViewAt(this.dataSource.manager, account);
      // Closing pays the value as of TODAY (see closeDeposit()).
      if (extras.workingDateView) {
        let closeValueToday: number;
        if (RENEWABLE_DEPOSIT_TYPES.includes(account.accountType)) {
          const product = account.productId
            ? await this.productRepo.findOne({ where: { id: account.productId } })
            : null;
          closeValueToday = computePrematureClosureInterest(
            account, product?.prematureClosurePenaltyRate ?? null, new Date(),
          ).payoutAmount;
        } else if (INTEREST_BEARING_ACCOUNT_TYPES.includes(account.accountType)) {
          closeValueToday = Number(
            (Number(account.currentBalance) + computeDepositAccrual(account, new Date()).accruedInterest).toFixed(2),
          );
        } else {
          closeValueToday = Number(account.currentBalance);
        }
        extras.workingDateView.closeValueToday = closeValueToday;
      }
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
    const credited = await realizeDepositInterestCore(
      this.dataSource.manager,
      account,
      user.id,
      note,
    );
    await this.postRealizedInterestToLedger(account, credited, user.id, this.dataSource.manager);
    return credited;
  }

  /**
   * Put on-demand interest into the books.
   *
   * realizeDepositInterest() is a plain util — it credits the member and
   * writes the transaction, and has no ledger dependency to give it without
   * an import cycle. So every caller that realises interest posts the entry
   * here instead: the same Dr Interest Paid on Deposits / Cr the account's
   * control head that the scheduled crediting service already posts.
   *
   * Missing this left the subsidiary book ahead of the general ledger by
   * exactly the interest realised, silently, on every deposit or withdrawal
   * that happened to trigger an accrual.
   */
  private async postRealizedInterestToLedger(
    account: AccountEntity,
    credited: number,
    userId: string | null,
    manager: EntityManager,
  ): Promise<void> {
    if (!(Number(credited) > 0)) return;
    const withCustomer = account.customer
      ? account
      : await manager.findOne(AccountEntity, {
        where: { id: account.id },
        relations: ['customer'],
      });
    await this.ledger.onDepositInterest(
      {
        bankId: account.bankId,
        branchId: account.branchId ?? null,
        accountId: account.id,
        accountType: account.accountType,
        accountNumber: account.accountNumber,
        customerName: withCustomer?.customer
          ? `${withCustomer.customer.firstName ?? ''} ${withCustomer.customer.lastName ?? ''}`.trim()
          : null,
        amount: Number(credited),
        userId,
      },
      manager,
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
  /** Attaches per-account list extras as scalar subqueries in the SAME
   * query (one round trip, no N+1) — the list-view equivalent of
   * getSettlementAdjustments()'s own two revenue sums, plus enough of the
   * linked loan's own columns (dueDate and everything computeAccrual()
   * needs) for zipListExtras() to compute a real, LIVE Outstanding Loan
   * Amount per row — the same figure account-detail's own header shows,
   * not the stale/wrong account.availableBalance (a principal-only shadow
   * ledger for loans — see postTransaction()'s own comment on why that
   * figure can never be trusted for a loan). The loan relation points the
   * other way (loan.loanAccountId -> account.id), so this reaches it via
   * scalar subqueries rather than a normal relation. Correlated on
   * `account.id`; naturally returns 0/null for a deposit account (no
   * matching loan_applications row) with no need to branch on account
   * type in the query itself. */
  private withListExtras(query: SelectQueryBuilder<AccountEntity>): SelectQueryBuilder<AccountEntity> {
    return query
      .addSelect(
        `(SELECT COALESCE(SUM(t."interestComponent"), 0) FROM transactions t WHERE t."accountId" = account.id)`,
        'interestEarned',
      )
      .addSelect(
        `(SELECT COALESCE(SUM(GREATEST(lsa.difference, 0)), 0) FROM loan_settlement_adjustments lsa WHERE lsa."accountId" = account.id)`,
        'roundingRevenue',
      )
      // Everything repaid on a loan account (the sum of its repayment/
      // settlement DEBITs) — the list-level twin of attachDisplayExtras()'s
      // own totalRepaid, so a CLOSED loan row can show what it came to
      // instead of only the ₹0 balance every closed account shares.
      .addSelect(
        `(SELECT COALESCE(SUM(t.amount), 0) FROM transactions t WHERE t."accountId" = account.id AND t.type = 'DEBIT')`,
        'totalRepaid',
      )
      .addSelect(`(SELECT l."dueDate" FROM loan_applications l WHERE l."loanAccountId" = account.id)`, 'dueDate')
      .addSelect(`(SELECT l."principalOutstanding" FROM loan_applications l WHERE l."loanAccountId" = account.id)`, 'loanPrincipalOutstanding')
      .addSelect(`(SELECT l."interestOutstanding" FROM loan_applications l WHERE l."loanAccountId" = account.id)`, 'loanInterestOutstanding')
      .addSelect(`(SELECT l."interestRate" FROM loan_applications l WHERE l."loanAccountId" = account.id)`, 'loanInterestRate')
      .addSelect(`(SELECT l."lastInterestAccrualDate" FROM loan_applications l WHERE l."loanAccountId" = account.id)`, 'loanLastInterestAccrualDate')
      .addSelect(`(SELECT l."interestAccrualFrequency" FROM loan_applications l WHERE l."loanAccountId" = account.id)`, 'loanInterestAccrualFrequency')
      .addSelect(`(SELECT l."accrualTimingMode" FROM loan_applications l WHERE l."loanAccountId" = account.id)`, 'loanAccrualTimingMode')
      .addSelect(`(SELECT l."penalInterestRate" FROM loan_applications l WHERE l."loanAccountId" = account.id)`, 'loanPenalInterestRate');
  }

  /** Merges withListExtras()'s raw columns onto each entity from the same
   * getRawAndEntities() call — every list method using the extras shares
   * this exact zip so the field names/rounding never drift apart.
   * computeAccrual() is a pure, no-I/O function (see its own doc comment),
   * so running it once per row here is zero extra DB round trips — not the
   * N+1 it would look like at a glance. */
  private zipListExtras(entities: AccountEntity[], raw: any[]): AccountEntity[] {
    return entities.map((e, i) => {
      const principalOutstanding = raw[i]?.loanPrincipalOutstanding;
      let totalOutstanding: number | null = null;
      if (principalOutstanding != null) {
        const loanLike = {
          principalOutstanding: Number(principalOutstanding),
          interestOutstanding: Number(raw[i]?.loanInterestOutstanding ?? 0),
          interestRate: raw[i]?.loanInterestRate,
          lastInterestAccrualDate: raw[i]?.loanLastInterestAccrualDate,
          dueDate: raw[i]?.dueDate,
          interestAccrualFrequency: raw[i]?.loanInterestAccrualFrequency,
          accrualTimingMode: raw[i]?.loanAccrualTimingMode,
          penalInterestRate: raw[i]?.loanPenalInterestRate,
        } as any;
        const accrual = computeAccrualToDate(loanLike, BusinessClock.now(), { forClosure: true });
        totalOutstanding = Number((Number(principalOutstanding) + accrual.newInterestOutstanding).toFixed(2));
      }

      // Table-level "total maturity amount" for FD/RD rows — same
      // CLOSED-reads-the-frozen-figure / ACTIVE-reads-a-live-projection
      // split as attachDisplayExtras()'s single-account version (see its own
      // comment for the full rationale); computeToMaturity() is pure/no-I/O,
      // so this is zero extra DB round trips per row, same as the loan
      // totalOutstanding calc just above.
      let maturityAmount: number | null = null;
      if (RENEWABLE_DEPOSIT_TYPES.includes(e.accountType)) {
        if (e.status === AccountStatus.CLOSED) {
          maturityAmount = e.finalPayoutAmount != null ? Number(Number(e.finalPayoutAmount).toFixed(2)) : null;
        } else if (e.maturityDate) {
          const anchor = e.lastInterestAppliedDate
            ? new Date(e.lastInterestAppliedDate)
            : e.openedAt
              ? new Date(e.openedAt)
              : BusinessClock.now();
          const maturity = new Date(e.maturityDate);
          maturityAmount =
            maturity.getTime() > anchor.getTime()
              ? Number(
                  compoundToMaturity(
                    Number(e.currentBalance),
                    Number(e.interestRate ?? 0),
                    e.compoundingFreq ?? null,
                    e.interestPayoutFreq ?? null,
                    (e.accrualTimingMode as AccrualTimingMode) ?? 'ROLLING_24H',
                    anchor,
                    maturity,
                    e.interestCalculationMethod ?? InterestCalculationMethod.COMPOUND,
                  ).finalBalance.toFixed(2),
                )
              : Number(Number(e.currentBalance).toFixed(2));
        }
      }

      return {
        ...e,
        interestEarned: Number(raw[i]?.interestEarned ?? 0),
        roundingRevenue: Number(raw[i]?.roundingRevenue ?? 0),
        totalRepaid: Number(raw[i]?.totalRepaid ?? 0),
        dueDate: raw[i]?.dueDate ?? null,
        totalOutstanding,
        maturityAmount,
      };
    }) as AccountEntity[];
  }

  // ── List cards and filters (Accounts and Transactions pages) ────────────

  /** Card filters on the account lists. Unknown values are ignored. */
  private applyAccountFlag(query: SelectQueryBuilder<AccountEntity>, flag?: string) {
    switch (flag) {
      case 'DORMANT':
        query.andWhere(`account.status IN ('DORMANT', 'INOPERATIVE')`);
        break;
      case 'RESTRICTED':
        query.andWhere(`account.status IN ('FROZEN', 'BLOCKED', 'UNDER_LITIGATION')`);
        break;
      case 'MATURING':
        // Active deposits that mature within the next 30 days (working date).
        query.andWhere(
          `account.status = 'ACTIVE' AND account.maturityDate >= CAST(:flagToday AS date)
             AND account.maturityDate < CAST(:flagToday AS date) + 31`,
          { flagToday: BusinessClock.today() },
        );
        break;
    }
  }

  /**
   * Counts for the Accounts page cards: one row, every state at once.
   * branchId null = every branch of the bank (head office).
   */
  async accountCounts(bankId: string, branchId: string | null, accountType?: string) {
    const params: unknown[] = [bankId, BusinessClock.today()];
    let where = 'a."bankId" = $1 AND a.deleted_at IS NULL';
    if (branchId) { params.push(branchId); where += ` AND a."branchId" = $${params.length}`; }
    if (accountType) { params.push(accountType); where += ` AND a."accountType" = $${params.length}`; }
    const [row] = await this.repo.manager.query(
      `SELECT COUNT(*)::int AS "all",
              COUNT(*) FILTER (WHERE a.status = 'ACTIVE')::int AS active,
              COUNT(*) FILTER (WHERE a.status IN ('DORMANT', 'INOPERATIVE'))::int AS dormant,
              COUNT(*) FILTER (WHERE a.status IN ('FROZEN', 'BLOCKED', 'UNDER_LITIGATION'))::int AS restricted,
              COUNT(*) FILTER (WHERE a.status = 'NPA')::int AS npa,
              COUNT(*) FILTER (WHERE a.status = 'CLOSED')::int AS closed,
              COUNT(*) FILTER (WHERE a.status = 'ACTIVE' AND a."maturityDate" >= $2::date
                                 AND a."maturityDate" < $2::date + 31)::int AS maturing
         FROM accounts a WHERE ${where}`,
      params,
    );
    return { success: true, data: row };
  }

  /** Every transaction-list filter in one place, used by the branch and
   * head-office lists, their PDFs and the totals cards. */
  private applyTxnFilters(
    query: SelectQueryBuilder<TransactionEntity>,
    f: { search?: string; type?: string; dateFrom?: string; dateTo?: string;
         channel?: string; accountType?: string; flag?: string },
  ) {
    if (f.type) query.andWhere('txn.type = :type', { type: f.type });
    if (f.channel) query.andWhere('txn.channel = :channel', { channel: f.channel });
    if (f.accountType) query.andWhere('account.accountType = :fAccountType', { fAccountType: f.accountType });
    // REVERSED = the reversed entry or the entry that reversed it;
    // CLEAN = neither (what the Deposits / Withdrawals cards count).
    if (f.flag === 'REVERSED') {
      query.andWhere('(txn.reversed = true OR txn.reversalOfTransactionId IS NOT NULL)');
    } else if (f.flag === 'CLEAN') {
      query.andWhere('txn.reversed = false AND txn.reversalOfTransactionId IS NULL');
    }
    // dateTo is an exclusive upper bound (matches the dashboard chart buckets).
    if (f.dateFrom)
      query.andWhere('txn.valueDate >= CAST(:dateFrom AS timestamptz)::date', { dateFrom: f.dateFrom });
    if (f.dateTo)
      query.andWhere('txn.valueDate < CAST(:dateTo AS timestamptz)::date', { dateTo: f.dateTo });
    if (f.search) {
      const term = `%${f.search.trim()}%`;
      query.andWhere(
        `(txn.transactionNumber ILIKE :term OR account.accountNumber ILIKE :term
          OR customer.firstName ILIKE :term OR customer.lastName ILIKE :term)`,
        { term },
      );
    }
  }

  /**
   * Totals for the Transactions page cards, for the filters in force except
   * Type and the card itself: deposits and withdrawals (reversal pairs left
   * out, so a reversed mistake doesn't count twice), net, and reversals.
   */
  async transactionSummary(
    user: UserEntity,
    bankId: string,
    branchId: string | null,
    f: { search?: string; dateFrom?: string; dateTo?: string; channel?: string; accountType?: string },
  ) {
    this.assertValidDateString(f.dateFrom, 'dateFrom');
    this.assertValidDateString(f.dateTo, 'dateTo');
    const query = this.txnRepo
      .createQueryBuilder('txn')
      .innerJoin('txn.account', 'account')
      .leftJoin('account.customer', 'customer')
      .where('txn.bankId = :bankId', { bankId });
    if (branchId) query.andWhere('account.branchId = :branchId', { branchId });
    this.applyTxnFilters(query, f);
    const clean = `"txn"."reversed" = false AND "txn"."reversalOfTransactionId" IS NULL`;
    const row = await query
      .select('COUNT(*)::int', 'all')
      .addSelect(`COUNT(*) FILTER (WHERE "txn"."type" = 'CREDIT' AND ${clean})::int`, 'depositCount')
      .addSelect(`COALESCE(SUM("txn"."amount") FILTER (WHERE "txn"."type" = 'CREDIT' AND ${clean}), 0)::text`, 'depositAmount')
      .addSelect(`COUNT(*) FILTER (WHERE "txn"."type" = 'DEBIT' AND ${clean})::int`, 'withdrawalCount')
      .addSelect(`COALESCE(SUM("txn"."amount") FILTER (WHERE "txn"."type" = 'DEBIT' AND ${clean}), 0)::text`, 'withdrawalAmount')
      .addSelect(`COUNT(*) FILTER (WHERE NOT (${clean}))::int`, 'reversed')
      .getRawOne();
    const dep = Number(row?.depositAmount ?? 0);
    const wd = Number(row?.withdrawalAmount ?? 0);
    return {
      success: true,
      data: {
        all: row?.all ?? 0,
        deposits: { count: row?.depositCount ?? 0, amount: dep },
        withdrawals: { count: row?.withdrawalCount ?? 0, amount: wd },
        net: Math.round((dep - wd) * 100) / 100,
        reversed: row?.reversed ?? 0,
      },
    };
  }

  /**
   * Checks the Open Account window runs as the customer and product are
   * picked, so a refusal shows under the right box instead of at Save.
   * Same rules as create(); conflicts block, notes only inform.
   */
  async openCheck(
    bankId: string,
    branchId: string,
    user: UserEntity,
    dto: { customerId: string; productId?: string },
  ) {
    this.assertScope(user, bankId, branchId);
    const customer = await this.assertCustomerExists(bankId, branchId, dto.customerId);
    type Check = { code: string; message: string; params?: Record<string, unknown>; field: string };
    const conflicts: Check[] = [];
    const notes: Check[] = [];

    const state = this.customerOpeningBlock(customer);
    if (state) conflicts.push({ ...state, field: 'customer' });
    if (customer.kycStatus !== KycStatus.VERIFIED) {
      conflicts.push({
        code: 'ACCOUNTS.KYC_NOT_VERIFIED',
        message: `Account Opening Blocked: Customer's KYC is ${customer.kycStatus}. An account cannot be opened until KYC is verified.`,
        params: { kycStatus: customer.kycStatus },
        field: 'customer',
      });
    }

    if (dto.productId) {
      const product = await this.productRepo.findOne({
        where: [
          { id: dto.productId, bankId },
          { id: dto.productId, bankId: null as any },
        ],
      });
      if (!product) {
        conflicts.push({ code: 'ACCOUNTS.PRODUCT_NOT_FOUND', message: 'Selected account product was not found for this bank.', field: 'productId' });
      } else {
        if (!product.isActive) {
          conflicts.push({ code: 'ACCOUNTS.PRODUCT_DISABLED', message: `Cannot open an account under a disabled product (${product.productName}).`, params: { productName: product.productName }, field: 'productId' });
        }
        const duplicate = await this.repo.findOne({
          where: { customerId: customer.id, productId: product.id, status: AccountStatus.ACTIVE },
        });
        if (duplicate) {
          conflicts.push({ code: 'ACCOUNTS.DUPLICATE_ACTIVE_PRODUCT', message: `This customer already has an active account under this product (${duplicate.accountNumber}). Close or freeze it first if you need to open another one against the same product.`, params: { accountNumber: duplicate.accountNumber }, field: 'productId' });
        }
        const age = Math.floor((Date.now() - new Date(customer.dateOfBirth).getTime()) / (365.25 * 86400000));
        if (product.seniorCitizenOnly && age < 60) {
          conflicts.push({ code: 'ACCOUNTS.SENIOR_CITIZEN_ONLY', message: `${product.productName} is restricted to senior citizens (60+). This customer is ${age}.`, params: { productName: product.productName, age }, field: 'productId' });
        }
        if (product.nriOnly && !customer.isNRI) {
          conflicts.push({ code: 'ACCOUNTS.NRI_ONLY', message: `${product.productName} is restricted to NRI customers.`, params: { productName: product.productName }, field: 'productId' });
        }
        if (Number(product.minimumOpeningAmount ?? 0) > 0) {
          notes.push({ code: 'ACCOUNTS.OPENING_MINIMUM_NOTE', message: `${product.productName} needs at least ${product.minimumOpeningAmount} to open.`, params: { productName: product.productName, amount: Number(product.minimumOpeningAmount) }, field: 'productId' });
        }
      }
    }
    return { success: true, data: { ok: conflicts.length === 0, conflicts, notes } };
  }

  /** A blacklisted, locked or inactive customer can't get a new account. */
  private customerOpeningBlock(customer: CustomerEntity): { code: string; message: string } | null {
    if (customer.isBlacklisted) {
      return { code: 'ACCOUNTS.CUSTOMER_BLACKLISTED', message: 'This customer is blacklisted, so no new account can be opened. Remove the blacklist on the customer page first.' };
    }
    if (customer.isLocked) {
      return { code: 'ACCOUNTS.CUSTOMER_LOCKED', message: 'This customer record is locked, so no new account can be opened. Unlock it on the customer page first.' };
    }
    if (!customer.isActive) {
      return { code: 'ACCOUNTS.CUSTOMER_INACTIVE', message: 'This customer is inactive, so no new account can be opened. Make the customer active first.' };
    }
    return null;
  }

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
      flag?: string;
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
    this.applyAccountFlag(query, filters.flag);
    if (filters.search) {
      const term = `%${filters.search.trim()}%`;
      query.andWhere(
        '(account.accountNumber ILIKE :term OR customer.firstName ILIKE :term OR customer.lastName ILIKE :term)',
        { term },
      );
    }

    const total = await query.getCount();
    // Same ordering rule the customer's own account cards use: live accounts
    // first, then still-open-but-not-transactable ones (FROZEN/BLOCKED/
    // DORMANT/INOPERATIVE/NPA/UNDER_LITIGATION), then CLOSED. Done in SQL
    // rather than client-side because these lists are paginated — sorting a
    // page after the fact would only reorder within that page, leaving an
    // ACTIVE account stranded on page 2 behind a closed one on page 1.
    const { entities, raw } = await this.withListExtras(query)
      // The rank is SELECTed under an alias and ordered by that alias:
      // TypeORM parses orderBy()'s first argument as "alias.column", so a raw
      // CASE expression passed there is read as a table alias and blows up
      // with «"CASE account" alias was not found».
      .addSelect(
        `CASE account.status WHEN 'ACTIVE' THEN 0 WHEN 'CLOSED' THEN 2 ELSE 1 END`,
        'status_rank',
      )
      .orderBy('status_rank', 'ASC')
      .addOrderBy('account.createdAt', 'DESC')
      .skip(filters.offset)
      .take(filters.limit)
      .getRawAndEntities();

    return { data: this.zipListExtras(entities, raw), total };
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
    // creator/updater/closer are safe to load unconditionally — the global
    // AuditIdentityInterceptor trims/masks the raw UserEntity before it ever
    // reaches the response (see findOne()'s own comment on the same point).
    // These were missing here entirely until this fix, meaning the branch
    // account-detail page's "Created By"/"Updated By" widgets had always
    // silently rendered "—" regardless of actual authorship.
    const account = await this.repo.findOne({
      where: { id: accountId, bankId, branchId },
      relations: ['branch', 'customer', 'creator', 'updater', 'closer'],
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
      query.andWhere('txn.valueDate >= CAST(:dateFrom AS timestamptz)::date', {
        dateFrom: filters.dateFrom,
      });
    if (filters.dateTo)
      query.andWhere('txn.valueDate < CAST(:dateTo AS timestamptz)::date', { dateTo: filters.dateTo });

    const REPORT_MAX_ROWS = 10000;
    const transactions = await query
      .orderBy('txn.valueDate', 'ASC')
      .addOrderBy('txn.createdAt', 'ASC')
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
      query.andWhere('txn.valueDate >= CAST(:dateFrom AS timestamptz)::date', {
        dateFrom: filters.dateFrom,
      });
    if (filters.dateTo)
      query.andWhere('txn.valueDate < CAST(:dateTo AS timestamptz)::date', { dateTo: filters.dateTo });
    if (filters.search) {
      const term = `%${filters.search.trim()}%`;
      query.andWhere(
        `(txn.transactionNumber ILIKE :term OR txn.note ILIKE :term OR txn.reference ILIKE :term)`,
        { term },
      );
    }

    const [data, total] = await query
      .orderBy('txn.valueDate', 'DESC')
      .addOrderBy('txn.createdAt', 'DESC')
      .skip(filters.offset)
      .take(filters.limit)
      .getManyAndCount();

    await this.attachLoanOutstandingSplit(accountId, bankId, data);

    return { data, total };
  }

  /**
   * On a LOAN account, `runningBalanceSnapshot` is not a balance the customer
   * holds — it is what they still OWE, principal + accrued interest (see the
   * assignments in MakerCheckerService.settleLoan()/recordRepayment()). That
   * makes a raw ledger genuinely hard to audit: a ₹1,00,000 disbursement
   * posts 1,00,000, then an interest-only repayment of ₹10 posts 1,00,077.68,
   * and nothing on the row explains where the 77.68 came from or why paying
   * money made the figure go UP. It went up because interest accrued between
   * the two transactions — but only the split says so.
   *
   * So decompose it per row. Principal is reconstructible exactly, because
   * `account.currentBalance` is a principal-only shadow ledger that moves by
   * `principalComponent` (or, for legacy/reversal rows that carry no split, by
   * the full amount — mirroring how those same paths actually move it). A
   * running window sum over that reproduces the principal owed as of each
   * transaction; whatever remains of the snapshot is the interest owed.
   *
   * Deposit accounts are left untouched — there the snapshot really is a
   * balance, and this whole decomposition is meaningless.
   */
  private async attachLoanOutstandingSplit(
    accountId: string,
    bankId: string,
    rows: TransactionEntity[],
  ): Promise<void> {
    if (!rows.length) return;
    const loan = await this.dataSource
      .getRepository(LoanApplicationEntity)
      .findOne({
        where: { loanAccountId: accountId },
        select: { id: true, principalOutstanding: true },
      });
    if (!loan) return;

    // Deliberately unpaginated and unfiltered: the running sum is only
    // correct from the account's very first transaction, so it can't be
    // computed from the current page alone. Bounded by construction — a loan
    // account accumulates a handful of rows over its life, not a ledger's
    // worth — and it selects two numeric columns, nothing more.
    const raw = await this.txnRepo
      .createQueryBuilder('txn')
      .select('txn.id', 'id')
      .addSelect(
        `SUM(CASE WHEN txn.type = 'CREDIT' THEN txn.amount
                  ELSE -COALESCE(txn."principalComponent", txn.amount) END)
           OVER (ORDER BY txn."valueDate" ASC, txn.created_at ASC, txn.id ASC)`,
        'principal_after',
      )
      .where('txn.accountId = :accountId', { accountId })
      .andWhere('txn.bankId = :bankId', { bankId })
      // The OVER clause orders the window, not the result set — the
      // reconciliation below reads the LAST row, so say so explicitly.
      .orderBy('txn.valueDate', 'ASC')
      .addOrderBy('txn.created_at', 'ASC')
      .addOrderBy('txn.id', 'ASC')
      .getRawMany<{ id: string; principal_after: string }>();

    if (!raw.length) return;

    // Reconcile before trusting any of it. The walk above assumes every
    // repayment recorded its principal/interest split; loans predating that
    // model recorded none, and there the walk silently subtracts the FULL
    // repayment from principal. On a closed legacy loan that lands principal
    // at -547.94 against a ₹0 snapshot, which then presents as ₹547.94 of
    // interest still owed — a fabricated debt, strictly worse than showing
    // no split at all.
    //
    // Rather than enumerate which shapes of history are safe, check the one
    // thing that settles it: the walk's final value must equal the principal
    // the loan actually still carries. That is ground truth, it is free, and
    // it catches every way the reconstruction can be wrong at once — missing
    // splits, reversals, anything later paths introduce. Off by more than a
    // rounding unit and the whole account goes undecorated, and the ledger
    // renders exactly as it did before.
    const finalPrincipal = Number(raw[raw.length - 1].principal_after);
    const actualPrincipal = Number(loan.principalOutstanding ?? 0);
    if (Math.abs(finalPrincipal - actualPrincipal) > 0.01) return;

    const principalById = new Map(
      raw.map((r) => [r.id, Number(r.principal_after)]),
    );
    for (const txn of rows) {
      const principal = principalById.get(txn.id);
      if (principal == null) continue;
      const snapshot = Number(txn.runningBalanceSnapshot);
      (txn as any).principalOutstandingAfter = Number(principal.toFixed(2));
      (txn as any).interestOutstandingAfter = Number(
        Math.max(0, snapshot - principal).toFixed(2),
      );
    }
  }

  /**
   * Paginated audit trail for this loan account's Settle Loan overrides —
   * one row per settlement where the teller-entered amount differed from
   * the server-calculated figure for that mode (an exact settlement never
   * writes a row here). See LoanSettlementAdjustmentEntity's own doc
   * comment for why the excess/shortfall itself never touches the ledger —
   * this is purely the "what was typed vs what the system said, and why"
   * record for when a branch/bank later questions a settlement figure.
   */
  async getSettlementAdjustments(
    bankId: string,
    branchId: string,
    accountId: string,
    user: UserEntity,
    filters: { limit: number; offset: number },
  ): Promise<{
    data: LoanSettlementAdjustmentEntity[];
    total: number;
    roundingRevenueTotal: number;
    interestEarnedTotal: number;
  }> {
    await this.findOneForBranch(bankId, branchId, accountId, user);

    const repo = this.dataSource.getRepository(LoanSettlementAdjustmentEntity);
    const [data, total] = await repo
      .createQueryBuilder('adj')
      .leftJoinAndSelect('adj.creator', 'creator')
      .where('adj.accountId = :accountId', { accountId })
      .andWhere('adj.bankId = :bankId', { bankId })
      .orderBy('adj.createdAt', 'DESC')
      .skip(filters.offset)
      .take(filters.limit)
      .getManyAndCount();

    // Across EVERY adjustment for this account, not just the current page —
    // only positive differences count (a customer paying more than
    // calculated and the excess being waived, never refunded — see
    // LoanSettlementAdjustmentEntity's own doc comment). A negative
    // difference is a partial payment (less collected than owed, i.e. still
    // outstanding, not revenue) and never contributes here.
    const sumRow = await repo
      .createQueryBuilder('adj')
      .select('COALESCE(SUM(GREATEST(adj.difference, 0)), 0)', 'sum')
      .where('adj.accountId = :accountId', { accountId })
      .andWhere('adj.bankId = :bankId', { bankId })
      .getRawOne<{ sum: string }>();

    // Real cash the bank has actually collected as interest on this account —
    // sum of interestComponent across every posted transaction (repayments
    // and settlements). Deliberately NOT interestOutstanding/accrued figures,
    // which are owed-but-not-yet-collected; a periodic "Calculate & Apply
    // Interest" posting never creates a transaction row, so it never
    // contributes here until it's actually repaid.
    const interestRow = await this.txnRepo
      .createQueryBuilder('txn')
      .select('COALESCE(SUM(txn.interestComponent), 0)', 'sum')
      .where('txn.accountId = :accountId', { accountId })
      .andWhere('txn.bankId = :bankId', { bankId })
      .andWhere('txn.interestComponent IS NOT NULL')
      .getRawOne<{ sum: string }>();

    return {
      data,
      total,
      roundingRevenueTotal: Number(Number(sumRow?.sum ?? 0).toFixed(2)),
      interestEarnedTotal: Number(Number(interestRow?.sum ?? 0).toFixed(2)),
    };
  }

  /**
   * Edit ONE disbursed loan's own copy of interestRate/penalInterestRate/
   * interestAccrualFrequency/accrualTimingMode/dueDate — the exact set of
   * fields LoanApplicationEntity snapshots from the product at disbursement
   * specifically so a later product-config edit never reaches back into an
   * already-disbursed loan (see that entity's own field comments). This is
   * the audited, deliberate exception to that: a Branch Manager/Bank Admin
   * correcting a mistyped rate, extending a due date, or waiving/adjusting
   * a penalty on THIS ONE account — never the product template, never any
   * other loan under it. Gated on `loans:editTerms`, granted only to Branch
   * Manager/Bank Admin (see the system-roles seed) — deliberately NOT
   * available to the branch staff who'd otherwise be the one asking for the
   * exception, matching accounting:reverse's own separation-of-duties
   * reasoning.
   *
   * Realizes accrual up to right now UNDER THE OLD TERMS before applying any
   * new value — without this, changing e.g. interestRate mid-period would
   * retroactively recompute interest already owed under the old rate the
   * next time anything touches the loan, silently rewriting history. Every
   * changed field is captured in a LoanTermsChangeLogEntity row (old/new
   * pair, mandatory reason) — the latest values still drive every future
   * calculation exactly like a disbursement-time snapshot would, this just
   * lets that snapshot be corrected with a permanent paper trail.
   */
  async updateLoanTerms(
    bankId: string,
    branchId: string,
    accountId: string,
    dto: UpdateLoanTermsDto,
    user: UserEntity,
  ): Promise<LoanApplicationEntity> {
    const account = await this.findOneForBranch(bankId, branchId, accountId, user);

    const fieldsProvided = (
      ['dueDate', 'interestRate', 'penalInterestRate', 'interestAccrualFrequency', 'accrualTimingMode'] as const
    ).filter((f) => dto[f] !== undefined);
    if (fieldsProvided.length === 0) {
      throw new CodedBadRequestException(
        'ACCOUNTS.NO_TERMS_CHANGES_PROVIDED',
        'Change at least one field to edit this loan\'s terms.',
      );
    }

    return runInTransaction(async () => {
      const manager = this.dataSource.manager;
      const loan = await manager.findOne(LoanApplicationEntity, {
        where: { loanAccountId: account.id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!loan) {
        throw new CodedNotFoundException('ACCOUNTS.LOAN_NOT_FOUND', 'This account has no linked loan application.');
      }
      if (loan.status !== 'DISBURSED') {
        throw new CodedBadRequestException(
          'ACCOUNTS.CANNOT_EDIT_TERMS_STATUS',
          `Cannot edit terms on a loan with status: ${loan.status}. Only a disbursed (active) loan's terms can be edited.`,
          { status: loan.status },
        );
      }

      // Anchor accrual to now, under the CURRENT terms, before anything below
      // changes them — see this method's own doc comment.
      await realizeLoanAccrual(manager, loan, user.id, BusinessClock.now(), { toDate: true });

      const changes: Record<string, { old: unknown; new: unknown }> = {};
      const applyField = (field: (typeof fieldsProvided)[number], newValue: unknown) => {
        // dueDate needs its own comparison: `loan.dueDate` is a full
        // timestamptz (`2026-11-28T18:30:00.000Z`) but `newValue` is the
        // plain yyyy-mm-dd the date-picker/IsDateString both use — comparing
        // them as raw strings never matches even when nothing actually
        // changed, which previously let a re-submission of the SAME date
        // slip through as a bogus "changed" entry. Both sides are normalized
        // to the same yyyy-mm-dd shape before comparing, and that's also
        // what gets stored in `changes` (never the mixed formats).
        const oldValue =
          field === 'dueDate'
            ? (loan.dueDate ? loan.dueDate.toISOString().slice(0, 10) : null)
            : ((loan as any)[field] ?? null);
        if (String(oldValue) === String(newValue)) return; // no-op, don't log a non-change
        changes[field] = { old: oldValue, new: newValue };
        (loan as any)[field] = field === 'dueDate' ? new Date(newValue as string) : newValue;
      };
      if (dto.dueDate !== undefined) applyField('dueDate', dto.dueDate);
      if (dto.interestRate !== undefined) applyField('interestRate', dto.interestRate);
      if (dto.penalInterestRate !== undefined) applyField('penalInterestRate', dto.penalInterestRate);
      if (dto.interestAccrualFrequency !== undefined) applyField('interestAccrualFrequency', dto.interestAccrualFrequency);
      if (dto.accrualTimingMode !== undefined) applyField('accrualTimingMode', dto.accrualTimingMode);

      if (Object.keys(changes).length === 0) {
        throw new CodedBadRequestException(
          'ACCOUNTS.NO_TERMS_CHANGES_PROVIDED',
          'Every field submitted already matches this loan\'s current terms — nothing to change.',
        );
      }

      loan.updatedBy = user.id;
      await manager.save(loan);

      await manager.save(
        manager.create(LoanTermsChangeLogEntity, {
          bankId,
          branchId,
          accountId: account.id,
          loanApplicationId: loan.id,
          changes,
          reason: dto.reason,
          createdBy: user.id,
          updatedBy: user.id,
        }),
      );

      // The terms belong to the loan row, but they are presented and edited
      // as this ACCOUNT's terms, and the change log below records them
      // against the account. Its own audit stamp has to agree, or Record
      // Info on that page keeps reporting the date the account was opened.
      // update() (not save()) on purpose — see this file's updateStatus for
      // why saving a findOne'd account writes a stale updated_by FK.
      await manager.update(AccountEntity, account.id, { updatedBy: user.id });

      // Also on the account's own change history. The dedicated terms log
      // above is the auditor's view (it carries the mandatory reason); this
      // is the "what has happened to this record" view that the Change
      // History dialog on this very page reads. Without it, editing a rate
      // and then opening Change History reported nothing had changed.
      await this.changeLogService.record({
        resource: 'account',
        entityId: account.id,
        before: Object.fromEntries(Object.entries(changes).map(([k, v]) => [k, v.old])),
        after: Object.fromEntries(Object.entries(changes).map(([k, v]) => [k, v.new])),
        trackedFields: Object.keys(changes),
        bankId,
        branchId,
        userId: user.id,
      });

      this.logger.warn(
        `[LOAN_TERMS_EDITED] ${Object.keys(changes).join(', ')} on loan ${loan.id} (account ${account.accountNumber}) by ${user.email} — reason: ${dto.reason}`,
      );
      return loan;
    });
  }

  /** One loan account's Edit Terms history, most recent first — mirrors
   * getSettlementAdjustments()'s exact shape/pagination. */
  async getTermsChangeLog(
    bankId: string,
    branchId: string,
    accountId: string,
    user: UserEntity,
    filters: { limit: number; offset: number },
  ): Promise<{ data: LoanTermsChangeLogEntity[]; total: number }> {
    await this.findOneForBranch(bankId, branchId, accountId, user);

    const repo = this.dataSource.getRepository(LoanTermsChangeLogEntity);
    const [data, total] = await repo
      .createQueryBuilder('log')
      .leftJoinAndSelect('log.creator', 'creator')
      .where('log.accountId = :accountId', { accountId })
      .andWhere('log.bankId = :bankId', { bankId })
      .orderBy('log.createdAt', 'DESC')
      .skip(filters.offset)
      .take(filters.limit)
      .getManyAndCount();

    return { data, total };
  }

  /** This account's own status-change/renewal history, most recent first —
   * see EntityChangeLogEntity's own doc comment. Distinct from
   * getTermsChangeLog() above (loan-specific Edit Terms feature, its own
   * dedicated table). */
  async getAccountChangeLog(
    id: string,
    filters: { limit: number; offset: number; dateFrom?: string; dateTo?: string },
  ) {
    const page = await this.changeLogService.list('account', id, filters);
    // A collecting agent is stored as a user id; show the person's name.
    const ids = new Set<string>();
    for (const row of page.data) {
      const c = (row.changes as any)?.agentUserId;
      if (c?.old) ids.add(String(c.old));
      if (c?.new) ids.add(String(c.new));
    }
    if (ids.size) {
      const users = await this.dataSource.getRepository(UserEntity).find({
        where: { id: In([...ids]) },
        select: { id: true, firstName: true, lastName: true, username: true },
      });
      const name = new Map(users.map((u) => [u.id, [u.firstName, u.lastName].filter(Boolean).join(' ').trim() || u.username || u.id]));
      for (const row of page.data) {
        const c = (row.changes as any)?.agentUserId;
        if (!c) continue;
        if (c.old) c.old = name.get(String(c.old)) ?? c.old;
        if (c.new) c.new = name.get(String(c.new)) ?? c.new;
      }
    }
    return page;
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
      channel?: string;
      accountType?: string;
      flag?: string;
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

    this.applyTxnFilters(query, filters);

    const [data, total] = await query
      .orderBy('txn.valueDate', 'DESC')
      .addOrderBy('txn.createdAt', 'DESC')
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
      .orderBy('txn.valueDate', 'DESC')
      .addOrderBy('txn.createdAt', 'DESC')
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
      flag?: string;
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
    this.applyAccountFlag(query, filters.flag);
    if (filters.search) {
      const term = `%${filters.search.trim()}%`;
      query.andWhere(
        '(account.accountNumber ILIKE :term OR customer.firstName ILIKE :term OR customer.lastName ILIKE :term)',
        { term },
      );
    }

    const total = await query.getCount();
    // Same ordering rule the customer's own account cards use: live accounts
    // first, then still-open-but-not-transactable ones (FROZEN/BLOCKED/
    // DORMANT/INOPERATIVE/NPA/UNDER_LITIGATION), then CLOSED. Done in SQL
    // rather than client-side because these lists are paginated — sorting a
    // page after the fact would only reorder within that page, leaving an
    // ACTIVE account stranded on page 2 behind a closed one on page 1.
    const { entities, raw } = await this.withListExtras(query)
      // The rank is SELECTed under an alias and ordered by that alias:
      // TypeORM parses orderBy()'s first argument as "alias.column", so a raw
      // CASE expression passed there is read as a table alias and blows up
      // with «"CASE account" alias was not found».
      .addSelect(
        `CASE account.status WHEN 'ACTIVE' THEN 0 WHEN 'CLOSED' THEN 2 ELSE 1 END`,
        'status_rank',
      )
      .orderBy('status_rank', 'ASC')
      .addOrderBy('account.createdAt', 'DESC')
      .skip(filters.offset)
      .take(filters.limit)
      .getRawAndEntities();

    return { data: this.zipListExtras(entities, raw), total };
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
      channel?: string;
      accountType?: string;
      flag?: string;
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
    this.applyTxnFilters(query, filters);

    const [data, total] = await query
      .orderBy('txn.valueDate', 'DESC')
      .addOrderBy('txn.createdAt', 'DESC')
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
      relations: ['branch', 'customer', 'creator', 'updater', 'closer'],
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

    // The bank's own custom fields for accounts — checked first, so a bad
    // value is reported before anything else is looked up.
    const customFields = await this.customFieldsService.cleanForCreate(
      bankId, CustomFieldEntityType.ACCOUNT, dto.customFields,
    );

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

    const customerBlock = this.customerOpeningBlock(customer);
    if (customerBlock) {
      throw new CodedBadRequestException(customerBlock.code, customerBlock.message, { field: 'customer' });
    }
    if (customer.kycStatus !== KycStatus.VERIFIED) {
      throw new CodedBadRequestException(
        'ACCOUNTS.KYC_NOT_VERIFIED',
        `Account Opening Blocked: Customer's KYC is ${customer.kycStatus}. An account cannot be opened until KYC is verified.`,
        { kycStatus: customer.kycStatus },
      );
    }

    // Pigmy only: who collects from this member (checked, not trusted).
    // Required for a pigmy account.
    if (dto.agentUserId !== undefined || dto.accountType === AccountType.PIGMY) {
      dto.agentUserId = await this.checkPigmyAgent(bankId, branchId, dto.accountType, dto.agentUserId);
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

    // Refuse a missing nominee BEFORE an account number is taken. The same
    // check further down used to run after numbering, so every refused
    // opening burned a number — a bank's first savings account came out as
    // SB001004 because three attempts without a nominee had used 001-003,
    // and gaps in an account-number series are what an auditor asks about.
    if (
      NOMINEE_REQUIRED_ACCOUNT_TYPES.includes(dto.accountType) &&
      (!dto.nominees || dto.nominees.length === 0)
    ) {
      throw new CodedBadRequestException(
        'ACCOUNTS.NOMINEE_REQUIRED',
        `${product?.productName ?? 'This product'} requires at least one nominee to be registered at opening.`,
        { productName: product?.productName ?? 'This product' },
      );
    }
    this.assertNomineeSharesTotal100(dto.nominees);
    if (RENEWABLE_DEPOSIT_TYPES.includes(dto.accountType) && !(Number(dto.openingDeposit) > 0)) {
      throw new CodedBadRequestException(
        'ACCOUNTS.OPENING_DEPOSIT_REQUIRED',
        `${product?.productName ?? 'This deposit product'} requires an opening deposit amount to be provided — a Fixed/Recurring Deposit cannot be opened without its principal.`,
        { productName: product?.productName ?? 'This deposit product' },
      );
    }

    // Generate account number from this account type's own number range —
    // self-heal (provision it with the correct type-specific prefix) rather
    // than falling back to the generic SAVINGS/"SB" range, which used to
    // make every FD/RD/Current/Share/... account number start "SB-" on any
    // bank that never had that specific sequence configured.
    const accountNumberType = `ACCOUNT_${dto.accountType}`;
    // The branch's own series for this account type — made on first use if
    // the branch doesn't have it yet. It skips numbers already taken itself.
    const nextAccountNumber = async (): Promise<string> =>
      this.nrService.getNextNumber(bankId, accountNumberType, { branchId });

    // Skip past any number that's somehow already taken on this bank rather
    // than letting the INSERT die on accounts' UQ_ACCOUNT_NUMBER_PER_BANK
    // unique constraint (a 500 to the teller, mid-transaction). That happens
    // for real whenever a bank opened accounts under the OLD generic-SAVINGS
    // fallback and then got a fresh, lower-numbered ACCOUNT_<TYPE> sequence
    // — ensureAccountTypeSequence() now seeds past that high-water mark for
    // NEW sequences, but a bank that already has a mis-seeded one still
    // needs to walk its sequence forward to clear the overlap, which this
    // does on the next open. Also covers the ordinary concurrent-open race.
    let accountNumber = await nextAccountNumber();
    for (let attempt = 0; attempt < 25; attempt++) {
      const taken = await this.repo.findOne({
        where: { bankId, accountNumber },
        select: { id: true },
        withDeleted: true,
      });
      if (!taken) break;
      this.logger.warn(
        `[ACCOUNT_NUMBER_COLLISION] ${accountNumber} already exists for bank ${bankId} — advancing ${accountNumberType}.`,
      );
      accountNumber = await nextAccountNumber();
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
          // Only meaningful for FD/RD (RENEWABLE_DEPOSIT_TYPES) —
          // computeDepositAccrual() never reads this for any other
          // accountType, so snapshotting it unconditionally here is harmless.
          // See InterestCalculationMethod's own doc comment.
          interestCalculationMethod: product.interestCalculationMethod,
        }
      : {};

    const openedAt = dto.openedAt ? new Date(dto.openedAt) : BusinessClock.now();

    // FD/RD only: the frontend collects a maturity DATE, not a tenure in
    // months, so this derives the term length DepositRenewalService needs to
    // know how long to auto-renew for later — whole months between opening
    // and maturity, rounded to the nearest month rather than floored, so a
    // maturity date landing a day or two either side of an exact month
    // boundary still resolves to the intended round-number tenure.
    // Mandatory for FD/RD — same reasoning as openingDeposit just below: a
    // Fixed/Recurring Deposit has no meaningful "no maturity" state, since
    // the entire renewal/maturity-tracking system (DepositRenewalService,
    // this account's own "matured, can be renewed" gate) depends on it
    // being set. Previously only checked IF present (`&& dto.maturityDate`
    // below skipped this whole block silently when it was omitted), so a
    // request that left it out — bypassing the frontend's own required
    // validator, or simply predating it — could open an FD/RD with no
    // maturity date at all.
    if (RENEWABLE_DEPOSIT_TYPES.includes(dto.accountType) && !dto.maturityDate) {
      throw new CodedBadRequestException(
        'ACCOUNTS.MATURITY_DATE_REQUIRED',
        `${product?.productName ?? 'This deposit product'} requires a maturity date — a Fixed/Recurring Deposit cannot be opened without one.`,
        { productName: product?.productName ?? 'This deposit product' },
      );
    }

    // A pigmy is sold as "a 24-month scheme", not as a date the teller works
    // out, so its maturity is derived from the product's own term when the
    // caller does not supply one. FD/RD keep demanding an explicit date -
    // theirs is negotiated per deposit.
    if (
      dto.accountType === AccountType.PIGMY
      && !dto.maturityDate
      && product?.defaultTenureMonths
    ) {
      const m = new Date(openedAt);
      m.setMonth(m.getMonth() + Number(product.defaultTenureMonths));
      dto.maturityDate = `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}-${String(m.getDate()).padStart(2, '0')}`;
    }

    let tenureMonths: number | null = null;
    if (MATURING_DEPOSIT_TYPES.includes(dto.accountType) && dto.maturityDate) {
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
    // Nominee — mandatory for personal deposit/share holdings (see
    // NOMINEE_REQUIRED_ACCOUNT_TYPES's own doc comment on why CURRENT and
    // every LOAN_* type are excluded). At least one full nominee row
    // (firstName/lastName/relationship — see AccountNomineeDto) is required;
    // each row's own field-level validators (class-validator on
    // AccountNomineeDto) already reject a structurally incomplete row before
    // this method ever runs.
    if (
      NOMINEE_REQUIRED_ACCOUNT_TYPES.includes(dto.accountType) &&
      (!dto.nominees || dto.nominees.length === 0)
    ) {
      throw new CodedBadRequestException(
        'ACCOUNTS.NOMINEE_REQUIRED',
        `${product?.productName ?? 'This product'} requires at least one nominee to be registered at opening.`,
        { productName: product?.productName ?? 'This product' },
      );
    }
    this.assertNomineeSharesTotal100(dto.nominees);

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
      customFields: Object.keys(customFields).length ? customFields : null,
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
      // Kept in step even though the real nominee data now lives in
      // AccountNomineeEntity rows (created just below, once this account has
      // an id) — legacy display code (overviewGroups' "Nominee Registered"
      // row) still reads this boolean directly.
      nomineeRegistered: (dto.nominees?.length ?? 0) > 0,
      // The base a SIMPLE-method account's interest computes against (see
      // computeDepositAccrual()'s own comment). For FD/RD it's fixed for the
      // account's whole life. For a transactional interest-bearing type
      // (Savings/Current/Share/NRE/NRO) it's instead a running "customer's
      // own money" tracker that postTransaction() keeps in step with every
      // real CREDIT/DEBIT (but never with a credited-interest movement) —
      // seeded here to the opening deposit just like FD/RD. Left null for a
      // COMPOUND-method account of either kind (harmlessly unused even if
      // set) and for any non-interest-bearing accountType.
      interestPrincipalBase: RENEWABLE_DEPOSIT_TYPES.includes(dto.accountType)
        ? openingDeposit
        : INTEREST_BEARING_ACCOUNT_TYPES.includes(dto.accountType) &&
            product?.interestCalculationMethod ===
              InterestCalculationMethod.SIMPLE
          ? openingDeposit
          : null,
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
      if (dto.nominees?.length) {
        const nomineeRows = dto.nominees.map((n) =>
          manager.create(AccountNomineeEntity, {
            bankId,
            branchId,
            accountId: savedAccount.id,
            firstName: n.firstName,
            middleName: n.middleName ?? null,
            lastName: n.lastName,
            phoneNumber: n.phoneNumber ?? null,
            relationship: n.relationship,
            sharePercentage: n.sharePercentage,
            // The nominee's name in the society's script, alongside the Latin.
            localizedNames: sanitizeLocalizedNames(n.localizedNames),
            createdBy: user.id,
            updatedBy: user.id,
          }),
        );
        await manager.save(AccountNomineeEntity, nomineeRows);
      }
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
        // Opened on a past working date: it has been earning since then.
        await this.backdated.finishDeposit(manager, savedAccount, user.id);

        // And tell the books. Every later movement reaches the ledger
        // through postTransaction(); this one was written straight to the
        // transactions table and announced to nobody, so a member's opening
        // deposit sat in their account and never in the society's books —
        // a reconciliation break that grew with every account opened.
        //
        // Inside the same transaction as the account and its credit, so all
        // three commit together: books showing funding for an account that
        // does not exist would be a worse failure than the one being fixed.
        await this.ledger.onCounterTransaction(
          {
            bankId,
            branchId: savedAccount.branchId ?? null,
            accountId: savedAccount.id,
            accountType: savedAccount.accountType,
            accountNumber: savedAccount.accountNumber,
            customerName: customer
              ? `${customer.firstName ?? ''} ${customer.lastName ?? ''}`.trim()
              : null,
            type: 'CREDIT',
            amount: openingDeposit,
            channel: TransactionChannel.BRANCH,
            transactionId: txn.id,
            note: 'Opening deposit',
            userId: user.id,
          },
          manager,
        );
      }
      return savedAccount;
    });

    this.logger.log(
      `[ACCOUNT_OPENED] ${saved.accountNumber} (${saved.accountType}) for Customer ${customerId} by ${user.email}` +
        (openingDeposit > 0 ? ` | Opening deposit: ₹${openingDeposit}` : ''),
    );
    // Welcome message for the new account (after the work is saved).
    this.bankingMessages.accountOpened(bankId, saved.id);
    return saved;
  }

  /**
   * Every nominee's share on one account must sum to exactly 100% — the
   * direct counterpart of LoanOnboardingController.validateGuarantors()'s
   * own "guaranteed amounts must sum to the loan amount" rule, and enforced
   * at both creation and every later edit for the same reason: a partially-
   * allocated account is a real problem on the day it actually has to pay
   * out, not something to discover then. A 0.01 tolerance absorbs ordinary
   * decimal representation (e.g. three-way 33.33/33.33/33.34). An empty list
   * is not this rule's business — "is a nominee required at all" is checked
   * separately by the caller.
   */
  private assertNomineeSharesTotal100(
    nominees: Array<{ sharePercentage: number }> | undefined,
  ): void {
    if (!nominees || nominees.length === 0) return;
    const total = nominees.reduce((sum, n) => sum + (Number(n.sharePercentage) || 0), 0);
    if (Math.abs(total - 100) > 0.01) {
      throw new CodedBadRequestException(
        'ACCOUNTS.NOMINEE_SHARES_MUST_TOTAL_100',
        `Nominee shares must add up to exactly 100% — they currently total ${total.toFixed(2)}%.`,
        { total: Number(total.toFixed(2)) },
      );
    }
  }

  /**
   * All nominees on file for this account — real AccountNomineeEntity rows,
   * ordered oldest-first (same convention LoanGuarantorEntity's own read-back
   * uses). Falls back to a single SYNTHETIC row built from the account's
   * legacy nomineeName/nomineeRelationship columns only when this table has
   * zero real rows for it and those legacy fields are actually set — lets a
   * pre-existing account (opened before this table existed) still show its
   * nominee with no data migration ever needed. That synthetic row has no
   * real id (`legacy: true` marks it instead) and is never itself editable;
   * saving ANY change via updateNominees() always replaces it with real rows.
   */
  async getNominees(
    bankId: string,
    branchId: string,
    customerId: string,
    accountId: string,
    user: UserEntity,
  ): Promise<Array<{ id: string | null; firstName: string; middleName: string | null; lastName: string; phoneNumber: string | null; relationship: string | null; sharePercentage: number; legacy?: boolean }>> {
    const account = await this.findOne(bankId, branchId, customerId, accountId, user);
    const rows = await this.nomineeRepo.find({
      where: { accountId },
      order: { createdAt: 'ASC' },
    });
    if (rows.length > 0) {
      return rows.map((n) => ({
        id: n.id,
        firstName: n.firstName,
        middleName: n.middleName,
        lastName: n.lastName,
        phoneNumber: n.phoneNumber,
        relationship: n.relationship,
        sharePercentage: Number(n.sharePercentage),
        localizedNames: n.localizedNames,
      }));
    }
    if (account.nomineeName) {
      return [
        {
          id: null,
          firstName: account.nomineeName,
          middleName: null,
          lastName: '',
          phoneNumber: null,
          relationship: account.nomineeRelationship,
          // A legacy single nominee is by definition the only one on the
          // account, so the whole balance was always theirs.
          sharePercentage: 100,
          legacy: true,
        },
      ];
    }
    return [];
  }

  /**
   * Full-replace nominee editor — same "delete every existing row, insert
   * the new set" shape as MakerCheckerService.updateLoanGuarantors(), for the
   * exact same reason: the list is always small and always resubmitted whole
   * from the UI, so there's no benefit to diff/patch semantics. Re-validates
   * "at least one nominee" for a NOMINEE_REQUIRED_ACCOUNT_TYPES account on
   * every edit too — a nominee-required account can never be edited down to
   * zero nominees, only ever have its list replaced with a non-empty one.
   */
  async updateNominees(
    bankId: string,
    branchId: string,
    customerId: string,
    accountId: string,
    dto: UpdateAccountNomineesDto,
    user: UserEntity,
  ): Promise<Array<{ id: string; firstName: string; middleName: string | null; lastName: string; phoneNumber: string | null; relationship: string; sharePercentage: number }>> {
    const account = await this.findOne(bankId, branchId, customerId, accountId, user);
    if (account.status === AccountStatus.CLOSED) {
      throw new CodedBadRequestException('ACCOUNTS.CANNOT_MODIFY_CLOSED', 'Cannot modify a closed account.');
    }
    if (
      NOMINEE_REQUIRED_ACCOUNT_TYPES.includes(account.accountType) &&
      (!dto.nominees || dto.nominees.length === 0)
    ) {
      throw new CodedBadRequestException(
        'ACCOUNTS.NOMINEE_REQUIRED',
        'At least one nominee is required for this account type.',
      );
    }
    this.assertNomineeSharesTotal100(dto.nominees);

    const saved = await runInTransaction(async () => {
      const manager = this.dataSource.manager;
      await manager.delete(AccountNomineeEntity, { accountId });
      const rows = dto.nominees.map((n) =>
        manager.create(AccountNomineeEntity, {
          bankId,
          branchId,
          accountId,
          firstName: n.firstName,
          middleName: n.middleName ?? null,
          lastName: n.lastName,
          phoneNumber: n.phoneNumber ?? null,
          relationship: n.relationship,
          sharePercentage: n.sharePercentage,
          localizedNames: sanitizeLocalizedNames(n.localizedNames),
          createdBy: user.id,
          updatedBy: user.id,
        }),
      );
      const inserted = rows.length ? await manager.save(AccountNomineeEntity, rows) : [];
      account.nomineeRegistered = inserted.length > 0;
      account.updatedBy = user.id;
      delete (account as any).updater;
      delete (account as any).closer;
      await manager.save(AccountEntity, account);
      return inserted;
    });

    this.logger.log(
      `[ACCOUNT_NOMINEES_UPDATED] ${account.accountNumber}: ${saved.length} nominee(s) by ${user.email}`,
    );
    return saved.map((n) => ({
      id: n.id,
      firstName: n.firstName,
      middleName: n.middleName,
      lastName: n.lastName,
      phoneNumber: n.phoneNumber,
      relationship: n.relationship,
      sharePercentage: Number(n.sharePercentage),
      localizedNames: n.localizedNames,
    }));
  }

  /**
   * Best-effort auto-account-opening for a customer whose KYC just became
   * VERIFIED — called from CustomersService.create()'s autoVerify branch and
   * from CustomersService.verifyKyc(). Reads CustomerEntity
   * .autoCreateSavingsAccount/autoCreateShareAccount (checkboxes set at
   * onboarding, both default true) and opens each requested type against
   * the bank's own active product, preferring an unrestricted product
   * (ordered senior-citizen/NRI-only last) so a random customer is most
   * likely to qualify.
   *
   * Never throws — this runs inside the same request as the KYC mutation
   * that triggered it (verifyKyc()'s save, or create()'s save), which is
   * itself wrapped in the ambient per-request transaction. A missing
   * product or a failed eligibility check is a configuration gap for branch
   * staff to fix manually via "New Account", not a reason to roll back a
   * KYC approval that already succeeded on its own terms.
   */
  async autoOpenDefaultAccounts(
    customer: CustomerEntity,
    user: UserEntity,
  ): Promise<{ opened: AccountType[]; skipped: { type: AccountType; reason: string }[] }> {
    const opened: AccountType[] = [];
    const skipped: { type: AccountType; reason: string }[] = [];

    const wanted: AccountType[] = [];
    if (customer.autoCreateSavingsAccount) wanted.push(AccountType.SAVINGS);
    if (customer.autoCreateShareAccount) wanted.push(AccountType.SHARE);

    for (const accountType of wanted) {
      try {
        const product = await this.productRepo.findOne({
          where: { bankId: customer.bankId, accountType, isActive: true },
          order: {
            seniorCitizenOnly: 'ASC',
            nriOnly: 'ASC',
            createdAt: 'ASC',
          } as any,
        });
        if (!product) {
          skipped.push({
            type: accountType,
            reason: `No active ${accountType} product configured for this bank.`,
          });
          continue;
        }
        await this.create(
          customer.bankId,
          customer.branchId,
          customer.id,
          { accountType, productId: product.id } as CreateAccountDto,
          user,
        );
        opened.push(accountType);
      } catch (error) {
        this.logger.warn(
          `[AUTO_ACCOUNT_SKIPPED] ${accountType} for customer ${customer.customerNumber}: ${getErrorMessage(error)}`,
        );
        skipped.push({ type: accountType, reason: getErrorMessage(error) });
      }
    }

    return { opened, skipped };
  }

  /**
   * The collecting agent on a pigmy account: an active staff member of the
   * account's own branch whose role can take collections (accounting:
   * create, the same right the Pigmy Collect app needs). Null or empty
   * clears it. Other account types have no agent.
   */
  private async checkPigmyAgent(
    bankId: string,
    branchId: string,
    accountType: AccountType | string,
    agentUserId: string | null | undefined,
  ): Promise<string | null> {
    if (!agentUserId) {
      if (accountType === AccountType.PIGMY) {
        throw new CodedBadRequestException('ACCOUNTS.AGENT_REQUIRED', 'Choose the collecting agent for this pigmy account.');
      }
      return null;
    }
    if (accountType !== AccountType.PIGMY) {
      throw new CodedBadRequestException('ACCOUNTS.AGENT_PIGMY_ONLY', 'Only a pigmy account has a collecting agent.');
    }
    const agent = await this.dataSource.getRepository(UserEntity).findOne({
      where: { id: agentUserId },
      relations: ['role'],
    });
    if (!agent || agent.bankId !== bankId || agent.branchId !== branchId) {
      throw new CodedBadRequestException(
        'ACCOUNTS.AGENT_NOT_IN_BRANCH',
        'The collecting agent must be a staff member of this branch.',
      );
    }
    const name = [agent.firstName, agent.lastName].filter(Boolean).join(' ').trim() || agent.username || agent.email || 'This user';
    if (!agent.isActive) {
      throw new CodedBadRequestException(
        'ACCOUNTS.AGENT_INACTIVE',
        `${name} is no longer active. Choose another collecting agent.`,
        { name },
      );
    }
    if (agent.isPigmyCollector !== true) {
      throw new CodedBadRequestException(
        'ACCOUNTS.AGENT_NOT_COLLECTOR',
        `${name} is not marked as a pigmy collector. Turn on "Pigmy collector" on their user page first.`,
        { name },
      );
    }
    if ((agent.role?.permissions as any)?.accounting?.create !== true) {
      throw new CodedBadRequestException(
        'ACCOUNTS.AGENT_CANNOT_COLLECT',
        `${name}'s role cannot take collections. Choose someone who can, or give the role "Accounting: create".`,
        { name },
      );
    }
    return agent.id;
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

    // A changed collecting agent is checked like at opening; the change log
    // below keeps who it was before.
    if (dto.agentUserId !== undefined) {
      dto.agentUserId = await this.checkPigmyAgent(bankId, branchId, account.accountType, dto.agentUserId);
    }

    // NOTE: NestJS's ValidationPipe transform step can leave UpdateAccountDto
    // fields NOT present in the request body as own-enumerable `undefined`
    // properties on the instance (rather than simply absent) — Object.keys()
    // alone would then wrongly include every DTO field, not just the ones
    // actually submitted. Filtering out `undefined` values is the reliable
    // "was this field actually sent" check; every other *Service's identical
    // trackedFields computation carries the same guard for this reason.
    const trackedFields = Object.keys(dto).filter((f) => f !== 'metadata' && (dto as any)[f] !== undefined);
    const beforeSnapshot: Record<string, unknown> = {};
    for (const field of trackedFields) beforeSnapshot[field] = (account as any)[field];

    Object.assign(account, {
      ...dto,
      updatedBy: user.id,
    });
    // findOne() above now loads the `updater` relation; left attached,
    // save() derives updated_by's FK from that STALE object instead of the
    // updatedBy scalar just set (same bug class fixed in Banks/Branches/
    // Roles/Customers).
    delete (account as any).updater;
    const saved = await this.repo.save(account);
    await this.recordLockService.release('accounts', accountId, user);

    await this.changeLogService.record({
      resource: 'account',
      entityId: accountId,
      before: beforeSnapshot,
      after: dto as Record<string, unknown>,
      trackedFields,
      bankId,
      branchId,
      userId: user.id,
    });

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

    // 🛡️ A reason is mandatory for every status other than ACTIVE. Taking an
    // account out of service — frozen, blocked, dormant, closed — is something
    // a customer will eventually ask about, and an unexplained status change
    // leaves whoever fields that question with nothing to go on. ACTIVE is
    // exempt: restoring an account to normal service needs no justification.
    const reasonCode = dto.statusReasonCode?.trim() || '';
    const reasonNote = dto.statusReasonNote?.trim() || '';
    if (dto.status !== AccountStatus.ACTIVE && !reasonCode && !reasonNote) {
      throw new CodedBadRequestException(
        'ACCOUNTS.STATUS_REASON_REQUIRED',
        `A reason is required when setting an account to ${dto.status}.`,
        { status: dto.status },
      );
    }
    // 'OTHER' is the UI's escape hatch for a case the coded list does not
    // cover — on its own it says nothing, so it has to carry the explanation.
    if (reasonCode === 'OTHER' && !reasonNote) {
      throw new CodedBadRequestException(
        'ACCOUNTS.STATUS_REASON_NOTE_REQUIRED',
        'Describe the reason when choosing "Other".',
      );
    }

    const beforeStatus = {
      status: account.status,
      statusReasonCode: account.statusReasonCode,
      statusReasonNote: account.statusReasonNote,
      freezeReference: account.freezeReference,
    };

    account.status = dto.status;
    account.statusReasonCode = reasonCode || null;
    account.statusReasonNote = reasonNote || null;
    account.freezeReference = dto.freezeReference ?? null;
    account.updatedBy = user.id;

    if (dto.status === AccountStatus.CLOSED) {
      // Accounts close as of today, even on a past working date — the same
      // rule as loans and deposits (closing never back-dates).
      account.closedAt = new Date();
      account.closedBy = user.id;
    }

    // Same stale-relation fix as update() above.
    delete (account as any).updater;
    delete (account as any).closer;
    const saved = await this.repo.save(account);
    this.logger.warn(
      `[ACCOUNT_STATUS] ${account.accountNumber} → ${dto.status} by ${user.email}`,
    );

    await this.changeLogService.record({
      resource: 'account',
      entityId: accountId,
      before: beforeStatus,
      after: { status: dto.status, statusReasonCode: dto.statusReasonCode ?? null, freezeReference: dto.freezeReference ?? null },
      trackedFields: ['status', 'statusReasonCode', 'statusReasonNote', 'freezeReference'],
      bankId,
      branchId,
      userId: user.id,
    });

    if (dto.status === AccountStatus.CLOSED) this.bankingMessages.accountClosed(bankId, accountId);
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
    await this.backdated.assertNoLaterEntries(this.dataSource.manager, account.id);
    const now = BusinessClock.now();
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

    const beforeRenewal = { interestRate: account.interestRate, tenureMonths: (account as any).tenureMonths ?? null };

    const result = await runInTransaction(async () => {
      // The renewal realises interest to the maturity date on its way
      // through; that too has to reach the books, inside the same
      // transaction as the renewal itself.
      const r = await renewDeposit(
        this.dataSource.manager,
        account,
        dto.newInterestRate,
        dto.newTenureMonths,
        user.id,
      );
      await this.postRealizedInterestToLedger(
        account, r.interestRealized, user.id, this.dataSource.manager,
      );
      return r;
    });

    this.logger.log(
      `[ACCOUNT_RENEWED] ${account.accountNumber} renewed at ${dto.newInterestRate}% for ${dto.newTenureMonths}mo ` +
        `(effective ${toLocalDateString(result.renewalStartDate)}) by ${user.email}`,
    );

    await this.changeLogService.record({
      resource: 'account',
      entityId: accountId,
      before: beforeRenewal,
      after: { interestRate: dto.newInterestRate, tenureMonths: dto.newTenureMonths },
      trackedFields: ['interestRate', 'tenureMonths'],
      bankId,
      branchId,
      userId: user.id,
    });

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
          alert: 'INAPP_DEPOSIT_RENEWED',
          values: { 'alert.account': account.accountNumber, 'alert.rate': `${dto.newInterestRate}%`, 'alert.date': alertDate(result.newMaturityDate), 'alert.by': personName(user) },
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


  /**
   * Resolve a beneficiary account from the number a teller has been given,
   * anywhere in the SAME bank (a transfer to another branch of the same bank
   * is ordinary business; another bank is not something this system can move
   * money to at all).
   *
   * Deliberately returns identity only — account number, holder name, type,
   * branch, status. NOT the balance, and not the holder's contact details:
   * knowing an account number must not become a way to read a stranger's
   * balance. What the teller needs before committing is confirmation that the
   * number belongs to the person the customer named, and that is exactly what
   * this gives them.
   */
  async lookupTransferBeneficiary(
    bankId: string,
    branchId: string,
    accountNumber: string,
    user: UserEntity,
  ) {
    this.assertScope(user, bankId, branchId);
    const trimmed = (accountNumber || '').trim();
    if (!trimmed) {
      throw new CodedBadRequestException('ACCOUNTS.TRANSFER_ACCOUNT_NUMBER_REQUIRED', 'Enter the beneficiary account number.');
    }

    const account = await this.repo.findOne({
      where: { bankId, accountNumber: trimmed },
      relations: ['customer', 'branch'],
    });
    if (!account) {
      throw new CodedNotFoundException(
        'ACCOUNTS.TRANSFER_BENEFICIARY_NOT_FOUND',
        `No account '${trimmed}' exists in this bank.`,
        { accountNumber: trimmed },
      );
    }

    // A loan account can't be a transfer target — repayments have their own
    // principal/interest-splitting path (see postTransactionCore()'s loan
    // guard), and a plain credit here would silently desynchronise the loan.
    // Detected by the presence of a linked loan application, exactly as that
    // guard does, rather than by a second copy of the loan-type list.
    const isLoan = !!(await this.dataSource
      .getRepository(LoanApplicationEntity)
      .findOne({ where: { loanAccountId: account.id } }));

    return {
      id: account.id,
      accountNumber: account.accountNumber,
      accountType: account.accountType,
      status: account.status,
      branchId: account.branchId,
      branchName: account.branch?.name ?? null,
      customerId: account.customerId,
      customerNumber: account.customer?.customerNumber ?? null,
      holderName: [account.customer?.firstName, account.customer?.middleName, account.customer?.lastName]
        .filter(Boolean)
        .join(' '),
      isLoanAccount: isLoan,
      // Whether this account can actually receive the money, resolved here so
      // the UI can say why up front instead of letting someone fill in an
      // amount and only then be refused.
      canReceive: !isLoan && account.status === AccountStatus.ACTIVE,
    };
  }

  /**
   * Move money from one account to another inside the same bank: a DEBIT on
   * the source and a CREDIT on the beneficiary, both posted through
   * postTransactionCore() so a transfer obeys exactly the same rules as a
   * manually keyed Credit/Debit pair — drawing power and overdraft, the daily
   * and per-channel withdrawal caps, live interest realization, the
   * beneficiary product's balance cap, and the MAB penalty if the source
   * drops below its minimum. Nothing about those rules is re-implemented
   * here, so they cannot drift apart.
   *
   * The whole thing runs in ONE transaction. That is the entire point: a
   * transfer that debited and then failed to credit would destroy customer
   * money, so either both legs commit or neither does.
   *
   * Two deliberate scoping decisions:
   *
   * 1. The SOURCE branch must be the caller's own and must be operationally
   *    able to transact (assertBranchCanTransact). The BENEFICIARY branch is
   *    not gated — receiving money is not an operation that branch is
   *    performing, and refusing an incoming credit because the beneficiary's
   *    branch is suspended would punish the wrong customer. This is also what
   *    makes a cross-branch transfer work at all for branch-scoped staff, who
   *    could never pass assertScope() against someone else's branch.
   * 2. Both legs carry the same generated transfer reference, so the two
   *    halves of one movement can always be tied back together from either
   *    account's ledger, and each leg's note names the counterparty account —
   *    which is how a passbook actually reads.
   */
  async transfer(
    bankId: string,
    branchId: string,
    customerId: string,
    accountId: string,
    dto: TransferFundsDto,
    user: UserEntity,
  ) {
    this.assertScope(user, bankId, branchId);
    await this.assertBranchCanTransact(bankId, branchId);

    const amount = Number(dto.amount);
    if (!(amount > 0)) {
      throw new CodedBadRequestException('ACCOUNTS.TRANSFER_AMOUNT_INVALID', 'Enter a transfer amount greater than zero.');
    }

    return runInTransaction(async () => {
      const manager = this.dataSource.manager;

      const source = await manager.findOne(AccountEntity, {
        where: { id: accountId, bankId, branchId, customerId },
      });
      if (!source) throw new CodedNotFoundException('ACCOUNTS.NOT_FOUND', 'Account not found.');

      const destination = await manager.findOne(AccountEntity, {
        where: { bankId, accountNumber: (dto.beneficiaryAccountNumber || '').trim() },
      });
      if (!destination) {
        throw new CodedNotFoundException(
          'ACCOUNTS.TRANSFER_BENEFICIARY_NOT_FOUND',
          `No account '${dto.beneficiaryAccountNumber}' exists in this bank.`,
          { accountNumber: dto.beneficiaryAccountNumber },
        );
      }

      if (destination.id === source.id) {
        throw new CodedBadRequestException(
          'ACCOUNTS.TRANSFER_SAME_ACCOUNT',
          'The beneficiary account is the same as the source account — pick a different account.',
        );
      }
      const destinationLoan = await manager.findOne(LoanApplicationEntity, {
        where: { loanAccountId: destination.id },
      });
      if (destinationLoan) {
        throw new CodedBadRequestException(
          'ACCOUNTS.TRANSFER_TO_LOAN_ACCOUNT',
          'A loan account cannot receive a transfer — use Record Repayment or Settle Loan instead.',
        );
      }
      if (destination.status !== AccountStatus.ACTIVE) {
        throw new CodedBadRequestException(
          'ACCOUNTS.TRANSFER_BENEFICIARY_INACTIVE',
          `The beneficiary account is ${destination.status} and cannot receive money.`,
          { status: destination.status },
        );
      }

      // Guards against a teller confirming a beneficiary on screen and the
      // account being edited/closed before they hit submit — the name shown
      // at confirmation time is echoed back and must still match.
      if (dto.expectedBeneficiaryName) {
        const holder = await manager.findOne(CustomerEntity, { where: { id: destination.customerId } });
        const actual = [holder?.firstName, holder?.middleName, holder?.lastName].filter(Boolean).join(' ').toLowerCase();
        if (actual && actual !== dto.expectedBeneficiaryName.trim().toLowerCase()) {
          throw new CodedBadRequestException(
            'ACCOUNTS.TRANSFER_BENEFICIARY_CHANGED',
            'The beneficiary account details changed while you were entering this transfer — check the account and try again.',
          );
        }
      }

      const transferReference = generateReference('TRF');
      const remark = dto.note?.trim();

      // DEBIT first: if the source cannot fund the transfer, nothing at all
      // should have happened on the beneficiary's side.
      const debit = await this.postTransactionCore(
        bankId,
        branchId,
        customerId,
        source.id,
        {
          type: 'DEBIT',
          amount,
          channel: dto.channel ?? TransactionChannel.BRANCH,
          reference: transferReference,
          note: `Transfer to ${destination.accountNumber}${remark ? ` — ${remark}` : ''}`,
        } as CreateTransactionDto,
        user,
        // No cash leaves the drawer on a transfer — see onTransfer().
        false,
      );

      const credit = await this.postTransactionCore(
        destination.bankId,
        destination.branchId,
        destination.customerId,
        destination.id,
        {
          type: 'CREDIT',
          amount,
          channel: dto.channel ?? TransactionChannel.BRANCH,
          reference: transferReference,
          note: `Transfer from ${source.accountNumber}${remark ? ` — ${remark}` : ''}`,
        } as CreateTransactionDto,
        user,
      );

      // One voucher when both accounts are at the same branch: the money never
      // touches cash, so the Day Book shows a single movement between two
      // member balances rather than a pair of unrelated postings.
      //
      // Across branches it has to be two, one per branch — see onTransfer.
      // Each account's OWN branch is what decides, not the branch the teller
      // happens to be sitting at.
      // The Particular column of the day book names the MEMBER; the account
      // number has its own column. Both holders are resolved here so the
      // stored particular matches every other posting path.
      const holderName = async (customerId: string, fallback: string) => {
        const cu = await manager.findOne(CustomerEntity, { where: { id: customerId } });
        return [cu?.firstName, cu?.middleName, cu?.lastName].filter(Boolean).join(' ').trim() || fallback;
      };
      const fromHolder = await holderName(source.customerId, source.accountNumber);
      const toHolder = await holderName(destination.customerId, destination.accountNumber);

      await this.ledger.onTransfer(
        {
          bankId,
          branchId,
          fromAccountId: source.id,
          fromAccountType: source.accountType,
          fromName: fromHolder,
          fromBranchId: source.branchId ?? null,
          toAccountId: destination.id,
          toAccountType: destination.accountType,
          toName: toHolder,
          toBranchId: destination.branchId ?? null,
          amount,
          reference: transferReference,
          transactionId: debit.id,
          userId: user.id,
        },
        this.dataSource.manager,
      );

      this.logger.log(
        `[TRANSFER] ${transferReference}: ₹${amount} ${source.accountNumber} -> ${destination.accountNumber} by ${user.email}`,
      );

      return {
        success: true,
        ...codedMessage(
          'ACCOUNTS.TRANSFER_COMPLETED',
          `₹${amount.toFixed(2)} transferred from ${source.accountNumber} to ${destination.accountNumber}.`,
          { amount: amount.toFixed(2), from: source.accountNumber, to: destination.accountNumber },
        ),
        data: {
          transferReference,
          amount,
          from: { id: source.id, accountNumber: source.accountNumber },
          to: { id: destination.id, accountNumber: destination.accountNumber },
          debitTransactionId: debit.id,
          creditTransactionId: credit.id,
        },
      };
    });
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
    await this.assertBranchCanTransact(bankId, branchId);
    const txn = await this.postTransactionCore(bankId, branchId, customerId, accountId, dto, user);

    // Book the society's own side of it. Hooked HERE rather than inside
    // postTransactionCore on purpose: Core is also the engine behind
    // transfer() and loan disbursement, each of which posts its own complete
    // composite voucher, so hooking Core would double-count every one of them.
    const account = await this.repo.findOne({
      where: { id: accountId },
      relations: ['customer'],
    });
    if (account) {
      await this.ledger.onCounterTransaction(
        {
          bankId,
          branchId,
          accountId,
          accountType: account.accountType,
          accountNumber: account.accountNumber,
          customerName: account.customer
            ? `${account.customer.firstName ?? ''} ${account.customer.lastName ?? ''}`.trim()
            : null,
          type: dto.type as 'CREDIT' | 'DEBIT',
          amount: Number(dto.amount),
          channel: dto.channel ?? null,
          transactionId: txn.id,
          note: dto.note ?? null,
          userId: user.id,
        },
        this.dataSource.manager,
      );

      // A pigmy collection costs the society something to collect. Booked
      // here rather than inside onCounterTransaction because it is a
      // different event with a different pair of heads - the deposit is the
      // member's money, the commission is the agent's fee - and only a
      // CREDIT (an actual collection) earns it.
      if (
        account.accountType === AccountType.PIGMY
        && dto.type === 'CREDIT'
        && account.productId
      ) {
        const product = await this.dataSource
          .getRepository(AccountProductEntity)
          .findOne({ where: { id: account.productId } });
        const rate = Number(product?.agentCommissionRate ?? 0);
        if (rate > 0) {
          const agent = account.agentUserId
            ? await this.dataSource.getRepository(UserEntity)
              .findOne({ where: { id: account.agentUserId } })
            : null;
          await this.ledger.onPigmyCommission(
            {
              bankId,
              branchId,
              accountId,
              accountNumber: account.accountNumber,
              collectionAmount: Number(dto.amount),
              commissionRate: rate,
              agentName: agent ? `${agent.firstName ?? ''} ${agent.lastName ?? ''}`.trim() : null,
              transactionId: txn.id,
              userId: user.id,
            },
            this.dataSource.manager,
          );
        }
      }
    }
    return txn;
  }

  /**
   * The bank+branch operational gate every money movement at a branch has to
   * clear: posting a deposit/withdrawal had NO enforcement here at all —
   * account/customer/loan CREATION were gated by the 2026-08 deployment
   * redesign, but an already-open account's own transaction posting was
   * missed, so a branch suspended (manually, or automatically for
   * non-payment) or fully destaffed after the account was opened could still
   * move real money. Same pattern as create() — see
   * BankDeployment.assertBranchStaffed()'s own doc comment for why this is a
   * separate check from assertBranchOperational().
   *
   * Extracted so transfer() can gate the BRANCH DOING THE WORK exactly once,
   * rather than re-gating the beneficiary's branch on the credit leg (see
   * transfer()'s own comment on why receiving money is not gated).
   */
  private async assertBranchCanTransact(bankId: string, branchId: string): Promise<void> {
    const [txnBank, txnBranch] = await Promise.all([
      this.dataSource.manager.findOne(BankEntity, { where: { id: bankId } }),
      this.dataSource.manager.findOne(BranchEntity, { where: { id: branchId } }),
    ]);
    if (!txnBank) {
      throw new CodedNotFoundException('ACCOUNTS.BANK_NOT_FOUND', 'Parent bank was not found.');
    }
    if (!txnBranch) {
      throw new CodedNotFoundException('ACCOUNTS.BRANCH_NOT_FOUND', 'Branch was not found.');
    }
    BankDeployment.assertBranchOperational(txnBank, txnBranch);
    const txnActiveStaffCount = await this.dataSource.manager.count(UserEntity, {
      where: { branchId: txnBranch.id, isActive: true },
    });
    BankDeployment.assertBranchStaffed(txnBranch, txnActiveStaffCount > 0);
  }

  /**
   * Everything a single posted CREDIT/DEBIT actually does, with the caller
   * responsible for scope and the branch operational gate. Split out of
   * postTransaction() so transfer() can drive both of its legs through the
   * exact same rules — overdraft/drawing power, daily and per-channel
   * withdrawal caps, live interest realization, the balance cap, the
   * minimum-opening rule, the MAB penalty and the loan-account guard. A
   * transfer that re-implemented any of those would drift from a plain
   * Credit/Debit the first time one of them changed.
   */
  private async postTransactionCore(
    bankId: string,
    branchId: string,
    customerId: string,
    accountId: string,
    dto: CreateTransactionDto,
    user: UserEntity,
    /**
     * Whether this posting actually takes notes out of the drawer.
     *
     * A counter withdrawal does; the debit leg of an account-to-account
     * TRANSFER does not — onTransfer() posts member-head to member-head with
     * no cash leg at all, whatever channel the transfer was tagged with. The
     * till guard below was firing on that leg anyway and refusing a perfectly
     * good book transfer out of a branch whose drawer happened to be empty.
     *
     * Defaults to true so the guard stays on unless a caller states
     * otherwise: a new caller that forgets this gets the safe behaviour.
     */
    movesCash = true,
  ): Promise<TransactionEntity> {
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

      // 🛡️ A loan account must NEVER receive a generic CREDIT/DEBIT through
      // this endpoint — this is the one guard that was missing, and its
      // absence let a stray Credit silently corrupt a real account (see the
      // incident this check was added for). Loan accounts have no notion of
      // a plain deposit/withdrawal: every real money movement must go
      // through MakerCheckerService.recordRepayment()/settleLoan(), which
      // correctly split principal/interest and keep loan.principalOutstanding/
      // interestOutstanding in sync. A transaction posted here instead would
      // move account.currentBalance/availableBalance (a principal-only
      // shadow ledger for loans — see settleLoan()'s own comment) with
      // nothing on the loan side ever reconciling it, leaving a permanent,
      // silent discrepancy even after the loan is fully settled and closed.
      const linkedLoan = await manager.findOne(LoanApplicationEntity, {
        where: { loanAccountId: account.id },
      });
      if (linkedLoan) {
        throw new CodedBadRequestException(
          'ACCOUNTS.CANNOT_POST_GENERIC_TXN_ON_LOAN',
          'This is a loan account — use Settle Loan or Record Repayment instead of a generic credit/debit.',
        );
      }

      // Working on a past date: refuse if staff have posted here since, and
      // take back interest the system credited after it (no-op on today).
      await this.backdated.prepareDeposit(manager, account, user.id);

      const amount = Number(dto.amount);

      // Deposit interest is only ever computed live (no cron) — realize it
      // into the real balance the moment something actually touches the
      // account, so a withdrawal is always evaluated against the account's
      // true current value, not a stale principal-only figure. Mirrors
      // exactly how loan repayments realize accrued interest before
      // allocating a payment. Covers every interest-bearing type (savings
      // included, not just FD/RD).
      if (INTEREST_BEARING_ACCOUNT_TYPES.includes(account.accountType)) {
        const realized = await realizeDepositInterestCore(
          manager, account, user.id, 'Interest credited',
        );
        // Inside the same manager as the transaction itself, so interest and
        // the movement that triggered it commit or roll back together.
        await this.postRealizedInterestToLedger(account, realized, user.id, manager);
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
          const todayStart = BusinessClock.now();
          todayStart.setHours(0, 0, 0, 0);
          const todaysDebits = await manager.find(TransactionEntity, {
            where: {
              accountId,
              type: 'DEBIT' as any,
              // A back-dated day's limit counts that day's debits only.
              valueDate: BusinessClock.isBackdated()
                ? (BusinessClock.today() as any)
                : MoreThanOrEqual(todayStart),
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

        // ── The drawer has to actually hold it ────────────────────────────
        //
        // Every check above asks whether the MEMBER may take the money. None
        // asked whether the branch HAS it. Two members withdrawing ₹20,000
        // each from a branch holding ₹33,000 both succeeded, leaving Cash in
        // Hand at −₹7,000 — a negative quantity of banknotes, which is not a
        // thing. The branch balance sheet then carried a negative asset.
        //
        // Only for money that leaves as CASH: an electronic withdrawal moves
        // the society's bank balance instead (see fundingHeadForChannel), and
        // a branch with an empty till can still pass one.
        //
        // Skipped entirely when the bank keeps no books — cashInHand returns
        // null and nothing changes for those banks.
        if (movesCash && fundingHeadForChannel(channel) === 'CASH_IN_HAND') {
          const inDrawer = await this.ledger.cashInHand(
            account.bankId, account.branchId, manager,
          );
          if (inDrawer !== null && amount > inDrawer + 0.005) {
            throw new CodedBadRequestException(
              'ACCOUNTS.BRANCH_CASH_INSUFFICIENT',
              `Only ₹${inDrawer.toFixed(2)} cash is in the drawer, less than the `
              + `₹${Number(amount).toFixed(2)} being paid out. Pay up to ₹${inDrawer.toFixed(2)} `
              + 'in cash and the rest by transfer, or first move money from the bank to cash '
              + '(Ledger → Cash & bank).',
              { available: inDrawer.toFixed(2), requested: Number(amount).toFixed(2) },
            );
          }
        }

        account.currentBalance = Number(
          (Number(account.currentBalance) - amount).toFixed(2),
        );
        account.availableBalance = Number(
          (Number(account.availableBalance) - amount).toFixed(2),
        );
        // FD/RD's interestPrincipalBase is fixed for the account's whole
        // life (excluded via RENEWABLE_DEPOSIT_TYPES); for a transactional
        // SIMPLE account it tracks the customer's own money, moving with
        // every real DEBIT/CREDIT here but left untouched by the interest
        // credit realized above.
        if (
          account.interestCalculationMethod === InterestCalculationMethod.SIMPLE &&
          account.interestPrincipalBase != null &&
          !RENEWABLE_DEPOSIT_TYPES.includes(account.accountType)
        ) {
          account.interestPrincipalBase = Number(
            (Number(account.interestPrincipalBase) - amount).toFixed(2),
          );
        }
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
        if (
          account.interestCalculationMethod === InterestCalculationMethod.SIMPLE &&
          account.interestPrincipalBase != null &&
          !RENEWABLE_DEPOSIT_TYPES.includes(account.accountType)
        ) {
          account.interestPrincipalBase = Number(
            (Number(account.interestPrincipalBase) + amount).toFixed(2),
          );
        }
      }

      // On a past working date an interest-earning account may not be
      // emptied: that is closing it, and closing pays today's value (the
      // interest earned since would otherwise be lost to the member).
      if (
        dto.type === 'DEBIT' &&
        this.backdated.workingDate() &&
        INTEREST_BEARING_ACCOUNT_TYPES.includes(account.accountType) &&
        Number(account.currentBalance) <= 0.005
      ) {
        throw new CodedBadRequestException(
          'WORKING_DATE.DEPOSIT_EMPTY_NEEDS_TODAY',
          `This would empty the account on ${this.backdated.workingDate()}. An account can only be emptied or closed at its value as of today — withdraw less on this date, or do it on the current date.`,
          { date: this.backdated.workingDate()! },
        );
      }
      account.lastTransactionDate = BusinessClock.now();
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
            penaltyTxn.valueDate = BusinessClock.now();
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
      txn.valueDate = dto.valueDate ? new Date(dto.valueDate) : BusinessClock.now();
      txn.runningBalanceSnapshot = account.currentBalance;
      txn.createdBy = user.id;
      txn.updatedBy = user.id;

      const saved = await manager.save(txn);
      this.logger.log(
        `[TXN] ${dto.type} ₹${amount} on ${account.accountNumber} by ${user.email} | Bal: ${account.currentBalance}`,
      );
      // Credit / debit alert to the member, once the request has committed.
      this.bankingMessages.transaction(bankId, saved.id);
      // Back-dated: interest from that date to today on the new balance,
      // split at each year-end, then the statement's running balance.
      await this.backdated.finishDeposit(manager, account, user.id);
      return saved;
    });
  }

  /**
   * Undo a single mistakenly-posted transaction — the feature this exists
   * for is exactly the incident that motivated it: a stray manual Credit/
   * Debit posted to the wrong account (or the right account, wrong amount),
   * with nothing in the app able to put the balance back afterward short of
   * a raw DB edit. Deliberately scoped narrow rather than a general ledger
   * "undo" facility:
   *
   * - Reverses ONLY the account's single most-recent transaction (by
   *   createdAt). Anything else on the ledger — an interest posting, a MAB
   *   penalty, a later teller entry — may already have been computed against
   *   the balance this transaction left behind; allowing a reversal further
   *   back would let that later activity silently drift from reality. If the
   *   mistake isn't the newest thing on the account, this refuses rather
   *   than guessing how to unwind everything after it — that needs a human
   *   to work through manually.
   * - Only a PLAIN transaction (interestComponent AND principalComponent
   *   both null) is eligible — i.e. one that went through the generic
   *   Credit/Debit path above, never a loan repayment/settlement or deposit-
   *   interest posting. Those already have their own dedicated, principal/
   *   interest-aware undo semantics (or none at all, deliberately) and
   *   reversing them generically here would desync loan.principalOutstanding/
   *   interestOutstanding or the deposit's own interest state.
   * - Can't reverse a reversal (`reversalOfTransactionId` must be null on the
   *   target) — one level of undo only, so the ledger can't be walked
   *   backwards indefinitely.
   * - Deliberately NOT gated on account.status the way postTransaction() is:
   *   the whole point is to correct a mistake that may already have led to
   *   the account being closed (exactly what motivated this feature — see
   *   the ₹56 stray-credit incident, where the polluted balance survived
   *   full loan closure). A correction should still land even on a CLOSED/
   *   FROZEN account; it adjusts by exactly the erroneous amount, never more.
   * - No loan-account guard either (unlike postTransaction()): a stray
   *   Credit posted to a loan account BEFORE that guard existed is exactly
   *   the kind of legacy mistake this feature needs to be able to fix, and
   *   doing so only ever touches account.currentBalance/availableBalance —
   *   never loan.principalOutstanding, which a null-component transaction
   *   never touched in the first place.
   * - Still enforces the SAME balance rules a fresh transaction would (can't
   *   reverse a CREDIT if the money's already been spent elsewhere, can't
   *   reverse a DEBIT past the account's maximumBalance cap) — a reversal
   *   isn't magic, it can legitimately fail if the funds already moved on.
   *
   * Posts a brand-new OPPOSITE-direction transaction rather than deleting or
   * mutating the original — the original stays exactly as posted (just
   * flagged `reversed`), so the ledger always shows both the mistake and its
   * correction. Matches this codebase's existing append-only-audit
   * convention (e.g. LoanSettlementAdjustmentEntity never rewrites history).
   */
  async reverseTransaction(
    bankId: string,
    branchId: string,
    customerId: string,
    accountId: string,
    transactionId: string,
    reason: string,
    user: UserEntity,
  ): Promise<TransactionEntity> {
    this.assertScope(user, bankId, branchId);
    if (!reason || !reason.trim()) {
      throw new CodedBadRequestException(
        'ACCOUNTS.REVERSAL_REASON_REQUIRED',
        'A reason is required to reverse a transaction.',
      );
    }

    return runInTransaction(async () => {
      const manager = this.dataSource.manager;
      const account = await manager.findOne(AccountEntity, {
        where: { id: accountId, bankId, branchId, customerId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!account) throw new CodedNotFoundException('ACCOUNTS.NOT_FOUND', 'Account not found.');

      const original = await manager.findOne(TransactionEntity, {
        where: { id: transactionId, accountId },
      });
      if (!original) throw new CodedNotFoundException('ACCOUNTS.TRANSACTION_NOT_FOUND', 'Transaction not found.');

      if (original.reversed) {
        throw new CodedBadRequestException(
          'ACCOUNTS.TRANSACTION_ALREADY_REVERSED',
          'This transaction has already been reversed.',
        );
      }
      if (original.reversalOfTransactionId) {
        throw new CodedBadRequestException(
          'ACCOUNTS.CANNOT_REVERSE_A_REVERSAL',
          'A reversal transaction cannot itself be reversed.',
        );
      }
      // One side of a transfer is booked together with the other side, so
      // undoing it alone would leave the books and the two accounts apart.
      // The transfer's ledger entry is linked to the sending side only; both
      // sides share the transfer reference, so look through that too.
      const [transferLeg] = await manager.query(
        `SELECT 1 FROM journal_entries e
           JOIN transactions t ON t.id = e."transactionId"
          WHERE e."sourceType" IN ('TRANSFER', 'TRANSFER_IN', 'TRANSFER_OUT')
            AND e.deleted_at IS NULL
            AND (t.id = $1 OR ($2::text IS NOT NULL AND t.reference = $2))
          LIMIT 1`,
        [original.id, original.reference ?? null],
      );
      if (transferLeg) {
        throw new CodedBadRequestException(
          'ACCOUNTS.CANNOT_REVERSE_TRANSFER_LEG',
          'This is one side of a transfer. To undo it, transfer the money back.',
        );
      }
      if (original.interestComponent != null || original.principalComponent != null) {
        throw new CodedBadRequestException(
          'ACCOUNTS.CANNOT_REVERSE_LOAN_OR_INTEREST_TXN',
          'Only a plain Credit/Debit transaction can be reversed — loan repayments, settlements, and interest postings have their own dedicated corrections.',
        );
      }

      // On a past working date the reversal is dated that day, so it can
      // only undo something dated on or before it — and the interest the
      // system credited after that day comes back out first (and is then
      // recalculated), so it does not count as "a newer transaction".
      const workingDate = this.backdated.workingDate();
      if (workingDate) {
        const originalDate = original.valueDate
          ? toLocalDateString(new Date(original.valueDate))
          : toLocalDateString(new Date(original.createdAt));
        if (originalDate > workingDate) {
          throw new CodedBadRequestException(
            'WORKING_DATE.REVERSAL_BEFORE_ORIGINAL',
            `This transaction is dated ${originalDate}, after the working date ${workingDate}. Reverse it on its own date or later.`,
            { date: workingDate, originalDate },
          );
        }
        await this.backdated.prepareDeposit(manager, account, user.id);
      }
      const mostRecent = await manager.findOne(TransactionEntity, {
        where: workingDate
          ? { accountId, reversed: false, reversalOfTransactionId: IsNull() }
          : { accountId },
        order: { createdAt: 'DESC' },
      });
      if (!mostRecent || mostRecent.id !== original.id) {
        throw new CodedBadRequestException(
          'ACCOUNTS.CAN_ONLY_REVERSE_MOST_RECENT_TXN',
          'Only the most recent transaction on this account can be reversed. A newer transaction already exists on this account.',
        );
      }

      const amount = Number(original.amount);
      const reversalType: 'CREDIT' | 'DEBIT' = original.type === 'CREDIT' ? 'DEBIT' : 'CREDIT';

      if (reversalType === 'DEBIT') {
        const overdraftLimit = Number(account.overdraftLimit) || 0;
        const drawingPower = Number(account.availableBalance) + overdraftLimit;
        if (amount > drawingPower) {
          throw new CodedBadRequestException(
            'ACCOUNTS.CANNOT_REVERSE_INSUFFICIENT_BALANCE',
            `Cannot reverse this ₹${amount} credit — only ₹${account.availableBalance} remains available, meaning the funds have already moved (spent/withdrawn). Available: ₹${account.availableBalance}, Requested reversal: ₹${amount}.`,
            { available: account.availableBalance, requested: amount },
          );
        }
        account.currentBalance = Number((Number(account.currentBalance) - amount).toFixed(2));
        account.availableBalance = Number((Number(account.availableBalance) - amount).toFixed(2));
        if (
          account.interestCalculationMethod === InterestCalculationMethod.SIMPLE &&
          account.interestPrincipalBase != null &&
          !RENEWABLE_DEPOSIT_TYPES.includes(account.accountType)
        ) {
          account.interestPrincipalBase = Number(
            (Number(account.interestPrincipalBase) - amount).toFixed(2),
          );
        }
      } else {
        if (
          account.maximumBalance != null &&
          Number(account.currentBalance) + amount > Number(account.maximumBalance)
        ) {
          throw new CodedBadRequestException(
            'ACCOUNTS.CANNOT_REVERSE_BALANCE_CAP_EXCEEDED',
            `This account's product caps the balance at ₹${account.maximumBalance} — reversing this ₹${amount} debit would exceed it.`,
            { max: account.maximumBalance, current: account.currentBalance, requested: amount },
          );
        }
        account.currentBalance = Number((Number(account.currentBalance) + amount).toFixed(2));
        account.availableBalance = Number((Number(account.availableBalance) + amount).toFixed(2));
        if (
          account.interestCalculationMethod === InterestCalculationMethod.SIMPLE &&
          account.interestPrincipalBase != null &&
          !RENEWABLE_DEPOSIT_TYPES.includes(account.accountType)
        ) {
          account.interestPrincipalBase = Number(
            (Number(account.interestPrincipalBase) + amount).toFixed(2),
          );
        }
      }

      account.updatedBy = user.id;
      delete (account as any).updater;
      delete (account as any).closer;
      await manager.save(account);

      original.reversed = true;
      await manager.save(original);

      const reversal = new TransactionEntity();
      reversal.accountId = accountId;
      reversal.bankId = bankId;
      reversal.transactionNumber = generateReference('TXN');
      reversal.type = reversalType as any;
      reversal.amount = amount;
      reversal.note = `Reversal of ${original.transactionNumber ?? original.id}: ${reason.trim()}`;
      reversal.channel = original.channel;
      reversal.valueDate = BusinessClock.now();
      reversal.runningBalanceSnapshot = account.currentBalance;
      reversal.reversalOfTransactionId = original.id;
      reversal.reversalReason = reason.trim();
      reversal.createdBy = user.id;
      reversal.updatedBy = user.id;

      const saved = await manager.save(reversal);
      // The society's side: undo the voucher booked for the original, in
      // the same database transaction, so the books never drift.
      await this.ledger.onTransactionReversed(
        { bankId, transactionId: original.id, reason: reason.trim(), userId: user.id },
        manager,
      );
      await this.backdated.finishDeposit(manager, account, user.id);
      this.logger.warn(
        `[TXN_REVERSED] ${original.type} ₹${amount} (${original.transactionNumber}) on ${account.accountNumber} reversed by ${user.email} — reason: ${reason.trim()}`,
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

  /**
   * Read-only "what would I get if I closed today" quote for an FD/RD — the
   * deposit-side counterpart to a loan's Settle Loan preview. Never mutates
   * anything; the UI calls this to populate the Close Deposit modal/
   * simulator before anyone commits to closeDeposit().
   */
  async getClosurePreview(
    bankId: string,
    branchId: string,
    customerId: string,
    accountId: string,
    user: UserEntity,
  ): Promise<PrematureClosureResult & { closesAsOfToday?: boolean }> {
    // Closing pays today's value even on a past working date (see closeDeposit()).
    if (BusinessClock.isBackdated()) {
      const res = await BusinessClock.run(null, () => this.getClosurePreview(bankId, branchId, customerId, accountId, user));
      return { ...res, closesAsOfToday: true };
    }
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
        `Only Fixed/Recurring Deposit accounts have a closure preview (this is a ${account.accountType} account).`,
        { accountType: account.accountType },
      );
    }
    const product = account.productId
      ? await this.productRepo.findOne({ where: { id: account.productId } })
      : null;
    return computePrematureClosureInterest(
      account,
      product?.prematureClosurePenaltyRate ?? null,
      BusinessClock.now(),
    );
  }

  /**
   * Close an FD/RD — before, at, or after maturity — in ONE atomic action:
   * realizes whatever interest is actually due through today (full
   * contracted rate at/after maturity, or reduced by the product's
   * prematureClosurePenaltyRate before it — see
   * computePrematureClosureInterest()'s own doc comment on why this can't
   * reuse the period-based computeDepositAccrual()), credits it, then pays
   * the entire resulting balance out and closes the account. This
   * deliberately mirrors how a real teller closes an FD in a single motion,
   * rather than requiring a separate manual withdrawal down to zero first —
   * which is how the generic updateStatus(CLOSED) path still works, and
   * continues to work unchanged, for every non-renewable account type.
   */
  async closeDeposit(
    bankId: string,
    branchId: string,
    customerId: string,
    accountId: string,
    user: UserEntity,
  ): Promise<{ account: AccountEntity; closure: PrematureClosureResult; closedAsOfToday?: boolean; workingDate?: string | null }> {
    // A deposit only closes at its value as of TODAY — the same rule as a
    // loan (see MakerCheckerService.backdatedPaymentRule()). Closing on a
    // past working date would quietly drop the interest the member has
    // earned since. So it is done as of today, whatever date is in force.
    if (BusinessClock.isBackdated()) {
      const wd = BusinessClock.workingDate();
      const res = await BusinessClock.run(null, () => this.closeDeposit(bankId, branchId, customerId, accountId, user));
      return { ...res, closedAsOfToday: true, workingDate: wd };
    }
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
        `Only Fixed/Recurring Deposit accounts can be closed this way (this is a ${account.accountType} account). Use the standard Close Account action instead.`,
        { accountType: account.accountType },
      );
    }
    if (account.status !== AccountStatus.ACTIVE) {
      throw new CodedBadRequestException(
        'ACCOUNTS.CANNOT_CLOSE_STATUS',
        `Cannot close an account with status: ${account.status}.`,
        { status: account.status },
      );
    }

    const product = account.productId
      ? await this.productRepo.findOne({ where: { id: account.productId } })
      : null;

    const closure = await runInTransaction(async () => {
      // Closing on a past working date: interest credited after it comes
      // back out first, so the payout is what the deposit was worth THAT day.
      await this.backdated.prepareDeposit(this.dataSource.manager, account, user.id);
      const now = BusinessClock.now();
      const result = computePrematureClosureInterest(
        account,
        product?.prematureClosurePenaltyRate ?? null,
        now,
      );

      if (result.accruedInterest > 0) {
        account.currentBalance = Number(
          (Number(account.currentBalance) + result.accruedInterest).toFixed(2),
        );
        account.availableBalance = Number(
          (Number(account.availableBalance) + result.accruedInterest).toFixed(2),
        );
        const interestTxn = new TransactionEntity();
        interestTxn.accountId = account.id;
        interestTxn.bankId = account.bankId;
        interestTxn.transactionNumber = generateReference('TXN');
        interestTxn.type = 'CREDIT';
        interestTxn.amount = result.accruedInterest;
        interestTxn.interestComponent = result.accruedInterest;
        interestTxn.note = result.isMatured
          ? 'Maturity interest credited (account closure)'
          : `Premature closure interest credited (${result.effectiveRatePercent}% for ${result.daysHeld} days)`;
        interestTxn.channel = TransactionChannel.BRANCH;
        interestTxn.valueDate = now;
        interestTxn.runningBalanceSnapshot = account.currentBalance;
        interestTxn.createdBy = user.id;
        interestTxn.updatedBy = user.id;
        await this.dataSource.manager.save(interestTxn);
      }

      // Same whole-rupee rule the loan settlement uses: the customer is paid
      // the rounded figure, and the paisa difference is recorded rather than
      // silently absorbed. A deposit payout handed over in cash is a whole
      // rupee in practice; making that explicit keeps the receipt and the
      // ledger telling the same story.
      const payoutRounding = roundToRupee(result.payoutAmount);
      if (payoutRounding.rounded > 0) {
        account.currentBalance = 0;
        account.availableBalance = 0;
        const payoutTxn = new TransactionEntity();
        payoutTxn.accountId = account.id;
        payoutTxn.bankId = account.bankId;
        payoutTxn.transactionNumber = generateReference('TXN');
        payoutTxn.type = 'DEBIT';
        payoutTxn.amount = payoutRounding.rounded;
        payoutTxn.note = result.isMatured
          ? 'Deposit closed at maturity — full payout'
          : 'Deposit closed prematurely — full payout';
        payoutTxn.channel = TransactionChannel.BRANCH;
        payoutTxn.valueDate = now;
        payoutTxn.runningBalanceSnapshot = 0;
        payoutTxn.createdBy = user.id;
        payoutTxn.updatedBy = user.id;

        // The paisa the rounding left behind, as a line of its own, so the
        // closed account's statement ends at exactly zero like its balance.
        const roundingLeft = Number((payoutRounding.exact - payoutRounding.rounded).toFixed(2));
        let roundingTxn: TransactionEntity | null = null;
        if (Math.abs(roundingLeft) >= 0.01) {
          roundingTxn = new TransactionEntity();
          roundingTxn.accountId = account.id;
          roundingTxn.bankId = account.bankId;
          roundingTxn.transactionNumber = generateReference('TXN');
          roundingTxn.type = roundingLeft > 0 ? 'DEBIT' : 'CREDIT';
          roundingTxn.amount = Math.abs(roundingLeft);
          roundingTxn.note = 'Rounding on closure';
          roundingTxn.channel = TransactionChannel.SYSTEM;
          roundingTxn.valueDate = now;
          // Rounded down: payout leaves the paisa, this clears it to zero.
          // Rounded up: this tops the account up to the rounded payout.
          roundingTxn.runningBalanceSnapshot = roundingLeft > 0 ? 0 : payoutRounding.rounded;
          payoutTxn.runningBalanceSnapshot = roundingLeft > 0 ? roundingLeft : 0;
          roundingTxn.createdBy = user.id;
          roundingTxn.updatedBy = user.id;
        }
        // Rounded UP (society pays a little more): the top-up lands first,
        // then the payout empties the account. Rounded DOWN: the payout, then
        // the paisa the society keeps.
        if (roundingTxn && roundingLeft < 0) await this.dataSource.manager.save(roundingTxn);
        await this.dataSource.manager.save(payoutTxn);
        if (roundingTxn && roundingLeft > 0) await this.dataSource.manager.save(roundingTxn);

        // Into the books. Closing a deposit had no ledger entry at all — the
        // control head kept the whole deposit (plus its closure interest)
        // long after the member was paid, which reconciliation flagged as a
        // break on every closed FD/RD.
        const withCustomer = await this.dataSource.manager.findOne(AccountEntity, {
          where: { id: account.id }, relations: ['customer'],
        });
        if (result.accruedInterest > 0) {
          await this.postRealizedInterestToLedger(account, result.accruedInterest, user.id, this.dataSource.manager);
        }
        await this.ledger.onCounterTransaction(
          {
            bankId: account.bankId,
            branchId: account.branchId ?? null,
            accountId: account.id,
            accountType: account.accountType,
            accountNumber: account.accountNumber,
            customerName: withCustomer?.customer
              ? `${withCustomer.customer.firstName ?? ''} ${withCustomer.customer.lastName ?? ''}`.trim()
              : null,
            type: 'DEBIT',
            amount: payoutRounding.rounded,
            channel: TransactionChannel.BRANCH,
            transactionId: payoutTxn.id,
            note: payoutTxn.note,
            userId: user.id,
          },
          this.dataSource.manager,
        );
        if (Math.abs(roundingLeft) >= 0.01) {
          await this.ledger.onClosureRounding(
            {
              bankId: account.bankId,
              branchId: account.branchId ?? null,
              accountId: account.id,
              accountType: account.accountType,
              accountNumber: account.accountNumber,
              amount: roundingLeft,
              transactionId: roundingTxn?.id ?? null,
              userId: user.id,
            },
            this.dataSource.manager,
          );
        }

        // loanApplicationId is null here — a deposit closure has no loan, but
        // needs the identical calculated-vs-transacted audit record, which is
        // why that column was made nullable.
        if (hasRoundingDifference(payoutRounding)) {
          await this.dataSource.manager.save(
            this.dataSource.manager.create(LoanSettlementAdjustmentEntity, {
              bankId: account.bankId,
              branchId: account.branchId,
              accountId: account.id,
              loanApplicationId: null,
              // A closure pays the whole balance out, so FULL is the accurate
              // mode label even though no loan is involved.
              mode: LoanSettlementMode.FULL,
              calculatedAmount: payoutRounding.exact,
              enteredAmount: payoutRounding.rounded,
              difference: payoutRounding.difference,
              reason: systemRoundingReason(payoutRounding),
              createdBy: user.id,
              updatedBy: user.id,
            }),
          );
        }
      }

      account.lastInterestAppliedDate = now;
      account.status = AccountStatus.CLOSED;
      account.closedAt = now;
      account.closedBy = user.id;
      account.updatedBy = user.id;
      // The durable "total maturity amount" for this now-permanently-zeroed
      // account — see AccountEntity.finalPayoutAmount's own doc comment.
      // The rounded figure, because that is what the customer actually
      // received — a closed account showing a paisa amount nobody was paid
      // would contradict its own ledger.
      account.finalPayoutAmount = payoutRounding.rounded;
      delete (account as any).updater;
      delete (account as any).closer;
      await this.dataSource.manager.save(account);
      await this.backdated.finishDeposit(this.dataSource.manager, account, user.id);

      return result;
    });

    this.logger.warn(
      `[DEPOSIT_CLOSED] ${account.accountNumber} closed ${closure.isMatured ? 'at maturity' : 'prematurely'} — ` +
        `${closure.daysHeld} days @ ${closure.effectiveRatePercent}%, payout ₹${closure.payoutAmount} by ${user.email}`,
    );

    if (account.createdBy) {
      await this.notificationsService.notify(
        account.createdBy,
        {
          type: 'DEPOSIT_CLOSED',
          title: 'Deposit closed',
          message: `${account.accountNumber} was closed ${closure.isMatured ? 'at maturity' : 'prematurely'} — final payout ₹${closure.payoutAmount}.`,
          link: `/branch/accounts/${account.id}`,
          alert: 'INAPP_DEPOSIT_CLOSED',
          values: { 'alert.account': account.accountNumber, 'alert.how': closure.isMatured ? 'at maturity' : 'before maturity', 'alert.payout': alertMoney(closure.payoutAmount), 'alert.by': personName(user) },
        },
        user.id,
      );
    }

    // "Deposit matured" (or "account closed") to the member.
    this.bankingMessages.accountClosed(account.bankId, account.id);
    return { account, closure };
  }
}
