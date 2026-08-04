import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from '../../features/auth/auth.service';

/**
 * Blocks branch-scoped users (their own profile carries a branchId) from
 * bank-or-platform-tier management pages — Bank Details, the admin Branch
 * Detail view, Loan/Account Product management, Roles, etc. Those users
 * operate within their own branch only; permissionGuard alone isn't enough
 * here because a resource permission like 'banks:read' can legitimately be
 * granted to a branch role just so it can display "my own bank" info elsewhere
 * — it doesn't mean they should be able to browse the platform's bank/branch
 * management screens. Mirrors the same branchId-based tier check the sidebar
 * nav already uses (noBranch/branchOnly flags in layout.component.ts).
 */
export const notBranchScopedGuard: CanActivateFn = () => {
  const authService = inject(AuthService);
  const router = inject(Router);

  const isBranchScoped = !!authService.getUserProfile()?.branchId;
  if (!isBranchScoped) return true;

  return router.createUrlTree(['/unauthorized'], {
    queryParams: { resource: 'bank-management', action: 'read' },
  });
};
