import { computeAccrual, computeAccrualToDate, computeLoanDueDate, PERIOD_DAYS } from '../loans/loan-interest.util';
import { computeDepositAccrual } from '../accounting/deposit-interest.util';
import {
  AccrualTimingMode,
  InterestCalculationMethod,
  resolveElapsedPeriods,
} from '../../common/utils/accrual-period.util';

const MS_PER_DAY = 86400000;

// Safety guard against an unbounded loop (e.g. a misconfigured 0-day period)
// — comfortably covers 10+ years of DAILY compounding, the shortest possible
// period, so no realistic product/tenure combination should ever hit it.
// Shared by both the loan (walkLoanAccrual) and deposit (compoundToMaturity)
// period-by-period walkers below.
const MAX_SIMULATION_STEPS = 4000;

// Preserves `d`'s own time-of-day — truncating to local midnight (the
// previous behavior) made a ROLLING_24H product's period math self-
// inconsistent: a period boundary is exactly N days after openedAt's own
// clock time, but a midnight-truncated maturityDate could land a few hours
// SHORT of that boundary. Harmless for a short frequency (dozens of periods
// fit comfortably inside the tenure regardless), but for YEARLY on an exact
// 12-month tenure — where the ENTIRE tenure is exactly one period — those
// few hours were enough to make `resolveElapsedPeriods()` floor the count to
// 0 instead of 1, silently showing zero interest for a real 12-month, 12%
// FD. Confirmed via the /simulate endpoint before this fix: tenureMonths=12
// -> totalInterest 0; tenureMonths=13 -> totalInterest a full year's worth.
function addCalendarMonths(d: Date, months: number): Date {
  return new Date(
    d.getFullYear(), d.getMonth() + months, d.getDate(),
    d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds(),
  );
}

const PERIOD_UNIT_LABEL: Record<string, string> = {
  DAILY: 'Day',
  WEEKLY: 'Week',
  MONTHLY: 'Month',
  QUARTERLY: 'Quarter',
  HALF_YEARLY: 'Half-Year',
  YEARLY: 'Year',
};

interface AccrualMilestone {
  days: number;
  label: string;
  date: Date;
  interest: number;
  penalty: number;
  total: number;
  pastDue: boolean;
}

// Milestones used to previously be 5 fixed calendar-day anchors
// (7/30/90/180/365) snapped to the NEAREST whole period via a flat
// days/periodDays estimate — meaningless for anything but DAILY accrual
// under ROLLING_24H timing, and actively WRONG under CALENDAR_BOUNDARY
// timing, where a "month" is the real calendar month the loan happens to
// sit in (28-31 days — see resolveCalendarElapsed()), not a fixed 30-day
// chunk. That flat estimate could label a day that hadn't actually crossed
// a real accrual boundary yet, silently repeating the previous milestone's
// exact interest figure under a different-looking label.
//
// This instead WALKS the loan forward one real period at a time via
// computeAccrual()'s own nextAccrualAt chain — the exact call pattern a real
// disbursed loan's scheduled job/manual-apply path uses (see
// realizeLoanAccrual()) — so every row's date and figure comes from a real
// accrual boundary, never an assumption, correctly reflecting Day 1, 2, 3...
// / Week 1, 2, 3... / Month 1, 2, 3... regardless of frequency or timing
// mode. `resolveElapsedPeriods()` (the same function computeAccrual() itself
// calls internally) determines exactly how many periods complete by the
// due date, so the "how many rows" decision below can't drift from the real
// per-period walk either.
//
// How far the list goes: every period through the loan's own due date is
// always shown in full (this table's premise is "if left unpaid," which
// requires the due date itself to be reachable), then it continues at the
// same density up to DUE_DATE_MULTIPLE x the term to illustrate the
// snowballing overdue penalty — capped by MAX_EXTRA_PAST_DUE so an unusually
// long tenure on a fine-grained frequency (e.g. a 200-day DAILY loan) can't
// blow the table out to hundreds of rows. If the due date falls mid-period
// (the norm for a coarse/calendar-boundary frequency), an extra row is
// inserted exactly at the due date so "what's owed right then" is never
// rounded to the nearest period boundary.
const DUE_DATE_MULTIPLE = 3;
const MAX_EXTRA_PAST_DUE = 60;
const DEFAULT_PERIODS_NO_DUE_DATE = 12;

