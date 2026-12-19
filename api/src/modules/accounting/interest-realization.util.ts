import { EntityManager } from 'typeorm';
import { BusinessClock } from '../../common/business-date/business-clock';
import { AccountEntity } from './entities/account.entity';
import {
  TransactionEntity,
  TransactionChannel,
} from './entities/transaction.entity';
import { LoanApplicationEntity } from '../loans/entities/loan-application.entity';
import { computeDepositAccrual } from './deposit-interest.util';
import { computeAccrual, computeAccrualToDate } from '../loans/loan-interest.util';
import { generateReference } from '../../common/utils/reference-generator.util';

/**
 * Formats a Date's LOCAL calendar date as 'YYYY-MM-DD' — never
 * `.toISOString().split('T')[0]`, which converts to UTC first and silently
 * shifts the displayed date back a day for any server timezone ahead of UTC
 * (e.g. IST) whenever the Date represents local midnight. The DB columns
 * themselves (maturityDate, lastInterestAppliedDate) are never affected by
 * this — TypeORM's own date-column round-trip is timezone-correct — this
 * only matters for building a human-readable string directly from a Date
 * object, e.g. in a notification message or an audit-run's JSONB detail.
 * Same rationale as the frontend's SystemJobsComponent.daysAgo() helper.
 */
