import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from '../../features/auth/auth.service';
import { OfflineService } from '../offline/offline.service';

/**
 * The Offline counter opens for whoever holds a valid offline pass on this
 * PC (it must work with no connection and an expired sign-in), or for a
 * signed-in branch person allowed to take money in. Everyone else signs in.
 */
export const offlineCounterGuard: CanActivateFn = () => {
  const offline = inject(OfflineService);
  const auth = inject(AuthService);
  if (offline.passValid()) return true;
  if (auth.getToken() && offline.eligible()) return true;
  return inject(Router).createUrlTree(['/login']);
};
