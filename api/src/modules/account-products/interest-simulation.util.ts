import { computeAccrual, computeLoanDueDate, PERIOD_DAYS } from '../loans/loan-interest.util';
import { computeDepositAccrual } from '../accounting/deposit-interest.util';
import { AccrualTimingMode } from '../../common/utils/accrual-period.util';

const MS_PER_DAY = 86400000;

function addCalendarMonths(d: Date, months: number): Date {
  return new Date(d.getFullYear(), d.getMonth() + months, d.getDate());
}

const PERIOD_UNIT_LABEL: Record<string, string> = {
  DAILY: 'Day',
  WEEKLY: 'Week',
  MONTHLY: 'Month',
  QUARTERLY: 'Quarter',
  HALF_YEARLY: 'Half-Year',
  YEARLY: 'Year',
};

// Milestones used to previously be fixed day-counts (7/30/90/180/365) —
// meaningless for anything but DAILY accrual, since e.g. day 30 isn't a
// period boundary at all for a WEEKLY/QUARTERLY product and would just show
// a flat ₹0 (misleading, not a bug in the number itself but in what day was
// picked to show). Snapping each anchor to the NEAREST WHOLE PERIOD of the
// selected frequency keeps every milestone on a real accrual boundary,
// using the exact same PERIOD_DAYS the real computeAccrual() itself uses
// (imported, not duplicated) so this can't drift from the real system.
function buildMilestoneDays(accrualFrequency: string, dueDateDays: number | null): { days: number; label: string }[] {
  const periodDays = PERIOD_DAYS[accrualFrequency] ?? PERIOD_DAYS.MONTHLY;
  const unit = PERIOD_UNIT_LABEL[accrualFrequency] ?? 'Period';
  const anchorDays = [7, 30, 90, 180, 365];
  let periodCounts = anchorDays.map((d) => Math.max(1, Math.round(d / periodDays)));
  // A coarse frequency (e.g. YEARLY) can collapse every anchor onto the same
  // single period — always show at least 2 distinct points so the chart
  // isn't a single dot.
  if (new Set(periodCounts).size < 2) periodCounts.push(2);
  periodCounts = [...new Set(periodCounts)].sort((a, b) => a - b);

  const milestones = periodCounts.map((n) => ({
    days: n * periodDays,
    label: `${n} ${unit}${n === 1 ? '' : 's'}`,
  }));
  if (dueDateDays && dueDateDays > 0 && !milestones.some((m) => m.days === dueDateDays)) {
    milestones.push({ days: dueDateDays, label: 'Due Date' });
  }
  return milestones
    .filter((m, i, arr) => arr.findIndex((x) => x.days === m.days) === i)
    .sort((a, b) => a.days - b.days);
}

function computeCharge(
  type: 'FLAT' | 'PERCENTAGE' | null,
  value: number | null,
  principal: number,
): number {
  if (!type || !value) return 0;
  return type === 'FLAT' ? value : (principal * value) / 100;
}

// ═══════════════════════════════ LOAN ═══════════════════════════════

export interface LoanSimulationInput {
  principal: number;
  annualRatePercent: number;
  accrualFrequency: string;
  accrualTimingMode: AccrualTimingMode;
  penalInterestRate: number | null;
  tenureMonths: number | null;
  /** Defaults to "now" — a fresh hypothetical disbursement. */
  disbursedAt?: Date;
  /** "Ready to pay in N days" scenario the preview is built around. */
  closureDays: number;
  foreclosureChargePercent: number | null;
  processingFeeType: 'FLAT' | 'PERCENTAGE' | null;
  processingFeeValue: number | null;
  shareCreditType: 'FLAT' | 'PERCENTAGE' | null;
  shareCreditValue: number | null;
}

