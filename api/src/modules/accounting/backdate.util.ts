import { LoanApplicationEntity } from '../loans/entities/loan-application.entity';
import { computeAccrual, PERIOD_DAYS } from '../loans/loan-interest.util';
import {
  AccrualTimingMode,
  InterestCalculationMethod,
  resolveElapsedPeriods,
} from '../../common/utils/accrual-period.util';
import { AccountEntity, InterestPayoutFreq } from './entities/account.entity';
import { DEPOSIT_PERIOD_DAYS } from './deposit-interest.util';

/**
 * Pure helpers for working on a past date. No I/O — the service that applies
 * them (BackdatedPostingService) owns the database side.
 */

export interface LoanStateAt {
  interestOutstanding: number;
  penaltyInterestAccrued: number;
  lastInterestAccrualDate: Date | null;
  /** Interest accrued after `at` that this state takes back out. */
  rewound: number;
  rewoundPenalty: number;
}

/**
 * A loan as it stood at `at`, when interest has already been accrued past it.
 *
 * Loan interest accrues in whole periods on a chain that starts at the
 * disbursement date (every repayment and every accrual moves the anchor to a
 * boundary on that same chain). So the state at `at` is: the anchor pulled
 * back to the last chain boundary on or before `at`, and the interest for
 * every period after that boundary taken back out — computed with the same
 * computeAccrual() that added it, on the same principal (back-dated work is
 * refused on a loan with repayments after `at`, so the principal has not
 * moved since).
 *
 * Returns the loan's own figures unchanged when nothing was accrued past `at`.
 */
export function loanStateAt(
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
    | 'penaltyInterestAccrued'
    | 'disbursedAt'
  >,
  at: Date,
): LoanStateAt {
  const unchanged: LoanStateAt = {
    interestOutstanding: Number(loan.interestOutstanding ?? 0),
    penaltyInterestAccrued: Number(loan.penaltyInterestAccrued ?? 0),
    lastInterestAccrualDate: loan.lastInterestAccrualDate
      ? new Date(loan.lastInterestAccrualDate)
      : null,
    rewound: 0,
    rewoundPenalty: 0,
  };
  if (!loan.lastInterestAccrualDate || !loan.disbursedAt) return unchanged;
  const last = new Date(loan.lastInterestAccrualDate);
  if (last.getTime() <= at.getTime()) return unchanged;

  const frequency = loan.interestAccrualFrequency ?? 'MONTHLY';
  const periodDays = PERIOD_DAYS[frequency] ?? PERIOD_DAYS.MONTHLY;
  const mode = (loan.accrualTimingMode as AccrualTimingMode) ?? 'ROLLING_24H';
  const origin = new Date(loan.disbursedAt);
  const boundary =
    origin.getTime() >= at.getTime()
      ? origin
      : resolveElapsedPeriods(origin, at, frequency, periodDays, mode).newAnchor;

  // Interest for the periods between that boundary and the last accrual, at
  // the loan's own rates and due-date penalty split. SIMPLE base: for a
  // COMPOUND loan the base also grew by each period's interest, which this
  // slightly understates — the difference is a fraction of one period's
  // interest-on-interest, and erring low never over-charges a member.
  const probe = computeAccrual(
    {
      ...loan,
      interestOutstanding: 0,
      interestCalculationMethod: InterestCalculationMethod.SIMPLE,
      lastInterestAccrualDate: boundary,
    } as any,
    last,
  );
  const rewound = Math.min(unchanged.interestOutstanding, probe.newInterestOutstanding);
  const rewoundPenalty = Math.min(unchanged.penaltyInterestAccrued, probe.penaltyInterestAccrued);
  return {
    interestOutstanding: Number((unchanged.interestOutstanding - rewound).toFixed(2)),
    penaltyInterestAccrued: Number((unchanged.penaltyInterestAccrued - rewoundPenalty).toFixed(2)),
    lastInterestAccrualDate: boundary,
    rewound: Number(rewound.toFixed(2)),
    rewoundPenalty: Number(rewoundPenalty.toFixed(2)),
  };
}

/**
 * A copy of the loan with its interest figures as they stood at `at` — for
 * screens (closure preview, loan detail) that must show what is owed ON the
 * working date, not what has been accrued since.
 */
export function loanAsOf<T extends Record<string, any>>(loan: T, at: Date): T {
  const s = loanStateAt(loan as any, at);
  if (s.rewound === 0 && s.rewoundPenalty === 0 && s.lastInterestAccrualDate?.getTime() === (loan.lastInterestAccrualDate ? new Date(loan.lastInterestAccrualDate).getTime() : undefined)) {
    return loan;
  }
  return {
    ...loan,
    interestOutstanding: s.interestOutstanding,
    penaltyInterestAccrued: s.penaltyInterestAccrued,
    lastInterestAccrualDate: s.lastInterestAccrualDate,
  };
}

/**
 * The deposit's interest anchor as it stood right after the realisation made
 * at `realisedAt` — i.e. the boundary on the account's period chain (which
 * starts at `origin`: the opening date, or the current term's start) on or
 * before that moment. The same chain computeDepositAccrual() walks.
 */
export function depositAnchorAt(
  account: Pick<
    AccountEntity,
    'interestCalculationMethod' | 'interestPrincipalBase' | 'interestPayoutFreq' | 'compoundingFreq' | 'accrualTimingMode'
  >,
  origin: Date,
  realisedAt: Date,
): Date {
  if (realisedAt.getTime() <= origin.getTime()) return origin;
  const isSimple =
    account.interestCalculationMethod === InterestCalculationMethod.SIMPLE &&
    account.interestPrincipalBase != null;
  const frequency = isSimple
    ? account.interestPayoutFreq ?? InterestPayoutFreq.QUARTERLY
    : account.compoundingFreq ?? account.interestPayoutFreq ?? InterestPayoutFreq.QUARTERLY;
  const periodDays = DEPOSIT_PERIOD_DAYS[frequency] ?? DEPOSIT_PERIOD_DAYS.QUARTERLY;
  const mode = (account.accrualTimingMode as AccrualTimingMode) ?? 'ROLLING_24H';
  return resolveElapsedPeriods(origin, realisedAt, frequency, periodDays, mode).newAnchor;
}
