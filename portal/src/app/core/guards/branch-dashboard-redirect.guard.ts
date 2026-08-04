import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from '../../features/auth/auth.service';

/**
 * The generic /dashboard page and /branch/dashboard ("Home") ended up
 * showing near-identical content for a branch-scoped user — same hero
 * banner, same period-filtered financial analytics — once both were given
 * the same visual treatment. Rather than maintain two pages that drift in
 * and out of sync, /branch/dashboard is the single canonical landing page
 * for anyone scoped to a branch (it's also the richer of the two: quick
 * actions, recent activity, KYC breakdown on top of the analytics). This
 * guard sends branch-scoped users there instead of rendering the now-removed
 * duplicate. Attribute-based (branchId presence), same as every other
 * branch/non-branch split in this app (isBranchUser, notBranchScopedGuard,
 * layout.component.ts's noBranch/branchOnly nav flags) — never a role-name
 * check, since a bank could name a custom branch-tier role anything.
 */
export const branchDashboardRedirectGuard: CanActivateFn = () => {
  const authService = inject(AuthService);
  const router = inject(Router);

  const isBranchScoped = !!authService.getUserProfile()?.branchId;
  if (!isBranchScoped) return true;

  return router.createUrlTree(['/branch/dashboard']);
};
