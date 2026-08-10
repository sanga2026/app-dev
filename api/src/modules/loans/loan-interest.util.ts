import { EntityManager } from 'typeorm';
import { LoanApplicationEntity } from './entities/loan-application.entity';
import { BankProductEntity } from '../bank-products/entities/bank-product.entity';
import { AccountProductEntity } from '../account-products/entities/account-product.entity';
import {
  resolveElapsedPeriods,
  AccrualTimingMode,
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
  >,
  asOf: Date,
): AccrualResult {
  const frequency = loan.interestAccrualFrequency ?? 'MONTHLY';
  const periodDays = PERIOD_DAYS[frequency] ?? PERIOD_DAYS.MONTHLY;
  const mode: AccrualTimingMode =
    (loan.accrualTimingMode as AccrualTimingMode) ?? 'ROLLING_24H';

  const principal = Number(loan.principalOutstanding ?? 0);
  const currentInterest = Number(loan.interestOutstanding ?? 0);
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
    };
  }

  // Split elapsed periods into "before due date" (base rate) vs
  // "on/after due date" (base + penalty rate) — periodsBeforeDue uses the
  // SAME mode-aware counting as the main elapsed-periods count above, so a
  // calendar-boundary product splits the due date at a calendar boundary
  // too, not a rolling 24h one.
  let periodsAtBaseRate = elapsedPeriods;
  let periodsAtPenaltyRate = 0;
  const dueDate = loan.dueDate ? new Date(loan.dueDate) : null;
  if (dueDate) {
    if (dueDate.getTime() <= anchor.getTime()) {
      periodsAtBaseRate = 0;
      periodsAtPenaltyRate = elapsedPeriods;
    } else if (dueDate.getTime() < asOf.getTime()) {
      const periodsBeforeDue = resolveElapsedPeriods(
        anchor,
        dueDate,
        frequency,
        periodDays,
        mode,
      ).elapsedPeriods;
      periodsAtBaseRate = Math.min(
        elapsedPeriods,
        Math.max(0, periodsBeforeDue),
      );
      periodsAtPenaltyRate = elapsedPeriods - periodsAtBaseRate;
    }
  }

  const baseInterest =
    periodsAtBaseRate * principal * (baseAnnualRate / 100) * (periodDays / 365);
  const penaltyInterest =
    periodsAtPenaltyRate *
    principal *
    ((baseAnnualRate + penaltyRate) / 100) *
    (periodDays / 365);
  const accrued = baseInterest + penaltyInterest;

  return {
    newInterestOutstanding: Number((currentInterest + accrued).toFixed(2)),
    newLastAccrualDate: newAnchor,
    nextAccrualAt: nextBoundaryAt,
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
