import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from '../../features/auth/auth.service';

/**
 * Blocks any user with an "own bank" (Bank Admin, Branch Manager/Staff —
 * their profile carries a bankId) from platform-wide rollup pages, e.g. the
 * Billing Overview across every bank. permissionGuard alone isn't enough
 * here because the underlying resource ('banks:read') is legitimately held
 * by a Bank Admin too, just scoped to their own bank via the backend's
 * TenantScope.resolveBankScope() — it doesn't mean they should see every
 * OTHER bank's figures. Mirrors notBranchScopedGuard's bankId-based
 * counterpart and the same tier check layout.component.ts's nav filter
 * uses (`bankOnly`/`platformOnly` flags) to hide the link in the first
 * place — this is the route-level backstop for direct URL navigation.
 */
export const platformOnlyGuard: CanActivateFn = () => {
  const authService = inject(AuthService);
  const router = inject(Router);

  const hasOwnBank = !!authService.getUserProfile()?.bankId;
  if (!hasOwnBank) return true;

  return router.createUrlTree(['/unauthorized'], {
    queryParams: { resource: 'banks', action: 'read' },
  });
};
