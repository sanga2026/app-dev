import { EntityManager } from 'typeorm';
import { LoanApplicationEntity } from './entities/loan-application.entity';
import { BankProductEntity } from '../bank-products/entities/bank-product.entity';
import { AccountProductEntity } from '../account-products/entities/account-product.entity';
import {
  resolveElapsedPeriods,
  AccrualTimingMode,
  InterestCalculationMethod,
} from '../../common/utils/accrual-period.util';

// Decoupled from both product entities on purpose — a loan's productId may
// point at either an AccountProductEntity (LOAN category — the current,
// real system) or a legacy BankProductEntity row (loans created before the
// product-system migration; that table is kept around, unmodified, purely
// for backward-compatible display/accrual of already-disbursed loans).
export interface LoanProductConfig {
  productName: string;
  interestAccrualFrequency: string;
  accrualTimingMode: AccrualTimingMode;
  penalInterestRate: number | null;
  processingFeeType: 'FLAT' | 'PERCENTAGE' | null;
  processingFeeValue: number | null;
  shareCreditType: 'FLAT' | 'PERCENTAGE' | null;
  shareCreditValue: number | null;
  // % of principal charged for closing before the sanctioned tenure ends —
  // only ever set on AccountProductEntity (BankProductEntity, the legacy
  // system, never had this field, so it's always null for pre-migration loans).
  foreclosureChargePercent: number | null;
  // Which specific SAVINGS/SHARE AccountProductEntity to credit at
  // disbursement — see that entity's own doc comments on these two columns.
  // Only ever set on AccountProductEntity; always null for a legacy
  // BankProductEntity-backed loan (that table predates this feature and
  // never gets it), which is exactly the "unfiltered legacy lookup" sentinel
  // MakerCheckerService.disburseRequest() checks for.
  targetSavingsProductId: string | null;
  targetShareProductId: string | null;
  // SIMPLE or COMPOUND — see InterestCalculationMethod's own doc comment
  // (accrual-period.util.ts). Null only for a legacy BankProductEntity-backed
  // loan (that table predates this feature); computeAccrual() already treats
  // null as SIMPLE, which is exactly what every such loan has always done.
  interestCalculationMethod: InterestCalculationMethod | null;
}

// Tries the current product system first (AccountProductEntity, LOAN
// category), then falls back to the legacy BankProductEntity table — this
// is what lets loans disbursed before the migration keep accruing/
// displaying with their original product's terms, without a data migration.
export async function resolveLoanProduct(
  manager: EntityManager,
  productId: string | null | undefined,
): Promise<LoanProductConfig | null> {
  if (!productId) return null;

  const accountProduct = await manager.findOne(AccountProductEntity, {
    where: { id: productId },
  });
  if (accountProduct) {
    return {
      productName: accountProduct.productName,
      interestAccrualFrequency: accountProduct.compoundingFreq ?? 'MONTHLY',
      accrualTimingMode:
        (accountProduct.accrualTimingMode as AccrualTimingMode) ??
        'ROLLING_24H',
      penalInterestRate: accountProduct.penalInterestRate,
      processingFeeType: accountProduct.processingFeeType,
      processingFeeValue: accountProduct.processingFeeValue,
      shareCreditType: accountProduct.shareCreditType,
      shareCreditValue: accountProduct.shareCreditValue,
      foreclosureChargePercent: accountProduct.foreclosureChargePercent,
      targetSavingsProductId: accountProduct.targetSavingsProductId,
      targetShareProductId: accountProduct.targetShareProductId,
      interestCalculationMethod: accountProduct.interestCalculationMethod,
    };
  }

  const bankProduct = await manager.findOne(BankProductEntity, {
    where: { id: productId },
  });
  if (bankProduct) {
    return {
      productName: bankProduct.productName,
      interestAccrualFrequency: bankProduct.interestAccrualFrequency,
      accrualTimingMode: 'ROLLING_24H', // legacy table predates this parameter — always the original behavior
      penalInterestRate: bankProduct.penalInterestRate,
      processingFeeType: bankProduct.processingFeeType,
      processingFeeValue: bankProduct.processingFeeValue,
      shareCreditType: bankProduct.shareCreditType,
      shareCreditValue: bankProduct.shareCreditValue,
      foreclosureChargePercent: null,
      // Legacy table predates this feature entirely and never will get it —
      // every pre-migration loan resolved through this branch keeps the
      // unfiltered "any active account of that type" lookup unconditionally.
      targetSavingsProductId: null,
      targetShareProductId: null,
      interestCalculationMethod: null,
    };
  }

  return null;
}

