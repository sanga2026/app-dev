import { GlobalSettingsService } from '../../core/services/global-settings.service';
import { Injectable, Injector, inject } from '@angular/core';
import { Router } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { BehaviorSubject, Observable, catchError, map, of, tap } from 'rxjs';
import { environment } from '../../../environments/environment';
import { TranslateService } from '@ngx-translate/core';
import { RealtimeService } from '../../core/services/realtime.service';

export interface AccessLog {
  id: string;
  event: string;
  ipAddress: string;
  device: string;
  createdAt: string;
}

// Matches the {success, data, meta} shape used across the app's other
// paginated list endpoints (see CustomersService.findAll() on the API side).
export interface PaginatedResponse<T> {
  success: boolean;
  data: T[];
  meta: { total: number; limit: number; offset: number; hasMore: boolean };
}

export interface LoginResponse {
  success: true;
  access_token: string;
  refresh_token: string;
  user: {
    id: string;
    username: string;
    fullName: string;
    email: string;
    role: string;
  };
}

// Returned instead of LoginResponse when the user is already signed in
// somewhere else — the requesting device has to wait for that other
// session to approve/decline before it gets real tokens.
export interface PendingLoginResponse {
  success: false;
  pending: true;
  pendingId: string;
  device: string;
  ipAddress: string;
  expiresInSeconds: number;
  /** SELF: your other signed-in device; MANAGER: your branch manager / bank admin. */
  approver?: 'SELF' | 'MANAGER';
}

export type PendingLoginStatus =
  | { status: 'pending' }
  | ({ status: 'approved' } & LoginResponse)
  | { status: 'declined' | 'timeout' };

export interface UserSession {
  id: string;
  device: string;
  ipAddress: string;
  lastActive: string;
  isCurrent: boolean;
  /** Signed in from a trusted device (stays signed in until signed out). */
  trusted?: boolean;
}

export interface TrustedDevice {
  id: string;
  label: string;
  createdAt: string;
  lastUsedAt: string | null;
  isCurrent: boolean;
}

import { SecureDocumentService } from '../../shared/services/secure-document.service';
import { forgetOfflineCopies } from '../../core/offline/offline-db';
@Injectable({ providedIn: 'root' })
export class AuthService {
  // Not injected eagerly as a field: constructing AuthService is the very
  // first thing to happen during bootstrap (via apiInterceptor's own
  // inject(AuthService) call on the first outgoing HTTP request), and if
  // THAT is also the first time Router gets constructed, Router's initial
  // navigation can synchronously run guestGuard/authGuard — which inject
  // AuthService right back — before this constructor has even returned,
  // tripping Angular's own re-entrancy guard (NG0200 "Circular dependency
  // detected for `_AuthService`"). Router is fetched lazily via Injector
  // instead, so its first construction never happens mid-AuthService-
  // construction. See logout()'s sole use site below.
  private injector = inject(Injector);
  private http = inject(HttpClient);
  private translate = inject(TranslateService);
  private realtimeService = inject(RealtimeService);

  private readonly TOKEN_KEY = 'auth_token';
  private readonly USER_KEY = 'auth_user';
  // Renewal token: kept across browser restarts (2026-12-24). Every web
  // sign-in is from a trusted (approved) device, which stays signed in until
  // the user signs out or removes it in Profile -> Active sessions. The token
  // rotates on every renewal and a replayed old one ends the session.
  private readonly REFRESH_KEY = 'auth_refresh_token';
  /** This browser's own random device key. Never cleared on sign-out. */
  private readonly DEVICE_KEY = 'device_key';

