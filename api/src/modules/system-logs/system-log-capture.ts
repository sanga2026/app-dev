import { createHash } from 'crypto';
import type { SystemLogCategory, SystemLogSeverity } from './entities/system-log.entity';

/**
 * What the platform records in System Logs (global setting SYSTEM_LOG_CAPTURE).
 * CRITICAL is always recorded — a server fault must never be silenced.
 * `refusals` are the routine "request refused" answers (4xx) the API gives;
 * each kind can be switched off when it is only noise.
 */
export interface SystemLogCapture {
  levels: { ERROR: boolean; WARNING: boolean; INFO: boolean };
  categories: Record<SystemLogCategory, boolean>;
  refusals: Record<'403' | '408' | '409' | '422' | '429', boolean>;
  /** Repeats of the same entry within this many days are counted on it. */
  groupDays: number;
}

export const SYSTEM_LOG_CAPTURE_KEY = 'SYSTEM_LOG_CAPTURE';

export const DEFAULT_SYSTEM_LOG_CAPTURE: SystemLogCapture = {
  levels: { ERROR: true, WARNING: true, INFO: true },
  categories: {
    API_ERROR: true,
    BUSINESS_LOGIC: true,
    DATABASE: true,
    EXTERNAL_SERVICE: true,
    SCHEDULED_JOB: true,
    STARTUP_SHUTDOWN: true,
    SYSTEM: true,
  },
  // 429 "too many requests" is the rate limiter doing its job — tens of
  // thousands of rows a week with nothing to fix — so it starts off.
  refusals: { '403': true, '408': true, '409': true, '422': true, '429': false },
  groupDays: 7,
};

/** Fill any missing part from the defaults, so an older saved value keeps working. */
export function normaliseCapture(raw: unknown): SystemLogCapture {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<SystemLogCapture>;
  const d = DEFAULT_SYSTEM_LOG_CAPTURE;
  const bool = (v: unknown, dv: boolean) => (typeof v === 'boolean' ? v : dv);
  const days = Number(r.groupDays);
  return {
    levels: {
      ERROR: bool(r.levels?.ERROR, d.levels.ERROR),
      WARNING: bool(r.levels?.WARNING, d.levels.WARNING),
      INFO: bool(r.levels?.INFO, d.levels.INFO),
    },
    categories: Object.fromEntries(
      Object.entries(d.categories).map(([k, v]) => [k, bool((r.categories as any)?.[k], v)]),
    ) as SystemLogCapture['categories'],
    refusals: Object.fromEntries(
      Object.entries(d.refusals).map(([k, v]) => [k, bool((r.refusals as any)?.[k], v)]),
    ) as SystemLogCapture['refusals'],
    groupDays: Number.isFinite(days) && days >= 0 && days <= 90 ? Math.floor(days) : d.groupDays,
  };
}

/** Whether an entry with these traits is recorded under the given rules. */
export function shouldCapture(
  rules: SystemLogCapture,
  e: { severity: SystemLogSeverity; category: SystemLogCategory; statusCode?: number | null },
): boolean {
  if (e.severity === 'CRITICAL') return true;
  if (rules.levels[e.severity] === false) return false;
  if (rules.categories[e.category] === false) return false;
  const code = e.statusCode != null ? String(e.statusCode) : null;
  if (code && code in rules.refusals && (rules.refusals as any)[code] === false) return false;
  return true;
}

/**
 * Same problem in the same place → same fingerprint. Numbers, ids and quoted
 * values are blanked so "PAN 'ABCDE1234F' …" and "PAN 'XYZAB9876K' …" group,
 * but a different bank or branch never shares an entry with another.
 */
export function fingerprintOf(e: {
  severity: string; category: string; operation?: string | null; statusCode?: number | null;
  message: string; bankId?: string | null; branchId?: string | null;
}): string {
  const msg = e.message
    .toLowerCase()
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '<id>')
    .replace(/'[^']*'|"[^"]*"/g, '<v>')
    .replace(/\d+/g, '<n>')
    .replace(/\s+/g, ' ')
    .trim();
  return createHash('sha256')
    .update([e.severity, e.category, e.operation ?? '', e.statusCode ?? '', msg, e.bankId ?? '', e.branchId ?? ''].join('|'))
    .digest('hex');
}