// A DAILY or WEEKLY-accrual LOAN product is inherently a short-cycle/
// frequent-collection facility (microfinance-style), so its tenure is
// entered and stored in that SAME unit (days / weeks), not months — unlike
// a DAILY/WEEKLY-COMPOUNDING deposit (a daily-compounding FD is still
// normally a multi-month product, so deposit tenure always stays in months
// regardless of compounding frequency). Only ever pass a LOAN-category
// product's frequency field here.
export type LoanTenureUnit = 'DAYS' | 'WEEKS' | 'MONTHS';

export function getLoanTenureUnit(
  accrualFrequency: string | null | undefined,
): LoanTenureUnit {
  if (accrualFrequency === 'DAILY') return 'DAYS';
  if (accrualFrequency === 'WEEKLY') return 'WEEKS';
  return 'MONTHS';
}

const MS_PER_DAY = 86400000;

// THE single place a loan's due date is computed — used identically by the
// real disbursement code (maker-checker.service.ts) and the account-product
// simulator (interest-simulation.util.ts), so the two can never drift the
// way the rest of this feature's accrual math used to before this session's
// earlier fix. `tenureValue` is `loan.tenureMonths`/`input.tenureMonths` —
// despite the property name, its actual UNIT depends on accrualFrequency
// (see getLoanTenureUnit()): DAYS/WEEKS use a flat MS_PER_DAY multiple
// (preserving disbursedAt's own time-of-day), MONTHS uses real calendar-
// month arithmetic (truncated to local midnight).
export function computeLoanDueDate(
  disbursedAt: Date,
  tenureValue: number | null | undefined,
  accrualFrequency: string | null | undefined,
): Date | null {
  if (!tenureValue) return null;
  const unit = getLoanTenureUnit(accrualFrequency);
  if (unit === 'DAYS') {
    return new Date(disbursedAt.getTime() + tenureValue * MS_PER_DAY);
  }
  if (unit === 'WEEKS') {
    return new Date(disbursedAt.getTime() + tenureValue * 7 * MS_PER_DAY);
  }
  return new Date(
    disbursedAt.getFullYear(),
    disbursedAt.getMonth() + tenureValue,
    disbursedAt.getDate(),
  );
}

// DAILY/WEEKLY count every elapsed day/week; MONTHLY/QUARTERLY only count
// once a WHOLE period has elapsed (no proration for partial periods) —
// mirrors how most Indian retail loans actually bill interest. A 30/90-day
// approximation is used for MONTHLY/QUARTERLY, consistent with this app's
// existing precision choices elsewhere (no calendar-month arithmetic).
export const PERIOD_DAYS: Record<string, number> = {
  DAILY: 1,
  WEEKLY: 7,
  MONTHLY: 30,
  QUARTERLY: 90,
  HALF_YEARLY: 182,
  YEARLY: 365,
};