export function toLocalDateString(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * THE single place that persists deposit interest — recomputes accrual as of
 * `asOf` and, if anything is due, updates the account's balances and posts a
 * real CREDIT transaction. Every caller that realizes deposit interest goes
 * through here: AccountsService's human-triggered paths (a withdrawal/
 * deposit touching the account, maturity renewal, the manual "Calculate &
 * Apply Interest" button) and InterestCreditingService's scheduled job —
 * previously each had its own separate copy of this exact math, which meant
 * a future change (a new field to update, a rounding fix) had to be made
 * twice and could silently drift apart. `actorId` is null for the
 * system-triggered job, the acting user's id everywhere else. Returns the
 * amount actually credited (0 if nothing was due). Caller is responsible for
 * the account already being ACTIVE and an interest-bearing type.
 */
export async function realizeDepositInterest(
  manager: EntityManager,
  account: AccountEntity,
  actorId: string | null,
  note: string,
  asOf: Date = BusinessClock.now(),
): Promise<number> {
  const { accruedInterest, newLastInterestAppliedDate } = computeDepositAccrual(
    account,
    asOf,
  );
  if (accruedInterest <= 0) return 0;

  account.currentBalance = Number(
    (Number(account.currentBalance) + accruedInterest).toFixed(2),
  );
  account.availableBalance = Number(
    (Number(account.availableBalance) + accruedInterest).toFixed(2),
  );
  account.lastInterestAppliedDate = newLastInterestAppliedDate;
  await manager.save(account);
  await manager.save(
    manager.create(TransactionEntity, {
      accountId: account.id,
      bankId: account.bankId,
      transactionNumber: generateReference('TXN'),
      type: 'CREDIT',
      amount: accruedInterest,
      // Tags this credit as interest so AccountsService's withListExtras()/
      // attachDisplayExtras() SUM(interestComponent) query — the exact same
      // "how much did this account earn" figure loans already show — picks
      // up deposit interest automatically, with zero list/detail-side
      // special-casing by account type.
      interestComponent: accruedInterest,
      note,
      channel: TransactionChannel.SYSTEM,
      valueDate: asOf,
      runningBalanceSnapshot: account.currentBalance,
      createdBy: actorId,
      updatedBy: actorId,
    } as any),
  );
  return accruedInterest;
}

export interface RenewDepositResult {
  interestRealized: number;
  oldInterestRate: number | null;
  newInterestRate: number;
  oldMaturityDate: Date;
  newMaturityDate: Date;
  renewalStartDate: Date;
  balanceAfter: number;
}

/**
 * THE single place that renews a matured FD/RD — used identically by
 * AccountsService.renew() (manual, branch-staff-triggered) and
 * DepositRenewalService's scheduled job (automatic), so both paths always
 * apply the exact same rules:
 *
 *  1. Realize any interest accrued up to (and including) the ORIGINAL
 *     maturity date at the OLD rate — the new term starts from the
 *     account's true matured value ("total amount collected"), not a stale
 *     principal-only figure, and never earns old-rate interest past
 *     maturity.
 *  2. The new term always starts the day AFTER the original maturity date,
 *     never the day the renewal action happens to execute. A manual
 *     renewal filed a week late costs the customer nothing — the account's
 *     lastInterestAppliedDate is backdated to that same start date, so the
 *     next accrual (job or manual) naturally picks up every elapsed day
 *     since then at the NEW rate. This is what keeps renewal transparent:
 *     nothing about the gap between maturity and the actual renewal date
 *     is silently absorbed by the bank or the customer.
 *
 * Caller is responsible for validating the account is a renewable type,
 * ACTIVE, and actually matured (maturityDate <= now) — this function trusts
 * that and just does the math.
 */
export async function renewDeposit(
  manager: EntityManager,
  account: AccountEntity,
  newInterestRate: number,
  newTenureMonths: number,
  actorId: string | null,
): Promise<RenewDepositResult> {
  const oldMaturityDate = new Date(account.maturityDate!);
  const oldInterestRate = account.interestRate;

  const interestRealized = await realizeDepositInterest(
    manager,
    account,
    actorId,
    'Maturity interest credited',
    oldMaturityDate,
  );

  const renewalStartDate = new Date(oldMaturityDate);
  renewalStartDate.setDate(renewalStartDate.getDate() + 1);

  const newMaturityDate = new Date(
    renewalStartDate.getFullYear(),
    renewalStartDate.getMonth() + newTenureMonths,
    renewalStartDate.getDate(),
  );

  account.interestRate = newInterestRate;
  account.maturityDate = newMaturityDate;
  account.lastInterestAppliedDate = renewalStartDate;
  account.tenureMonths = newTenureMonths;
  // A renewal is a new term — a SIMPLE-method account's fixed interest base
  // resets to the just-matured value (currentBalance, already updated by
  // realizeDepositInterest() above), never the ORIGINAL opening principal
  // from term 1. No-op for a COMPOUND account (this field is never read for
  // one) — see computeDepositAccrual()'s own comment.
  account.interestPrincipalBase = Number(account.currentBalance);
  if (actorId) account.updatedBy = actorId; // system-triggered renewals leave updatedBy as whoever last actually edited the account, matching realizeLoanAccrual()'s same convention
  // AccountsService.renew() loads `account` via findOne(), which now includes
  // the `updater` relation; left attached, save() derives updated_by's FK
  // from that STALE object instead of the updatedBy scalar just set. No-op
  // when the caller didn't load that relation (e.g. the scheduled job).
  delete (account as any).updater;
  await manager.save(account);

  return {
    interestRealized,
    oldInterestRate,
    newInterestRate,
    oldMaturityDate,
    newMaturityDate,
    renewalStartDate,
    balanceAfter: Number(account.currentBalance),
  };
}

export interface LoanAccrualResult {
  amountApplied: number;
  newInterestOutstanding: number;
  interestAccrualFrequency: string | null;
}

/**
 * THE single place that persists loan-interest accrual — no transaction
 * posted (this is debt owed, not money moving). Same sharing rationale as
 * realizeDepositInterest() above: used identically by the scheduled job and
 * AccountsService.applyInterest(). No-ops cleanly (amountApplied: 0) if the
 * loan isn't DISBURSED/backfilled or nothing is due, rather than throwing —
 * callers decide what that means for their own response shape.
 */
export async function realizeLoanAccrual(
  manager: EntityManager,
  loan: LoanApplicationEntity,
  actorId: string | null,
  asOf: Date = BusinessClock.now(),
  opts: { toDate?: boolean } = {},
): Promise<LoanAccrualResult> {
  if (loan.status !== 'DISBURSED' || loan.principalOutstanding == null) {
    return {
      amountApplied: 0,
      newInterestOutstanding: Number(loan.interestOutstanding ?? 0),
      interestAccrualFrequency: null,
    };
  }
  // toDate: also charge the days of the current period (Edit terms), so the
  // old terms cover every day up to the change and the new ones start there.
  const accrual = opts.toDate ? computeAccrualToDate(loan, asOf) : computeAccrual(loan, asOf);
  const delta = Number(
    (
      accrual.newInterestOutstanding - Number(loan.interestOutstanding ?? 0)
    ).toFixed(2),
  );
  if (delta > 0) {
    loan.interestOutstanding = accrual.newInterestOutstanding;
    loan.lastInterestAccrualDate = accrual.newLastAccrualDate;
    // Accumulate this posting's penalty-only slice — see
    // LoanApplicationEntity.penaltyInterestAccrued's own doc comment on why
    // it can't just be re-derived later from interestOutstanding alone.
    loan.penaltyInterestAccrued = Number(
      (
        Number(loan.penaltyInterestAccrued ?? 0) + accrual.penaltyInterestAccrued
      ).toFixed(2),
    );
    // Only overwrite on a real human actor — the system-triggered job
    // (actorId: null) leaves it as whoever last actually edited the loan,
    // matching this column's non-nullable type and its original behavior
    // (the job never touched updatedBy at all).
    if (actorId) loan.updatedBy = actorId;
    await manager.save(loan);
  }
  return {
    amountApplied: Math.max(delta, 0),
    newInterestOutstanding:
      delta > 0
        ? accrual.newInterestOutstanding
        : Number(loan.interestOutstanding ?? 0),
    interestAccrualFrequency: loan.interestAccrualFrequency ?? null,
  };
}
