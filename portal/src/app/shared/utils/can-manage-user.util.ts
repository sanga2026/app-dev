/**
 * Whether the signed-in person may CHANGE another user (edit, switch on/off,
 * reset password, delete, custom values). Mirrors the API's UserReach rule;
 * the server is the real gate, this only hides buttons that would be refused.
 * Decided by permission, reach and level — never by role name, so a bank's
 * own custom roles work the same as the standard ones.
 *
 * - Needs the users "Edit" permission (changing yourself is always allowed).
 * - Reach: platform users change platform users only; head office changes
 *   its whole bank; branch users change users of their own branch only.
 * - Level: a more senior level may change a more junior one, never the other
 *   way round. At the same level the API also checks that your permissions
 *   cover the other person's.
 */
const RANK: Record<string, number> = { L1: 1, L2: 2, L3: 3, L4: 4 };

function levelOf(u: any): number {
  if (u?.hierarchyLevel && RANK[u.hierarchyLevel]) return RANK[u.hierarchyLevel];
  if (!u?.bankId) return 1;
  if (!u?.branchId) return 2;
  let p = u?.role?.permissions ?? u?.permissions;
  if (typeof p === 'string') { try { p = JSON.parse(p); } catch { p = {}; } }
  return p?.hierarchy?.managerTier === true ? 3 : 4;
}

export function canManageUser(
  me: { id?: string; bankId?: string | null; branchId?: string | null; hierarchyLevel?: string; permissions?: any; role?: any } | null,
  target: { id?: string; bankId?: string | null; branchId?: string | null } | null,
): boolean {
  if (!me || !target) return false;
  const t = target as any;
  const tgt = { ...t, id: t.id, bankId: t.bankId ?? t.bank?.id ?? null, branchId: t.branchId ?? t.branch?.id ?? null };
  if (me.id && me.id === tgt.id) return true;

  let perms = me.permissions ?? me.role?.permissions;
  if (typeof perms === 'string') { try { perms = JSON.parse(perms); } catch { perms = {}; } }
  if (perms?.users?.update !== true) return false;

  // Reach
  if (!me.bankId) return !tgt.bankId;
  if (tgt.bankId !== me.bankId) return false;
  if (me.branchId && tgt.branchId !== me.branchId) return false;

  // Level: never someone more senior than you.
  const myLevel = levelOf(me), theirLevel = levelOf(tgt);
  if (theirLevel < myLevel) return false;
  // A branch user changes only users whose role is within their own permissions.
  const theirPerms = (t.role?.permissions ?? t.permissions);
  if (myLevel >= 3 && perms?.roles?.grantAny !== true && theirPerms) {
    const have = new Set(grantedOf(perms));
    if (!grantedOf(theirPerms).every(k => have.has(k))) return false;
  }
  return true;
}

/** "resource.action" switches a role turns on (menu, order and level traits excluded). */
function grantedOf(perms: any): string[] {
  if (typeof perms === 'string') { try { perms = JSON.parse(perms); } catch { perms = {}; } }
  const out: string[] = [];
  for (const [res, acts] of Object.entries(perms ?? {})) {
    if (res === 'navigation' || res === 'navigationOrder' || res === 'hierarchy') continue;
    for (const [act, on] of Object.entries((acts as any) ?? {})) if (on === true) out.push(`${res}.${act}`);
  }
  return out;
}

/**
 * Whether the signed-in person may give this role to someone — mirrors the
 * API's UserReach.assertCanAssign. Platform roles only from the platform; a
 * branch user never gives a role that would make someone more senior than
 * themselves, and at their own level only a role their own permissions cover.
 * Head office decides per branch on the server (the branch is not known yet).
 */
export function canAssignRole(me: any, role: { permissions?: any } | null): boolean {
  if (!me || !role) return false;
  let mine = me.permissions ?? me.role?.permissions;
  if (typeof mine === 'string') { try { mine = JSON.parse(mine); } catch { mine = {}; } }
  if (mine?.roles?.grantAny === true) return true;
  let rp = role.permissions;
  if (typeof rp === 'string') { try { rp = JSON.parse(rp); } catch { rp = {}; } }
  if (rp?.hierarchy?.platformIdentity === true) return !me.bankId;
  if (!me.bankId || !me.branchId) return true;
  const myLevel = levelOf(me);
  const roleLevel = rp?.hierarchy?.managerTier === true ? 3 : 4;
  if (roleLevel < myLevel) return false;
  // Branch users give only roles within their own permissions, at any level.
  const have = new Set(grantedOf(mine));
  return grantedOf(rp).every(k => have.has(k));
}

/** Why a role can't be given here (shown on the locked role card). */
export type RoleBlock = 'PLATFORM_ONLY' | 'PLATFORM_ROLE' | 'NEEDS_BANK' | 'NEEDS_BRANCH' | 'ABOVE_YOU' | 'WIDER_THAN_YOURS';

/**
 * Can the signed-in person give this role to a user who sits at `target`
 * (bank / branch)? Same rules as the API's UserReach.assertCanAssign, plus
 * the role's own needs (a platform role has no bank, a branch-level role needs a branch).
 */
export function roleChoice(
  me: any,
  role: { permissions?: any } | null,
  target: { bankId?: string | null; branchId?: string | null },
): { ok: boolean; reason?: RoleBlock } {
  if (!me || !role) return { ok: false };
  let rp = role.permissions;
  if (typeof rp === 'string') { try { rp = JSON.parse(rp); } catch { rp = {}; } }
  const h = rp?.hierarchy ?? {};
  if (h.platformIdentity === true) {
    if (me.bankId) return { ok: false, reason: 'PLATFORM_ONLY' };
    if (target.bankId) return { ok: false, reason: 'PLATFORM_ROLE' };
    return { ok: true };
  }
  if (!target.bankId) return { ok: false, reason: 'NEEDS_BANK' };
  if (h.branchLevel === true && !target.branchId) return { ok: false, reason: 'NEEDS_BRANCH' };

  let mine = me.permissions ?? me.role?.permissions;
  if (typeof mine === 'string') { try { mine = JSON.parse(mine); } catch { mine = {}; } }
  if (mine?.roles?.grantAny === true) return { ok: true };
  if (!me.bankId || !me.branchId) return { ok: true };

  const myLevel = levelOf(me);
  const roleLevel = !target.branchId ? 2 : (h.managerTier === true ? 3 : 4);
  if (roleLevel < myLevel) return { ok: false, reason: 'ABOVE_YOU' };
  // Branch users give only roles within their own permissions, at any level.
  const have = new Set(grantedOf(mine));
  if (!grantedOf(rp).every(k => have.has(k))) return { ok: false, reason: 'WIDER_THAN_YOURS' };
  return { ok: true };
}

/** The level a user lands on with this role at `target`: L1 platform … L4 branch staff. */
export function levelForRole(role: { permissions?: any } | null, target: { bankId?: string | null; branchId?: string | null }): 'L1' | 'L2' | 'L3' | 'L4' | null {
  if (!role) return null;
  let rp = role.permissions;
  if (typeof rp === 'string') { try { rp = JSON.parse(rp); } catch { rp = {}; } }
  if (rp?.hierarchy?.platformIdentity === true || !target.bankId) return 'L1';
  if (!target.branchId) return 'L2';
  return rp?.hierarchy?.managerTier === true ? 'L3' : 'L4';
}
