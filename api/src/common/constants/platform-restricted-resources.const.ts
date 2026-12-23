/**
 * Resources the platform tier (no bankId AND no branchId) can never reach via
 * a standing permission grant, regardless of what its role template says.
 * Enforced in code (PermissionsGuard), not data (the seed matrix) — a Super
 * Admin holding `roles: {..., grantAny: true, manageSystem: true}` could
 * otherwise simply edit its own PLATFORM_OWNER role template back to
 * `customers: FULL_ACCESS` through the Roles UI at runtime; the seed only
 * re-syncs system templates at deploy time (`npm run seed`), not
 * continuously. This deny list closes that path completely — no combination
 * of role-template edits can reopen it.
 *
 * The only way through is an active SupportAccessGrant explicitly covering
 * the resource for the target bank (see support-access module) — see
 * PermissionsGuard.canActivate()'s use of this set.
 */
export const PLATFORM_RESTRICTED_RESOURCES = new Set([
  'customers',
  'accounting',
  // A bank's own books. There is no platform-native general ledger the way
  // there are platform-native account-product templates, so this is not
  // dual-use — it is the single most sensitive tenant dataset in the schema
  // and the platform reaches it only under an explicit support grant.
  'general-ledger',
  'loans',
  'reports',
  'bank-products',
  'loan-approval-limits',
  'chat',
  // Every branch/number-range row belongs to exactly one bank — no
  // platform-wide "template" concept like account-products has — so
  // there's no legitimate platform-native use to preserve here. Onboarding
  // a bank atomically provisions its first admin (see
  // BanksService.onboardTenant()); everything else structural (first
  // branch, further staff, number ranges, the deploy checklist itself) is
  // that admin's own job from here on.
  'branches',
  'number-ranges',
  // users/roles/account-products are DUAL-USE — also cover genuinely
  // platform-native data (Support staff accounts, system role templates,
  // reusable account-product templates — all bankId-null) that the
  // platform tier still legitimately manages standing. A blanket block
  // here would break those, so they're deliberately NOT in
  // GUARD_BLOCKED_RESOURCES below — PermissionsGuard's coarse check skips
  // them entirely. The actual tenant-scoped restriction (a SPECIFIC bank's
  // own staff/roles/products) is enforced instead at each service call
  // site via TenantScope.assertPlatformResourceGrant(), once the target
  // bankId is known. Still listed here so a support-access grant can
  // validly name them as covered resources (create-support-access-grant
  // .dto.ts validates against this exact set).
  'users',
  'roles',
  'account-products',
]);

/**
 * The subset PermissionsGuard's own blanket "platform caller reaching a
 * restricted resource" check enforces — everything in
 * PLATFORM_RESTRICTED_RESOURCES except the dual-use trio (users/roles/
 * account-products), whose tenant-vs-platform-native distinction the guard
 * can't resolve from the resource name alone. See the comment on those
 * three above.
 */
// chat: platform support chats with bank staff in conversations they belong to;
// ChatService checks membership, so no support grant is needed.
const DUAL_USE_RESOURCES = new Set(['users', 'roles', 'account-products', 'chat']);
export const GUARD_BLOCKED_RESOURCES = new Set(
  [...PLATFORM_RESTRICTED_RESOURCES].filter((r) => !DUAL_USE_RESOURCES.has(r)),
);

/**
 * Same URL→resource derivation PermissionsGuard.extractResourceFromUrl()
 * uses for the permission-matrix lookup — pulled out standalone so
 * SystemLogExceptionFilter can reuse it without depending on the guard.
 * Takes a raw path (with or without a querystring); never throws.
 */
export function resolveResourceFromPath(path: string | undefined | null): string {
  const pathSegments = (path ?? '').split('?')[0].split('/').filter(Boolean);
  if (pathSegments[0] === 'api' && pathSegments[1] === 'v1') {
    return pathSegments[2] ?? '';
  } else if (pathSegments[0] === 'v1' || pathSegments[0] === 'api') {
    return pathSegments[1] ?? '';
  }
  return pathSegments[0] ?? '';
}
