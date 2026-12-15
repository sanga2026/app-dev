/** "HOME_LOAN" -> "Home Loan" — a readable fallback for enum-like codes when no human-authored name is available. */
export function formatEnumLabel(value: string | null | undefined): string {
  if (!value) return '';
  return value
    .toLowerCase()
    .split('_')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

/** Translated accrual/compounding-frequency name for a raw enum value
 * (DAILY/WEEKLY/MONTHLY/QUARTERLY/HALF_YEARLY/YEARLY/AT_MATURITY) via the
 * shared ACCOUNT_PRODUCT_FIELDS.FREQ_OPTIONS dictionary — falls back to
 * [[formatEnumLabel]] for anything outside that fixed set. Takes
 * `translate` as a parameter rather than injecting it itself, matching
 * this file's other consumers (e.g. getFieldErrorMessage). */
export function frequencyLabel(value: string | null | undefined, translate: { instant: (key: string) => string }): string {
  if (!value) return '';
  const known = ['DAILY', 'WEEKLY', 'MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'YEARLY', 'AT_MATURITY'];
  return known.includes(value) ? translate.instant('ACCOUNT_PRODUCT_FIELDS.FREQ_OPTIONS.' + value) : formatEnumLabel(value);
}

/** Translated nominee-relationship name for a raw enum value (SPOUSE/SON/
 * DAUGHTER/FATHER/MOTHER/SIBLING/OTHER) via the same ACCOUNTS.NOMINEE_*
 * dictionary the onboarding form's dropdown already uses — falls back to
 * [[formatEnumLabel]] for anything outside that fixed set (e.g. a legacy
 * free-text value entered before the dropdown existed). */
export function nomineeRelationshipLabel(value: string | null | undefined, translate: { instant: (key: string) => string }): string {
  if (!value) return '';
  const known = ['SPOUSE', 'SON', 'DAUGHTER', 'FATHER', 'MOTHER', 'SIBLING', 'OTHER'];
  return known.includes(value) ? translate.instant('ACCOUNTS.NOMINEE_' + value) : formatEnumLabel(value);
}

/** 9385 -> "₹9.4K", 1250000 -> "₹12.5L", 105000000 -> "₹10.5Cr" — compact
 * Indian lakh/crore notation. Deliberately NOT used for any figure a banking
 * user actually reads to make a decision (balances, deposits, withdrawals) —
 * this app shows [[formatCurrencyExact]] everywhere real money is displayed
 * instead, since a rounded "₹1.2L" is genuinely ambiguous in a banking
 * context (a lakh either way is a real, material difference). Kept around
 * for the rare spot that's deliberately a rough-scale indicator rather than
 * a figure someone reconciles against. */
export function formatCurrencyCompact(val: number | null | undefined): string {
  const v = val ?? 0;
  const sign = v < 0 ? '-' : '';
  const abs = Math.abs(v);
  if (abs >= 10_000_000) return sign + '₹' + (abs / 10_000_000).toFixed(1) + 'Cr';
  if (abs >= 100_000)    return sign + '₹' + (abs / 100_000).toFixed(1) + 'L';
  if (abs >= 1_000)      return sign + '₹' + (abs / 1_000).toFixed(1) + 'K';
  return sign + '₹' + abs.toFixed(0);
}

/** 9385 -> "₹9,385.00", 1250000.5 -> "₹12,50,000.50" — the full, exact amount
 * with proper Indian digit grouping (lakh/crore comma placement, not the
 * Western thousands-only grouping `toLocaleString('en-US')` would give).
 * This is the one balances/deposits/withdrawals/chart tooltips should use —
 * a banking user needs the real number, not a rounded-off approximation. */
export function formatCurrencyExact(val: number | null | undefined): string {
  const v = Number(val ?? 0);
  // To the paisa: in banking every paisa is reconciled, and a figure shown
  // rounded to the rupee cannot be matched against the ledger it came from.
  return (v < 0 ? '-₹' : '₹') + Math.abs(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** 5432.87 -> "₹5,433", 5000 -> "₹5,000" — for a FINAL money figure someone
 * will actually hand over or collect as physical cash (a loan payoff/EMI, a
 * disbursement's net amount, an FD/RD maturity payout, a simulator's projected
 * interest).
 *
 * This used to render "₹5,433 (₹5,432.87)", showing the rounded figure with
 * the exact one alongside. That made sense while the SERVER still transacted
 * the paisa-exact amount — the parenthetical was the real number. It no longer
 * is: settlement and closure now post the whole-rupee figure and record the
 * rounding difference as its own audit row (see amount-rounding.util.ts), so
 * the rounded amount IS the transacted amount and a second figure beside it
 * only invites the question of which one the customer actually pays.
 *
 * Deliberately NOT used for a live account balance/transaction amount
 * ([[formatCurrencyExact]] covers those, and a balance isn't "collected" as
 * one cash handover) — only for a computed final total. */
export function formatCurrencyRounded(val: number | null | undefined): string {
  const v = val ?? 0;
  const rounded = Math.round(v);
  const sign = v < 0 ? '-₹' : '₹';
  return sign + Math.abs(rounded).toLocaleString('en-IN');
}

/** "2026-07-25" -> "2026-07-26T00:00:00.000Z" — turns an inclusive end-date
 * (what a day-granularity date picker naturally means: "through the end of
 * this day") into the exclusive upper-bound ISO timestamp the transactions
 * endpoints' `dateTo` filter expects (`createdAt < dateTo`), so the whole
 * selected day's activity is actually included instead of being cut off at
 * that day's midnight. */
export function toExclusiveDateTo(dateStr: string): string {
  const d = new Date(dateStr + 'T00:00:00');
  d.setDate(d.getDate() + 1);
  return d.toISOString();
}

/** A DAILY or WEEKLY-accrual LOAN product is inherently a short-cycle/
 * frequent-collection facility (microfinance-style), so its tenure is
 * entered and stored in that SAME unit (days / weeks), not months — unlike
 * a DAILY/WEEKLY-COMPOUNDING deposit (a daily-compounding FD is still
 * normally a multi-month product, so deposit tenure always stays in months
 * regardless of compounding frequency). Only ever pass a LOAN-category
 * product's frequency field here (`compoundingFreq` on AccountProductEntity /
 * `interestAccrualFrequency` on the legacy BankProductEntity) — never a
 * deposit product's. Mirrors the API's getLoanTenureUnit() in
 * loan-interest.util.ts — keep both in sync. */
export type LoanTenureUnit = 'DAYS' | 'WEEKS' | 'MONTHS';

export function getLoanTenureUnit(accrualFrequency: string | null | undefined): LoanTenureUnit {
  if (accrualFrequency === 'DAILY') return 'DAYS';
  if (accrualFrequency === 'WEEKLY') return 'WEEKS';
  return 'MONTHS';
}

/** A DAILY-accrual LOAN product's tenure is entered in DAYS, not months —
 * see [[getLoanTenureUnit]]. Kept for callers that only ever cared about
 * the days-vs-not distinction. */
export function isDailyLoanFrequency(accrualFrequency: string | null | undefined): boolean {
  return accrualFrequency === 'DAILY';
}

/** "Term (Days)" / "Term (Weeks)" / "Term (Months)" — see [[getLoanTenureUnit]]. */
export function tenureUnitLabel(accrualFrequency: string | null | undefined): 'Days' | 'Weeks' | 'Months' {
  const unit = getLoanTenureUnit(accrualFrequency);
  return unit === 'DAYS' ? 'Days' : unit === 'WEEKS' ? 'Weeks' : 'Months';
}

/** Translation-key form of a relative-past timestamp — see [[TimeAgoPipe]],
 * the only intended consumer. A `literal` result (the over-a-week-old case)
 * is already a locale-formatted date, not English words, so it's returned
 * as-is rather than as a translation key. */
export interface RelativeTimeParts {
  key?: string;
  params?: Record<string, number>;
  literal?: string;
}

/** "2026-07-24T10:00:00Z" -> {key:'COMMON.TIME_AGO.MINUTES', params:{count:3}} etc. */
export function timeAgoParts(iso: string): RelativeTimeParts {
  const seconds = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (seconds < 60) return { key: 'COMMON.TIME_AGO.JUST_NOW' };
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return { key: 'COMMON.TIME_AGO.MINUTES', params: { count: minutes } };
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return { key: 'COMMON.TIME_AGO.HOURS', params: { count: hours } };
  const days = Math.floor(hours / 24);
  if (days < 7) return { key: 'COMMON.TIME_AGO.DAYS', params: { count: days } };
  return { literal: new Date(iso).toLocaleDateString([], { day: '2-digit', month: 'short', year: 'numeric' }) };
}

/** Mirror of [[timeAgo]] for a FUTURE timestamp — "in 45m" / "in 6h" / "in
 * 3d" / a plain date once it's over a week out. Backs the "next accrual in
 * X" line so a ₹0.00 interest preview reads as "not due yet" rather than
 * looking like a stuck calculation. Null input (nothing to forecast — zero
 * balance/rate) or an already-past timestamp (clock skew, or the preview
 * loaded a moment before the boundary passed) both return null so the
 * caller can hide the line entirely instead of showing something confusing. */
export function timeUntilParts(iso: string | Date | null | undefined): RelativeTimeParts | null {
  if (!iso) return null;
  const target = typeof iso === 'string' ? new Date(iso) : iso;
  const seconds = Math.floor((target.getTime() - Date.now()) / 1000);
  if (seconds <= 0) return null;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 1) return { key: 'COMMON.TIME_UNTIL.UNDER_MINUTE' };
  if (minutes < 60) return { key: 'COMMON.TIME_UNTIL.MINUTES', params: { count: minutes } };
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return { key: 'COMMON.TIME_UNTIL.HOURS', params: { hours, minutes: minutes % 60 } };
  const days = Math.floor(hours / 24);
  if (days < 7) return { key: 'COMMON.TIME_UNTIL.DAYS', params: { days, hours: hours % 24 } };
  return { literal: target.toLocaleDateString([], { day: '2-digit', month: 'short', year: 'numeric' }) };
}