  public sidebarState$ = new BehaviorSubject<boolean>(false);
  public isDarkMode$ = new BehaviorSubject<boolean>(false);
  // 'en' — must match one of app.component.ts's registered langs
  // (en/kn/hi) and an actual file in assets/i18n/; 'en-US' doesn't exist as
  // a file, so using it as a default caused a 404 on every page load for any
  // user who'd never explicitly saved a language preference (i.e. everyone
  // until they visited the profile page and picked one).
  public language$ = new BehaviorSubject<string>('en');
  public dashboardLayout$ = new BehaviorSubject<string>('compact');
  public navLayout$ = new BehaviorSubject<string>('sidebar');
  public emailAlerts$ = new BehaviorSubject<boolean>(false);
  public smsAlerts$ = new BehaviorSubject<boolean>(false);
  public inAppAlerts$ = new BehaviorSubject<boolean>(true);
  // Fires whenever refreshPermissions() actually updates the cached profile
  // — a raw counter (not a BehaviorSubject of the profile itself) so a late
  // subscriber never replays a stale "already applied" tick, it only ever
  // means "go re-read getUserProfile() now". Exists because a role's own
  // permissions can change WHILE that role's user is live in the app (most
  // visibly: a Platform Owner editing their own role from the Roles page) —
  // localStorage.setItem() alone doesn't notify anything, so without this
  // the sidebar (built once in LayoutComponent.ngOnInit()) stayed frozen on
  // whatever was cached at login until a hard reload.
  public permissionsChanged$ = new BehaviorSubject<number>(0);

  // Tracks whether a silent token refresh is in progress (prevents duplicate refresh calls)
  private _refreshing = false;

  constructor() {
    setTimeout(() => this.initializeStates(), 0);
    if (this.isLoggedIn()) this.realtimeService.connect(this.getToken()!);
  }

  /* ── Authentication ─────────────────────────────────────────────────── */

  login(identifier: string, password: string): Observable<LoginResponse | PendingLoginResponse> {
    return this.http.post<LoginResponse | PendingLoginResponse>(`${environment.apiUrl}/auth/login`, { identifier, password, deviceKey: this.deviceKey() });
  }

  /** The browser's device key, made on first use (32 random hex chars). */
  deviceKey(): string {
    let k = localStorage.getItem(this.DEVICE_KEY);
    if (!k || !/^[A-Za-z0-9_-]{16,100}$/.test(k)) {
      const b = new Uint8Array(16);
      crypto.getRandomValues(b);
      k = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
      localStorage.setItem(this.DEVICE_KEY, k);
    }
    return k;
  }

  /** Polled by LoginComponent while a sign-in is waiting on approval from
   * the user's other already-signed-in device. */
  getPendingLoginStatus(pendingId: string): Observable<PendingLoginStatus> {
    return this.http.get<PendingLoginStatus>(`${environment.apiUrl}/auth/login/pending/${pendingId}`);
  }

  /** Called from the ALREADY-signed-in device after the user taps Approve/Decline
   * on the real-time "new sign-in" push it just received. */
  respondToPendingLogin(pendingId: string, approve: boolean): Observable<{ success: boolean }> {
    return this.http.post<{ success: boolean }>(`${environment.apiUrl}/auth/login/pending/${pendingId}/respond`, { approve });
  }

  /** Fires the realtime push a still-logged-in device receives when someone
   * (hopefully them, on a new device) is trying to sign in. */
  onLoginApprovalRequest() {
    return this.realtimeService.onLoginApprovalRequest();
  }

  setSession(token: string, userProfile: any, refreshToken?: string) {
    this.clearAllStorage();
    localStorage.setItem(this.TOKEN_KEY, token);
    localStorage.setItem(this.USER_KEY, JSON.stringify(userProfile));
    if (refreshToken) {
      localStorage.setItem(this.REFRESH_KEY, refreshToken);
    }
    this.initializeStates();
    this.realtimeService.connect(token);
    // Settings loaded before sign-in are only the public few; fetch the full set now.
    if (token) this.injector.get(GlobalSettingsService).refreshSettings();
  }

  logout() {
    // Best-effort — revokes the session row server-side so a deliberate
    // logout-then-log-back-in doesn't get mistaken for "another active
    // session" and wrongly trigger the sign-in-approval gate. Fire-and-
    // forget: the user is leaving regardless of whether this call succeeds.
    if (this.getToken()) {
      this.http.post(`${environment.apiUrl}/auth/logout`, {}).subscribe({ next: () => {}, error: () => {} });
    }
    this.clearAllStorage();
    this.grantable = null;
    // Offline counter: the pass and the member list go; entries already
    // taken stay on the PC until this person signs in and they are sent.
    void forgetOfflineCopies();
    this.realtimeService.disconnect();
    // Documents viewed in this tab stay in memory until released.
    this.injector.get(SecureDocumentService).clear();
    this.injector.get(Router).navigate(['/login']);
  }

