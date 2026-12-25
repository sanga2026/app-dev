// src/app/features/profile/profile.component.ts

import { Component, inject, OnInit, OnDestroy, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { AuthService, UserSession, TrustedDevice } from '../../features/auth/auth.service';
import { GlobalSettingsService } from '../../core/services/global-settings.service';
import { RecordCountComponent } from '../../shared/components/ui/record-count/record-count.component';
import { AppValidators } from '../../core/utils/app-validators.util';
import { ToastModule } from 'primeng/toast';
import { MessageService } from 'primeng/api';
import { Subject, takeUntil } from 'rxjs';
import { finalize, debounceTime, distinctUntilChanged } from 'rxjs/operators';
import { InfiniteScrollDirective } from '../../shared/directives/infinite-scroll.directive';
import { DigitsOnlyDirective } from '../../shared/directives/digits-only.directive';
import { NOTIFICATION_SOUND_PRESETS, playNotificationTone } from '../../shared/utils/notification-sound.util';
import { BackButtonComponent } from '../../shared/components/ui/back-button/back-button.component';
import { readListFilters, writeListFilters } from '../../core/utils/list-filter-sync.util';
import { roleTypeLabel } from '../../shared/utils/role-type-label.util';
import { DROPDOWN_OPTIONS } from '../../shared/constants/dropdown-options.constant';
import { ButtonComponent } from '../../shared/components/ui/button/button.component';
import { ModalShellComponent } from '../../shared/components/ui/modal-shell/modal-shell.component';
import { ChangeHistoryModalComponent } from '../../shared/components/modals/change-history-modal/change-history-modal.component';
import { SearchSelectComponent, SearchSelectOption } from '../../shared/components/ui/search-select/search-select.component';
import { enumSelectOptions } from '../../shared/utils/select-options.util';

/**
 * 🏛️ Production Interface for User Profile
 */
export interface UserProfile {
  id: string;
  username: string;
  firstName: string;
  middleName: string;
  lastName: string;
  email: string;
  phoneNumber: string;
  countryCode: string;
  role: string;
  hierarchyLevel: string | null;
  isManager: boolean;
  isLoanApprover: boolean;
  isKycApprover: boolean;
  isVoucherApprover: boolean;
  isAdjustmentApprover: boolean;
  isPigmyCollector: boolean;
  tenantName: string;
  isDarkMode: boolean;
  isSidebarCollapsed: boolean;
  language: string;
  dashboardLayout: string;
  navLayout: string;
  emailAlerts: boolean;
  smsAlerts: boolean;
  inAppAlerts: boolean;
  soundEnabled: boolean;
  soundPreset: string;
}

type ProfileTab = 'profile' | 'security' | 'notifications' | 'logs' | 'sessions';

@Component({
  selector: 'app-profile', 
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, ToastModule, InfiniteScrollDirective, DigitsOnlyDirective, BackButtonComponent, RecordCountComponent, ButtonComponent, ModalShellComponent, SearchSelectComponent, ChangeHistoryModalComponent],
  templateUrl: './profile.component.html',
  // 🚀 PERFORMANCE: OnPush prevents UI lag when scrolling through hundreds of access logs
  changeDetection: ChangeDetectionStrategy.OnPush 
})
export class ProfileComponent implements OnInit, OnDestroy {
  
