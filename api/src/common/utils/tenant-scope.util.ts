import { ForbiddenException } from '@nestjs/common';
import { UserEntity } from '../../modules/users/entities/user.entity';
import { UserRole } from '../../modules/access-control/enums/user-role.enum';

/**
 * Three-tier scope a requester can operate at:
 *  - PLATFORM: Super Admin — bankId and branchId both null. Sees everything.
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
   * recognizes Super Admin (Support's JWT payload carries no bankId either,
   * but a socket-only context has no way to distinguish "no tenant" from
   * "Support" by role slug alone without risking a wider bypass here). */
  static isPlatformRole(role: string | null | undefined): boolean {
    return role === UserRole.SUPER_ADMIN;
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

  /** Platform-wide ticket authority: Super Admin (general platform oversight)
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
   */
  static assertBankAccess(
    user: UserEntity,
    targetBankId: string | null | undefined,
    context = 'this institution',
  ): void {
    if (this.isPlatformUser(user)) return;
    if (!targetBankId) return;
    if (user.bankId !== targetBankId) {
      throw new ForbiddenException(
        `Access Denied: You do not have permission to access ${context}.`,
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
      throw new ForbiddenException(
        `Access Denied: You do not have permission to access ${context}.`,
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
   * Throws unless the requester is genuinely staff operating at bank-or-
   * platform level (Super Admin, Bank Admin, or any bank-custom staff role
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
      throw new ForbiddenException(
        `Access Denied: ${context} is only available to bank-wide and platform-level staff.`,
      );
    }
  }

  /**
   * True for whoever has blanket loan-approval authority across their whole
   * bank regardless of branch-level LoanApprovalLimitEntity configuration:
   * Super Admin, or any role carrying the `loans.bankWideApprover` matrix flag
   * (Bank Admin's seeded default; any bank-custom role can opt in). Single
   * source of truth shared by both MakerCheckerService.assertCanActOnLoan()
   * (the mutation guard — gates approve/reject/disburse) and getMyTasks() (the
   * queue-visibility filter) so the two can never drift apart into disagreeing
   * about who this is.
   *
   * Deliberately uses isPlatformRole (SUPER_ADMIN only), NOT isPlatformUser —
   * isPlatformUser is now ID-presence based and true for Support too (see its
   * own doc comment above), which must NOT inherit loan-approval authority.
   */
  static isBankWideLoanApprover(user: UserEntity): boolean {
    return (
      this.isPlatformRole(user.roleType) ||
      this.isPlatformRole(user.role?.role) ||
      user.role?.permissions?.loans?.bankWideApprover === true
    );
  }

  /**
   * True for whoever has blanket KYC-approval authority across their whole
   * bank regardless of the isKycApprover flag: Super Admin, or any bank-level
   * user (no branchId — not limited to specifically BANK_ADMIN, since a
   * bank-scoped custom role should carry the same authority). Single source
   * of truth shared by CustomersService.assertCanActOnKyc() (the mutation
   * guard) and getMyKycTasks() (the queue-visibility filter).
   */
  static isBankWideKycApprover(user: UserEntity): boolean {
    return this.isPlatformUser(user) || !user.branchId;
  }
}