function walkAccrualMilestones(
  principal: number,
  annualRatePercent: number,
  accrualFrequency: string,
  accrualTimingMode: AccrualTimingMode,
  penalInterestRate: number | null,
  disbursedAt: Date,
  dueDate: Date | null,
  method: InterestCalculationMethod,
): AccrualMilestone[] {
  const periodDays = PERIOD_DAYS[accrualFrequency] ?? PERIOD_DAYS.MONTHLY;
  const unit = PERIOD_UNIT_LABEL[accrualFrequency] ?? 'Period';

  const dueDatePeriods = dueDate
    ? resolveElapsedPeriods(disbursedAt, dueDate, accrualFrequency, periodDays, accrualTimingMode).elapsedPeriods
    : null;
  const totalPeriods = dueDatePeriods != null
    // To the due date and three postings past it (enough to show the penalty).
    ? dueDatePeriods + 3
    : DEFAULT_PERIODS_NO_DUE_DATE;

  const evaluate = (asOf: Date, cursor: Date, interestOutstanding: number, toDate = false) => {
    const loan = {
      principalOutstanding: principal,
      interestOutstanding,
      interestRate: annualRatePercent,
      lastInterestAccrualDate: cursor,
      dueDate,
      interestAccrualFrequency: accrualFrequency,
      accrualTimingMode,
      penalInterestRate,
      interestCalculationMethod: method,
    };
    // The due-date row is "owed if repaid that day": every day is charged.
    const acc = (l: typeof loan) => (toDate ? computeAccrualToDate(l, asOf, { forClosure: true }) : computeAccrual(l, asOf));
    const withPenalty = acc(loan);
    const withoutPenalty = acc({ ...loan, penalInterestRate: 0 });
    return {
      total: withPenalty.newInterestOutstanding,
      penalty: Number((withPenalty.newInterestOutstanding - withoutPenalty.newInterestOutstanding).toFixed(2)),
    };
  };

  const milestones: AccrualMilestone[] = [];
  let cursor = disbursedAt;
  let interestOutstanding = 0;
  let dueDateRowInserted = dueDate == null;

  for (let n = 1; n <= totalPeriods; n++) {
    // Insert the exact-due-date row BEFORE this period completes, the
    // moment the walk reaches the gap containing it (periods 1..n-1 already
    // done, this row's own period not yet) — 0 additional whole periods have
    // elapsed since `cursor`, so the total is genuinely unchanged from the
    // last real row, not an approximation.
    if (dueDate && !dueDateRowInserted && dueDatePeriods === n - 1 && dueDate.getTime() > cursor.getTime()) {
      const dueDateEval = evaluate(dueDate, cursor, interestOutstanding, true);
      milestones.push({
        days: Math.round((dueDate.getTime() - disbursedAt.getTime()) / MS_PER_DAY),
        label: 'Due Date',
        date: dueDate,
        interest: dueDateEval.total,
        penalty: dueDateEval.penalty,
        total: Number((principal + dueDateEval.total).toFixed(2)),
        pastDue: false,
      });
      dueDateRowInserted = true;
    }

    const probe = computeAccrual(
      {
        principalOutstanding: principal,
        interestOutstanding,
        interestRate: annualRatePercent,
        lastInterestAccrualDate: cursor,
        dueDate,
        interestAccrualFrequency: accrualFrequency,
        accrualTimingMode,
        penalInterestRate,
        interestCalculationMethod: method,
      },
      cursor,
    );
    const boundary = probe.nextAccrualAt;
    const { total, penalty } = evaluate(boundary, cursor, interestOutstanding);
    interestOutstanding = total;
    cursor = boundary;

    // This period's real boundary IS the due date (exactly, e.g. a DAILY/
    // WEEKLY loan whose tenure is itself measured in periods) — label it
    // directly instead of inserting a separate row for the same instant.
    const isDueDateBoundary = !!dueDate && n === dueDatePeriods && cursor.getTime() === dueDate.getTime();
    if (isDueDateBoundary) dueDateRowInserted = true;

    milestones.push({
      days: Math.round((cursor.getTime() - disbursedAt.getTime()) / MS_PER_DAY),
      label: isDueDateBoundary ? 'Due Date' : `${n} ${unit}${n === 1 ? '' : 's'}`,
      date: cursor,
      interest: total,
      penalty,
      total: Number((principal + total).toFixed(2)),
      pastDue: !!dueDate && cursor.getTime() > dueDate.getTime(),
    });
  }
  return milestones;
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
  /** Defaults to SIMPLE — matches every loan's actual historical behavior
   * (interest is never capitalized — see computeAccrual()'s own comment).
   * COMPOUND widens the interest-bearing base to principal+interestOutstanding. */
  interestCalculationMethod?: InterestCalculationMethod;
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
  interestCalculationMethod: InterestCalculationMethod;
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
  const method = input.interestCalculationMethod ?? InterestCalculationMethod.SIMPLE;

  // SIMPLE: interest depends only on elapsed-period COUNT against the fixed
  // principal — order-independent, so a single one-shot computeAccrual() call
  // straight to the target date is already exact (matches how a real SIMPLE
  // loan behaves: interestOutstanding is never fed back into the base).
  // COMPOUND: a real disbursed loan's interestOutstanding persists and grows
  // call-to-call (realizeLoanAccrual), so a milestone more than one period out
  // needs the SAME period-by-period walk deposit's compoundToMaturity()
  // uses below — a single one-shot call would use interestOutstanding=0
  // throughout and understate compounding for anything past the first period.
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

    if (method !== InterestCalculationMethod.COMPOUND) {
      const loan = {
        principalOutstanding: principal,
        interestOutstanding: 0,
        interestRate: input.annualRatePercent,
        lastInterestAccrualDate: disbursedAt,
        dueDate,
        interestAccrualFrequency: input.accrualFrequency,
        accrualTimingMode: input.accrualTimingMode,
        penalInterestRate: input.penalInterestRate,
        interestCalculationMethod: method,
      };
      // Owed if repaid on that date: every day charged (computeAccrualToDate).
      const withPenalty = computeAccrualToDate(loan, asOf, { forClosure: true });
      const withoutPenalty = computeAccrualToDate(
        { ...loan, penalInterestRate: 0 },
        asOf,
        { forClosure: true },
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
    }

    let interestOutstanding = 0;
    let penaltyAccrued = 0;
    let cursor = disbursedAt;
    let guard = 0;
    while (cursor.getTime() < asOf.getTime() && guard++ < MAX_SIMULATION_STEPS) {
      const loan = {
        principalOutstanding: principal,
        interestOutstanding,
        interestRate: input.annualRatePercent,
        lastInterestAccrualDate: cursor,
        dueDate,
        interestAccrualFrequency: input.accrualFrequency,
        accrualTimingMode: input.accrualTimingMode,
        penalInterestRate: input.penalInterestRate,
        interestCalculationMethod: method,
      };
      const probe = computeAccrual(loan, cursor);
      const stepAsOf =
        probe.nextAccrualAt && probe.nextAccrualAt.getTime() < asOf.getTime()
          ? probe.nextAccrualAt
          : asOf;
      const step = computeAccrual(loan, stepAsOf);
      if (step.newInterestOutstanding === interestOutstanding) {
        cursor = stepAsOf;
        continue;
      }
      penaltyAccrued = Number(
        (penaltyAccrued + step.penaltyInterestAccrued).toFixed(2),
      );
      interestOutstanding = step.newInterestOutstanding;
      cursor = step.newLastAccrualDate;
    }
    // The days after the last posting are owed too.
    const tail = computeAccrualToDate({
      principalOutstanding: principal, interestOutstanding, interestRate: input.annualRatePercent,
      lastInterestAccrualDate: cursor, dueDate, interestAccrualFrequency: input.accrualFrequency,
      accrualTimingMode: input.accrualTimingMode, penalInterestRate: input.penalInterestRate, interestCalculationMethod: method,
    }, asOf, { forClosure: true });
    return { total: tail.newInterestOutstanding, penalty: Number((penaltyAccrued + tail.penaltyInterestAccrued).toFixed(2)), date: asOf };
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
      interestCalculationMethod: method,
    },
    disbursedAt,
  ).nextAccrualAt;

  const closureDays = input.closureDays || 30;
  const closureAccrual = accrueTo(closureDays);
  const forecloseFee = input.foreclosureChargePercent
    ? (principal * input.foreclosureChargePercent) / 100
    : 0;
  const isOverdue = dueDateDays != null && closureDays > dueDateDays;

  const accrualOverTime = walkAccrualMilestones(
    principal,
    input.annualRatePercent,
    input.accrualFrequency,
    input.accrualTimingMode,
    input.penalInterestRate,
    disbursedAt,
    dueDate,
    method,
  );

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
    interestCalculationMethod: method,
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
  /** Defaults to COMPOUND — matches every pre-existing product/account until
   * a bank explicitly sets this (see InterestCalculationMethod's own doc
   * comment, accrual-period.util.ts). SIMPLE computes every period's
   * interest against the FIXED opening principal instead of the growing
   * balance. */
  interestCalculationMethod?: InterestCalculationMethod;
}

