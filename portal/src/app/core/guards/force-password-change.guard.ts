import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from '../../features/auth/auth.service';

/**
 * Redirects into /change-password whenever the cached profile's
 * mustChangePassword is true — mirrors PermissionsGuard's own server-side
 * block (see its doc comment) so a user with an admin-issued/initial
 * password can't reach the rest of the app before setting their own. Not
 * itself the security boundary (the backend blocks every other API call
 * regardless), just avoids the user bouncing off 403s page by page.
 *
 * Only guards the main app shell (LayoutComponent's route tree) — never
 * applied to /change-password itself, which would otherwise redirect-loop.
 */
export const forcePasswordChangeGuard: CanActivateFn = () => {
  const authService = inject(AuthService);
  const router = inject(Router);

  if (authService.getUserProfile()?.mustChangePassword) {
    router.navigate(['/change-password']);
    return false;
  }

  return true;
};