  /* =========================================================================
   * 1. DEPENDENCY INJECTION
   * ========================================================================= */
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly authService = inject(AuthService);
  private readonly messageService = inject(MessageService);
  private readonly translate = inject(TranslateService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly globalSettings = inject(GlobalSettingsService);
  private readonly destroy$ = new Subject<void>();
  private readonly logSearchSubject = new Subject<string>();

  /* =========================================================================
   * 2. STATE MANAGEMENT
   * ========================================================================= */
  
  // -- UI & Form State --
  public activeTab: ProfileTab = 'profile';
  public userInitials = '??';
  public isSaving = false;
  public errors: Record<string, string> = {};
  public showChangeHistory = false;

  /** Already-translated field-key → label map for the shared change-history
   * modal — reuses USER_DETAIL's own field labels since self-service edits
   * (PATCH /users/:id/profile) hit the exact same UsersService.update()
   * that's already tracked there. */
  public get changeHistoryFieldLabels(): Record<string, string> {
    const keys = ['firstName', 'middleName', 'lastName', 'email', 'phoneNumber'];
    const map: Record<string, string> = {};
    for (const k of keys) {
      const key = 'USER_DETAIL.CHANGE_LOG.FIELDS.' + k;
      const translated = this.translate.instant(key);
      if (translated !== key) map[k] = translated;
    }
    return map;
  }

  // -- Security State --
  public isSavingPassword = false;
  public securityErrors: Record<string, string> = {};
  public showCurrentPassword = false;
  public showNewPassword = false;
  public showConfirmPassword = false;
  public securityForm = {
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  };

  // -- Lists & Data State --
  public accessLogs: any[] = [];
  public sessions: UserSession[] = [];
  /** Devices allowed to sign in without approval (Active sessions tab). */
  public devices: TrustedDevice[] = [];
  public devicesLoading = false;

  // -- Hierarchy State --
  public showHierarchyModal = false;
  public isLoadingHierarchy = false;
  public hierarchyData: {
    self: any;
    reportsTo: Array<{ level: string; user: any }>;
    directReports: Array<{ level: string; user: any }>;
  } | null = null;

  // -- Pagination & Filtering State --
  // Page sizes are platform-configurable (Platform Settings > Per-Table Page
  // Sizes, keys 'accessLogs'/'sessions') via the same GlobalSettingsService
  // convention every other paginated list in the app uses — set from
  // ngOnInit rather than at field-init time since settings must be loaded
  // first (see AppInitializer).
  public searchTerm: string = '';
  public isLoadingLogs = false;
  public isLoadingSessions = false;
  public logLimit = 10;
  public logOffset = 0;
  public logsTotal = 0;
  public hasMoreLogs = true;
  public logsNeedRefresh = false;
  public sessionsLimit = 10;
  public sessionsOffset = 0;
  public sessionsTotal = 0;
  public hasMoreSessions = true;

  // -- Core Model --
  public user: UserProfile = {
    id: '', username: '', firstName: '', middleName: '', lastName: '', email: '',
    phoneNumber: '', countryCode: '+91', role: '', tenantName: '',
    hierarchyLevel: null, isManager: false, isLoanApprover: false, isKycApprover: false,
    isVoucherApprover: false, isAdjustmentApprover: false, isPigmyCollector: false,
    isDarkMode: false, isSidebarCollapsed: false, language: 'en',
    dashboardLayout: 'compact', navLayout: 'sidebar', emailAlerts: false, smsAlerts: false, inAppAlerts: true,
    soundEnabled: true, soundPreset: 'chime',
  };

  readonly soundPresets = NOTIFICATION_SOUND_PRESETS;
  public readonly countryCodes = DROPDOWN_OPTIONS.COUNTRY_CODES;
  public get dashboardLayoutOptions(): SearchSelectOption[] {
    return enumSelectOptions(this.translate, 'PROFILE.LAYOUT_OPTIONS', ['standard', 'compact'], (v) => v.toUpperCase());
  }
  public get navLayoutOptions(): SearchSelectOption[] {
    return enumSelectOptions(this.translate, 'PROFILE.NAV_LAYOUT_OPTIONS', ['sidebar', 'topbar'], (v) => v.toUpperCase());
  }

  /* =========================================================================
   * 3. LIFECYCLE HOOKS
   * ========================================================================= */
  ngOnInit(): void {
    this.initializeProfile();
    this.logLimit = this.globalSettings.getPageSize('accessLogs');
    this.sessionsLimit = this.globalSettings.getPageSize('sessions');

    const savedTab = readListFilters(this.route)['tab'] as ProfileTab | undefined;
    if (savedTab && ['profile', 'security', 'notifications', 'logs', 'sessions'].includes(savedTab)) {
      this.setTab(savedTab);
    }

    this.logSearchSubject.pipe(takeUntil(this.destroy$), debounceTime(500), distinctUntilChanged())
      .subscribe((query) => {
        this.searchTerm = query;
        this.loadInitialLogs();
      });
  }

  public onLogSearch(): void {
    this.logSearchSubject.next(this.searchTerm);
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  /* =========================================================================
   * 4. INITIALIZATION & UI NAVIGATION LOGIC
   * ========================================================================= */
  
  private initializeProfile(): void {
    const sessionUser = this.authService.getUserProfile();
    if (!sessionUser) return;

    const { fName, mName, lName } = this.parseFullName(sessionUser);
    const { code, phone } = this.parsePhoneNumber(sessionUser.phoneNumber);

    this.user = {
      id: sessionUser.id || sessionUser.userId || '',
      username: sessionUser.username || '',
      firstName: fName,
      middleName: mName,
      lastName: lName,
      email: sessionUser.email || '',
      countryCode: code,
      phoneNumber: phone,
      role: sessionUser.roleName || sessionUser.role || 'User',
      hierarchyLevel: sessionUser.hierarchyLevel ?? null,
      isManager: !!sessionUser.isManager,
      isLoanApprover: !!sessionUser.isLoanApprover,
      isKycApprover: !!sessionUser.isKycApprover,
      isVoucherApprover: !!sessionUser.isVoucherApprover,
      isAdjustmentApprover: !!sessionUser.isAdjustmentApprover,
      isPigmyCollector: !!sessionUser.isPigmyCollector,
      tenantName: sessionUser.tenantName || 'Default Bank',
      language: sessionUser.preferences?.language || 'en',
      dashboardLayout: this.authService.dashboardLayout$.value,
      navLayout: this.authService.navLayout$.value,
      isDarkMode: this.authService.isDarkMode$.value,
      isSidebarCollapsed: this.authService.sidebarState$.value,
      emailAlerts: this.authService.emailAlerts$.value,
      smsAlerts: this.authService.smsAlerts$.value,
      inAppAlerts: this.authService.inAppAlerts$.value,
      soundEnabled: sessionUser.preferences?.notification_toggles?.sound_enabled ?? true,
      soundPreset: sessionUser.preferences?.notification_toggles?.sound_preset ?? 'chime',
    };

    this.updateInitials();
  }

  public updateInitials(): void {
    const f = this.user.firstName?.trim().charAt(0) || '';
    const l = this.user.lastName?.trim().charAt(0) || '';
    this.userInitials = (f + l).toUpperCase() || '??';
  }

  public setTab(tab: ProfileTab): void {
    this.activeTab = tab;
    writeListFilters(this.router, this.route, { tab });

    switch (tab) {
      case 'logs':
        if (this.accessLogs.length === 0 || this.logsNeedRefresh) {
          this.loadInitialLogs();
          this.logsNeedRefresh = false;
        }
        break;
      case 'sessions':
        if (this.sessions.length === 0) {
          this.loadInitialSessions();
          this.loadDevices();
        }
        break;
    }
  }

  /* =========================================================================
   * 5. PREFERENCE SYNCHRONIZATION
   * ========================================================================= */
  public onLayoutChange(layout: string): void { this.authService.setDashboardLayoutState(layout); }
  public onNavLayoutChange(layout: string): void { this.authService.setNavLayoutState(layout); }
  public onEmailAlertsChange(enabled: boolean): void { this.authService.setEmailAlertsState(enabled); }
  public onSmsAlertsChange(enabled: boolean): void { this.authService.setSmsAlertsState(enabled); }
  public onInAppAlertsChange(enabled: boolean): void { this.authService.setInAppAlertsState(enabled); }

  // Sound settings are saved together with the rest of the form on "Update
  // Profile" (like language/dashboard layout), not pushed to AuthService
  // state immediately — nothing outside this page needs to react to them
  // live, NotificationsService just reads the saved value fresh off the
  // profile whenever a notification actually arrives.
  public onSelectSoundPreset(key: string): void {
    this.user.soundPreset = key;
    playNotificationTone(key);
  }

  /* =========================================================================
   * 6. CORE ACTIONS (UPDATE PROFILE & PASSWORD)
   * ========================================================================= */
  
  public onUpdateProfile(): void {
    if (!this.validateProfileForm()) return;
    this.isSaving = true;

    // 🛡️ Hacker-Free: Send only the specific whitelisted payload fields
    const payload = {
      firstName: this.user.firstName.trim(),
      middleName: this.user.middleName?.trim() || null,
      lastName: this.user.lastName.trim(),
      // No phone on file → leave it out; a bare country code ("+91") is refused by the server.
      ...(this.user.phoneNumber?.trim() ? { phoneNumber: `${this.user.countryCode}${this.user.phoneNumber.trim()}` } : {}),
      // Theme, language and the sidebar save themselves the moment they are
      // switched (header icons / sidebar arrow), so they are not sent here:
      // a stale copy from when this page opened would undo the latest click.
      preferences: {
        dashboard_layout: this.user.dashboardLayout,
        nav_layout: this.user.navLayout,
        notification_toggles: {
          email_alerts: this.user.emailAlerts, sms_alerts: this.user.smsAlerts, in_app_alerts: this.user.inAppAlerts,
          sound_enabled: this.user.soundEnabled, sound_preset: this.user.soundPreset,
        },
      },
    };

    this.authService.updateUserProfile(this.user.id, payload)
      .pipe(
        takeUntil(this.destroy$),
        finalize(() => {
          this.isSaving = false;
          this.cdr.markForCheck();
        })
      )
      .subscribe({
        next: (res) => {
          this.showDirectToast('success', 'MESSAGES.SUCCESS_TITLE', res.message);
          this.logsNeedRefresh = true;
        },
        error: (err) => {
          const backendErrorMsg = err.error?.message || err.statusText;
          this.showDirectToast('error', 'MESSAGES.ERROR_TITLE', backendErrorMsg);
        },
      });
  }

  public onUpdatePassword(): void {
    if (!this.validatePasswordForm()) return;
    this.isSavingPassword = true;

    const payload = {
      currentPassword: this.securityForm.currentPassword,
      newPassword: this.securityForm.newPassword,
    };

    this.authService.updatePassword(this.user.id, payload)
      .pipe(
        takeUntil(this.destroy$),
        finalize(() => {
          this.isSavingPassword = false;
          
          // 🛡️ Hacker-Free: Wipe credentials from RAM regardless of success/error
          this.securityForm = { currentPassword: '', newPassword: '', confirmPassword: '' };
          this.cdr.markForCheck();
        })
      )
      .subscribe({
        next: (res) => {
          this.showDirectToast('success', 'MESSAGES.SUCCESS_TITLE', res.message);
          this.logsNeedRefresh = true;
        },
        error: (err) => {
          const backendErrorMsg = err.error?.message || err.statusText;
          this.showDirectToast('error', 'MESSAGES.ERROR_TITLE', backendErrorMsg);
        },
      });
  }

  public onLogout(): void {
    this.authService.logout();
  }

  public readonly hierarchyLevelLabels: Record<string, string> = {
    L1: 'PROFILE.HIERARCHY.LEVELS.L1',
    L2: 'PROFILE.HIERARCHY.LEVELS.L2',
    L3: 'PROFILE.HIERARCHY.LEVELS.L3',
    L4: 'PROFILE.HIERARCHY.LEVELS.L4',
  };

  /** May this viewer open other people's user pages from the chart? */
  public get canOpenPeople(): boolean { return this.authService.hasPermission('users', 'read'); }

  /** The person's role as people know it (Branch Manager, KYC Officer ...),
   *  falling back to the hierarchy level. */
  public personRole(u: any): string {
    return (u?.roleType && roleTypeLabel(u.roleType)) || this.hierarchyLevelLabels[u?.hierarchyLevel] || 'PROFILE.HIERARCHY.NOT_SET';
  }

  /** Ascending chain reversed so the topmost authority renders first — top-down, MS Teams-style. */
  public get orgChartAncestors(): Array<{ level: string; user: any }> {
    return this.hierarchyData?.reportsTo ? [...this.hierarchyData.reportsTo].reverse() : [];
  }

  public openHierarchyModal(): void {
    this.showHierarchyModal = true;
    if (!this.hierarchyData && !this.isLoadingHierarchy) {
      this.fetchHierarchy();
    }
  }

  public closeHierarchyModal(): void {
    this.showHierarchyModal = false;
  }

  /** MS Teams-style persona card — a pure-CSS `group-hover` reveal (no JS
   * mouseenter/mouseleave state, no dead zone): the card sits flush against
   * the trigger with zero margin gap, so the pointer never crosses
   * unrendered space to reach it. Clicking the row (or the card's "More
   * detail" link) jumps straight to that person's own user detail page. */
  public navigateToPerson(u: any, event?: Event): void {
    event?.stopPropagation();
    // Profile has no sidebar nav item of its own (see LayoutComponent's
    // "My Profile is deliberately absent" comment), so `from: '/users'`
    // here isn't preserving an origin — it's picking the most sensible
    // landing section for "view this person", matching manage-users.
    // component.ts's identical convention for the same two admin-path routes.
    if (u.branchId && u.bankId) {
      this.router.navigate(['/banks', u.bankId, 'branches', u.branchId, 'staff', u.id], { queryParams: { from: '/users' } });
    } else if (u.bankId) {
      this.router.navigate(['/banks', u.bankId, 'users', u.id], { queryParams: { from: '/users' } });
    } else {
      this.router.navigate(['/users', u.id], { queryParams: { from: '/users' } });
    }
  }

  public fetchHierarchy(): void {
    if (!this.user.id) return;
    this.isLoadingHierarchy = true;
    this.authService.getHierarchy(this.user.id)
      .pipe(
        takeUntil(this.destroy$),
        finalize(() => {
          this.isLoadingHierarchy = false;
          this.cdr.markForCheck();
        })
      )
      .subscribe({
        next: (res: any) => { this.hierarchyData = res.data ?? res; },
        error: (err) => this.showDirectToast('error', 'MESSAGES.ERROR_TITLE', err.error?.message || 'Unable to load hierarchy.'),
      });
  }

  /* =========================================================================
   * 7. DATA FETCHING (LOGS & SESSIONS)
   * ========================================================================= */
  
  public loadDevices(): void {
    this.devicesLoading = true;
    this.authService.getTrustedDevices()
      .pipe(takeUntil(this.destroy$), finalize(() => { this.devicesLoading = false; this.cdr.markForCheck(); }))
      .subscribe({ next: (r) => { this.devices = r?.data ?? []; }, error: () => { this.devices = []; } });
  }

  public onRemoveDevice(d: TrustedDevice): void {
    if (this.devicesLoading) return;
    this.devicesLoading = true;
    this.authService.removeTrustedDevice(d.id)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.devicesLoading = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: () => {
          this.showDirectToast('success', 'MESSAGES.SUCCESS_TITLE', this.translate.instant('PROFILE.DEVICES.REMOVED', { name: d.label }));
          this.loadDevices();
          this.loadInitialSessions();
        },
        error: (err) => this.showDirectToast('error', 'COMMON.ERROR', err.error?.message),
      });
  }