export interface LoanSimulationResult {
  processingFee: number;
  shareCredit: number;
  netToWallet: number;
  dueDate: Date | null;
  dueDateDays: number | null;
  // The first date interest actually posts after disbursement, under the
  // chosen Interest Posting Timing (ROLLING_24H: exactly one period after
  // disbursement's own time-of-day; CALENDAR_BOUNDARY: the next calendar
  // day/week/month/etc. boundary) — the same computeAccrual() the real
  // scheduled job and manual "apply interest" paths use already returns
  // this (see AccrualResult.nextAccrualAt); this is just the day-0 probe of
  // it, so the preview matches exactly what a real disbursed loan's first
  // posting date would be.
  firstAccrualAt: Date;
  closureDays: number;
  closureInterest: number;
  closurePenalty: number;
  forecloseFee: number;
  totalPayableToClose: number;
  isOverdue: boolean;
  accrualOverTime: {
    days: number;
    // Frequency-relative label ("1 Month", "3 Quarters", "Due Date") — the
    // milestone itself is snapped to a real accrual-period boundary of the
    // selected frequency (see buildMilestoneDays()), not a generic day count.
    label: string;
    date: Date;
    interest: number;
    penalty: number;
    total: number;
    pastDue: boolean;
  }[];
}

/**
 * Loan interest preview for the product-config simulator (Bank Products'
 * "Test this product" panel) — calls the exact same `computeAccrual()` the
 * real disbursed-loan job/manual-apply paths use (see
 * `interest-realization.util.ts`'s `realizeLoanAccrual()`), just against a
 * synthetic in-memory loan that's never persisted, instead of a real
 * `LoanApplicationEntity` row. This is deliberately the ONLY place this
 * preview's math lives — the frontend used to reimplement this by hand and
 * had drifted out of sync with the real accrual logic across several
 * frequencies; a preview built on the real function structurally can't drift
 * again.
 *
 * The one thing invented here (not present in `computeAccrual()` itself) is
 * splitting a day's total accrued interest into base-vs-penalty portions —
 * the real function only ever returns a combined total (a real posting only
 * ever needs the one number), so the split is obtained by calling it a
 * SECOND time with `penalInterestRate` zeroed out and diffing, rather than by
 * duplicating any of its internal math.
 */