export interface AccrualResult {
  newInterestOutstanding: number;
  newLastAccrualDate: Date;
  // The next full-period boundary strictly after `asOf` — i.e. when the NEXT
  // accrual will actually post, whether or not any interest is due yet at
  // `asOf`. Purely informational (never persisted); backs the "next accrual
  // in X hours" UI on account-detail so a ₹0.00 preview reads as "not due
  // yet" rather than looking like a stuck/broken calculation.
  nextAccrualAt: Date;
  // The PURE penalty surcharge folded into this call's accrued interest —
  // i.e. just the `penalInterestRate` portion of periods on/after the due
  // date, isolated from the base-rate interest those same periods would
  // have cost anyway. Purely informational (never persisted, same as
  // nextAccrualAt) — `newInterestOutstanding` above is still the one true
  // total actually owed/persisted; this is only for surfacing "how much of
  // what's owed is a penalty" in the UI, mirroring how interestAccruingSinceDays
  // already surfaces a derived, not-separately-stored figure.
  penaltyInterestAccrued: number;
  // Whole days actually reflected in THIS call's accrual delta —
  // elapsedPeriods * periodDays, i.e. only COMPLETED periods, never a
  // partial one still in progress. Deliberately NOT the same figure as
  // AccountsService's interestAccruingSinceDays (which ceils raw elapsed
  // time for a different purpose — see that field's own comment on why
  // rounding UP is correct there, to avoid a misleadingly-"0 days" status
  // the moment any time has passed). This one exists so a UI that states
  // "Interest Rs.X (N day(s))" can make N match what X actually
  // represents — using the ceil'd figure there previously showed "(2
  // days)" next to an amount that was only 1 completed day's worth,
  // exactly the kind of day-count/money mismatch that reads as a bug even
  // though each figure was individually correct for its own original
  // purpose.
  elapsedDays: number;
}

// Pure, side-effect-free — used identically by getLoanDetail() (read-only
// live preview, never persisted) and MakerCheckerService.recordRepayment()
// (persisted before allocating the payment). Callers must guard
// loan.principalOutstanding != null themselves — legacy loans predating
// this model have no anchor to accrue from.
//
// Reads interestAccrualFrequency/accrualTimingMode/penalInterestRate off
// the LOAN itself (locked at disbursement — see the entity's field
// comments), never off a live-resolved product — a bank editing the
// product's frequency/timing/penalty after loans are already disbursed
// under it must not retroactively change their terms. Only the (rare)
// pre-fix loan with these columns still null falls back to the historical
// defaults below.
//
// Penalty interest: once loan.dueDate has passed with principal still
// outstanding, loan.penalInterestRate (if configured) is added on top of
// the base rate for every accrual period from that point on. A period that
// straddles the due date is split at the boundary — periods that started
// before the due date still cost the base rate; only periods starting
// on/after it cost base+penalty. Loans predating this feature (dueDate or
// penalInterestRate null) behave exactly as before.
export function computeAccrual(
  loan: Pick<
    LoanApplicationEntity,
    | 'principalOutstanding'
    | 'interestOutstanding'
    | 'interestRate'
    | 'lastInterestAccrualDate'
    | 'dueDate'
    | 'interestAccrualFrequency'
    | 'accrualTimingMode'
    | 'penalInterestRate'
    | 'interestCalculationMethod'
  >,
  asOf: Date,
): AccrualResult {
  const frequency = loan.interestAccrualFrequency ?? 'MONTHLY';
  const periodDays = PERIOD_DAYS[frequency] ?? PERIOD_DAYS.MONTHLY;
  const mode: AccrualTimingMode =
    (loan.accrualTimingMode as AccrualTimingMode) ?? 'ROLLING_24H';

  const currentInterest = Number(loan.interestOutstanding ?? 0);
  // SIMPLE (the fallback for a null/pre-existing loan — see
  // InterestCalculationMethod's own doc comment) reproduces today's actual,
  // unchanged behavior: interest accrues on principalOutstanding alone,
  // since it's never capitalized anywhere else in this codebase. COMPOUND
  // widens the interest-bearing base to principalOutstanding +
  // interestOutstanding — deliberately just a base substitution, no other
  // change, so repayment/settlement/guarantor-sum-validation code (which
  // already treats these as two independent numbers) needs zero changes.
  const principal =
    loan.interestCalculationMethod === InterestCalculationMethod.COMPOUND
      ? Number(loan.principalOutstanding ?? 0) + currentInterest
      : Number(loan.principalOutstanding ?? 0);
  const anchor = loan.lastInterestAccrualDate
    ? new Date(loan.lastInterestAccrualDate)
    : asOf;
  const baseAnnualRate = Number(loan.interestRate ?? 0);
  const penaltyRate = Number(loan.penalInterestRate ?? 0);

  const { elapsedPeriods, newAnchor, nextBoundaryAt } = resolveElapsedPeriods(
    anchor,
    asOf,
    frequency,
    periodDays,
    mode,
  );

  if (elapsedPeriods === 0) {
    return {
      newInterestOutstanding: currentInterest,
      newLastAccrualDate: anchor,
      nextAccrualAt: nextBoundaryAt,
      penaltyInterestAccrued: 0,
      elapsedDays: 0,
    };
  }

  // Every elapsed period is charged at the base rate; the penalty rate is
  // added only for the DAYS after the due date. (Splitting by whole periods
  // charged the penalty for a whole month when the due date fell inside it.)
  const dueDate = loan.dueDate ? new Date(loan.dueDate) : null;
  const periodInterest = (rate: number) => principal * (rate / 100) * (periodDays / 365);
  const baseInterest = elapsedPeriods * periodInterest(baseAnnualRate);
  let penaltyFraction = 0;
  if (dueDate && penaltyRate > 0) {
    const spanStart = anchor.getTime();
    const spanEnd = newAnchor.getTime();
    const from = Math.max(spanStart, dueDate.getTime());
    penaltyFraction = spanEnd > spanStart && spanEnd > from ? (spanEnd - from) / (spanEnd - spanStart) : 0;
  }
  const penaltyInterest = elapsedPeriods * periodInterest(penaltyRate) * penaltyFraction;
  const accrued = baseInterest + penaltyInterest;
  // The PURE surcharge — just the penaltyRate slice of the penalty-period
  // periods, with the base-rate portion those same periods cost regardless
  // subtracted out.
  const penaltyOnly = penaltyInterest;

  return {
    newInterestOutstanding: Number((currentInterest + accrued).toFixed(2)),
    newLastAccrualDate: newAnchor,
    nextAccrualAt: nextBoundaryAt,
    penaltyInterestAccrued: Number(penaltyOnly.toFixed(2)),
    elapsedDays: elapsedPeriods * periodDays,
  };
}

