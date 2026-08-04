/**
 * Fast, lock-free reference generator for high-volume records that only need
 * a human-readable, effectively-unique display id — not a gapless sequence.
 * Unlike NumberRangeService.getNextNumber() (a pessimistic-write row lock on
 * one shared counter row per bank+type), this never touches the database, so
 * it doesn't serialize concurrent callers on a hot row. Use this where the
 * number is just a lookup/display convenience (e.g. a transaction reference)
 * and NOT where the value itself must be gapless/auditable as a sequence
 * (e.g. CIF, loan number, account number — those stay on NumberRangeService).
 */
export function generateReference(prefix = ''): string {
  const timestampPart = Date.now().toString(36).toUpperCase();
  const randomPart = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `${prefix}${timestampPart}${randomPart}`;
}