export interface DepositSimulationYearPoint {
  year: number;
  date: Date;
  balance: number;
  interestEarned: number;
  seniorBalance?: number;
}

export interface DepositSimulationResult {
  interestCalculationMethod: InterestCalculationMethod;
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
  // Every real period from opening through maturity (Day/Week/Month/etc.
  // 1, 2, 3... — see compoundToMaturity()'s own comment), thinned to at
  // most MAX_DEPOSIT_MILESTONES rows for a fine-grained/long-tenure
  // combination but always reaching the exact maturity date. For a type
  // with no real fixed term (Savings/Current/Share), `maturityDate` above
  // is this preview's own tenureMonths-based horizon (default 12 months),
  // so this array still respects "the term," just a synthetic one.
  accrualOverTime: DepositAccrualMilestone[];
}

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
// Caps a dense per-period list to at most `max` rows while ALWAYS keeping
// the very last entry — used so a fine-grained frequency over a long tenure
// (e.g. DAILY compounding on a 5-year FD, 1800+ real periods) can't blow the
// deposit accrual table out to hundreds/thousands of rows, without ever
// dropping the maturity row itself (this table's whole premise per the
// "respect the maturity date" requirement — it must always be reachable).
// Every row that DOES survive is still a real, untouched period boundary
// from the walk — this only thins how many of them get shown, never
// recomputes or estimates one.
function downsampleKeepingLast<T>(items: T[], max: number): T[] {
  if (items.length <= max) return items;
  const stride = Math.ceil(items.length / max);
  const kept: T[] = [];
  for (let i = 0; i < items.length; i += stride) kept.push(items[i]);
  if (kept[kept.length - 1] !== items[items.length - 1]) kept.push(items[items.length - 1]);
  return kept;
}

