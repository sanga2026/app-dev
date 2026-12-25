import { CodedBadRequestException, CodedForbiddenException } from './coded-exception.util';
import { RoleHierarchy } from './role-hierarchy.util';
import type { RoleEntity, PermissionMatrix } from '../../modules/access-control/entities/role.entity';

/**
 * Who may change whom — decided by WHERE people sit and WHAT their roles
 * allow, never by a role's name. A bank can make any custom role (for
 * example "Head Office Admin") and it behaves exactly like the standard one
 * with the same permissions.
 *
 * Levels (from scope + the role's `hierarchy.managerTier` setting):
 *   1 platform · 2 head office · 3 branch manager level · 4 branch staff
 *
 * Rules for changing another user (edit, role, status, password, delete):
 *   1. Reach   — platform reaches everyone; head office reaches its own bank;
 *                a branch user reaches only their own branch.
 *   2. Level   — someone at a more senior level may manage you; someone at
 *                a more junior level never may.
 *   3. Peers   — at the SAME level, the requester's role must allow
 *                everything the other person's role allows (so a narrow
 *                role can't edit a wider one). A role with `roles.grantAny`
 *                (Platform Owner) skips this.
 * The route's own permission (users.update etc.) is checked by the guard.
 */

/** Keys of a permission matrix that are settings, not permissions. */
const NON_PERMISSION_KEYS = new Set(['navigation', 'navigationOrder', 'hierarchy']);

type Person = {
  id: string;
  bankId: string | null;
  branchId: string | null;
  role?: Pick<RoleEntity, 'permissions'> | null;
};

/**
 * A user's duty ticks (approver, collector) only mark who may be picked for
 * that work; the role must also allow it. Each tick and the permission it needs.
 */
export const USER_DUTIES: { flag: string; code: string; resource: string; action: string }[] = [
  { flag: 'isLoanApprover',       code: 'LOAN_APPROVER',       resource: 'loans',          action: 'approve' },
  { flag: 'isKycApprover',        code: 'KYC_APPROVER',        resource: 'customers',      action: 'approve' },
  { flag: 'isVoucherApprover',    code: 'VOUCHER_APPROVER',    resource: 'general-ledger', action: 'approveVoucher' },
  { flag: 'isAdjustmentApprover', code: 'ADJUSTMENT_APPROVER', resource: 'general-ledger', action: 'approveAdjustment' },
  { flag: 'isPigmyCollector',     code: 'PIGMY_COLLECTOR',     resource: 'accounting',     action: 'create' },
];

export class UserReach {
  /**
   * Refuse a duty tick the role cannot back. `check(flag)` says which ticks to
   * look at — on create every tick that is on; on edit only ticks being turned
   * on, or all ticks that stay on when the role changes (existing users keep working).
   */
  static assertDutiesFit(
    role: Pick<RoleEntity, 'name' | 'permissions'>,
    flags: Record<string, any>,
    check: (flag: string) => boolean = () => true,
  ): void {
    const perms: any = role?.permissions ?? {};
    for (const d of USER_DUTIES) {
      if (flags?.[d.flag] !== true || !check(d.flag)) continue;
      if (perms?.[d.resource]?.[d.action] === true) continue;
      throw new CodedBadRequestException(
        `USERS.DUTY_NEEDS.${d.code}`,
        `The role '${role?.name}' cannot do this work. Switch on ${d.resource} → ${d.action} in the role first, or untick it.`,
        { role: role?.name },
      );
    }
  }

  /** 1 platform, 2 head office, 3 branch manager level, 4 branch staff. */
  static level(bankId: string | null | undefined, branchId: string | null | undefined, perms?: PermissionMatrix | null): number {
    return RoleHierarchy.rankOfLevel(
      RoleHierarchy.computeLevel(bankId ?? null, branchId ?? null, perms?.hierarchy?.managerTier === true),
    );
  }

  static levelOf(p: Person): number {
    return this.level(p.bankId, p.branchId, p.role?.permissions);
  }

  static canGrantAny(p: Person): boolean {
    return (p.role?.permissions as any)?.roles?.grantAny === true;
  }

  /** A role meant only for platform staff (Platform Owner, Support, Billing…). */
  static isPlatformRole(role: Pick<RoleEntity, 'permissions'> | null | undefined): boolean {
    return role?.permissions?.hierarchy?.platformIdentity === true;
  }

  /** "resource.action" for every permission switched on. */
  static granted(perms: PermissionMatrix | null | undefined): string[] {
    const out: string[] = [];
    for (const [res, acts] of Object.entries(perms ?? {})) {
      if (NON_PERMISSION_KEYS.has(res) || !acts || typeof acts !== 'object') continue;
      for (const [act, on] of Object.entries(acts as Record<string, unknown>)) if (on === true) out.push(`${res}.${act}`);
    }
    return out;
  }

