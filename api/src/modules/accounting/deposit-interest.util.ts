import {
  AccountEntity,
  AccountType,
  InterestPayoutFreq,
} from './entities/account.entity';
import {
  resolveElapsedPeriods,
  AccrualTimingMode,
} from '../../common/utils/accrual-period.util';

// THE single source of truth for "which account types actually earn
// interest" — accounts.service.ts (manual apply/renew, live preview) and
// interest-crediting.service.ts (the scheduled job) both import this rather
// than keeping their own copy, so the two paths can never silently drift
// apart on which types they treat as interest-bearing. CURRENT is
// deliberately excluded (no real bank pays interest on a current account).
export const INTEREST_BEARING_ACCOUNT_TYPES: AccountType[] = [
  AccountType.SAVINGS,
  AccountType.SAVINGS_BASIC,
  AccountType.NRE_SAVINGS,
  AccountType.NRO_SAVINGS,
  AccountType.FIXED_DEPOSIT,
  AccountType.RECURRING_DEPOSIT,
];

// Same rationale as INTEREST_BEARING_ACCOUNT_TYPES above — the ONE shared
// list accounts.service.ts (create()'s tenure calc, manual renew()) and
// deposit-renewal.service.ts (the scheduled job's eligibility query) both
// import. Only FD/RD have a maturityDate/tenure concept to renew; a savings
// account earns interest but is never "renewed."
export const RENEWABLE_DEPOSIT_TYPES: AccountType[] = [
  AccountType.FIXED_DEPOSIT,
  AccountType.RECURRING_DEPOSIT,
];

// AT_MATURITY has no intermediate period boundary — treated as DAILY so
// interest accrues continuously and gets realized (credited) at whatever
// event actually touches the account (withdrawal, renewal), rather than
// waiting for a period that never comes until maturity itself.
//
// DAILY was missing from this table entirely until this fix — CompoundingFreq
// offers it (account-product.entity.ts) and the product-edit UI lets an admin
// select it, but any product actually configured with DAILY compounding
// silently fell through the `?? PERIOD_DAYS.QUARTERLY` fallback below and
// accrued on a 90-day cycle instead of daily. Real money, real bug.
const PERIOD_DAYS: Record<string, number> = {
  DAILY: 1,
  WEEKLY: 7,
  MONTHLY: 30,
  QUARTERLY: 90,
  HALF_YEARLY: 182,
  YEARLY: 365,
  AT_MATURITY: 1,
};

export interface DepositAccrualResult {
  accruedInterest: number;
  newLastInterestAppliedDate: Date;
  // The next full-period boundary strictly after `asOf` — null only when
  // there's genuinely nothing to forecast (zero balance or zero rate, not a
  // timing gate). See loan-interest.util.ts's AccrualResult.nextAccrualAt
  // for the full rationale; same "next accrual in X" UI purpose.
  nextAccrualAt: Date | null;
}

// Pure, side-effect-free — mirrors loan-interest.util.ts's computeAccrual()
// philosophy exactly: used both as a read-only live preview (account detail
// GET) and, identically, right before any event that should realize the
// interest into the real balance (a withdrawal, a renewal). No separate
// accrued-but-unpaid ledger — each period's interest is realized straight
// into currentBalance, so using compoundingFreq (when configured, the
// finer-grained of the two — how often interest is added back into
// principal) as the period boundary already produces true compounding on
// however-frequently that period elapses; interestPayoutFreq is the
// fallback for a product that never set a distinct compounding frequency.
export function computeDepositAccrual(
  account: Pick<
    AccountEntity,
    | 'currentBalance'
    | 'interestRate'
    | 'interestPayoutFreq'
    | 'compoundingFreq'
    | 'lastInterestAppliedDate'
    | 'openedAt'
    | 'accrualTimingMode'
  >,
  asOf: Date,
): DepositAccrualResult {
  const frequency =
    account.compoundingFreq ??
    account.interestPayoutFreq ??
    InterestPayoutFreq.QUARTERLY;
  const periodDays = PERIOD_DAYS[frequency] ?? PERIOD_DAYS.QUARTERLY;
  const mode: AccrualTimingMode =
    (account.accrualTimingMode as AccrualTimingMode) ?? 'ROLLING_24H';

  const principal = Number(account.currentBalance ?? 0);
  const annualRate = Number(account.interestRate ?? 0);
  const anchor = account.lastInterestAppliedDate
    ? new Date(account.lastInterestAppliedDate)
    : account.openedAt
      ? new Date(account.openedAt)
      : asOf;

  const { elapsedPeriods, newAnchor, nextBoundaryAt } = resolveElapsedPeriods(
    anchor,
    asOf,
    frequency,
    periodDays,
    mode,
  );

  if (principal <= 0 || annualRate <= 0) {
    return {
      accruedInterest: 0,
      newLastInterestAppliedDate: anchor,
      nextAccrualAt: null,
    };
  }
  if (elapsedPeriods === 0) {
    return {
      accruedInterest: 0,
      newLastInterestAppliedDate: anchor,
      nextAccrualAt: nextBoundaryAt,
    };
  }

  const onePeriodInterest = principal * (annualRate / 100) * (periodDays / 365);
  const accrued = elapsedPeriods * onePeriodInterest;

  return {
    accruedInterest: Number(accrued.toFixed(2)),
    newLastInterestAppliedDate: newAnchor,
    nextAccrualAt: nextBoundaryAt,
  };
}
