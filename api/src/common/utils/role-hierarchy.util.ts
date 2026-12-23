import { CodedForbiddenException } from './coded-exception.util';
import { UserRole } from '../../modules/access-control/enums/user-role.enum';
import { HierarchyLevel } from '../../modules/users/enums/hierarchy-level.enum';

/**
 * Rank ordering for the built-in system roles — higher number = more authority.
 * Mirrors the documented onboarding chain: Platform Owner -> Bank Admin -> Branch
 * Manager -> Staff -> Customer. Unrecognized (bank-custom) role slugs default
 * to the lowest rank, which is the conservative choice: it never lets an
 * unknown role act on a known higher-ranked one, while still letting known
 * higher-ranked roles (Bank Admin, Platform Owner) manage them normally.
 */
const RANK: Partial<Record<UserRole, number>> = {
  [UserRole.PLATFORM_OWNER]: 4,
  [UserRole.BANK_ADMIN]: 3,
  [UserRole.BRANCH_MANAGER]: 2,
  // Specialist branch roles — peers of Staff for user-management purposes
  // (assertOutranks/assertCanCreate). The actual approval authority they
  // carry comes from their PermissionMatrix + the existing isLoanApprover/
  // isKycApprover flags and branch-level approval-limit config, not from
  // this rank.
  [UserRole.LOAN_OFFICER]: 1,
  [UserRole.KYC_OFFICER]: 1,
  [UserRole.AUDITOR]: 1,
  [UserRole.STAFF]: 1,
  // Deliberately NOT rank 4 alongside Platform Owner: Support has platform-wide
  // *territorial* reach (hierarchyLevel L1, bankId null) for ticket/global-data
  // purposes only, but must never outrank or be able to create/manage a Bank
  // Admin, Branch Manager, or any other org-chart role. Same tier as Staff.
  [UserRole.SUPPORT]: 1,
  // Billing staff: platform identity like Support, same low rank.
  [UserRole.PLATFORM_BILLING]: 1,
  [UserRole.CUSTOMER]: 0,
};

/**
 * Numeric seniority for each org-chart tier — lower number = more authority.
 * Unlike RANK (keyed by role slug, which a bank-custom role can dodge by
 * simply not matching any known slug and defaulting to the lowest rank),
 * hierarchyLevel is a mandatory, explicit field on every user — this is the
 * one gate a custom role's slug can never bypass.
 */
const HIERARCHY_RANK: Record<HierarchyLevel, number> = {
  [HierarchyLevel.L1_PLATFORM_OWNER]: 1,
  [HierarchyLevel.L2_BANK_OWNER]: 2,
  [HierarchyLevel.L3_BRANCH_OWNER]: 3,
  [HierarchyLevel.L4_BRANCH_STAFF]: 4,
};

/**
 * Every built-in platform role (no bank, no branch). Only a Platform Owner
 * may create, change, reset, suspend or delete an account holding one, and
 * no bank user can ever be given one.
 */
export const PLATFORM_ROLE_TYPES: readonly string[] = [
  UserRole.PLATFORM_OWNER,
  UserRole.PLATFORM_BILLING,
  UserRole.SUPPORT,
];

export function isPlatformRoleType(role: string | null | undefined): boolean {
  return !!role && PLATFORM_ROLE_TYPES.includes(String(role).toUpperCase());
}

export class RoleHierarchy {
  static rankOf(role: string | null | undefined): number {
    return RANK[role as UserRole] ?? 0;
  }

  /**
   * THE canonical level computation — hierarchyLevel is a derived FACT of
   * bankId/branchId presence, never an independent input. Every place that
   * used to accept/default a client-supplied level calls this instead:
   *   - bankId=null, branchId=null  -> L1 (platform: Platform Owner, Support)
   *   - bankId set,  branchId=null  -> L2 (bank: Bank Admin)
   *   - bankId set,  branchId set   -> branch scope. A role with the
   *     `hierarchy.managerTier` matrix flag gets L3 (manager tier); everyone
   *     else at branch scope (Staff, Loan/KYC Officer, Auditor, Customer)
   *     gets L4. Finer authority differences within L4 (e.g. a Loan Officer's
   *     approval rights vs plain Staff) come from the PERMISSION MATRIX, not
   *     a separate level — deliberately kept to 4 levels rather than growing
   *     a level per role.
   *
   * `isManagerTier` is a matrix flag (`role.permissions.hierarchy.managerTier`),
   * not a role-slug check — any bank-custom role can opt into manager tier by
   * setting this flag, same as any other permission-driven trait.
   */
  static computeLevel(
    bankId: string | null | undefined,
    branchId: string | null | undefined,
    isManagerTier: boolean | null | undefined,
  ): HierarchyLevel {
    if (!bankId && !branchId) return HierarchyLevel.L1_PLATFORM_OWNER;
    if (bankId && !branchId) return HierarchyLevel.L2_BANK_OWNER;
    return isManagerTier
      ? HierarchyLevel.L3_BRANCH_OWNER
      : HierarchyLevel.L4_BRANCH_STAFF;
  }

