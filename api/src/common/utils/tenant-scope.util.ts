import { CodedForbiddenException } from './coded-exception.util';
import { UserEntity } from '../../modules/users/entities/user.entity';
import { UserRole } from '../../modules/access-control/enums/user-role.enum';

/**
 * Three-tier scope a requester can operate at:
 *  - PLATFORM: Platform Owner — bankId and branchId both null. Sees everything.
 *  - BANK:     bankId set, branchId null. Scoped to their own bank, any branch within it.
 *  - BRANCH:   bankId and branchId both set. Scoped to their own bank AND their own branch only.
 */
export enum ScopeLevel {
  PLATFORM = 'PLATFORM',
  BANK = 'BANK',
  BRANCH = 'BRANCH',
}

/**
 * Central helper for the bankId/branchId tenant-isolation checks that used to be
 * duplicated ad hoc across every service/controller. Keeping this logic in one
 * place means the platform/bank/branch tiers stay consistent as new modules are added.
 */
export class TenantScope {
  /** Role-slug check used ONLY where no bankId/branchId is available at all —
   * e.g. RealtimeGateway, which authenticates off a bare JWT payload {role}
   * rather than a loaded UserEntity. Everywhere a full user IS available,
   * isPlatformUser() below (ID-presence based) is the real check — this is
   * a narrower fallback, not the source of truth, and deliberately only
   * recognizes Platform Owner (Support's JWT payload carries no bankId either,
   * but a socket-only context has no way to distinguish "no tenant" from
   * "Support" by role slug alone without risking a wider bypass here). */
  static isPlatformRole(role: string | null | undefined): boolean {
    return role === UserRole.PLATFORM_OWNER;
  }

  /**
   * Platform scope = no bankId AND no branchId, full stop — same rule
   * getScopeLevel() below already used. This is what makes Support (which
   * also has bankId=null, branchId=null) correctly agree with everywhere
   * else in the app that treats "platform" as an ID-presence question
   * (e.g. DashboardService's hierarchyLevel-based scoping) instead of the
   * old role-slug-only check that silently excluded it. Being platform-
   * SCOPED does not by itself grant Support any extra authority — the
   * permission matrix (NO_ACCESS on banks/customers/loans/accounting for
   * Support) still governs what it can actually do.
   */
  static isPlatformUser(user: UserEntity): boolean {
    return this.getScopeLevel(user) === ScopeLevel.PLATFORM;
  }

  /**
   * Ticket-agent matrix flag (`role.permissions.tickets.agent`) — kept separate
   * from isPlatformUser on purpose: a ticket agent must NOT inherit the loan/
   * KYC bank-wide approval authority or general bank/user-management scope that
   * isPlatformUser grants everywhere else it's used. Only ever OR'd into checks
   * for the one thing agents actually do — tickets (see canManageTickets below).
   * Any role (including a bank-custom one) can opt in via this flag; previously
   * hardcoded to `role === 'SUPPORT'`.
   */
  static isSupportStaff(user: UserEntity): boolean {
    return user.role?.permissions?.tickets?.agent === true;
  }

  /** Platform-wide ticket authority: Platform Owner (general platform oversight)
   * OR Support (their actual job). Deliberately narrower than isPlatformUser —
   * use this instead of isPlatformUser anywhere that's specifically about
   * ticket visibility/assignment, never for loans/KYC/bank/user management. */
  static canManageTickets(user: UserEntity): boolean {
    return this.isPlatformUser(user) || this.isSupportStaff(user);
  }

  static getScopeLevel(user: UserEntity): ScopeLevel {
    if (!user.bankId && !user.branchId) return ScopeLevel.PLATFORM;
    return user.branchId ? ScopeLevel.BRANCH : ScopeLevel.BANK;
  }

  /**
   * Throws unless the requester is platform-level or belongs to targetBankId.
   * A null targetBankId (a global/platform-owned resource) is never restricted.
   *
   * Platform-scoped callers pass through here unconditionally — this helper
   * is NOT what decides whether a platform caller may reach tenant data at
   * all. `PermissionsGuard` (the seed matrix + PLATFORM_RESTRICTED_RESOURCES
   * deny list + active SupportAccessGrant check) is that gate, and it runs
   * before any service method reaches this call. Treat a platform bypass
   * here as "which bank" scoping, never as "is this allowed."
   */
  static assertBankAccess(
    user: UserEntity,
    targetBankId: string | null | undefined,
    context = 'this institution',
  ): void {
    if (this.isPlatformUser(user)) return;
    if (!targetBankId) return;
    if (user.bankId !== targetBankId) {
      throw new CodedForbiddenException(
        'PERMISSIONS.CROSS_TENANT_ACCESS_DENIED',
        `Access Denied: You do not have permission to access ${context}.`,
        { context },
      );
    }
  }

