/**
 * SIMPLE vs COMPOUND — which formula an interest-bearing account/loan uses.
 * Only meaningful for Fixed/Recurring Deposits and Loans (see
 * RENEWABLE_DEPOSIT_TYPES in deposit-interest.util.ts and every LOAN-category
 * product) — Savings/Current/Share balances move for ordinary transaction
 * reasons unrelated to interest, so "simple vs compound" has no well-defined
 * meaning there and this field is never read for them.
 *
 *  - SIMPLE: interest is always computed on a FIXED base captured once at
 *    account-open (deposits: AccountEntity.interestPrincipalBase; loans: the
 *    disbursed principal, which is already never capitalized — see
 *    computeAccrual()'s own comment). Matches loans' actual, pre-existing
 *    production behavior exactly.
 *  - COMPOUND: each period's accrued interest is folded into the base the
 *    NEXT period accrues on (deposits: the growing currentBalance, already
 *    today's real behavior; loans: principalOutstanding + interestOutstanding
 *    — see computeAccrual()).
 *
 * New products default to SIMPLE (this app's stated default going forward).
 * Every account/loan ALREADY open when this field was introduced was
 * explicitly backfilled to COMPOUND by its migration — matching the exact
 * math those rows already had in production — never silently left to a new
 * default. See computeDepositAccrual()/computeAccrual() for where this
 * actually branches.
 */
export enum InterestCalculationMethod {
  SIMPLE = 'SIMPLE',
  COMPOUND = 'COMPOUND',
}

const MS_PER_DAY = 86400000;
const PERIOD_MONTHS: Record<string, number> = {
  MONTHLY: 1,
  QUARTERLY: 3,
  HALF_YEARLY: 6,
  YEARLY: 12,
};

/**
 * How a deposit/loan account decides a whole interest period has elapsed —
 * a per-product parameter (AccountProductEntity.accrualTimingMode), read
 * live for loans (resolveLoanProduct) and snapshotted onto the account at
 * creation for deposits (matching how compoundingFreq/interestRate already
 * snapshot), same as every other product term in this app.
 *
 *  - ROLLING_24H (the ONLY behavior that ever existed before this — always
 *    the default): a period is exactly N×24h (or N×30/90/182/365 days for
 *    Monthly/Quarterly/Half-Yearly/Yearly) measured from the account's own
 *    anchor timestamp (open/disbursement/last-applied time). An account
 *    opened at 9:58 PM only completes its first DAILY period at 9:58 PM the
 *    next day, regardless of how many calendar dates that spans.
 *  - CALENDAR_BOUNDARY: a period is measured by calendar boundaries
 *    (midnight for Daily, the 1st of the month for Monthly, etc.) — an
 *    account opened at 9:58 PM already has a "day 1" the moment the clock
 *    crosses midnight, matching how most real-world retail banking systems
 *    actually post daily interest (once per calendar date, not per exact
 *    24h elapsed), and matching branch staff's intuitive expectation that
 *    "opened yesterday" already means a day's interest is due today.
 *
 * Changing this only changes WHEN a period is recognized as elapsed, never
 * the interest AMOUNT formula for one period (still principal × rate ×
 * periodDays/365, using the same nominal periodDays either way) — a
 * deliberately narrow scope so this can't silently change how much interest
 * an account earns, only when it posts.
 */
export type AccrualTimingMode = 'ROLLING_24H' | 'CALENDAR_BOUNDARY';

export const ACCRUAL_TIMING_MODE_OPTIONS: {
  value: AccrualTimingMode;
  label: string;
  description: string;
}[] = [
  {
    value: 'ROLLING_24H',
    label: 'Full Period (Rolling)',
    description:
      'A period completes exactly N hours/days after the account’s own anchor time (open/disbursement/last-applied) — the original behavior.',
  },
  {
    value: 'CALENDAR_BOUNDARY',
    label: 'Calendar Boundary',
    description:
      'A period completes at the next calendar boundary (midnight for Daily, the 1st for Monthly, etc.) — an account opened late in the day still gets credit for that day.',
  },
];

export interface ElapsedPeriodsResult {
  elapsedPeriods: number;
  newAnchor: Date;
  nextBoundaryAt: Date;
}

/** Truncates `d` to the START of the calendar period it falls in, in local
 * server time. AT_MATURITY/DAILY both truncate to midnight — AT_MATURITY has
 * no intermediate boundary of its own (see deposit-interest.util.ts), so it's
 * treated identically to Daily here, same as the existing rolling-mode math
 * already does via PERIOD_DAYS.AT_MATURITY = 1. */