  /** Numeric seniority for a hierarchy level — lower = more senior. Null/undefined ranks as Infinity (least senior). */
  static rankOfLevel(level: HierarchyLevel | null | undefined): number {
    return level ? HIERARCHY_RANK[level] : Infinity;
  }

  /** The level immediately senior to `level` (e.g. L4 -> L3), or null for L1 (top of the chart, nobody to report to) or an unrecognized level. */
  static seniorLevelOf(
    level: HierarchyLevel | null | undefined,
  ): HierarchyLevel | null {
    const rank = this.rankOfLevel(level);
    const entry = Object.entries(HIERARCHY_RANK).find(
      ([, r]) => r === rank - 1,
    );
    return entry ? (entry[0] as HierarchyLevel) : null;
  }

  /**
   * Throws unless requesterRole strictly outranks targetRole. Used to stop a
   * user from creating, promoting to, or otherwise managing (password reset,
   * profile edit) a peer or higher-ranked role — e.g. a Branch Manager
   * assigning themselves the Bank Admin role, or resetting a Bank Admin's
   * password.
   */
  static assertOutranks(
    requesterRole: string | null | undefined,
    targetRole: string | null | undefined,
    action = 'perform this action',
  ): void {
    if (this.rankOf(requesterRole) <= this.rankOf(targetRole)) {
      throw new CodedForbiddenException(
        'ROLES.HIERARCHY_EQUAL_OR_OUTRANKS',
        `Access Denied: You do not have the authority to ${action} — their role is equal to or outranks yours.`,
        { action },
      );
    }
  }

  /**
   * Throws unless requesterRole is at least as senior as targetRole — used
   * specifically for onboarding new users, where (unlike assertOutranks) peer
   * creation IS allowed: an L2 Bank Admin may onboard another L2 Bank Admin,
   * an L3 Branch Manager may onboard another L3 Branch Manager, and so on.
   * Only a strictly-lower rank is rejected — e.g. a Branch Manager can never
   * onboard a Bank Admin. Since PLATFORM_OWNER sits at the top rank, this also
   * naturally enforces "only a Platform Owner can onboard another Platform Owner."
   */
  static assertCanCreate(
    requesterRole: string | null | undefined,
    targetRole: string | null | undefined,
    action = 'onboard this role',
  ): void {
    if (this.rankOf(requesterRole) < this.rankOf(targetRole)) {
      throw new CodedForbiddenException(
        'ROLES.HIERARCHY_OUTRANKS',
        `Access Denied: You do not have the authority to ${action} — it outranks yours.`,
        { action },
      );
    }
  }

  /**
   * Throws unless requesterLevel is at least as senior as targetLevel (L1 is
   * senior to L2, which is senior to L3, etc. — peer levels are allowed, same
   * as assertCanCreate). This is the primary authorization gate for onboarding
   * because it's keyed off hierarchyLevel — a mandatory field on every user —
   * rather than a role slug: a bank can name a custom role anything it likes,
   * but it still can't dress up an L1/L2-tier account as something a branch
   * user is allowed to provision. A missing requesterLevel (shouldn't happen
   * once the field is mandatory, but defensively) is treated as no authority.
   */
  static assertHierarchyLevelAllows(
    requesterLevel: HierarchyLevel | null | undefined,
    targetLevel: HierarchyLevel,
    action = 'assign this hierarchy level',
  ): void {
    const requesterRank = requesterLevel
      ? HIERARCHY_RANK[requesterLevel]
      : Infinity;
    const targetRank = HIERARCHY_RANK[targetLevel];
    if (requesterRank > targetRank) {
      throw new CodedForbiddenException(
        'ROLES.HIERARCHY_LEVEL_OUTRANKS',
        `Access Denied: You do not have the authority to ${action} — it outranks your own position in the hierarchy.`,
        { action },
      );
    }
  }
}
