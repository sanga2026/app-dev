/**
 * Whole-rupee rounding for customer-facing settlement amounts.
 *
 * Interest accrual produces figures to the paisa (₹1,00,043.84), but nobody
 * settles a loan or collects a deposit in paise — the counter deals in whole
 * rupees. Showing an exact figure and then transacting a different one is how
 * a ledger and a receipt end up disagreeing, so the rounded figure is both
 * what the operator is shown AND what actually posts.
 *
 * NEAREST rupee, not always-up. Rounding up on everything would quietly favour
 * the bank on every single settlement; nearest is the neutral convention and
 * the difference is recorded either way, so the paisa is never simply lost.
 * (Half-up: ₹100.50 -> ₹101, matching how a teller would do it by hand.)
 *
 * The difference is signed and always relative to the exact figure:
 *   difference > 0  the customer paid/kept more than the exact amount
 *   difference < 0  the customer paid/kept less
 * Only positive differences count as rounding revenue (see the
 * GREATEST(difference, 0) aggregate in AccountsService) — a negative one is a
 * rounding cost the bank absorbed, recorded but never counted as income.
 */
export interface RoundedAmount {
  /** The exact, unrounded figure the engine computed. */
  exact: number;
  /** Whole rupees — what is shown and what is transacted. */
  rounded: number;
  /** rounded - exact, to the paisa. Zero when the figure was already whole. */
  difference: number;
}

export function roundToRupee(amount: number): RoundedAmount {
  const exact = Number(Number(amount || 0).toFixed(2));
  const rounded = Math.round(exact);
  return {
    exact,
    rounded,
    difference: Number((rounded - exact).toFixed(2)),
  };
}

/** True when rounding actually moved the figure (guards against writing a
 *  zero-difference audit row for an amount that was already whole rupees). */
export function hasRoundingDifference(r: RoundedAmount): boolean {
  return Math.abs(r.difference) >= 0.005;
}

/**
 * The audit reason written for a difference the SYSTEM created by rounding, as
 * opposed to one an operator chose. Kept distinct so settlement history can
 * tell "we rounded to the rupee" apart from "the teller collected extra and
 * explained why".
 */
export function systemRoundingReason(r: RoundedAmount): string {
  const direction = r.difference > 0 ? 'up' : 'down';
  return `Rounded ${direction} to the nearest rupee (exact ₹${r.exact.toFixed(2)} → ₹${r.rounded}).`;
}