function truncateToPeriodStart(d: Date, frequency: string): Date {
  const y = d.getFullYear(),
    m = d.getMonth(),
    day = d.getDate();
  switch (frequency) {
    case 'WEEKLY': {
      const dow = d.getDay(); // 0=Sun..6=Sat
      const diffToMonday = (dow + 6) % 7; // Monday = start of week, locale-independent
      return new Date(y, m, day - diffToMonday);
    }
    case 'MONTHLY':
      return new Date(y, m, 1);
    case 'QUARTERLY':
      return new Date(y, Math.floor(m / 3) * 3, 1);
    case 'HALF_YEARLY':
      return new Date(y, m < 6 ? 0 : 6, 1);
    case 'YEARLY':
      return new Date(y, 0, 1);
    case 'DAILY':
    case 'AT_MATURITY':
    default:
      return new Date(y, m, day);
  }
}

/** Advances `periodStart` (must already be a truncated period start) by
 * `count` whole periods of `frequency`. */
function addPeriods(periodStart: Date, count: number, frequency: string): Date {
  switch (frequency) {
    case 'WEEKLY':
      return new Date(periodStart.getTime() + count * 7 * MS_PER_DAY);
    case 'MONTHLY':
    case 'QUARTERLY':
    case 'HALF_YEARLY':
    case 'YEARLY': {
      const months = PERIOD_MONTHS[frequency] ?? 1;
      return new Date(
        periodStart.getFullYear(),
        periodStart.getMonth() + count * months,
        1,
      );
    }
    case 'DAILY':
    case 'AT_MATURITY':
    default:
      return new Date(periodStart.getTime() + count * MS_PER_DAY);
  }
}

function resolveCalendarElapsed(
  anchor: Date,
  asOf: Date,
  frequency: string,
): ElapsedPeriodsResult {
  const anchorStart = truncateToPeriodStart(anchor, frequency);
  const asOfStart = truncateToPeriodStart(asOf, frequency);

  let elapsedPeriods: number;
  if (frequency === 'WEEKLY') {
    elapsedPeriods = Math.max(
      0,
      Math.round(
        (asOfStart.getTime() - anchorStart.getTime()) / (7 * MS_PER_DAY),
      ),
    );
  } else if (
    frequency === 'MONTHLY' ||
    frequency === 'QUARTERLY' ||
    frequency === 'HALF_YEARLY' ||
    frequency === 'YEARLY'
  ) {
    const months = PERIOD_MONTHS[frequency] ?? 1;
    const monthsElapsed =
      (asOfStart.getFullYear() - anchorStart.getFullYear()) * 12 +
      (asOfStart.getMonth() - anchorStart.getMonth());
    elapsedPeriods = Math.max(0, Math.floor(monthsElapsed / months));
  } else {
    elapsedPeriods = Math.max(
      0,
      Math.round((asOfStart.getTime() - anchorStart.getTime()) / MS_PER_DAY),
    );
  }

  return {
    elapsedPeriods,
    newAnchor: addPeriods(anchorStart, elapsedPeriods, frequency),
    nextBoundaryAt: addPeriods(anchorStart, elapsedPeriods + 1, frequency),
  };
}

function resolveRollingElapsed(
  anchor: Date,
  asOf: Date,
  periodDays: number,
): ElapsedPeriodsResult {
  const periodMs = periodDays * MS_PER_DAY;
  const elapsedMs = asOf.getTime() - anchor.getTime();
  const elapsedPeriods = Math.max(0, Math.floor(elapsedMs / periodMs));
  return {
    elapsedPeriods,
    newAnchor: new Date(anchor.getTime() + elapsedPeriods * periodMs),
    nextBoundaryAt: new Date(
      anchor.getTime() + (elapsedPeriods + 1) * periodMs,
    ),
  };
}

/** THE single place either accrual engine (deposit or loan) counts elapsed
 * periods — dispatches to rolling (fixed-window, original behavior) or
 * calendar (boundary-crossing) math per `mode`. `periodDays` is only used
 * for ROLLING_24H (the nominal day-count each frequency already maps to in
 * each caller's own PERIOD_DAYS table); CALENDAR_BOUNDARY derives period
 * length from `frequency` itself since calendar periods have variable
 * lengths (a month isn't always 30 days). */
export function resolveElapsedPeriods(
  anchor: Date,
  asOf: Date,
  frequency: string,
  periodDays: number,
  mode: AccrualTimingMode,
): ElapsedPeriodsResult {
  return mode === 'CALENDAR_BOUNDARY'
    ? resolveCalendarElapsed(anchor, asOf, frequency)
    : resolveRollingElapsed(anchor, asOf, periodDays);
}
