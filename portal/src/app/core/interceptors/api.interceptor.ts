import { HttpInterceptorFn, HttpErrorResponse, HttpRequest, HttpHandlerFn, HttpResponse } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, from, switchMap, tap, throwError } from 'rxjs';
import { Router } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { environment } from '../../../environments/environment';
import { AuthService } from '../../features/auth/auth.service';
import { NetworkService } from '../services/network.service';
import { OfflineService } from '../offline/offline.service';
import { Injector } from '@angular/core';
import { SupportViewService, SUPPORT_VIEW_HEADER, supportViewGrantFor } from '../support-view/support-view.service';

export const apiInterceptor: HttpInterceptorFn = (req, next) => {
  // Allow local assets through untouched — checked BEFORE any inject() call
  // below, deliberately. The very first HTTP request the app ever makes is
  // ngx-translate's own fetch of assets/i18n/en.json, fired from inside an
  // APP_INITIALIZER; if this branch injected AuthService/Router/
  // NetworkService/TranslateService first (none of which an asset request
  // needs), that first-ever resolution of those services could still be
  // in flight from another concurrent initializer, and Angular's injector
  // throws NG0200 "Circular dependency detected" — not a real graph cycle,
  // just two consumers racing to construct the same singleton for the
  // first time. Bypassing before touching DI at all removes the race for
  // this path entirely, and it's the one path where none of those
  // services were ever needed anyway.
  // The /health probe itself (NetworkService) must never be blocked by the
  // "Block outgoing calls when offline" check below — that check reads the
  // very isOnline flag this probe exists to set, so routing it through that
  // gate would make the app unable to ever detect recovery.
  if (req.url.includes('/i18n/') || req.url.includes('/assets/') || req.url.endsWith('/health')) {
    return next(req);
  }

  const authService = inject(AuthService);
  const router = inject(Router);
  const networkService = inject(NetworkService);
  const translate = inject(TranslateService);
  const offline = inject(OfflineService);
  const injector = inject(Injector);

  // Prepend base API URL for relative paths
  let modifiedReq = req;
  // A URL some service already built from environment.apiUrl is left alone —
  // in production apiUrl is the same-site path "/api/v1" (no "http"), and
  // without this check those URLs would get it twice.
  if (!req.url.startsWith('http://') && !req.url.startsWith('https://') && !req.url.startsWith(environment.apiUrl)) {
    modifiedReq = req.clone({ url: `${environment.apiUrl}${req.url}` });
  }

  // Lets the API resolve validation/business error messages in the caller's
  // own language (see SystemMessageService.resolveRequestLanguage()) even
  // before login, when there's no JWT-carried user.preferences.language yet
  // (e.g. a login-page validation error) — an authenticated user's own saved
  // preference still takes priority server-side once one exists.
  modifiedReq = modifiedReq.clone({ setHeaders: { 'X-Language': translate.currentLang || translate.defaultLang || 'en' } });

  // Attach Bearer token
  const token = authService.getToken();
  if (token) {
    modifiedReq = modifiedReq.clone({ setHeaders: { Authorization: `Bearer ${token}` } });
  }

  // Support view: the platform user works inside one bank under a request
  // the bank approved — every call says which request (the API checks it
  // is still active and answers as that bank, read-only).
  const viewGrant = supportViewGrantFor(modifiedReq.url);
  if (viewGrant) {
    modifiedReq = modifiedReq.clone({ setHeaders: { [SUPPORT_VIEW_HEADER]: viewGrant } });
  }

  // No connection: offline mode answers instead of the server — saved pages
  // for reading; deposits, repayments, new customers and account openings
  // saved on this PC; a clear "needs internet" for everything else
  // (docs/offline-mode.md).
  if (!networkService.isOnline) {
    return from(offline.answer(modifiedReq));
  }

  const isGet = modifiedReq.method === 'GET' && (modifiedReq.responseType ?? 'json') === 'json';
  return next(modifiedReq).pipe(
    // Keep a copy of every page's data for offline use (only for people who
    // may work offline — see OfflineService.saveResponse).
    tap((event) => {
      if (isGet && event instanceof HttpResponse && event.status === 200) {
        void offline.saveResponse(modifiedReq.urlWithParams, event.body);
      }
    }),
    catchError((error: HttpErrorResponse) => {
      // The line dropped before the connection check noticed: a page read
      // can still come from the saved copy.
      if (error.status === 0 && isGet) {
        return from(offline.answer(modifiedReq)).pipe(catchError(() => throwError(() => error)));
      }
      if (error.status === 401) {
        const isAuthEndpoint = req.url.includes('/auth/login')
          || req.url.includes('/auth/refresh');

        if (!isAuthEndpoint) {
          // Attempt silent token refresh
          const refreshToken = authService.getRefreshToken();
          if (refreshToken && !authService.isRefreshing()) {
            return authService.refreshToken().pipe(
              switchMap(() => {
                // Retry original request with new token
                const newToken = authService.getToken();
                const retried = modifiedReq.clone({
                  setHeaders: { Authorization: `Bearer ${newToken}` },
                });
                return next(retried);
              }),
              catchError(() => {
                // Refresh failed — session is truly expired
                authService.logout();
                return throwError(() => error);
              }),
            );
          } else {
            authService.logout();
          }
        }
      } else if (error.status === 403) {
        // In support view a refusal may mean the bank ended the access or it
        // ran out — check, and go back to the platform if so.
        if (viewGrant) void injector.get(SupportViewService).verify();
        // Defense in depth: PermissionsGuard blocks every route server-side
        // once mustChangePassword is true (see its doc comment), independent
        // of forcePasswordChangeGuard's own client-side redirect. Catches the
        // case where the cached profile is stale (e.g. an admin reset this
        // user's password in a different tab) and the guard let a
        // now-stale-but-not-yet-refreshed navigation through.
        if (error.error?.code === 'PASSWORD_CHANGE_REQUIRED' && !router.url.startsWith('/change-password')) {
          const profile = authService.getUserProfile();
          if (profile) authService.setSession(authService.getToken() || '', { ...profile, mustChangePassword: true }, authService.getRefreshToken() || undefined);
          router.navigate(['/change-password']);
        } else {
          console.warn('403 Forbidden: insufficient permissions.');
        }
      } else if (error.status === 429) {
        console.warn('429 Too Many Requests: rate limit hit.');
      }

      return throwError(() => error);
    }),
  );
};