  public trackByDeviceId(_: number, d: TrustedDevice) { return d.id; }

  public loadInitialSessions(): void {
    this.sessionsOffset = 0;
    this.sessions = [];
    this.hasMoreSessions = true;
    this.fetchSessions();
  }

  public fetchSessions(): void {
    if (this.isLoadingSessions || !this.hasMoreSessions) return;
    this.isLoadingSessions = true;

    this.authService.getSessions(this.sessionsLimit, this.sessionsOffset)
      .pipe(
        takeUntil(this.destroy$),
        finalize(() => {
          this.isLoadingSessions = false;
          this.cdr.markForCheck();
        })
      )
      .subscribe({
        next: (res) => {
          this.sessionsTotal = res.meta.total;

          // 🚀 Performance: O(1) duplicate check — same guard as fetchLogs(),
          // needed for the same reason: a revoke-triggered reload can race
          // with an in-flight scroll-triggered page fetch.
          const existingIds = new Set(this.sessions.map(s => s.id));
          const uniqueNew = res.data.filter(s => !existingIds.has(s.id));
          if (uniqueNew.length > 0) {
            this.sessions = [...this.sessions, ...uniqueNew];
            this.sessionsOffset += this.sessionsLimit;
          }

          this.hasMoreSessions = res.meta.hasMore;
        },
        error: (err) => this.showDirectToast('error', 'COMMON.ERROR', err.error?.message)
      });
  }