/**
 * computeAccrual() plus the part-period: every whole period is charged as
 * usual, then the whole days since the last posting are charged pro rata
 * (principal x rate x days / 365, the penalty rate for days after the due
 * date). This is the "charge every day" rule the bank uses whenever money is
 * settled or terms change: closing a loan, any payment, Edit terms, and the
 * "pay on this date" figures on screen. The posting cycle then restarts from
 * that day, so nothing is charged twice and nothing is skipped.
 *
 * Calendar-boundary products charge a full period for any part of it, so a
 * restarted cycle would charge the same days again. For them the part-period
 * is charged only when the loan is being closed (`forClosure`).
 */
export function computeAccrualToDate(
  loan: Parameters<typeof computeAccrual>[0],
  asOf: Date,
  opts: { forClosure?: boolean } = {},
): AccrualResult & { stubDays: number; stubInterest: number } {
  const a = computeAccrual(loan, asOf);
  const mode = (loan.accrualTimingMode as AccrualTimingMode) ?? 'ROLLING_24H';
  if (mode === 'CALENDAR_BOUNDARY' && !opts.forClosure) return { ...a, stubDays: 0, stubInterest: 0 };
  const DAY = 86_400_000;
  const from = new Date(a.newLastAccrualDate);
  const days = Math.floor((asOf.getTime() - from.getTime()) / DAY);
  if (days <= 0) return { ...a, stubDays: 0, stubInterest: 0 };
  const owedBefore = a.newInterestOutstanding;
  const base =
    loan.interestCalculationMethod === InterestCalculationMethod.COMPOUND
      ? Number(loan.principalOutstanding ?? 0) + owedBefore
      : Number(loan.principalOutstanding ?? 0);
  const rate = Number(loan.interestRate ?? 0);
  const pen = Number(loan.penalInterestRate ?? 0);
  const due = loan.dueDate ? new Date(loan.dueDate) : null;
  const daysBeforeDue = !due ? days : Math.min(days, Math.max(0, Math.floor((due.getTime() - from.getTime()) / DAY)));
  const daysAfterDue = days - daysBeforeDue;
  const normal = (base * rate * days) / 36500;
  const penalty = (base * pen * daysAfterDue) / 36500;
  const stub = normal + penalty;
  const newAnchor = new Date(from.getTime() + days * DAY);
  const next = computeAccrual({ ...loan, lastInterestAccrualDate: newAnchor, interestOutstanding: owedBefore } as any, asOf).nextAccrualAt;
  return {
    newInterestOutstanding: Number((owedBefore + stub).toFixed(2)),
    newLastAccrualDate: newAnchor,
    nextAccrualAt: next,
    penaltyInterestAccrued: Number((a.penaltyInterestAccrued + penalty).toFixed(2)),
    elapsedDays: a.elapsedDays + days,
    stubDays: days,
    stubInterest: Number(stub.toFixed(2)),
  };
}

