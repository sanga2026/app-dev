import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In } from 'typeorm';
import { AccountEntity } from '../accounting/entities/account.entity';
import { TransactionEntity } from '../accounting/entities/transaction.entity';
import { LoanApplicationEntity } from '../loans/entities/loan-application.entity';
import { UserEntity } from '../users/entities/user.entity';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import {
  CodedNotFoundException,
  CodedBadRequestException,
} from '../../common/utils/coded-exception.util';

export interface ReportScope {
  bankId?: string;
  branchId?: string;
}

@Injectable()
export class ReportsService {
  constructor(
    @InjectRepository(AccountEntity)
    private readonly accountRepo: Repository<AccountEntity>,
    @InjectRepository(TransactionEntity)
    private readonly txnRepo: Repository<TransactionEntity>,
    @InjectRepository(LoanApplicationEntity)
    private readonly loanRepo: Repository<LoanApplicationEntity>,
  ) {}

  /**
   * Same auto-scoping rule as AccountsService.findAllGlobal()/
   * getAllTransactionsGlobal(): platform staff may target any bank
   * (optionally narrowed further to one branch); a bank-level user (Bank
   * Admin) is force-scoped to their own bank but may still narrow to one of
   * its branches via the query param; a branch-level user (Branch Manager)
   * is force-scoped to their own bank AND branch, ignoring any query param.
   */
  resolveScope(
    user: UserEntity,
    queryBankId?: string,
    queryBranchId?: string,
  ): ReportScope {
    if (!TenantScope.isPlatformUser(user)) {
      return {
        bankId: user.bankId ?? undefined,
        branchId: user.branchId ?? queryBranchId,
      };
    }
    // `reports` is a PLATFORM_RESTRICTED_RESOURCE — a platform caller only
    // reaches this method at all under an active SupportAccessGrant.
    // resolveGrantedBankScope() requires queryBankId to be present and
    // cross-checks it against that grant, so an omitted bankId can never
    // silently mean "every bank's report data" the way it used to.
    return {
      bankId: TenantScope.resolveGrantedBankScope(user, queryBankId),
      branchId: queryBranchId,
    };
  }

  private fullName(c: { firstName: string; lastName: string }): string {
    return `${c.firstName} ${c.lastName}`;
  }

  /**
   * Every report/certificate endpoint feeds dateFrom/dateTo/asOfDate straight
   * into a TypeORM query or a `new Date(...)` call — an unvalidated garbage
   * string used to reach Postgres as an "invalid input syntax for type
   * timestamp" QueryFailedError (uncaught, surfaced as a raw 500) rather than
   * a clean 400. `required` covers asOfDate, the one field these reports
   * can't run without.
   */
  private assertValidDateString(
    value: string | undefined,
    fieldName: string,
    required = false,
  ): void {
    if (value === undefined || value === '') {
      if (required) throw new CodedBadRequestException('REPORTS.FIELD_REQUIRED', `${fieldName} is required.`, { fieldName });
      return;
    }
    if (Number.isNaN(new Date(value).getTime())) {
      throw new CodedBadRequestException('REPORTS.INVALID_DATE', `${fieldName} must be a valid date.`, { fieldName });
    }
  }