  public onRevokeSession(sessionId: string): void {
    if (this.isLoadingSessions) return;
    this.isLoadingSessions = true;

    this.authService.revokeSession(sessionId)
      .pipe(
        takeUntil(this.destroy$),
        finalize(() => {
          this.isLoadingSessions = false;
          this.cdr.markForCheck();
        })
      )
      .subscribe({
        next: () => {
          this.showDirectToast('success', 'MESSAGES.SUCCESS_TITLE', this.translate.instant('MESSAGES.SESSION_REVOKED'));
          this.loadInitialSessions();
          this.loadDevices(); // signing a session out also stops trusting its device
        },
        error: (err) => {
          this.showDirectToast('error', 'COMMON.ERROR', err.error?.message);
        }
      });
  }

  public loadInitialLogs(): void {
    this.logOffset = 0;
    this.accessLogs = [];
    this.hasMoreLogs = true;
    this.fetchLogs();
  }

  public refreshLogs(): void {
    if (this.isLoadingLogs) return;
    this.loadInitialLogs();
    this.logsNeedRefresh = false;
  }

  public fetchLogs(): void {
    if (!this.user.id || this.isLoadingLogs || !this.hasMoreLogs) return;
    this.isLoadingLogs = true;

    this.authService.getAccessLogs(this.user.id, this.logLimit, this.logOffset, this.searchTerm)
      .pipe(
        takeUntil(this.destroy$),
        finalize(() => {
          this.isLoadingLogs = false;
          this.cdr.markForCheck();
        })
      )
      .subscribe({
        next: (res) => {
          this.logsTotal = res.meta.total;

          // 🚀 Performance: O(1) duplicate check
          const existingIds = new Set(this.accessLogs.map(log => log.id));
          const uniqueNewLogs = res.data.filter(log => !existingIds.has(log.id));

          if (uniqueNewLogs.length > 0) {
            this.accessLogs = [...this.accessLogs, ...uniqueNewLogs];
            this.logOffset += this.logLimit;
          }

          this.hasMoreLogs = res.meta.hasMore;
        },
        error: (err) => {
          this.hasMoreLogs = false;
          this.showDirectToast('error', 'MESSAGES.ERROR_TITLE', err.error?.message || err.statusText);
        }
      });
  }