// Standard reducing-balance amortization formula. This app's actual
// repayment model is flexible/interest-accrual (see computeAccrual above),
// not fixed monthly installments — this is purely the INDICATIVE EMI shown
// on the loan detail/list pages so a customer/officer has a reference
// figure, not a persisted repayment schedule. Returns null when either
// input needed to compute one isn't known yet (unset tenure/rate), rather
// than a misleading 0.
export function computeIndicativeEmi(
  principal: number,
  annualRatePercent: number | null,
  tenureMonths: number | null,
): number | null {
  if (!tenureMonths || tenureMonths <= 0 || !(principal > 0)) return null;
  const monthlyRate = Number(annualRatePercent ?? 0) / 100 / 12;
  if (monthlyRate <= 0) {
    return Number((principal / tenureMonths).toFixed(2));
  }
  const factor = Math.pow(1 + monthlyRate, tenureMonths);
  const emi = (principal * monthlyRate * factor) / (factor - 1);
  return Number(emi.toFixed(2));
}

/** One row of a loan's period-by-period projection (account page). */
export interface LoanPeriodRow {
  /** NOW = what is owed today; PERIOD = an interest posting date; DUE = the due date. */
  kind: 'NOW' | 'PERIOD' | 'DUE';
  date: Date;
  /** Which period of the loan this posting closes (1 = first after disbursal). */
  periodNo: number | null;
  /** Interest added at this row (0 on NOW). */
  interest: number;
  /** Of `interest`, the overdue surcharge. */
  penalty: number;
  /** Unpaid interest after this row. */
  interestOwed: number;
  principal: number;
  /** Principal + unpaid interest if nothing more is paid. */
  payable: number;
  pastDue: boolean;
}

/**
 * The loan's future, one row per real interest posting, in the loan's own
 * frequency and timing mode (a MONTHLY loan shows each month's posting date,
 * a DAILY loan each day). Every figure comes from computeAccrual over the
 * loan as it stands now — principal already repaid, interest already paid or
 * owed — so a part payment or an interest-only payment changes it at once.
 *
 * Rows run to the due date and `periodsAfterDue` postings past it (the
 * penalty), capped at `maxRows`; when the cap cuts in before the due date the
 * due-date row is still added at the end, computed directly.
 */