  /**
   * Bulk, period-filterable list of every account with interest CREDIT
   * transactions in the window — the "give the CA every account's interest
   * earned this year" MIS report. Matches on the note prefix both the
   * automatic (InterestCreditingService) and manual ("Calculate & Apply
   * Interest") crediting paths already share — see
   * AccountsService.realizeDepositInterest()'s two call sites — rather than
   * a dedicated flag column, since this text is the one thing both paths
   * reliably agree on today.
   */
  async getInterestSummary(
    scope: ReportScope,
    dateFrom?: string,
    dateTo?: string,
  ) {
    this.assertValidDateString(dateFrom, 'dateFrom');
    this.assertValidDateString(dateTo, 'dateTo');
    const query = this.txnRepo
      .createQueryBuilder('t')
      .leftJoinAndSelect('t.account', 'a')
      .leftJoinAndSelect('a.customer', 'c')
      .where(`t.note ILIKE 'Interest credited%'`);
    if (scope.bankId)
      query.andWhere('t.bankId = :bankId', { bankId: scope.bankId });
    if (scope.branchId)
      query.andWhere('a.branchId = :branchId', { branchId: scope.branchId });
    if (dateFrom) query.andWhere('t.valueDate >= CAST(:dateFrom AS timestamptz)::date', { dateFrom });
    if (dateTo) query.andWhere('t.valueDate < CAST(:dateTo AS timestamptz)::date', { dateTo });

    const txns = await query.getMany();

    const byAccount = new Map<
      string,
      { account: AccountEntity; total: number }
    >();
    for (const t of txns) {
      const entry = byAccount.get(t.accountId) ?? {
        account: t.account,
        total: 0,
      };
      entry.total += Number(t.amount);
      byAccount.set(t.accountId, entry);
    }

    const data = [...byAccount.values()]
      .map(({ account, total }) => ({
        accountId: account.id,
        accountNumber: account.accountNumber,
        accountType: account.accountType,
        customerName: this.fullName(account.customer),
        customerId: account.customerId,
        bankId: account.bankId,
        branchId: account.branchId,
        totalInterest: Number(total.toFixed(2)),
        closingBalance: Number(account.currentBalance),
      }))
      .sort((a, b) => b.totalInterest - a.totalInterest);

    const grandTotal = Number(
      data.reduce((sum, r) => sum + r.totalInterest, 0).toFixed(2),
    );
    return { data, grandTotal };
  }

  /**
   * Bulk, period-filterable Loan Interest Certificate register — Interest
   * Paid / Principal Paid per loan, sourced from TransactionEntity's
   * interestComponent/principalComponent (only populated for repayments
   * recorded after that column existed — see its doc comment). A loan with
   * no tracked-split repayments in the window is omitted entirely rather
   * than shown with a fabricated ₹0.00 row.
   */
  async getLoanInterestSummary(
    scope: ReportScope,
    dateFrom?: string,
    dateTo?: string,
  ) {
    this.assertValidDateString(dateFrom, 'dateFrom');
    this.assertValidDateString(dateTo, 'dateTo');
    const loanQuery = this.loanRepo
      .createQueryBuilder('loan')
      .leftJoinAndSelect('loan.customer', 'customer')
      .where('loan.loanAccountId IS NOT NULL');
    if (scope.bankId)
      loanQuery.andWhere('loan.bankId = :bankId', { bankId: scope.bankId });
    if (scope.branchId)
      loanQuery.andWhere('loan.branchId = :branchId', {
        branchId: scope.branchId,
      });
    const loans = await loanQuery.getMany();
    if (loans.length === 0)
      return { data: [], grandTotal: { interestPaid: 0, principalPaid: 0 } };

    const loanAccountIds = loans.map((l) => l.loanAccountId!);
    const txnQuery = this.txnRepo
      .createQueryBuilder('t')
      .where('t.accountId IN (:...ids)', { ids: loanAccountIds })
      .andWhere(
        '(t.interestComponent IS NOT NULL OR t.principalComponent IS NOT NULL)',
      );
    if (dateFrom) txnQuery.andWhere('t.valueDate >= CAST(:dateFrom AS timestamptz)::date', { dateFrom });
    if (dateTo) txnQuery.andWhere('t.valueDate < CAST(:dateTo AS timestamptz)::date', { dateTo });
    const txns = await txnQuery.getMany();

    const totalsByAccount = new Map<
      string,
      { interest: number; principal: number }
    >();
    for (const t of txns) {
      const cur = totalsByAccount.get(t.accountId) ?? {
        interest: 0,
        principal: 0,
      };
      cur.interest += Number(t.interestComponent ?? 0);
      cur.principal += Number(t.principalComponent ?? 0);
      totalsByAccount.set(t.accountId, cur);
    }

    const data = loans
      .map((loan) => {
        const totals = totalsByAccount.get(loan.loanAccountId!);
        if (!totals) return null;
        return {
          loanId: loan.id,
          loanNumber: loan.loanNumber,
          customerName: this.fullName(loan.customer),
          customerId: loan.customerId,
          bankId: loan.bankId,
          branchId: loan.branchId,
          loanType: loan.loanType,
          interestPaid: Number(totals.interest.toFixed(2)),
          principalPaid: Number(totals.principal.toFixed(2)),
          outstandingPrincipal:
            loan.principalOutstanding != null
              ? Number(loan.principalOutstanding)
              : null,
          outstandingInterest:
            loan.interestOutstanding != null
              ? Number(loan.interestOutstanding)
              : null,
        };
      })
      .filter((r): r is NonNullable<typeof r> => r !== null)
      .sort((a, b) => b.interestPaid - a.interestPaid);

    const grandTotal = {
      interestPaid: Number(
        data.reduce((s, r) => s + r.interestPaid, 0).toFixed(2),
      ),
      principalPaid: Number(
        data.reduce((s, r) => s + r.principalPaid, 0).toFixed(2),
      ),
    };
    return { data, grandTotal };
  }