  // 🚀 Performance: TrackBy functions for *ngFor loops
  public trackBySessionId(index: number, session: UserSession): string { return session.id; }
  public trackByLogId(index: number, log: any): string { return log.id; }

  /* =========================================================================
   * 8. VALIDATION & HELPERS
   * ========================================================================= */
  
  /**
   * Evaluates ALL fields so user sees complete error state at once
   */
  private validateProfileForm(): boolean {
    this.errors = {};
    let isValid = true;

    if (!AppValidators.isValidFirstName(this.user.firstName)) {
      this.errors['firstName'] = 'MESSAGES.INVALID_FIRSTNAME_DETAIL';
      isValid = false;
    }
    if (!AppValidators.isValidMiddleName(this.user.middleName)) {
      this.errors['middleName'] = 'MESSAGES.INVALID_MIDDLENAME_DETAIL';
      isValid = false;
    }
    if (!AppValidators.isValidLastName(this.user.lastName)) {
      this.errors['lastName'] = 'MESSAGES.INVALID_LASTNAME_DETAIL';
      isValid = false;
    }
    if (this.user.phoneNumber && !AppValidators.isValidMobile(this.user.phoneNumber)) {
      this.errors['phoneNumber'] = 'MESSAGES.INVALID_PHONE_DETAIL';
      isValid = false;
    }

    if (!isValid) {
      this.showToast('error', 'MESSAGES.VALIDATION_ERROR', 'MESSAGES.CHECK_FORM_ERRORS');
    }
    return isValid;
  }