export function simulateLoanInterest(
  input: LoanSimulationInput,
): LoanSimulationResult {
  const principal = input.principal || 0;
  const disbursedAt = input.disbursedAt ?? new Date();
  // Shared with maker-checker.service.ts's real disbursal code via
  // computeLoanDueDate() — DAILY/WEEKLY-accrual products are inherently
  // short-cycle/frequent-collection loans, so tenure means DAYS/WEEKS, not
  // months, preserving disbursedAt's time-of-day rather than truncating to
  // local midnight; MONTHLY/QUARTERLY/etc. still use calendar-month
  // arithmetic. One function, so this preview can never drift from the real
  // disbursement math the way the old hand-mirrored simulator once did.
  const dueDate = computeLoanDueDate(
    disbursedAt,
    input.tenureMonths,
    input.accrualFrequency,
  );
  const dueDateDays = dueDate
    ? Math.round((dueDate.getTime() - disbursedAt.getTime()) / MS_PER_DAY)
    : null;

  const accrueTo = (
    days: number,
  ): { total: number; penalty: number; date: Date } => {
    // The due-date milestone uses the authoritative `dueDate` value itself
    // rather than re-deriving `disbursedAt + days*MS_PER_DAY` — for
    // non-DAILY frequencies `dueDate` is calendar-month arithmetic
    // (truncated to local midnight), which is a different instant than a
    // flat day-count from disbursedAt's own time-of-day. Reusing `dueDate`
    // directly keeps the "is this milestone past due" comparison exact
    // instead of off by a few hours right at the boundary.
    const asOf =
      dueDate && days === dueDateDays
        ? dueDate
        : new Date(disbursedAt.getTime() + days * MS_PER_DAY);
    // A single synthetic loan-shaped object — computeAccrual() reads
    // interestAccrualFrequency/accrualTimingMode/penalInterestRate directly
    // off the "loan" now (matching how a real disbursed loan carries its own
    // locked snapshot of these, rather than a separate live product config).
    const loan = {
      principalOutstanding: principal,
      interestOutstanding: 0,
      interestRate: input.annualRatePercent,
      lastInterestAccrualDate: disbursedAt,
      dueDate,
      interestAccrualFrequency: input.accrualFrequency,
      accrualTimingMode: input.accrualTimingMode,
      penalInterestRate: input.penalInterestRate,
    };
    const withPenalty = computeAccrual(loan, asOf);
    const withoutPenalty = computeAccrual(
      { ...loan, penalInterestRate: 0 },
      asOf,
    );
    return {
      total: withPenalty.newInterestOutstanding,
      penalty: Number(
        (
          withPenalty.newInterestOutstanding -
          withoutPenalty.newInterestOutstanding
        ).toFixed(2),
      ),
      date: asOf,
    };
  };

  // Day-0 probe — computeAccrual() at asOf=disbursedAt has 0 elapsed
  // periods, so its nextAccrualAt is exactly "the first time this loan's
  // interest will actually post," matching what the real disbursement flow
  // would produce the moment funds go out.
  const firstAccrualAt = computeAccrual(
    {
      principalOutstanding: principal,
      interestOutstanding: 0,
      interestRate: input.annualRatePercent,
      lastInterestAccrualDate: disbursedAt,
      dueDate,
      interestAccrualFrequency: input.accrualFrequency,
      accrualTimingMode: input.accrualTimingMode,
      penalInterestRate: input.penalInterestRate,
    },
    disbursedAt,
  ).nextAccrualAt;

  const closureDays = input.closureDays || 30;
  const closureAccrual = accrueTo(closureDays);
  const forecloseFee = input.foreclosureChargePercent
    ? (principal * input.foreclosureChargePercent) / 100
    : 0;
  const isOverdue = dueDateDays != null && closureDays > dueDateDays;

  const milestones = buildMilestoneDays(input.accrualFrequency, dueDateDays);

  const accrualOverTime = milestones.map(({ days, label }) => {
    const a = accrueTo(days);
    return {
      days,
      label,
      date: a.date,
      interest: a.total,
      penalty: a.penalty,
      total: Number((principal + a.total).toFixed(2)),
      pastDue: dueDateDays != null && days > dueDateDays,
    };
  });

  const processingFee = computeCharge(
    input.processingFeeType,
    input.processingFeeValue,
    principal,
  );
  const shareCredit = computeCharge(
    input.shareCreditType,
    input.shareCreditValue,
    principal,
  );

  return {
    processingFee,
    shareCredit,
    netToWallet: Number((principal - processingFee - shareCredit).toFixed(2)),
    dueDate,
    dueDateDays,
    firstAccrualAt,
    closureDays,
    closureInterest: closureAccrual.total,
    closurePenalty: closureAccrual.penalty,
    forecloseFee: Number(forecloseFee.toFixed(2)),
    totalPayableToClose: Number(
      (principal + closureAccrual.total + forecloseFee).toFixed(2),
    ),
    isOverdue,
    accrualOverTime,
  };
}

// ═══════════════════════════════ DEPOSIT ═══════════════════════════════

export interface DepositSimulationInput {
  principal: number;
  annualRatePercent: number;
  compoundingFreq: string | null;
  payoutFreq: string | null;
  accrualTimingMode: AccrualTimingMode;
  tenureMonths: number | null;
  /** Defaults to "now" — a fresh hypothetical account opening. */
  openedAt?: Date;
  seniorCitizenExtraRatePercent?: number | null;
}

export interface DepositSimulationYearPoint {
  year: number;
  date: Date;
  balance: number;
  interestEarned: number;
  seniorBalance?: number;
}