  /** Single loan's interest/principal-paid totals for a period, plus enough
   * loan/customer/account context to render the Certificate PDF. */
  async getLoanCertificateData(
    loanId: string,
    user: UserEntity,
    dateFrom?: string,
    dateTo?: string,
  ) {
    this.assertValidDateString(dateFrom, 'dateFrom');
    this.assertValidDateString(dateTo, 'dateTo');
    const loan = await this.loanRepo.findOne({
      where: { id: loanId },
      relations: ['customer'],
    });
    if (!loan) throw new CodedNotFoundException('REPORTS.LOAN_NOT_FOUND', 'Loan not found.');
    TenantScope.assertBranchAccess(
      user,
      loan.bankId,
      loan.branchId,
      'this loan',
    );
    if (!loan.loanAccountId)
      throw new CodedNotFoundException('REPORTS.LOAN_NO_ACCOUNT', 'This loan has no associated loan account.');

    const account = await this.accountRepo.findOne({
      where: { id: loan.loanAccountId },
      relations: ['branch', 'bank'],
    });
    if (!account) throw new CodedNotFoundException('REPORTS.LOAN_ACCOUNT_NOT_FOUND', 'Loan account not found.');

    const txnQuery = this.txnRepo
      .createQueryBuilder('t')
      .where('t.accountId = :accountId', { accountId: loan.loanAccountId })
      .andWhere(
        '(t.interestComponent IS NOT NULL OR t.principalComponent IS NOT NULL)',
      );
    if (dateFrom) txnQuery.andWhere('t.valueDate >= CAST(:dateFrom AS timestamptz)::date', { dateFrom });
    if (dateTo) txnQuery.andWhere('t.valueDate < CAST(:dateTo AS timestamptz)::date', { dateTo });
    const txns = await txnQuery.getMany();

    const interestPaid = Number(
      txns.reduce((s, t) => s + Number(t.interestComponent ?? 0), 0).toFixed(2),
    );
    const principalPaid = Number(
      txns
        .reduce((s, t) => s + Number(t.principalComponent ?? 0), 0)
        .toFixed(2),
    );

    return { loan, account, interestPaid, principalPaid };
  }