  private validatePasswordForm(): boolean {
    this.securityErrors = {};
    let isValid = true;

    if (!this.securityForm.currentPassword) {
      this.securityErrors['currentPassword'] = 'MESSAGES.CURRENT_PWD_REQUIRED';
      isValid = false;
    }
    if (!AppValidators.isStrongPassword(this.securityForm.newPassword)) {
      this.securityErrors['newPassword'] = 'MESSAGES.WEAK_PASSWORD_DETAIL';
      isValid = false;
    }
    if (this.securityForm.currentPassword && this.securityForm.currentPassword === this.securityForm.newPassword) {
      this.securityErrors['newPassword'] = 'MESSAGES.PWD_SAME_DETAIL';
      isValid = false;
    }
    if (this.securityForm.newPassword !== this.securityForm.confirmPassword) {
      this.securityErrors['confirmPassword'] = 'MESSAGES.PWD_MISMATCH_DETAIL';
      isValid = false;
    }

    if (!isValid) {
      this.showToast('error', 'MESSAGES.VALIDATION_ERROR', 'MESSAGES.CHECK_FORM_ERRORS');
    }
    return isValid;
  }

  private showToast(severity: string, summaryKey: string, detailKey: string): void {
    this.messageService.add({ severity, summary: this.translate.instant(summaryKey), detail: this.translate.instant(detailKey) });
  }

  private showDirectToast(severity: string, summaryKey: string, directDetail: string): void {
    this.messageService.add({ severity, summary: this.translate.instant(summaryKey), detail: directDetail });
  }

  private parseFullName(user: any): { fName: string; mName: string; lName: string } {
    let fName = user.firstName || '';
    let mName = user.middleName || '';
    let lName = user.lastName || '';
    if (!fName && user.fullName) {
      const parts = user.fullName.trim().split(/\s+/);
      fName = parts[0] || '';
      lName = parts.slice(1).join(' ') || '';
    }
    return { fName, mName, lName };
  }

  /**
   * 🛡️ Resilient phone parser: Always guarantees the last 10 digits are the phone number
   */
  private parsePhoneNumber(raw: string): { code: string; phone: string } {
    const clean = (raw || '').replace(/\D/g, ''); // Strip all non-digits
    if (clean.length > 10) {
      const phone = clean.slice(-10); // Take exactly the last 10 digits
      const remainingCode = clean.slice(0, -10);
      return { code: `+${remainingCode}`, phone };
    }
    return { code: '+91', phone: clean };
  }
}