export interface DepositSimulationResult {
  openedAt: Date;
  maturityDate: Date;
  principal: number;
  maturityAmount: number;
  totalInterest: number;
  effectiveAnnualRatePercent: number;
  yearGrowth: DepositSimulationYearPoint[];
  seniorMaturityAmount: number | null;
  seniorTotalInterest: number | null;
  // The first date interest actually posts after account opening, under the
  // chosen Interest Posting Timing — same computeDepositAccrual() the real
  // scheduled job and manual "Calculate & Apply Interest" paths use, so this
  // matches exactly what a real newly-opened account's first posting date
  // would be. Null only if the guard loop safety cap is somehow hit before
  // any period elapses (should not happen for any realistic product).
  firstAccrualAt: Date | null;
  // Illustrative-only baseline — plain P × r × t simple interest over the
  // SAME tenure, at the SAME nominal rate, computed independently of
  // computeDepositAccrual() (a well-known closed-form formula, not a real
  // product mode). Exists purely to show a bank admin the concrete value
  // of compounding side-by-side with the real, always-compounding total —
  // this account will only ever earn `totalInterest` above, never this
  // figure; it is never itself paid out or offered as a real choice.
  simpleInterestAmount: number;
  compoundingAdvantage: number;
}

// Safety guard against an unbounded loop (e.g. a misconfigured 0-day period)
// — comfortably covers 10+ years of DAILY compounding, the shortest possible
// period, so no realistic product/tenure combination should ever hit it.
const MAX_SIMULATION_STEPS = 4000;

/**
 * Walks a hypothetical deposit from `openedAt` to `maturityDate`, calling the
 * exact same `computeDepositAccrual()` the real scheduled job and manual
 * "Calculate & Apply Interest" paths use (see `realizeDepositInterest()`),
 * ONE PERIOD AT A TIME — mirroring the real system's own call pattern
 * exactly (the job runs daily and only ever realizes whatever single period,
 * if any, has just elapsed). This is what makes the preview genuinely
 * COMPOUND: each step's accrued interest is folded into `balance` before the
 * next step runs, exactly like `realizeDepositInterest()` folds it into
 * `currentBalance` before the next scheduled run. A single one-shot call
 * with `asOf = maturityDate` would NOT compound correctly — `computeDepositAccrual`
 * multiplies one period's interest by the elapsed period COUNT against a
 * single fixed principal, which is only correct for exactly one period.
 *
 * Real backend behavior worth noting: `realizeDepositInterest()` always
 * credits accrued interest straight into `currentBalance` — there is no
 * separate "pay interest out, don't compound it" real behavior for any
 * `interestPayoutFreq` value. This function (and the API response built on
 * it) therefore only ever models true compounding, matching what a real
 * account under this configuration will actually do.
 */
