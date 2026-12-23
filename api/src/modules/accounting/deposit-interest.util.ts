import {
  AccountEntity,
  AccountType,
  InterestPayoutFreq,
} from './entities/account.entity';
import {
  resolveElapsedPeriods,
  AccrualTimingMode,
  InterestCalculationMethod,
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
  // Pigmy earns too — modestly, typically 3% simple, which is the whole
  // bargain: the society bears the cost of collecting it.
  AccountType.PIGMY,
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

/**
 * Deposits that run to a maturity date — which is NOT the same thing as being
 * renewable, though FD and RD happen to be both.
 *
 * A pigmy scheme has a term (12, 24, 36 months) and pays its interest at the
 * end of it, so it needs a maturity date and a tenure. It is not renewable:
 * nobody rolls a pigmy over at a fresh rate, the member simply takes the
 * money and, if they like, starts another. Keeping the two lists apart means
 * adding pigmy to the maturity rules cannot accidentally enrol it in the
 * renewal job, or in the FD/RD withdrawal locks that use the other list.
 */
export const MATURING_DEPOSIT_TYPES: AccountType[] = [
  ...RENEWABLE_DEPOSIT_TYPES,
  AccountType.PIGMY,
];

// Which types require a nominee to be captured at opening — every personal
// deposit/share holding a member could otherwise lose access to on death,
// same real-world reasoning cooperative banks apply nominee facility to.
// CURRENT is deliberately excluded (a business/company account, not an
// individual's holding — no natural "nominee" concept). No LOAN_* type is
// ever in scope here at all: this list is never even consulted for one,
// since loan accounts are created through an entirely separate flow
// (loan-onboarding.controller.ts + disbursement) that never touches
// nominee fields — see AccountsService.create()'s own gate below.
// 2026-12-23: nominees are OPTIONAL for every type (the bank's choice), so
// the default Savings/Share accounts open with a new customer even before a
// nominee is known. Nominees can still be added at opening or later; the
// screens recommend one. Kept as a list so a type can be made mandatory again.
export const NOMINEE_REQUIRED_ACCOUNT_TYPES: AccountType[] = [];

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
export const DEPOSIT_PERIOD_DAYS: Record<string, number> = {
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
    | 'interestCalculationMethod'
    | 'interestPrincipalBase'
  >,
  asOf: Date,
): DepositAccrualResult {
  // SIMPLE (FD/RD only — see InterestCalculationMethod's own doc comment):
  // interest is computed against the FIXED opening principal every period,
  // never the growing currentBalance — so successive periods (each one still
  // using this same base) sum to true simple interest instead of compound.
  // COMPOUND (the default for every non-FD/RD accountType, and every
  // pre-existing FD/RD account backfilled by its migration) keeps today's
  // real behavior unchanged: currentBalance IS the principal, and it's the
  // caller (realizeDepositInterest) folding each period's result back into
  // it before the next call that produces the actual compounding.
  const isSimple =
    account.interestCalculationMethod === InterestCalculationMethod.SIMPLE &&
    account.interestPrincipalBase != null;
  const principal = isSimple
    ? Number(account.interestPrincipalBase)
    : Number(account.currentBalance ?? 0);

  // Frequency source: compoundingFreq has no meaning at all under SIMPLE (it
  // never compounds), yet the column still carries a DB DEFAULT
  // (CompoundingFreq.QUARTERLY) whenever nothing explicitly nulled it out —
  // which happens whenever a product/account was created any way other than
  // through the wizard's own clearing logic (a raw API call, a future
  // migration, a product edited from COMPOUND back to SIMPLE without
  // resaving). Preferring compoundingFreq regardless of method would then
  // silently accrue SIMPLE interest on the wrong period length using a
  // frequency the admin never actually chose for this method. SIMPLE
  // therefore reads interestPayoutFreq ONLY — the one frequency field that's
  // actually shown/chosen for it — falling all the way back to QUARTERLY
  // only if that too is unset. COMPOUND (and any legacy/null-method account)
  // keeps the original compoundingFreq-first chain unchanged.
  const frequency = isSimple
    ? account.interestPayoutFreq ?? InterestPayoutFreq.QUARTERLY
    : account.compoundingFreq ??
      account.interestPayoutFreq ??
      InterestPayoutFreq.QUARTERLY;
  const periodDays = DEPOSIT_PERIOD_DAYS[frequency] ?? DEPOSIT_PERIOD_DAYS.QUARTERLY;
  const mode: AccrualTimingMode =
    (account.accrualTimingMode as AccrualTimingMode) ?? 'ROLLING_24H';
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

export interface PrematureClosureResult {
  // Derived, not a stored AccountStatus — "matured" is just "asOf >=
  // maturityDate", the same live comparison account-detail.component.ts's
  // isMaturedDeposit() already does client-side. No AccountStatus.MATURED
  // value exists (or is needed): the account stays ACTIVE right up until an
  // actual close.
  isMatured: boolean;
  daysHeld: number;
  contractedRatePercent: number;
  penaltyRatePercent: number;
  effectiveRatePercent: number;
  principal: number;
  accruedInterest: number;
  payoutAmount: number;
}

// The premature/at-maturity closure preview — used both as a read-only
// "what would I get if I closed today" quote and, identically, right before
// AccountsService actually closes an FD/RD. Deliberately NOT built on
// computeDepositAccrual()'s period-boundary walk: that function only ever
// recognizes whole elapsed periods (so a closure requested 10 days into a
// QUARTERLY-payout FD would see elapsedPeriods === 0 and return zero
// interest). Closure has to price the ENTIRE holding period actually held,
// including a fractional trailing period — so this instead runs one
// straight day-prorated SIMPLE-interest calculation over the full anchor→asOf
// span, at whatever rate currently applies (full contracted rate at/after
// maturityDate, or contractedRate minus the product's
// prematureClosurePenaltyRate before it). This never reopens or claws back
// interest from periods already realized into currentBalance by
// computeDepositAccrual/realizeDepositInterest — anchor is always the last
// point interest was actually applied, so only the still-unrealized trailing
// slice is affected by the penalty, exactly like a real teller would quote.
export function computePrematureClosureInterest(
  account: Pick<
    AccountEntity,
    | 'currentBalance'
    | 'interestRate'
    | 'lastInterestAppliedDate'
    | 'openedAt'
    | 'interestCalculationMethod'
    | 'interestPrincipalBase'
    | 'maturityDate'
  >,
  penaltyRatePercent: number | null | undefined,
  asOf: Date,
): PrematureClosureResult {
  const isSimple =
    account.interestCalculationMethod === InterestCalculationMethod.SIMPLE &&
    account.interestPrincipalBase != null;
  const principal = isSimple
    ? Number(account.interestPrincipalBase)
    : Number(account.currentBalance ?? 0);

  const anchor = account.lastInterestAppliedDate
    ? new Date(account.lastInterestAppliedDate)
    : account.openedAt
      ? new Date(account.openedAt)
      : asOf;
  const daysHeld = Math.max(
    0,
    Math.floor((asOf.getTime() - anchor.getTime()) / 86400000),
  );

  const isMatured =
    account.maturityDate != null &&
    asOf.getTime() >= new Date(account.maturityDate).getTime();
  const contractedRate = Number(account.interestRate ?? 0);
  // No penalty at/after maturity — a customer closing on or after the
  // maturity date is collecting what they're actually owed, not exiting
  // early. Only a closure strictly before maturityDate is "premature."
  const penaltyRate = isMatured ? 0 : Number(penaltyRatePercent ?? 0);
  const effectiveRate = Math.max(0, contractedRate - penaltyRate);

  const accruedInterest =
    principal > 0 && effectiveRate > 0 && daysHeld > 0
      ? Number(
          (principal * (effectiveRate / 100) * (daysHeld / 365)).toFixed(2),
        )
      : 0;

  return {
    isMatured,
    daysHeld,
    contractedRatePercent: contractedRate,
    penaltyRatePercent: penaltyRate,
    effectiveRatePercent: effectiveRate,
    principal,
    accruedInterest,
    payoutAmount: Number(
      (Number(account.currentBalance ?? 0) + accruedInterest).toFixed(2),
    ),
  };
}