  /**
   * Throws unless the requester can reach targetBranchId:
   *  - Platform users: always allowed.
   *  - Bank-level users (no branchId): allowed for any branch within their own bank.
   *  - Branch-level users: only their own branch.
   */
  static assertBranchAccess(
    user: UserEntity,
    targetBankId: string | null | undefined,
    targetBranchId: string | null | undefined,
    context = 'this branch',
  ): void {
    this.assertBankAccess(user, targetBankId, context);
    if (this.isPlatformUser(user)) return;
    if (user.branchId && targetBranchId && user.branchId !== targetBranchId) {
      throw new CodedForbiddenException(
        'PERMISSIONS.CROSS_TENANT_ACCESS_DENIED',
        `Access Denied: You do not have permission to access ${context}.`,
        { context },
      );
    }
  }

  /**
   * Resolves the bankId a query/mutation should actually be scoped to:
   * platform users may target any bank they specify; everyone else is forced
   * onto their own bankId regardless of what was requested.
   */
  static resolveBankScope(
    user: UserEntity,
    requestedBankId?: string | null,
  ): string | null {
    return this.isPlatformUser(user) ? (requestedBankId ?? null) : user.bankId;
  }

  /**
   * Like resolveBankScope, but one tier down: a genuinely branch-scoped
   * caller (bankId AND branchId both set — ScopeLevel.BRANCH) is always
   * forced onto their own branchId, never whatever a client-supplied query
   * param says — a missing/absent branchId must never silently widen a
   * Branch Manager/Staff member's view to their whole bank. Platform and
   * bank-level (L2) callers may request any branch, or none for a bank-wide
   * view, unchanged. DashboardService/ReportsService already hand-roll this
   * exact rule per call site (see resolveViewScope()); this centralizes it
   * for every other list/search endpoint that needs the same guarantee —
   * see the 2026-08 branch-data-leak audit that added this.
   */
  static resolveBranchScope(
    user: UserEntity,
    requestedBranchId?: string | null,
  ): string | null {
    return this.getScopeLevel(user) === ScopeLevel.BRANCH
      ? (user.branchId as string)
      : (requestedBranchId ?? null);
  }

  /**
   * Throws unless the requester is genuinely staff operating at bank-or-
   * platform level (Platform Owner, Bank Admin, or any bank-custom staff role
   * with no branchId) — for the cross-bank "oversight" list endpoints
   * (global customers/accounts/transactions/loans) that intentionally scope
   * down to a WHOLE bank's data, not one branch or one person's own record.
   *
   * A bare `!user.branchId` check isn't quite enough on its own: nothing in
   * the codebase currently creates an authenticated CUSTOMER-role user, but
   * the CUSTOMER system role template IS already defined with `read: true`
   * on customers/accounting/loans (for viewing their OWN data) and has no
   * branchId concept at all — if a customer self-service login is ever
   * added, it would otherwise inherit bank-wide visibility here by
   * accident. Explicitly excluding the CUSTOMER role closes that ahead of
   * time rather than relying on it never existing.
   */
  static assertBankOrPlatformStaff(
    user: UserEntity,
    context = 'this cross-branch view',
  ): void {
    const isCustomer =
      user.roleType === UserRole.CUSTOMER ||
      user.role?.role === UserRole.CUSTOMER;
    if (isCustomer || user.branchId) {
      throw new CodedForbiddenException(
        'PERMISSIONS.BANK_OR_PLATFORM_STAFF_ONLY',
        `Access Denied: ${context} is only available to bank-wide and platform-level staff.`,
        { context },
      );
    }
  }

  /**
   * True for whoever has blanket loan-approval authority across their whole
   * bank regardless of branch-level LoanApprovalLimitEntity configuration:
   * Platform Owner, or any role carrying the `loans.bankWideApprover` matrix flag
   * (Bank Admin's seeded default; any bank-custom role can opt in). Single
   * source of truth shared by both MakerCheckerService.assertCanActOnLoan()
   * (the mutation guard — gates approve/reject/disburse) and getMyTasks() (the
   * queue-visibility filter) so the two can never drift apart into disagreeing
   * about who this is.
   *
   * No longer includes Platform Owner/platform: loan-approval authority is a
   * tenant segregation-of-duties concern, and the platform tier has no
   * standing access to loans at all now (NO_ACCESS in the seed matrix) — a
   * platform account approving a loan would bypass that restriction via this
   * helper alone if it were still included. `BANK_ADMIN` already carries the
   * `bankWideApprover` flag directly in the seed, so tenant-side behavior is
   * unchanged by this narrowing.
   */
  static isBankWideLoanApprover(user: UserEntity): boolean {
    return user.role?.permissions?.loans?.bankWideApprover === true;
  }