function compoundToMaturity(
  principal: number,
  rate: number,
  compoundingFreq: string | null,
  payoutFreq: string | null,
  accrualTimingMode: AccrualTimingMode,
  openedAt: Date,
  maturityDate: Date,
): {
  finalBalance: number;
  totalInterest: number;
  yearMarks: { date: Date; balance: number }[];
  firstAccrualAt: Date | null;
} {
  let balance = principal;
  let cursor = openedAt;
  let totalInterest = 0;
  let firstAccrualAt: Date | null = null;
  const yearMarks: { date: Date; balance: number }[] = [];
  // A fixed 365-day yardstick, NOT addCalendarMonths(openedAt, 12) — the
  // accrual engine itself only ever counts periods in fixed-day chunks
  // (PERIOD_DAYS.YEARLY = 365 in deposit-interest.util.ts, with no leap-day
  // awareness under ROLLING_24H). Labeling year marks by real calendar years
  // while the underlying periods advance by a flat 365 days drifts by a day
  // every leap year the tenure spans, which silently bunches 2 real periods
  // under one "year N" label a few years into a long tenure. Using the same
  // 365-day yardstick for both keeps the table honest about what actually
  // compounded.
  let nextYearMark = new Date(openedAt.getTime() + 365 * MS_PER_DAY);
  let guard = 0;

  while (cursor.getTime() < maturityDate.getTime() && guard++ < MAX_SIMULATION_STEPS) {
    const account = {
      currentBalance: balance,
      interestRate: rate,
      interestPayoutFreq: payoutFreq as any,
      compoundingFreq,
      lastInterestAppliedDate: cursor,
      openedAt,
      accrualTimingMode,
    };
    // Probe how far the NEXT single period boundary is, then realize exactly
    // that one step (or straight to maturity, whichever comes first).
    //
    // Critical: the probe's `asOf` must be `cursor` itself (0 elapsed
    // periods), NOT `maturityDate` — probing with asOf=maturityDate would
    // return `nextAccrualAt` = one boundary PAST however many periods have
    // already elapsed all the way to maturity, which for anything more than
    // 1 period away sits AFTER maturityDate, silently falling through to
    // `stepAsOf = maturityDate` on the very first iteration and crediting
    // every period's interest in one lump sum against the ORIGINAL principal
    // — simple interest, not compound. Probing from `cursor` always yields
    // exactly "the next single boundary from here", the only way to force
    // true period-by-period compounding.
    const probe = computeDepositAccrual(account, cursor);
    // Captured on the very first pass only — the first period boundary from
    // account opening is exactly "when will this account's interest first
    // actually post," matching the real scheduled job's own nextAccrualAt.
    if (firstAccrualAt === null) firstAccrualAt = probe.nextAccrualAt;
    const stepAsOf =
      probe.nextAccrualAt && probe.nextAccrualAt.getTime() < maturityDate.getTime()
        ? probe.nextAccrualAt
        : maturityDate;
    const step = computeDepositAccrual(account, stepAsOf);

    if (step.accruedInterest <= 0) {
      // Nothing due at this boundary (e.g. zero rate) — advance the cursor
      // anyway so the loop always terminates rather than spinning.
      cursor = stepAsOf;
      continue;
    }

    balance = Number((balance + step.accruedInterest).toFixed(2));
    totalInterest = Number((totalInterest + step.accruedInterest).toFixed(2));
    cursor = step.newLastInterestAppliedDate;

    while (
      nextYearMark.getTime() <= cursor.getTime() &&
      nextYearMark.getTime() <= maturityDate.getTime()
    ) {
      yearMarks.push({ date: nextYearMark, balance });
      nextYearMark = new Date(nextYearMark.getTime() + 365 * MS_PER_DAY);
    }
  }

  // Only append a trailing "at maturity" row if it's meaningfully later than
  // the last real period mark — maturityDate is real-calendar-month
  // arithmetic while the marks above are fixed 365-day multiples, so they're
  // routinely a few hours to a day apart even when no further period
  // actually elapsed between them; without this guard that gap alone
  // produced a spurious duplicate final row with an identical balance.
  const lastMark = yearMarks[yearMarks.length - 1];
  if (!lastMark || maturityDate.getTime() - lastMark.date.getTime() > MS_PER_DAY) {
    yearMarks.push({ date: maturityDate, balance });
  }

  return { finalBalance: balance, totalInterest, yearMarks, firstAccrualAt };
}

