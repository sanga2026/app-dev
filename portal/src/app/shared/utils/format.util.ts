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

/** 9385 -> "₹9,385", 1250000 -> "₹12,50,000" — the full, exact rupee amount
 * with proper Indian digit grouping (lakh/crore comma placement, not the
 * Western thousands-only grouping `toLocaleString('en-US')` would give).
 * This is the one balances/deposits/withdrawals/chart tooltips should use —
 * a banking user needs the real number, not a rounded-off approximation. */
export function formatCurrencyExact(val: number | null | undefined): string {
  const v = val ?? 0;
  return (v < 0 ? '-₹' : '₹') + Math.round(Math.abs(v)).toLocaleString('en-IN');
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

/** "2026-07-24T10:00:00Z" -> "3m ago" / "5h ago" / "2d ago" / a plain date once it's over a week old. */
export function timeAgo(iso: string): string {
  const seconds = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (seconds < 60) return 'Just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString([], { day: '2-digit', month: 'short', year: 'numeric' });
}

/** Mirror of [[timeAgo]] for a FUTURE timestamp — "in 45m" / "in 6h" / "in
 * 3d" / a plain date once it's over a week out. Backs the "next accrual in
 * X" line so a ₹0.00 interest preview reads as "not due yet" rather than
 * looking like a stuck calculation. Null input (nothing to forecast — zero
 * balance/rate) or an already-past timestamp (clock skew, or the preview
 * loaded a moment before the boundary passed) both return null so the
 * caller can hide the line entirely instead of showing something confusing. */
export function timeUntil(iso: string | Date | null | undefined): string | null {
  if (!iso) return null;
  const target = typeof iso === 'string' ? new Date(iso) : iso;
  const seconds = Math.floor((target.getTime() - Date.now()) / 1000);
  if (seconds <= 0) return null;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 1) return 'in under a minute';
  if (minutes < 60) return `in ${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `in ${hours}h ${minutes % 60}m`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `in ${days}d ${hours % 24}h`;
  return target.toLocaleDateString([], { day: '2-digit', month: 'short', year: 'numeric' });
}
