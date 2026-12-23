/**
 * Whether the signed-in person may CHANGE another user (edit, switch on/off,
 * reset password, delete, custom values). Mirrors the API's
 * assertCanManageUser(): the server is the real gate, this only hides
 * buttons that would be refused.
 *
 * - Platform users manage platform users only (a bank's users are seen
 *   read-only through support access).
 * - Bank-level users manage their bank's users (head office and branches).
 * - Branch staff see the whole bank read-only; only the branch manager may
 *   change users, and only users of their own branch.
 */
export function canManageUser(
  me: { id?: string; bankId?: string | null; branchId?: string | null; roleType?: string } | null,
  target: { id?: string; bankId?: string | null; branchId?: string | null } | null,
): boolean {
  if (!me || !target) return false;
  const t = target as any;
  target = { id: t.id, bankId: t.bankId ?? t.bank?.id ?? null, branchId: t.branchId ?? t.branch?.id ?? null };
  if (me.id && me.id === target.id) return true;
  if (!me.bankId) return !target.bankId;
  if (target.bankId !== me.bankId) return false;
  if (!me.branchId) return true;
  return me.roleType === 'BRANCH_MANAGER' && !!target.branchId && target.branchId === me.branchId;
}