export function simulateDepositInterest(
  input: DepositSimulationInput,
): DepositSimulationResult {
  const principal = input.principal || 0;
  const openedAt = input.openedAt ?? new Date();
  // No tenure configured (e.g. a plain savings account with no fixed term) —
  // preview a representative 1-year growth window rather than refusing.
  const maturityDate =
    input.tenureMonths && input.tenureMonths > 0
      ? addCalendarMonths(openedAt, input.tenureMonths)
      : addCalendarMonths(openedAt, 12);

  const base = compoundToMaturity(
    principal,
    input.annualRatePercent,
    input.compoundingFreq,
    input.payoutFreq,
    input.accrualTimingMode,
    openedAt,
    maturityDate,
  );

  const yearGrowth: DepositSimulationYearPoint[] = base.yearMarks.map((m, i) => ({
    year: i + 1,
    date: m.date,
    balance: m.balance,
    interestEarned: Number((m.balance - principal).toFixed(2)),
  }));

  let seniorMaturityAmount: number | null = null;
  let seniorTotalInterest: number | null = null;
  if (input.seniorCitizenExtraRatePercent) {
    const senior = compoundToMaturity(
      principal,
      input.annualRatePercent + input.seniorCitizenExtraRatePercent,
      input.compoundingFreq,
      input.payoutFreq,
      input.accrualTimingMode,
      openedAt,
      maturityDate,
    );
    seniorMaturityAmount = senior.finalBalance;
    seniorTotalInterest = senior.totalInterest;
    senior.yearMarks.forEach((m, i) => {
      if (yearGrowth[i]) yearGrowth[i].seniorBalance = m.balance;
    });
  }

  // Prepend the account's opening state (Year 0 / Principal, before any
  // interest) — AFTER the senior merge above, which relies on `yearGrowth`
  // and `senior.yearMarks` being index-aligned. Without this, a tenure that
  // only spans a single compounding-period "year mark" (e.g. Yearly
  // compounding on a 12-month term) produces just ONE point, and the growth
  // chart can't draw anything (MultiTrendChartComponent needs >= 2 points
  // per series to render a trend line at all).
  yearGrowth.unshift({
    year: 0,
    date: openedAt,
    balance: principal,
    interestEarned: 0,
    ...(input.seniorCitizenExtraRatePercent ? { seniorBalance: principal } : {}),
  });

  // Day-count convention (Actual/365, the retail-banking standard) — tenure
  // length for these SUMMARY figures (Simple Interest, Effective Annual
  // Rate) is a whole number of CALENDAR DAYS between two dates, never a
  // fractional day derived from clock time. Without this, a deposit opened
  // in the evening would show slightly LESS interest than one opened at
  // the same rate in the morning purely because `maturityDate` (calendar-
  // month arithmetic, always lands at local midnight) sits a few hours
  // short of a full year from `openedAt`'s own time-of-day — no real bank
  // does that. Deliberately scoped to these two summary figures only:
  // compoundToMaturity() above is untouched, so ROLLING_24H's own
  // intentional time-of-day precision for individual period boundaries
  // still works exactly as designed.
  const openedAtDateOnly = new Date(openedAt.getFullYear(), openedAt.getMonth(), openedAt.getDate());
  const maturityDateOnly = new Date(maturityDate.getFullYear(), maturityDate.getMonth(), maturityDate.getDate());
  const yearsElapsed = (maturityDateOnly.getTime() - openedAtDateOnly.getTime()) / (365 * MS_PER_DAY);
  const effectiveAnnualRatePercent =
    yearsElapsed > 0 && principal > 0
      ? Number(
          ((Math.pow(base.finalBalance / principal, 1 / yearsElapsed) - 1) * 100).toFixed(2),
        )
      : 0;

  // Simple-interest baseline (P × r × t) — the standard closed-form formula,
  // over the exact same principal/rate/tenure as the real compounded result
  // above, purely for illustrating what compounding is actually worth. Not
  // computed via computeDepositAccrual() since there is nothing to "accrue
  // period by period" here — simple interest is definitionally a single
  // flat calculation over the whole term.
  const simpleInterestAmount = Number(
    (principal * (input.annualRatePercent / 100) * yearsElapsed).toFixed(2),
  );
  const compoundingAdvantage = Number(
    (base.totalInterest - simpleInterestAmount).toFixed(2),
  );

  return {
    openedAt,
    maturityDate,
    principal,
    maturityAmount: base.finalBalance,
    totalInterest: base.totalInterest,
    effectiveAnnualRatePercent,
    yearGrowth,
    seniorMaturityAmount,
    seniorTotalInterest,
    firstAccrualAt: base.firstAccrualAt,
    simpleInterestAmount,
    compoundingAdvantage,
  };
}