  private clearAllStorage() {
    localStorage.removeItem(this.TOKEN_KEY);
    localStorage.removeItem(this.USER_KEY);
    // Support view ends with the sign-in (see SupportViewService).
    localStorage.removeItem('supportView');
    localStorage.removeItem(this.REFRESH_KEY);
    sessionStorage.removeItem(this.REFRESH_KEY); // from before 2026-12-24
  }

  /* ── Token Management ───────────────────────────────────────────────── */

  isLoggedIn(): boolean {
    const token = this.getToken();
    if (!token) return false;
    try {
      const parts = token.split('.');
      if (parts.length !== 3) return false;
      const payloadBase64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      const jsonPayload = decodeURIComponent(
        atob(payloadBase64).split('').map(c => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2)).join('')
      );
      const payload = JSON.parse(jsonPayload);
      const clockSkewBuffer = 60;
      const isExpired = (Date.now() / 1000) >= (payload.exp - clockSkewBuffer);
      if (isExpired) {
        // Offline mode: someone whose sign-in runs out during an outage keeps
        // their profile on this PC (not the token) so they can carry on
        // working offline until their offline pass ends. Back online, the
        // first request without a token signs them out as usual.
        // Still signed in: the renewal token gets a new access token on the
        // first request (the API interceptor does it on a 401).
        if (this.getRefreshToken()) return true;
        if (this.holdsOfflinePass(payload.sub ?? payload.id)) {
          localStorage.removeItem(this.TOKEN_KEY);
        } else {
          this.clearAllStorage();
        }
        return false;
      }
      return true;
    } catch {
      this.clearAllStorage();
      return false;
    }
  }

  /** A valid offline pass on this PC for `userId` (see OfflineService). */
  holdsOfflinePass(userId?: string): boolean {
    try {
      const p = JSON.parse(localStorage.getItem('offlinePass') || 'null');
      const me = userId ?? this.getUserProfileRaw()?.id;
      return !!p && !!me && p.userId === me && new Date(p.validUntil).getTime() > Date.now();
    } catch {
      return false;
    }
  }

  private getUserProfileRaw(): any | null {
    try { return JSON.parse(localStorage.getItem(this.USER_KEY) || 'null'); } catch { return null; }
  }

  getToken(): string | null {
    return localStorage.getItem(this.TOKEN_KEY);
  }

  getRefreshToken(): string | null {
    return localStorage.getItem(this.REFRESH_KEY) ?? sessionStorage.getItem(this.REFRESH_KEY);
  }

  isRefreshing(): boolean {
    return this._refreshing;
  }

  /** Silently exchange refresh token for new access + refresh tokens */
  refreshToken(): Observable<{ access_token: string; refresh_token: string }> {
    this._refreshing = true;
    const refreshToken = this.getRefreshToken();
    return this.http.post<{ access_token: string; refresh_token: string }>(
      `${environment.apiUrl}/auth/refresh`,
      { refreshToken },
    ).pipe(
      tap(response => {
        this._refreshing = false;
        const profile = this.getUserProfile();
        this.setSession(response.access_token, profile, response.refresh_token);
      }),
    );
  }

  getUserProfile(): any | null {
    const userStr = localStorage.getItem(this.USER_KEY);
    if (!userStr) return null;
    try {
      let user = JSON.parse(userStr);
      if (typeof user === 'string') user = JSON.parse(user);
      return user;
    } catch {
      this.logout();
      return null;
    }
  }

  /* ── Permission Checks ──────────────────────────────────────────────── */

  /**
   * PBAC check — always respects the permissions matrix for ALL users including PLATFORM_OWNER.
   *
   * Navigation visibility rule:
   *   - If navigation sub-key exists and is explicitly `false` → hidden
   *   - If navigation sub-key is `true` → visible
   *   - If navigation object is null/absent → show all (not yet configured)
   *
   * Data access rule:
   *   - Checked strictly against resource.action in the matrix
   *   - Empty matrix (no keys at all) → nothing (no role name ever grants access)
   */
  /** What this person may switch on in a role (GET /roles/grantable):
   * their own permissions plus, for head office, every permission of the
   * standard bank roles. Loaded only when a role editor opens. */
  private grantable: Record<string, Record<string, boolean>> | null = null;

  public loadGrantable(): Observable<void> {
    if (this.grantable || !(this.hasPermission('roles', 'create') || this.hasPermission('roles', 'update'))) return of(void 0);
    return this.http.get<{ data: Record<string, Record<string, boolean>> }>(`${environment.apiUrl}/roles/grantable`).pipe(
      map((r) => { this.grantable = r?.data ?? {}; }),
      catchError(() => of(void 0)),
    );
  }

  /** Roles are made by head office (or the platform); a branch user only
   * views them, whatever their role holds (the API refuses the same). */
  public canManageRoles(action: 'create' | 'update' | 'delete'): boolean {
    const p: any = this.getUserProfile();
    return this.hasPermission('roles', action) && !(p?.bankId && p?.branchId);
  }

  /** May this person switch on resource.action in a role they edit? */
  public canGrant(resource: string, action: string): boolean {
    return this.hasPermission(resource, action) || this.grantable?.[resource]?.[action] === true;
  }

  public hasPermission(resource: string, action: string): boolean {
    const userProfile = this.getUserProfile();
    if (!userProfile) return false;

    let userPermissions = userProfile.permissions || userProfile.role?.permissions;
    if (typeof userPermissions === 'string') {
      try { userPermissions = JSON.parse(userPermissions); }
      catch { userPermissions = {}; }
    }

    // If the permissions matrix has been configured (any keys present), use it strictly
    if (userPermissions && Object.keys(userPermissions).length > 0) {
      if (resource === 'navigation') {
        const navConfig = userPermissions['navigation'];
        // null / undefined navigation = not configured yet → show everything
        if (navConfig === null || navConfig === undefined) return true;
        // Configured: respect explicit true/false; undefined key = not listed = show
        return navConfig[action] !== false;
      }

      const directGrant = userPermissions[resource]?.[action] === true;
      if (directGrant) return true;

      // Backward compatibility: older roles may not have a dedicated changepassword flag.
      // If they already allow updates for the same resource, treat that as sufficient.
      if (action === 'changepassword') {
        return userPermissions[resource]?.update === true;
      }

      return false;
    }

    // Empty matrix fallback: only PLATFORM_OWNER gets access (bootstrap / first-run)
    return false;
  }

  /**
   * STRICT check for "can the current user grant this nav item to a role
   * they're creating/editing" — deliberately separate from hasPermission()'s
   * own 'navigation' branch above, which is intentionally lenient
   * (`!== false`, "undefined key = not listed = show") for its real job:
   * rendering an OLD role's own sidebar the same way it always looked,
   * before the nav-restriction feature existed. That lenient rule is wrong
   * here — reusing it in the Roles editor's canEdit calculation let a Bank
   * Admin (whose own navigation object has no 'global-settings'/'support-
   * team' key at all) leave those checkboxes enabled, only to get a 403
   * Privilege Escalation error on save. RolesService.validatePrivilegeEscalation()
   * on the backend requires the creator's own permissions[resource][action]
   * to be `=== true` for EVERY resource including 'navigation' — no lenient
   * fallback there. This mirrors that exactly so the UI never offers a
   * checkbox the backend will reject.
   */
  public canGrantNavPermission(_navKey: string): boolean {
    // Menu visibility is a display setting, not a permission: anyone who may
    // edit a role may show or hide its menu items (the server no longer
    // treats them as grants — see RolesService.validatePrivilegeEscalation).
    return !!this.getUserProfile();
  }


  /**
   * Platform-level feature exclusion (see FeatureAccessService on the
   * backend) — a SEPARATE gate from hasPermission() above: this asks "does
   * my institution even have this feature right now", not "does my role
   * grant it". Purely a UX convenience for hiding nav items/routes
   * proactively; the real enforcement is server-side (PermissionsGuard),
   * so this never needs to be treated as a security boundary here.
   */
  public isFeatureExcluded(featureKey: string): boolean {
    const excluded: string[] = this.getUserProfile()?.excludedFeatures ?? [];
    return excluded.includes(featureKey);
  }

  /* ── Password Management ────────────────────────────────────────────── */

  updatePassword(userId: string, payload: { currentPassword: string; newPassword: string }): Observable<any> {
    return this.http.put(`${environment.apiUrl}/users/${userId}/password`, payload).pipe(
      tap(() => {
        // Whatever forced this user in (initial onboarding or an admin
        // reset — see UserEntity.mustChangePassword's doc comment on the
        // backend) is now satisfied. Cleared here rather than only on the
        // server so ChangePasswordComponent's post-submit redirect and
        // forcePasswordChangeGuard both see the update immediately, without
        // needing a round trip to GET /auth/me first.
        const profile = this.getUserProfile();
        if (profile?.mustChangePassword) {
          this.setSession(this.getToken() || '', { ...profile, mustChangePassword: false }, this.getRefreshToken() || undefined);
        }
      }),
    );
  }

  /**
   * Where a fresh login (or a just-completed forced password change) should
   * land. Not a security boundary — every destination route still enforces
   * its own guards — just avoids landing branch-scoped staff on the
   * bank-wide Dashboard they have no board for, and landing a ticket agent
   * (the tickets.agent matrix flag) on the queue that's their whole job
   * instead of Dashboard.
   */
  resolvePostLoginRoute(): string {
    const profile = this.getUserProfile();
    if (this.hasPermission('tickets', 'agent')) return '/tickets';
    const isBranchScoped = !!profile?.branchId;
    return isBranchScoped ? '/branch/dashboard' : '/dashboard';
  }

  updateAdmin(id: string, payload: any): Observable<any> {
    return this.http.patch(`${environment.apiUrl}/users/${id}`, payload);
  }

  toggleStatus(id: string, payload: any): Observable<any> {
    return this.http.patch(`${environment.apiUrl}/users/${id}/status`, payload);
  }

  deleteAdmin(id: string): Observable<any> {
    return this.http.delete(`${environment.apiUrl}/users/${id}`);
  }

  /* ── Account & Audit ────────────────────────────────────────────────── */

  // Self-service only — hits PATCH /users/:id/profile (not the admin
  // PATCH /users/:id), since that admin route requires the 'users' update
  // permission a role like Staff/Loan Officer/KYC Officer may not have, but
  // every authenticated user must still be able to save their own name/
  // phone/preferences (theme, language, notification toggles, ...).
  updateUserProfile(userId: string, payload: any): Observable<any> {
    return this.http.patch(`${environment.apiUrl}/users/${userId}/profile`, payload).pipe(
      tap((response: any) => {
        if (response?.data) {
          const updatedProfile = { ...this.getUserProfile(), ...response.data };
          this.setSession(this.getToken() || '', updatedProfile, this.getRefreshToken() || undefined);
        }
      }),
    );
  }

  getAccessLogs(userId: string, limit = 10, offset = 0, search = ''): Observable<PaginatedResponse<AccessLog>> {
    const params: Record<string, string> = { limit: limit.toString(), offset: offset.toString() };
    if (search) params['search'] = search;
    return this.http.get<PaginatedResponse<AccessLog>>(`${environment.apiUrl}/audit/logs/${userId}`, { params });
  }

  /**
   * Re-fetches the current user's profile from the API and refreshes the stored permissions.
   * Call this after a role's permissions are updated so the UI reflects the new access immediately
   * without requiring a full logout/login.
   *
   * Previously called GET /users/:id — but that endpoint deliberately trims
   * the returned `role` down to `{ id, role, name, isSystemRole }` (no
   * `permissions`), so `user?.role?.permissions` was always undefined and
   * this silently did nothing on every single call. GET /auth/me returns the
   * exact same profile shape login() does (permissions included), so this is
   * the one endpoint actually meant for this refresh.
   */
  refreshPermissions(): Observable<any> {
    const profile = this.getUserProfile();
    if (!profile?.id) return new Observable(s => s.complete());
    return this.http.get<any>(`${environment.apiUrl}/auth/me`).pipe(
      tap((res: any) => {
        if (res?.user) {
          const updated = { ...profile, ...res.user };
          localStorage.setItem(this.USER_KEY, JSON.stringify(updated));
          this.permissionsChanged$.next(this.permissionsChanged$.value + 1);
        }
      })
    );
  }

  /**
   * Merges a partial `preferences` object into the cached profile without the
   * clearAllStorage()/realtime-reconnect side effects setSession() carries —
   * used for lightweight self-service preference writes (e.g. chat sound/
   * background) that don't need a fresh login session.
   */
  updateCachedPreferences(partial: Record<string, any>) {
    const profile = this.getUserProfile();
    if (!profile) return;
    const updated = { ...profile, preferences: { ...(profile.preferences || {}), ...partial } };
    localStorage.setItem(this.USER_KEY, JSON.stringify(updated));
  }

  getSessions(limit = 10, offset = 0): Observable<PaginatedResponse<UserSession>> {
    const params = { limit: limit.toString(), offset: offset.toString() };
    return this.http.get<PaginatedResponse<UserSession>>(`${environment.apiUrl}/sessions`, { params });
  }

  getHierarchy(userId: string): Observable<any> {
    return this.http.get<any>(`${environment.apiUrl}/users/${userId}/hierarchy`);
  }

  revokeSession(sessionId: string): Observable<any> {
    return this.http.delete(`${environment.apiUrl}/sessions/${sessionId}`);
  }

  getTrustedDevices(): Observable<{ success: boolean; data: TrustedDevice[] }> {
    return this.http.get<{ success: boolean; data: TrustedDevice[] }>(`${environment.apiUrl}/sessions/devices`);
  }

  /** Stop trusting a device: it is signed out and must be approved again. */
  removeTrustedDevice(id: string): Observable<any> {
    return this.http.delete(`${environment.apiUrl}/sessions/devices/${id}`);
  }

  /* ── UI State ───────────────────────────────────────────────────────── */

  private initializeStates() {
    const user = this.getUserProfile();
    if (user?.preferences) {
      this.sidebarState$.next(user.preferences.is_sidebar_collapsed ?? false);
      const isDark = user.preferences.theme === 'dark';
      this.isDarkMode$.next(isDark);
      this.applyThemeToDocument(isDark);
      this.setLanguageState(user.preferences.language || 'en');
      this.dashboardLayout$.next(user.preferences.dashboard_layout || 'compact');
      this.navLayout$.next(user.preferences.nav_layout || 'sidebar');
      this.emailAlerts$.next(user.preferences.notification_toggles?.email_alerts ?? true);
      this.smsAlerts$.next(user.preferences.notification_toggles?.sms_alerts ?? false);
      this.inAppAlerts$.next(user.preferences.notification_toggles?.in_app_alerts ?? true);
    }
  }

  setThemeState(isDark: boolean) {
    this.isDarkMode$.next(isDark);
    this.applyThemeToDocument(isDark);
  }

  private applyThemeToDocument(isDark: boolean) {
    if (isDark) { document.documentElement.classList.add('dark'); }
    else { document.documentElement.classList.remove('dark'); }
  }

  setSidebarState(isCollapsed: boolean) { this.sidebarState$.next(isCollapsed); }

  /** Save the sidebar choice to the profile (preferences.is_sidebar_collapsed,
   *  merged server-side) and the cached session, without a session refresh. */
  saveSidebarPreference(isCollapsed: boolean) {
    this.savePreferences({ is_sidebar_collapsed: isCollapsed });
  }

  /** Switch dark/light now and keep it on the profile. */
  saveThemePreference(isDark: boolean) {
    this.setThemeState(isDark);
    this.savePreferences({ theme: isDark ? 'dark' : 'light' });
  }

  /** Switch the app language now and keep it on the profile. */
  saveLanguagePreference(lang: string) {
    this.setLanguageState(lang);
    this.savePreferences({ language: lang });
  }

  /** Save some preferences straight away: the server merges them into the
   *  rest, and the cached session is updated so a reload keeps them. */
  private savePreferences(prefs: Record<string, unknown>) {
    const profile = this.getUserProfile();
    if (!profile?.id) return;
    this.updateCachedPreferences(prefs);
    this.http.patch(`${environment.apiUrl}/users/${profile.id}/profile`, { preferences: prefs })
      .subscribe({ error: () => { /* kept on this PC; saved again next click */ } });
  }
  setLanguageState(lang: string) { this.language$.next(lang); this.translate.use(lang); }
  setDashboardLayoutState(layout: string) { this.dashboardLayout$.next(layout); }
  setNavLayoutState(layout: string) { this.navLayout$.next(layout); }
  setEmailAlertsState(enabled: boolean) { this.emailAlerts$.next(enabled); }
  setSmsAlertsState(enabled: boolean) { this.smsAlerts$.next(enabled); }
  setInAppAlertsState(enabled: boolean) { this.inAppAlerts$.next(enabled); }
}
