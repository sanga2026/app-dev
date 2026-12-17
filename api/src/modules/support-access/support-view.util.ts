import { PLATFORM_RESTRICTED_RESOURCES } from '../../common/constants/platform-restricted-resources.const';

/** Windows the platform may ask for (minutes); the bank sees the length
 * before it approves, and can end the access at any time. */
export const SUPPORT_ACCESS_DURATIONS = [30, 60, 120, 240, 480];

/** Header the portal sends while a platform user is in support view. */
export const SUPPORT_VIEW_HEADER = 'x-support-grant';

export interface SupportViewContext {
  grantId: string;
  bankId: string;
  branchId: string | null;
  scope: 'READ_ONLY' | 'READ_WRITE';
  resources: string[];
  expiresAt: string;
  ticketReference: string | null;
  platformUserId: string;
}

const NON_RESOURCE_KEYS = new Set(['navigation', 'hierarchy']);

/** Resources a support viewer never gets, whatever the request says: they
 * would let the platform user decide its own request, manage the bank's
 * staff sign-ins, or run platform-only tools from inside the bank. */
const NEVER_IN_SUPPORT_VIEW = new Set([
  'support-access',
  'sessions',
  'global-settings',
  'subscription-plans',
  'platform-customers',
  'system-maintenance',
  'feature-access',
]);

function readOnly(perms: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = { create: false, update: false, delete: false };
  for (const [action, value] of Object.entries(perms ?? {})) {
    if (typeof value !== 'boolean') continue;
    out[action] = action === 'read' || action === 'export' ? value : false;
  }
  return out;
}

function none(perms: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = { create: false, update: false, delete: false };
  for (const [action, value] of Object.entries(perms ?? {})) {
    if (typeof value === 'boolean') out[action] = false;
  }
  out.read = false;
  return out;
}

/**
 * The permissions a platform user works with inside a bank in support view.
 *
 * Starts from the platform's own Auditor template (it can look at the whole
 * bank and change nothing), then:
 *  - a protected bank area (customers, accounts, loans, books, reports…) is
 *    open only if the bank approved it on this request;
 *  - everything stays read-only, except the approved areas of a request the
 *    bank approved as "view and change", which get the Bank Admin's actions
 *    (never delete);
 *  - no manager powers, no platform powers, and never the support-access
 *    screens themselves (so the viewer can't decide a request).
 */
export function supportViewPermissions(
  auditorPermissions: Record<string, any>,
  bankAdminPermissions: Record<string, any>,
  grant: { resources: string[]; scope: string },
): Record<string, any> {
  const granted = new Set(grant.resources ?? []);
  const keys = new Set([...Object.keys(auditorPermissions ?? {}), ...granted, ...NEVER_IN_SUPPORT_VIEW]);
  const out: Record<string, any> = {};
  for (const key of keys) {
    if (NON_RESOURCE_KEYS.has(key)) continue;
    const base = auditorPermissions?.[key] ?? bankAdminPermissions?.[key] ?? { read: true };
    if (NEVER_IN_SUPPORT_VIEW.has(key)) {
      out[key] = none(base);
      continue;
    }
    if (PLATFORM_RESTRICTED_RESOURCES.has(key) && !granted.has(key)) {
      out[key] = none(base);
      continue;
    }
    if (grant.scope === 'READ_WRITE' && granted.has(key)) {
      const admin = { ...(bankAdminPermissions?.[key] ?? base) };
      for (const [action, value] of Object.entries(admin)) {
        if (typeof value !== 'boolean') delete admin[action];
      }
      admin.read = true;
      admin.delete = false;
      out[key] = admin;
      continue;
    }
    out[key] = { ...readOnly(base), read: true };
  }
  out.navigation = { ...(auditorPermissions?.navigation ?? {}) };
  out.hierarchy = {};
  return out;
}

/** Requests a support viewer may send that change nothing in the bank. */
export const SUPPORT_VIEW_ALLOWED_WRITES = [
  /^\/api\/v1\/auth\/logout$/,
  /^\/api\/v1\/auth\/refresh$/,
  /^\/api\/v1\/support-access\/[0-9a-f-]+\/exit$/,
];
