import { AsyncLocalStorage } from 'async_hooks';

/**
 * The date the books are being written for.
 *
 * Normally that is today. A branch user who forgot to close an account (or
 * post a repayment) before the year ended can switch their sign-in to an
 * earlier WORKING DATE — see WorkingDateService — and from then on, every
 * entry they make is dated that day: the transaction's value date, the
 * journal's entry date, the loan's interest cut-off, the account's closed
 * date. The real time it was keyed in is never lost: every row still carries
 * its own created_at, which is the audit trail.
 *
 * Held per request in AsyncLocalStorage (set by TenantTransactionInterceptor
 * from the signed-in session), so no service has to thread a date through
 * a dozen call sites — and anything outside a request (the scheduled
 * interest job, the heartbeat) always sees the real clock.
 *
 * RULE for callers: use BusinessClock.now() wherever a date says WHEN THE
 * BUSINESS EVENT HAPPENED (value dates, entry dates, accrual cut-offs,
 * opened/closed/disbursed dates). Keep `new Date()` for anything about the
 * system itself — session expiry, locks, notifications, logs, billing.
 */

interface ClockContext {
  /** 'YYYY-MM-DD' when working in the past, null for today. */
  workingDate: string | null;
}

const als = new AsyncLocalStorage<ClockContext>();

/** Local calendar date as 'YYYY-MM-DD' (never via toISOString — that is UTC). */
export function toDateOnly(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Parses a 'YYYY-MM-DD' as LOCAL midnight; null for anything malformed. */
export function parseDateOnly(s: string | null | undefined): Date | null {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
  return dt;
}

/** Start of the Indian financial year (1 April) that `d` falls in. */
export function financialYearStart(d: Date): Date {
  const y = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
  return new Date(y, 3, 1);
}

/** Every 31 March falling strictly after `from` and strictly before `to`. */
export function yearEndsBetween(from: Date, to: Date): Date[] {
  const out: Date[] = [];
  let y = from.getMonth() >= 3 ? from.getFullYear() + 1 : from.getFullYear();
  for (;;) {
    const end = new Date(y, 2, 31);
    if (toDateOnly(end) <= toDateOnly(from)) { y++; continue; }
    if (toDateOnly(end) >= toDateOnly(to)) break;
    out.push(end);
    y++;
  }
  return out;
}

export const BusinessClock = {
  /** Run `fn` with the given working date ('YYYY-MM-DD', or null for today). */
  run<T>(workingDate: string | null, fn: () => T): T {
    const wd = workingDate && workingDate < toDateOnly(new Date()) ? workingDate : null;
    return als.run({ workingDate: wd }, fn);
  },

  /** The working date in force, or null when the books are being written for today. */
  workingDate(): string | null {
    const wd = als.getStore()?.workingDate ?? null;
    // A session switched to "yesterday" that is still open after midnight is
    // still in the past; one switched to a date that has since become today
    // simply works for today.
    return wd && wd < toDateOnly(new Date()) ? wd : null;
  },

  isBackdated(): boolean {
    return BusinessClock.workingDate() !== null;
  },

  /**
   * The business moment: the working date at the current time of day, so
   * that two entries made a minute apart on a back-dated day still sort in
   * the order they were made. Today when not back-dated.
   */
  now(): Date {
    const wd = BusinessClock.workingDate();
    const real = new Date();
    if (!wd) return real;
    const d = parseDateOnly(wd)!;
    d.setHours(real.getHours(), real.getMinutes(), real.getSeconds(), real.getMilliseconds());
    return d;
  },

  /** The business date as 'YYYY-MM-DD'. */
  today(): string {
    return toDateOnly(BusinessClock.now());
  },

  /** The real wall clock, for the few business paths that need it explicitly. */
  realNow(): Date {
    return new Date();
  },

  realToday(): string {
    return toDateOnly(new Date());
  },
};