  /**
   * Point-in-time (as of now) NPA/overdue register — every loan that's
   * either explicitly AccountStatus.NPA on its ledger account, or past its
   * dueDate with principalOutstanding still > 0 (computed overdue; this app
   * has no dedicated npaStage/daysPastDue field, so this is derived rather
   * than read from a column that's never populated).
   */
  async getNpaReport(scope: ReportScope) {
    const loanQuery = this.loanRepo
      .createQueryBuilder('loan')
      .leftJoinAndSelect('loan.customer', 'customer')
      .where('loan.status = :status', { status: 'DISBURSED' })
      .andWhere('loan.principalOutstanding IS NOT NULL')
      .andWhere('loan.loanAccountId IS NOT NULL');
    if (scope.bankId)
      loanQuery.andWhere('loan.bankId = :bankId', { bankId: scope.bankId });
    if (scope.branchId)
      loanQuery.andWhere('loan.branchId = :branchId', {
        branchId: scope.branchId,
      });
    const loans = await loanQuery.getMany();
    if (loans.length === 0) return { data: [] };

    const accounts = await this.accountRepo.find({
      where: { id: In(loans.map((l) => l.loanAccountId!)) },
    });
    const accountById = new Map(accounts.map((a) => [a.id, a]));
    const now = Date.now();

    const data = loans
      .map((loan) => {
        const account = accountById.get(loan.loanAccountId!);
        const isExplicitNpa = account?.status === 'NPA';
        const daysOverdue = loan.dueDate
          ? Math.floor((now - new Date(loan.dueDate).getTime()) / 86400000)
          : null;
        const isComputedOverdue =
          daysOverdue !== null &&
          daysOverdue > 0 &&
          Number(loan.principalOutstanding) > 0;
        if (!isExplicitNpa && !isComputedOverdue) return null;
        return {
          loanId: loan.id,
          loanNumber: loan.loanNumber,
          customerName: this.fullName(loan.customer),
          customerId: loan.customerId,
          bankId: loan.bankId,
          branchId: loan.branchId,
          loanType: loan.loanType,
          accountStatus: account?.status ?? null,
          daysOverdue:
            daysOverdue !== null && daysOverdue > 0 ? daysOverdue : 0,
          principalOutstanding: Number(loan.principalOutstanding),
          interestOutstanding:
            loan.interestOutstanding != null
              ? Number(loan.interestOutstanding)
              : 0,
        };
      })
      .filter((r): r is NonNullable<typeof r> => r !== null)
      .sort((a, b) => b.daysOverdue - a.daysOverdue);

    return { data };
  }

  /** As-of-date balance for a single account — same "last transaction's
   * runningBalanceSnapshot at/before the date, else current balance" math
   * the account Statement's opening-balance figure already uses. */
  async getBalanceConfirmationData(
    accountId: string,
    asOfDate: string,
    scope: ReportScope,
    user: UserEntity,
  ) {
    this.assertValidDateString(asOfDate, 'asOfDate', true);
    const account = await this.accountRepo.findOne({
      where: { id: accountId },
      relations: ['branch', 'customer', 'bank'],
    });
    if (!account) throw new CodedNotFoundException('REPORTS.ACCOUNT_NOT_FOUND', 'Account not found.');
    TenantScope.assertBranchAccess(
      user,
      account.bankId,
      account.branchId,
      'this account',
    );
    if (scope.bankId && account.bankId !== scope.bankId)
      throw new CodedNotFoundException('REPORTS.ACCOUNT_NOT_FOUND', 'Account not found.');
    if (scope.branchId && account.branchId !== scope.branchId)
      throw new CodedNotFoundException('REPORTS.ACCOUNT_NOT_FOUND', 'Account not found.');

    const asOf = new Date(`${asOfDate}T23:59:59.999`);
    const lastTxn = await this.txnRepo
      .createQueryBuilder('t')
      .where('t.accountId = :accountId', { accountId })
      // Value-date order: an entry made later for an earlier date counts on
      // the date it is for (see the back-dated working day).
      .andWhere('t.valueDate <= :asOfDate', { asOfDate })
      .orderBy('t.valueDate', 'DESC')
      .addOrderBy('t.createdAt', 'DESC')
      .getOne();

    const balance = lastTxn
      ? Number(lastTxn.runningBalanceSnapshot)
      : Number(account.currentBalance);
    return { account, asOfDate: asOf, balance };
  }
}
