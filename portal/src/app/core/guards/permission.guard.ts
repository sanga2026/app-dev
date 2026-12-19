import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { map, catchError, of } from 'rxjs';
import { AuthService } from '../../features/auth/auth.service';
import { SupportGrantsService } from '../services/support-grants.service';

export const permissionGuard: CanActivateFn = (route) => {
  const authService = inject(AuthService);
  const grantsService = inject(SupportGrantsService);
  const router      = inject(Router);

  const resource = route.data['resource'] as string;
  const action   = (route.data['action'] || 'read') as string;

  // Platform-level per-bank exclusion (Platform Settings > Feature Access)
  // — checked ahead of the role permission below, same precedence
  // PermissionsGuard uses server-side: "does my institution have this
  // feature at all" is a stronger gate than "does my role grant it".
  if (resource && authService.isFeatureExcluded(resource)) {
    return router.createUrlTree(['/unauthorized'], { queryParams: { resource, action, reason: 'feature-excluded' } });
  }

  if (resource && authService.hasPermission(resource, action)) {
    return true; // ✅ Authorized
  }
  // A page that serves several areas (My Tasks: loans, KYC, vouchers) opens
  // for anyone who may read one of them; each list is scoped by the API.
  const anyOf = route.data['anyOf'] as string[] | undefined;
  if (anyOf?.some((r) => !authService.isFeatureExcluded(r) && authService.hasPermission(r, action))) {
    return true;
  }

  const deny = () => router.createUrlTree(['/unauthorized'], { queryParams: { resource, action } });

  // Fallback: an active support-access grant for the specific bank this
  // route is scoped to can also authorize a platform-tier viewer here —
  // mirrors PermissionsGuard's own GUARD_BLOCKED_RESOURCES bypass on the
  // backend (which would otherwise correctly allow the API call, only for
  // the frontend guard to have already turned the user away first). Only
  // ever relevant for a platform-scoped caller (no bankId/branchId of
  // their own) with a real :bankId (or :id, the Bank Detail route's own
  // param name) in the URL — anyone else's denial here is a genuine one,
  // so skip the extra network round-trip entirely for them.
  const bankId = route.paramMap.get('bankId') ?? route.paramMap.get('id');
  const profile = authService.getUserProfile();
  const isPlatformScoped = !!profile && !profile.bankId && !profile.branchId;
  if (resource && bankId && isPlatformScoped) {
    return grantsService.refresh().pipe(
      map(() => (grantsService.covers(bankId, resource) ? true : deny())),
      catchError(() => of(deny())),
    );
  }

  // ❌ Not authorized — navigate to the dedicated access-denied page
  // Pass resource + action as query params so the page can show a helpful message
  return deny();
};
