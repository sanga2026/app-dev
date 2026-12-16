import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from '../../features/auth/auth.service';
import { NetworkService } from '../services/network.service';

export const authGuard: CanActivateFn = () => {
  const authService = inject(AuthService);
  const router = inject(Router);

  if (authService.getToken()) {
    return true; // ✅ Token exists, proceed to Dashboard
  }
  // Offline mode: no connection, the sign-in ran out during the outage, but
  // this person holds a valid offline pass — they keep working offline.
  if (!inject(NetworkService).isOnline && authService.getUserProfile() && authService.holdsOfflinePass()) {
    return true;
  }
  router.navigate(['/login']); // ❌ No token, go back to Login
  return false;
};