  /** Permissions `target` has that `holder` does not. */
  static notCovered(holder: PermissionMatrix | null | undefined, target: PermissionMatrix | null | undefined): string[] {
    const mine = new Set(this.granted(holder));
    return this.granted(target).filter((k) => !mine.has(k));
  }

  /** Throws unless `requester` may change `target` (see the class comment). */
  static assertCanManage(requester: Person, target: Person, targetName = 'this user'): void {
    if (!requester || !target || requester.id === target.id) return;
    const rLevel = this.levelOf(requester);
    const tLevel = this.levelOf(target);

    // 1. Reach
    if (rLevel === 2 && target.bankId !== requester.bankId) {
      throw new CodedForbiddenException('USERS.OUT_OF_REACH_BANK', 'You can change only users of your own bank.');
    }
    if (rLevel >= 3 && (!target.branchId || target.branchId !== requester.branchId)) {
      throw new CodedForbiddenException(
        'USERS.BRANCH_MANAGE_ONLY',
        "You can change only users of your own branch. Head office and other branches' users can only be viewed.",
      );
    }
    // 2. Level
    if (tLevel < rLevel) {
      throw new CodedForbiddenException(
        'USERS.SENIOR_LEVEL',
        `${targetName} is at a more senior level than you, so you cannot change this user.`,
        { name: targetName },
      );
    }
    // 3. Peers — and, for anyone at a branch, every user they change: a
    // branch user may never manage (e.g. reset the password of) someone whose
    // role is wider than their own, whatever that role's level.
    if (tLevel > rLevel && rLevel >= 3 && !this.canGrantAny(requester)) {
      const missing = this.notCovered(requester.role?.permissions, target.role?.permissions);
      if (missing.length) {
        throw new CodedForbiddenException(
          'USERS.TARGET_WIDER_THAN_YOURS',
          `${targetName}'s role allows things yours does not (${missing.slice(0, 3).join(', ')}${missing.length > 3 ? '…' : ''}). Ask head office.`,
          { name: targetName, list: missing.slice(0, 3).join(', '), count: missing.length },
        );
      }
    }
    if (tLevel === rLevel && !this.canGrantAny(requester)) {
      const missing = this.notCovered(requester.role?.permissions, target.role?.permissions);
      if (missing.length) {
        throw new CodedForbiddenException(
          'USERS.PEER_NOT_COVERED',
          `${targetName} is at your level and their role allows things yours does not (${missing.slice(0, 3).join(', ')}${missing.length > 3 ? '…' : ''}). Ask someone more senior.`,
          { name: targetName, list: missing.slice(0, 3).join(', '), count: missing.length },
        );
      }
    }
  }

  /**
   * Throws unless `requester` may give `role` to a user who sits at
   * (bankId, branchId). Same level rules as above, measured against the
   * level the user will have WITH that role.
   */
  static assertCanAssign(
    requester: Person,
    role: Pick<RoleEntity, 'permissions' | 'name'>,
    bankId: string | null | undefined,
    branchId: string | null | undefined,
  ): void {
    const rLevel = this.levelOf(requester);
    if (this.isPlatformRole(role) && rLevel !== 1) {
      throw new CodedForbiddenException(
        'USERS.CANNOT_ASSIGN_PLATFORM_ROLE',
        'Only the platform can give a platform role.',
      );
    }
    const tLevel = this.level(bankId, branchId, role.permissions);
    if (tLevel < rLevel) {
      throw new CodedForbiddenException(
        'USERS.ROLE_SENIOR_LEVEL',
        `The role '${role.name}' would put this user at a more senior level than you, so you cannot give it.`,
        { role: role.name },
      );
    }
    // A branch user gives only roles within their own permissions, at any
    // level — otherwise a wide role (e.g. Bank Admin, which has no manager
    // level) could be handed out at staff level.
    if (tLevel > rLevel && rLevel >= 3 && !this.canGrantAny(requester)) {
      const missing = this.notCovered(requester.role?.permissions, role.permissions);
      if (missing.length) {
        throw new CodedForbiddenException(
          'USERS.ROLE_WIDER_THAN_YOURS',
          `The role '${role.name}' allows things your role does not (${missing.slice(0, 3).join(', ')}${missing.length > 3 ? '…' : ''}). Ask head office to give it.`,
          { role: role.name, list: missing.slice(0, 3).join(', '), count: missing.length },
        );
      }
    }
    if (tLevel === rLevel && !this.canGrantAny(requester)) {
      const missing = this.notCovered(requester.role?.permissions, role.permissions);
      if (missing.length) {
        throw new CodedForbiddenException(
          'USERS.ROLE_NOT_COVERED',
          `The role '${role.name}' allows things your role does not (${missing.slice(0, 3).join(', ')}${missing.length > 3 ? '…' : ''}). At your own level you can give only roles within your permissions.`,
          { role: role.name, list: missing.slice(0, 3).join(', '), count: missing.length },
        );
      }
    }
  }
}