export function buildLoanPeriodSchedule(
  loan: Parameters<typeof computeAccrual>[0],
  now: Date,
  disbursedAt: Date | null,
  opts: { maxRows?: number; periodsAfterDue?: number } = {},
): LoanPeriodRow[] {
  const maxRows = opts.maxRows ?? 36;
  const afterDue = opts.periodsAfterDue ?? 3;
  const principal = Number(loan.principalOutstanding ?? 0);
  const due = loan.dueDate ? new Date(loan.dueDate) : null;
  const frequency = loan.interestAccrualFrequency ?? 'MONTHLY';
  const periodDays = PERIOD_DAYS[frequency] ?? PERIOD_DAYS.MONTHLY;
  const mode = (loan.accrualTimingMode as AccrualTimingMode) ?? 'ROLLING_24H';
  const r2 = (n: number) => Number(n.toFixed(2));
  // Rolling periods are numbered by whole periods since disbursal, rounded so a
  // loan whose anchor moved a few days (back-dated posting) still reads right.
  const periodNoAt = (at: Date) => {
    if (!disbursedAt) return null;
    if (mode === 'CALENDAR_BOUNDARY') {
      return resolveElapsedPeriods(new Date(disbursedAt), at, frequency, periodDays, mode).elapsedPeriods;
    }
    const days = (at.getTime() - new Date(disbursedAt).getTime()) / 86_400_000;
    return Math.max(1, Math.round(days / periodDays));
  };

  // Dates come from the posting cycle; every figure is "owed if paid on that
  // date", i.e. all days charged (computeAccrualToDate).
  const walk = computeAccrual(loan, now);
  const start = computeAccrualToDate(loan, now, { forClosure: true });
  const rows: LoanPeriodRow[] = [{
    kind: 'NOW', date: now, periodNo: null, interest: 0, penalty: 0,
    interestOwed: start.newInterestOutstanding, principal,
    payable: r2(principal + start.newInterestOutstanding),
    pastDue: !!due && now.getTime() > due.getTime(),
  }];
  // Nothing left to grow on: a closed or fully repaid loan shows only today.
  if (principal <= 0 && start.newInterestOutstanding <= 0) return rows;
  let owed = start.newInterestOutstanding;
  let penaltySoFar = start.penaltyInterestAccrued;
  let at = walk.nextAccrualAt;
  let dueShown = !!due && due.getTime() <= now.getTime();
  let pastDuePostings = 0;
  // Already overdue: show the coming postings (with penalty) for up to a year's
  // worth of rows; otherwise a few past the due date.
  const afterDueLimit = dueShown ? 12 : afterDue;
  const push = (kind: 'PERIOD' | 'DUE', when: Date) => {
    const a = computeAccrualToDate(loan, when, { forClosure: true });
    const w = computeAccrual(loan, when);
    const pen = r2(a.penaltyInterestAccrued - penaltySoFar);
    rows.push({
      kind, date: when, periodNo: kind === 'PERIOD' ? periodNoAt(when) : null,
      interest: r2(a.newInterestOutstanding - owed), penalty: Math.max(0, pen),
      interestOwed: a.newInterestOutstanding, principal,
      payable: r2(principal + a.newInterestOutstanding),
      pastDue: !!due && when.getTime() > due.getTime(),
    });
    owed = a.newInterestOutstanding;
    penaltySoFar = a.penaltyInterestAccrued;
    return w;
  };

  for (let guard = 0; guard < 2000 && rows.length < maxRows; guard++) {
    if (!at || at.getTime() <= now.getTime()) break;
    if (due && !dueShown && due.getTime() <= at.getTime()) {
      dueShown = true;
      // The due date falls on this posting: one row, marked as the due date.
      if (due.getTime() === at.getTime()) { const a = push('DUE', at); rows[rows.length - 1].periodNo = periodNoAt(at); at = a.nextAccrualAt; continue; }
      push('DUE', due);
      continue;
    }
    if (dueShown && due) { if (pastDuePostings >= afterDueLimit) break; pastDuePostings++; }
    const a = push('PERIOD', at);
    at = a.nextAccrualAt;
    if (!due && rows.length >= 13) break; // open-ended loan: a year of postings
  }
  if (due && !dueShown && due.getTime() > now.getTime()) push('DUE', due);
  return rows;
}
