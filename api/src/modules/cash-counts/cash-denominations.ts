/**
 * Indian rupee notes and coins in circulation, largest first.
 * Key = what is stored in cash_counts.denominations; value = rupees per piece.
 * Shared with the portal's count sheet so both sides add up the same way.
 */
export const CASH_DENOMINATIONS: ReadonlyArray<{ key: string; value: number; kind: 'NOTE' | 'COIN' }> = [
  { key: 'N500', value: 500, kind: 'NOTE' },
  { key: 'N200', value: 200, kind: 'NOTE' },
  { key: 'N100', value: 100, kind: 'NOTE' },
  { key: 'N50', value: 50, kind: 'NOTE' },
  { key: 'N20', value: 20, kind: 'NOTE' },
  { key: 'N10', value: 10, kind: 'NOTE' },
  { key: 'C20', value: 20, kind: 'COIN' },
  { key: 'C10', value: 10, kind: 'COIN' },
  { key: 'C5', value: 5, kind: 'COIN' },
  { key: 'C2', value: 2, kind: 'COIN' },
  { key: 'C1', value: 1, kind: 'COIN' },
];

/** Most pieces of one denomination a single count accepts — a typo guard, not a business rule. */
export const MAX_PIECES = 1_000_000;