  /**
   * True for whoever has blanket KYC-approval authority across their whole
   * bank regardless of the isKycApprover flag: any bank-level user (has a
   * bankId, no branchId — not limited to specifically BANK_ADMIN, since a
   * bank-scoped custom role should carry the same authority). Single source
   * of truth shared by CustomersService.assertCanActOnKyc() (the mutation
   * guard) and getMyKycTasks() (the queue-visibility filter).
   *
   * No longer includes the platform tier: KYC approval is now fully
   * delegated to the bank/branch tiers that actually operate the tenant
   * (every active bank is guaranteed to have at least one bank-level staff
   * user — verified separately). A user with no bankId is not a "bank-wide"
   * anything.
   */
  static isBankWideKycApprover(user: UserEntity): boolean {
    return !!user.bankId && !user.branchId;
  }

  /**
   * Like resolveBankScope, but for the cross-bank list endpoints on
   * PLATFORM_RESTRICTED_RESOURCES (customers/accounting/loans/reports) that
   * a platform caller can only reach at all under an active
   * SupportAccessGrant (PermissionsGuard enforces that upstream — reaching
   * this call already means a covering grant exists). Omitting bankId must
   * NEVER mean "every bank" here — that would silently re-open the exact
   * unfiltered cross-tenant list the grant was supposed to scope down, via
   * the same "else if (filters.bankId)" pattern that used to leave these
   * endpoints unscoped for a platform caller with no query param. Also
   * cross-checks the requested bank against the caller's own active grants
   * (attached by JwtStrategy as `activeSupportGrants`) so a grant for bank A
   * can't be stretched to read bank B just by changing a query param.
   * Non-platform callers behave exactly like resolveBankScope.
   */
  static resolveGrantedBankScope(
    user: UserEntity,
    requestedBankId?: string | null,
  ): string {
    if (!this.isPlatformUser(user)) {
      return user.bankId as string;
    }
    if (!requestedBankId) {
      throw new CodedForbiddenException(
        'PERMISSIONS.BANK_SELECTION_REQUIRED_UNDER_GRANT',
        'Access Denied: A specific bank must be selected when operating under a support-access grant.',
      );
    }
    const grants = (user as any).activeSupportGrants as
      | { bankId: string }[]
      | undefined;
    if (grants && grants.length > 0 && !grants.some((g) => g.bankId === requestedBankId)) {
      throw new CodedForbiddenException(
        'PERMISSIONS.GRANT_DOES_NOT_COVER_BANK',
        'Access Denied: No active support-access grant covers this bank.',
      );
    }
    return requestedBankId;
  }

  /**
   * For `users`/`roles` specifically — dual-use resources PermissionsGuard's
   * own PLATFORM_RESTRICTED_RESOURCES check deliberately does NOT blanket-
   * block (see GUARD_BLOCKED_RESOURCES in platform-restricted-resources
   * .const.ts), because both cover a genuinely platform-native case
   * (Support staff accounts, system role templates — bankId null) as well
   * as a tenant-scoped one (a specific bank's own staff/roles). The coarse
   * matrix stays FULL_ACCESS for Platform Owner so the platform-native case
   * keeps working; this finer, call-site check is what actually walls off
   * the tenant-scoped case, called wherever a service is about to
   * read/write a row whose bankId is now known. No-ops for a non-platform
   * caller and for a bankId-null target (platform-native — never
   * restricted). Mirrors resolveGrantedBankScope()'s same activeSupportGrants
   * cross-check, generalized to an explicit resource name since there's no
   * upstream guard check to rely on having already happened here.
   */
  static assertPlatformResourceGrant(
    user: UserEntity,
    targetBankId: string | null | undefined,
    resource: string,
  ): void {
    if (!this.isPlatformUser(user) || !targetBankId) return;
    const grants = (user as any).activeSupportGrants as
      | { bankId: string; resources: string[] }[]
      | undefined;
    const covers = (grants ?? []).some(
      (g) => g.bankId === targetBankId && g.resources?.includes(resource),
    );
    if (!covers) {
      throw new CodedForbiddenException(
        'PERMISSIONS.BANK_RESOURCE_REQUIRES_GRANT',
        `Access Denied: This bank's ${resource} data requires an approved support-access grant.`,
        { resource },
      );
    }
  }
}