// 60 was too tight for the most ordinary case there is: a monthly-compounding
// deposit with a multi-year term. A 71-month FD came back as 36 rows labelled
// "1 Month, 3 Months, 5 Months…", which reads as though the engine skipped
// every other month. It never did — every period is walked and compounded (see
// walkDepositPeriods) — but a schedule that silently drops half its rows can
// only be read as a calculation error, and "is my interest being skipped?" is
// not a question a customer statement should provoke.
//
// 240 shows every period for the tenures that actually reach this table:
// 20 years monthly, 60 years quarterly, ~4.5 years weekly. A DAILY product
// over years still exceeds it and still gets sampled — the cap exists to keep
// the payload and the DOM bounded, and that case genuinely needs it — but the
// UI now says so out loud instead of presenting a sample as the whole thing.
const MAX_DEPOSIT_MILESTONES = 240;

export interface DepositAccrualMilestone {
  days: number;
  label: string;
  date: Date;
  interest: number;
  balance: number;
}

export function compoundToMaturity(
  principal: number,
  rate: number,
  compoundingFreq: string | null,
  payoutFreq: string | null,
  accrualTimingMode: AccrualTimingMode,
  openedAt: Date,
  maturityDate: Date,
  method: InterestCalculationMethod,
): {
  finalBalance: number;
  totalInterest: number;
  yearMarks: { date: Date; balance: number }[];
  accrualOverTime: DepositAccrualMilestone[];
  firstAccrualAt: Date | null;
} {
  let balance = principal;
  let cursor = openedAt;
  let totalInterest = 0;
  let firstAccrualAt: Date | null = null;
  const yearMarks: { date: Date; balance: number }[] = [];
  const allPeriods: DepositAccrualMilestone[] = [];
  let periodIndex = 0;
  // The SAME frequency-resolution computeDepositAccrual() itself uses (see
  // its own doc comment) — SIMPLE reads payoutFreq exclusively, COMPOUND
  // prefers compoundingFreq — so every row's label always names the real
  // period actually driving these figures, never a guess.
  const resolvedFrequency =
    method === InterestCalculationMethod.SIMPLE
      ? (payoutFreq ?? 'QUARTERLY')
      : (compoundingFreq ?? payoutFreq ?? 'QUARTERLY');
  const unit = PERIOD_UNIT_LABEL[resolvedFrequency] ?? 'Period';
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
      interestCalculationMethod: method,
      interestPrincipalBase:
        method === InterestCalculationMethod.SIMPLE ? principal : null,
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
    periodIndex += 1;
    allPeriods.push({
      days: Math.round((cursor.getTime() - openedAt.getTime()) / MS_PER_DAY),
      label: `${periodIndex} ${unit}${periodIndex === 1 ? '' : 's'}`,
      date: cursor,
      interest: totalInterest,
      balance,
    });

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

  // Same trailing guard, applied to the per-period list (post-downsample —
  // see downsampleKeepingLast()'s own comment for why capping never drops
  // the maturity row itself).
  const accrualOverTime = downsampleKeepingLast(allPeriods, MAX_DEPOSIT_MILESTONES);
  const lastAccrual = accrualOverTime[accrualOverTime.length - 1];
  if (!lastAccrual || maturityDate.getTime() - lastAccrual.date.getTime() > MS_PER_DAY) {
    accrualOverTime.push({
      days: Math.round((maturityDate.getTime() - openedAt.getTime()) / MS_PER_DAY),
      label: 'Maturity',
      date: maturityDate,
      interest: totalInterest,
      balance,
    });
  }

  return { finalBalance: balance, totalInterest, yearMarks, accrualOverTime, firstAccrualAt };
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

  const method = input.interestCalculationMethod ?? InterestCalculationMethod.COMPOUND;
  const base = compoundToMaturity(
    principal,
    input.annualRatePercent,
    input.compoundingFreq,
    input.payoutFreq,
    input.accrualTimingMode,
    openedAt,
    maturityDate,
    method,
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
      method,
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

  // Simple-vs-compounding comparison — only a meaningful "what-if" when the
  // product's OWN chosen method is actually COMPOUND (otherwise `base` above
  // already IS the simple-interest result; showing a second identical number
  // as a "hypothetical" would be confusing, not informative). Kept as a
  // closed-form P × r × t baseline (not computeDepositAccrual()) since
  // there's nothing to "accrue period by period" for a flat whole-term figure.
  const simpleInterestAmount =
    method === InterestCalculationMethod.SIMPLE
      ? base.totalInterest
      : Number((principal * (input.annualRatePercent / 100) * yearsElapsed).toFixed(2));
  const compoundingAdvantage =
    method === InterestCalculationMethod.SIMPLE
      ? 0
      : Number((base.totalInterest - simpleInterestAmount).toFixed(2));

  return {
    interestCalculationMethod: method,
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
    accrualOverTime: base.accrualOverTime,
  };
}
