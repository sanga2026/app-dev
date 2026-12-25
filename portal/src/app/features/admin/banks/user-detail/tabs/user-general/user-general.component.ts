import {
  Component, Input, Output, EventEmitter,
  OnInit, OnChanges, SimpleChanges, OnDestroy,
  inject, ChangeDetectorRef, HostListener
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, Validators, ReactiveFormsModule, FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { Router, RouterModule } from '@angular/router';
import { MessageService } from 'primeng/api';
import { Subject, interval } from 'rxjs';
import { takeUntil, finalize, debounceTime } from 'rxjs/operators';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

import { AppValidators } from '../../../../../../core/utils/app-validators.util';
import { scrollToFirstInvalidField } from '../../../../../../core/utils/form-scroll.util';
import { DROPDOWN_OPTIONS } from '../../../../../../shared/constants/dropdown-options.constant';
import { roleTypeLabel } from '../../../../../../shared/utils/role-type-label.util';
import { HasPermissionDirective } from '../../../../../../shared/directives/has-permission.directive';
import { DigitsOnlyDirective } from '../../../../../../shared/directives/digits-only.directive';
import { AuthService } from '../../../../../auth/auth.service';
import { getFieldErrorMessage } from '../../../../../../shared/utils/validation.util';
import { RecordLockService } from '../../../../../../shared/services/record-lock.service';
import { RolePickerComponent, PickableRole } from '../../../../../../shared/components/users/role-picker/role-picker.component';
import { UserDutiesComponent } from '../../../../../../shared/components/users/user-duties/user-duties.component';
import { USER_DUTIES, dutyAllowed } from '../../../../../../shared/utils/user-duties.util';
import { levelForRole } from '../../../../../../shared/utils/can-manage-user.util';
import { permissionTally } from '../../../../../../shared/models/role.model';
import { CopyButtonComponent } from '../../../../../../shared/components/ui/copy-button/copy-button.component';
import { GlobalSettingsService } from '../../../../../../core/services/global-settings.service';
import { PlatformLanguageService, PlatformLanguage } from '../../../../../../core/services/platform-language.service';
import { AuditTrailComponent } from '../../../../../../shared/components/ui/audit-trail/audit-trail.component';
import { ButtonComponent } from '../../../../../../shared/components/ui/button/button.component';
import { ModalShellComponent } from '../../../../../../shared/components/ui/modal-shell/modal-shell.component';
import { SearchSelectComponent, SearchSelectOption } from '../../../../../../shared/components/ui/search-select/search-select.component';
import { TranslitPreviewComponent } from '../../../../../../shared/components/ui/translit-preview/translit-preview.component';
import { TransliterationService } from '../../../../../../core/services/transliteration.service';
import { collectLocalizedNames } from '../../../../../../shared/utils/transliterable-form.util';

/** Same closed field list as the user onboarding modal — see
 *  USER_LOCALIZABLE_NAME_FIELDS on the backend. */
const USER_TRANSLITERABLE_FIELDS = ['firstName', 'middleName', 'lastName'];

interface RoleOption {
  id: string;
  role: string;
  name: string;
  isSystemRole: boolean;
  isActive: boolean;
  bankId: string | null;
  permissions?: any;
}

// Mirrors RoleHierarchy.seniorLevelOf() / user-onboard-modal's SENIOR_LEVEL_OF
// — the "reports to" chain: Staff -> Branch Manager -> Bank Admin -> Platform Owner.
const SENIOR_LEVEL_OF: Record<string, string> = { L2: 'L1', L3: 'L2', L4: 'L3' };

@Component({
  selector: 'app-user-general',
  standalone: true,
  imports: [
    CommonModule, ReactiveFormsModule, FormsModule, TranslateModule, RouterModule,
    RolePickerComponent, UserDutiesComponent, HasPermissionDirective,
    DigitsOnlyDirective, CopyButtonComponent, AuditTrailComponent,
    ButtonComponent, ModalShellComponent, SearchSelectComponent,
    TranslitPreviewComponent,
  ],
  templateUrl: './user-general.component.html',
})
export class UserGeneralComponent implements OnInit, OnChanges, OnDestroy {
  @Input() user: any = null;
  @Input() bankId!: string;
  /** False for users this person may only view (head office / other branches for branch staff). */
  @Input() canManage = true;
  @Output() refreshData = new EventEmitter<void>();

  private http    = inject(HttpClient);
  private fb      = inject(FormBuilder);
  private cdr     = inject(ChangeDetectorRef);
  readonly translit = inject(TransliterationService);
  private messageService = inject(MessageService);
  private globalSettings = inject(GlobalSettingsService);
  private router  = inject(Router);
  private authService = inject(AuthService);
  private translate = inject(TranslateService);
  private recordLockService = inject(RecordLockService);
  private languageSvc = inject(PlatformLanguageService);
  private destroy$ = new Subject<void>();

  readonly roleTypeLabel = roleTypeLabel;

  public isEditing  = false;
  public isSaving   = false;
  public isDeleting = false;
  public isResettingPassword = false;
  public showDeleteModal = false;
  public showResetPasswordModal = false;
  public generatedTemporaryPassword: string | null = null;

  public editForm!: FormGroup;
  public availableRoles: RoleOption[] = [];
  public isLoadingRoles = false;

  public countryCodes = DROPDOWN_OPTIONS.COUNTRY_CODES;

  // Platform-managed (Platform Settings > Languages) — resolved against the
  // live list (not a hardcoded map) so a renamed/newly-added language never
  // goes stale on this page, same reasoning as bank-general's categoryLabel().
  public languages: PlatformLanguage[] = [];
  public get languageOptions(): SearchSelectOption[] {
    return this.languages.map((l) => ({ value: l.code, label: `${l.name} (${l.nativeName})` }));
  }
  public languageLabel(code: string | null | undefined): string {
    if (!code) return this.translate.instant('COMMON.NOT_AVAILABLE');
    const l = this.languages.find((x) => x.code === code);
    return l ? `${l.name} (${l.nativeName})` : code;
  }

  /** Derived from the CURRENT role selection in edit mode (bankId/branchId are
   * fixed — this form has no branch field), falling back to the loaded user's
   * own values when not in edit mode / before roles have loaded. */
  public get computedHierarchyLevel(): string | null {
    const roleId = this.editForm?.get('roleId')?.value;
    const role = this.availableRoles.find(r => r.id === roleId) ?? this.user?.role ?? null;
    return levelForRole(role, { bankId: this.user?.bankId ?? null, branchId: this.user?.branchId ?? null });
  }

  public get computedHierarchyLevelLabel(): string {
    const l = this.computedHierarchyLevel;
    return l ? this.translate.instant('USER_ROLES.LEVEL.' + l) : '';
  }

  /** Permissions switched on in this user's role (same count as the Roles page). */
  public get rolePermissionCount(): number | null {
    const p = this.user?.role?.permissions;
    if (!p) return null;
    return permissionTally(p, p?.hierarchy?.platformIdentity ? 'platform' : 'bank').granted;
  }

  /** Link to the role, for people who may see roles. */
  public get roleLink(): any[] | null {
    const id = this.user?.role?.id;
    return id && this.authService.hasPermission('roles', 'read') ? ['/roles', id] : null;
  }

  /** The role can be changed by someone who may list roles — never your own. */
  public get canChangeRole(): boolean {
    const me = this.authService.getUserProfile();
    return this.authService.hasPermission('roles', 'read') && me?.id !== this.user?.id;
  }

  /** Permissions of the role chosen in the form (or the current one). */
  public get selectedRolePermissions(): any {
    const id = this.editForm?.get('roleId')?.value;
    return this.availableRoles.find(r => r.id === id)?.permissions ?? this.user?.role?.permissions ?? null;
  }

  /** New role picked: ticks it can't back are switched off (the API refuses them otherwise). */
  public onRolePicked(role: PickableRole | null) {
    this.editForm.get('roleId')?.setValue(role?.id ?? '');
    this.editForm.get('roleId')?.markAsDirty();
    // Box cleared: keep the ticks until a new role is chosen.
    for (const d of role ? USER_DUTIES : []) {
      if (this.editForm.get(d.flag)?.value && !dutyAllowed(d, role?.permissions)) this.editForm.get(d.flag)?.setValue(false);
    }
    this.cdr.detectChanges();
  }

  /** "Reports To" is always within the same bank (enforced server-side by
   * validateReportsTo), so the viewed user's own bankId is always correct
   * for the manager too — only branchId (bank-level Bank Admin vs. a
   * specific branch's manager) needs to come from reportsToUser itself. */
  public get reportsToLink(): any[] | null {
    const manager = this.user?.reportsToUser;
    if (!manager?.id || !this.bankId) return null;
    return manager.branchId
      ? ['/banks', this.bankId, 'branches', manager.branchId, 'staff', manager.id]
      : ['/banks', this.bankId, 'users', manager.id];
  }

  // ── Reports-To autocomplete (who this user's manager is) ────────────────────
  public resolvedReportsTo:      any = null;  // { id, firstName, lastName, username, role }
  public reportsToQuery           = '';
  public reportsToSuggestions: any[] = [];
  public showReportsToDropdown    = false;
  public isSearchingReportsTo     = false;
  private reportsToSearch$        = new Subject<string>();

  @HostListener('document:click', ['$event'])
  onDocumentClick(e: MouseEvent) {
    const t = e.target as HTMLElement;
    if (!t.closest('.reportsto-autocomplete')) { this.showReportsToDropdown = false; this.cdr.markForCheck(); }
  }

  public onReportsToQueryChange(q: string) {
    this.reportsToQuery = q;
    if (this.resolvedReportsTo) this.resolvedReportsTo = null;
    this.reportsToSearch$.next(q.length >= 2 ? q : '');
  }

  /** Focus shows the people this user can report to, before typing. */
  public onReportsToFocus() { this.reportsToSearch$.next(this.reportsToQuery.length >= 2 && !this.resolvedReportsTo ? this.reportsToQuery : ''); }

  public get reportsToRequiredLevel(): string | null {
    const level = this.computedHierarchyLevel;
    return level ? (SENIOR_LEVEL_OF[level] ?? null) : null;
  }

  public get reportsToRequired(): boolean {
    const level = this.computedHierarchyLevel;
    return !!level && level !== 'L1';
  }

  private _searchReportsTo(q: string) {
    if (!this.bankId) return;
    const level = this.reportsToRequiredLevel;
    if (!level) return; // L1 subjects have nobody senior to report to
    this.isSearchingReportsTo  = true;
    this.showReportsToDropdown = true;
    const limit = this.globalSettings.getSearchSuggestionsLimit();
    this.http.get<any>(`/banks/${this.bankId}/users?search=${encodeURIComponent(q)}&limit=${limit}&offset=0&isManager=true&hierarchyLevel=${level}`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isSearchingReportsTo = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => {
          const all: any[] = r.data || r || [];
          // A user can't be their own manager
          this.reportsToSuggestions = all.filter(u => u.id !== this.user?.id);
          this.cdr.detectChanges();
        },
      });
  }

  public selectReportsTo(candidate: any) {
    this.resolvedReportsTo     = candidate;
    this.reportsToQuery        = `${candidate.firstName} ${candidate.lastName}`.trim();
    this.reportsToSuggestions  = [];
    this.showReportsToDropdown = false;
    this.cdr.detectChanges();
  }

  public clearReportsTo() {
    this.resolvedReportsTo = null;
    this.reportsToQuery    = '';
    this.cdr.detectChanges();
  }

  ngOnInit() {
    this.initForm();
    // Roles are only needed for the edit-mode dropdown (and that button is itself
    // gated behind users:update) — don't eagerly fetch /roles for every viewer,
    // since read-only viewers (e.g. Branch Staff) may lack roles:read entirely.

    // Needed for both the view-mode display (languageLabel()) and the
    // edit-mode picker, so fetched unconditionally (unlike roles, this has
    // no permission gate — same public-GET reasoning as everywhere else
    // PlatformLanguageService is used).
    this.languageSvc.getAll().pipe(takeUntil(this.destroy$))
      .subscribe({ next: (langs) => { this.languages = langs; this.cdr.markForCheck(); } });

    this.reportsToSearch$.pipe(debounceTime(300), takeUntil(this.destroy$))
      .subscribe(q => this._searchReportsTo(q));

    // Keep the edit lock alive while the form stays open.
    interval(180_000).pipe(takeUntil(this.destroy$)).subscribe(() => {
      if (this.isEditing && this.user?.id) {
        this.recordLockService.heartbeat('users', this.user.id, `${this.user?.firstName} ${this.user?.lastName}`.trim())
          .pipe(takeUntil(this.destroy$))
          .subscribe({ error: () => {} });
      }
    });
  }

  ngOnChanges(changes: SimpleChanges) {
    if (changes['user'] && this.user && this.isEditing) {
      this.populateForm();
    }
  }

  ngOnDestroy() {
    if (this.isEditing && this.user?.id) {
      this.recordLockService.release('users', this.user.id).subscribe({ error: () => {} });
    }
    this.destroy$.next();
    this.destroy$.complete();
  }

  private initForm() {
    this.editForm = this.fb.group({
      firstName:  ['', [Validators.required, Validators.pattern(AppValidators.FIRST_NAME_REGEX), Validators.maxLength(100)]],
      middleName: ['', [Validators.pattern(AppValidators.MIDDLE_NAME_REGEX), Validators.maxLength(100)]],
      lastName:   ['', [Validators.required, Validators.pattern(AppValidators.LAST_NAME_REGEX), Validators.maxLength(100)]],
      email:      ['', [Validators.pattern(AppValidators.EMAIL_REGEX), Validators.maxLength(100)]],
      phoneCode:  ['+91', Validators.required],
      phone:      ['', [Validators.required, Validators.pattern(AppValidators.MOBILE_REGEX)]],
      language:   ['', Validators.required],
      roleId:     ['', Validators.required],
      isLoanApprover: [false],
      isKycApprover: [false],
      isVoucherApprover: [false],
      isAdjustmentApprover: [false],
      isPigmyCollector: [false],
      isManager: [false],
    });
  }

  // Tracks which bank the currently-loaded availableRoles belongs to, so
  // navigating (via SPA routing, no full reload) into a user from a DIFFERENT
  // bank always triggers a refetch instead of silently reusing a stale list —
  // a stale list has no entry matching the new user's roleId, which makes the
  // dropdown render blank even though the form's underlying value is correct.
  private rolesLoadedForBankId: string | null = null;

  public fetchRoles() {
    // Viewers without roles:read (e.g. Branch Staff editing their own basic profile)
    // simply can't reassign a role — skip the call rather than surfacing an error.
    if (!this.authService.hasPermission('roles', 'read')) return;
    this.isLoadingRoles = true;
    // Platform-level users (no bankId — e.g. another Platform Owner) fetch the
    // global/system role templates instead of a bank-scoped list.
    const url = this.bankId ? `/roles?bankId=${this.bankId}` : `/roles`;
    this.http.get<any>(url)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingRoles = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (res) => {
          const raw: RoleOption[] = res.data || res || [];
          // Every active staff role; the picker locks the ones this person may not give.
          this.availableRoles = raw.filter(r => r.isActive !== false && r.role !== 'CUSTOMER');
          this.rolesLoadedForBankId = this.bankId;
          // The current user's own role might not be in this canonical list yet
          // if it was pre-seeded synchronously in populateForm() — re-seed once
          // more now so nothing gets dropped by the freshly-fetched array.
          this.seedCurrentRoleIntoOptions();
          // Only one role to choose → choose it (never replaces a role already set).
          const roleCtrl = this.editForm?.get('roleId');
          if (roleCtrl && !roleCtrl.value && this.availableRoles.length === 1) {
            roleCtrl.setValue(this.availableRoles[0].id);
          }
          this.cdr.detectChanges();
        },
        error: (err) => this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('USER_DETAIL.GENERAL.TOASTS.ROLES_LOAD_FAILED') })
      });
  }

  /**
   * Guarantees the role dropdown always has a matching entry for the current
   * user's role, even before/without the /roles fetch completing — otherwise
   * PrimeNG's dropdown has nothing to match the already-correct roleId against
   * and renders blank for the entire loading window (or indefinitely, if the
   * viewer lacks roles:read and fetchRoles() never runs at all).
   */
  private seedCurrentRoleIntoOptions() {
    const role = this.user?.role;
    if (!role?.id) return;
    if (this.availableRoles.some(r => r.id === role.id)) return;
    this.availableRoles = [
      { id: role.id, role: role.role ?? this.user.roleType, name: role.name, isSystemRole: role.isSystemRole !== false, isActive: true, bankId: role.bankId ?? null, permissions: role.permissions },
      ...this.availableRoles,
    ];
  }

  public toggleEditMode() {
    const displayName = `${this.user?.firstName} ${this.user?.lastName}`.trim();
    this.recordLockService.acquire('users', this.user.id, displayName, this.bankId)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: () => {
          this.isEditing = true;
          // Branch staff names follow their branch's data entry setting;
          // bank-level staff (no branch) are kept in English only.
          this.translit.useBranch(this.user?.branchId ?? null);
          this.populateForm();
          // Always refetch when entering edit for a different bank than whatever
          // availableRoles was last loaded for — SPA navigation between two users'
          // detail pages reuses this component instance without recreating it, so a
          // stale, previous-bank roles list would otherwise persist indefinitely.
          if (this.rolesLoadedForBankId !== this.bankId) this.fetchRoles();
          this.cdr.detectChanges();
        },
        error: (err) => this.messageService.add({
          severity: 'error',
          summary: this.translate.instant('COMMON.ERROR'),
          detail: err?.error?.message || this.translate.instant('USER_DETAIL.GENERAL.TOASTS.ROLES_LOAD_FAILED'),
        }),
      });
  }

  private populateForm() {
    if (!this.user) return;

    this.seedCurrentRoleIntoOptions();

    let phone = this.user.phoneNumber || this.user.phone || '';
    let phoneCode = '+91';
    // Strip common dial codes to extract bare number
    for (const code of ['+91', '+1', '+44', '+971', '+65', '+61']) {
      if (phone.startsWith(code)) {
        phoneCode = code;
        phone = phone.substring(code.length);
        break;
      }
    }

    // Find the role by id or role slug
    const currentRoleId = this.user.role?.id
      || this.availableRoles.find(r => r.role === (this.user.role?.role || this.user.roleType))?.id
      || '';

    // Legacy accounts created before this feature shipped have no
    // preferences.language yet — fall back to the platform default rather
    // than leaving the mandatory field blank (which would force a save to
    // fail for an otherwise-unrelated edit).
    const currentLanguage = this.user.preferences?.language
      || this.languages.find(l => l.isDefault)?.code
      || '';

    this.editForm.patchValue({
      firstName:  this.user.firstName  || '',
      middleName: this.user.middleName || '',
      lastName:   this.user.lastName   || '',
      email:      this.user.email      || '',
      phoneCode,
      phone,
      language: currentLanguage,
      roleId: currentRoleId,
      isLoanApprover: !!this.user.isLoanApprover,
      isKycApprover: !!this.user.isKycApprover,
      isVoucherApprover: !!this.user.isVoucherApprover,
      isAdjustmentApprover: !!this.user.isAdjustmentApprover,
      isPigmyCollector: !!this.user.isPigmyCollector,
      isManager: !!this.user.isManager,
    });

    if (this.user.reportsToUser) {
      this.resolvedReportsTo = this.user.reportsToUser;
      this.reportsToQuery    = `${this.user.reportsToUser.firstName} ${this.user.reportsToUser.lastName}`.trim();
    } else {
      this.resolvedReportsTo = null;
      this.reportsToQuery    = '';
    }
    this.reportsToSuggestions = [];
  }

  public cancelEditMode() {
    this.isEditing = false;
    this.editForm.reset();
    this.resolvedReportsTo = null;
    this.reportsToQuery = '';
    this.recordLockService.release('users', this.user.id).pipe(takeUntil(this.destroy$)).subscribe({ error: () => {} });
  }

  /** The user's own name in the clerk's script, to be saved alongside what
   *  was typed — see BanksComponent.localizedNames() for the same pattern
   *  (editForm here is flat, so no dotted-path remapping is needed). */
  private localizedNames(): Record<string, Record<string, string>> | null {
    return collectLocalizedNames(this.translit, this.editForm, USER_TRANSLITERABLE_FIELDS);
  }

  public saveDetails() {
    if (this.editForm.invalid) {
      this.editForm.markAllAsTouched();
      this.cdr.detectChanges();
      scrollToFirstInvalidField(document.body);
      return;
    }

    this.isSaving = true;
    const vals = this.editForm.getRawValue();
    const selectedRole = this.availableRoles.find(r => r.id === vals.roleId);

    const payload = {
      firstName:   vals.firstName.trim(),
      middleName:  vals.middleName?.trim() || null,
      lastName:    vals.lastName.trim(),
      email:       vals.email?.trim() || null,
      phoneNumber: `${vals.phoneCode}${vals.phone.trim()}`,
      roleId:      vals.roleId,
      roleType:    selectedRole?.role ?? null,
      reportsToUserId: this.resolvedReportsTo?.id ?? null,
      localizedNames: this.localizedNames() ?? undefined,
      isLoanApprover: !!vals.isLoanApprover,
      isKycApprover: !!vals.isKycApprover,
      isVoucherApprover: !!vals.isVoucherApprover,
      isAdjustmentApprover: !!vals.isAdjustmentApprover,
      isPigmyCollector: !!vals.isPigmyCollector,
      isManager: !!vals.isManager,
      // Merged into the existing preferences server-side (see
      // UsersService.update()'s "SAFE JSON PREFERENCES MERGE") — doesn't
      // disturb theme/dashboard-layout/notification settings this admin
      // form never touches.
      preferences: { language: vals.language },
    };

    // Platform-level users (no bankId — e.g. another Platform Owner) have no bank
    // to scope the URL to; fall back to the global update route, same pattern
    // already used by resetPassword() below.
    const saveUrl = this.bankId
      ? `/banks/${this.bankId}/users/${this.user.id}/update`
      : `/users/${this.user.id}`;

    this.http.patch(saveUrl, payload)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isSaving = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (res: any) => {
          this.messageService.add({ severity: 'success', summary: this.translate.instant('COMMON.SUCCESS'), detail: res.message || this.translate.instant('USER_DETAIL.GENERAL.TOASTS.PROFILE_UPDATED') });
          this.isEditing = false;
          this.refreshData.emit();
        },
        error: (err) => {
          const msg = Array.isArray(err.error?.message) ? err.error.message[0] : err.error?.message;
          this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: msg || this.translate.instant('USER_DETAIL.GENERAL.TOASTS.UPDATE_FAILED') });
        }
      });
  }

  public confirmDelete() { this.showDeleteModal = true; }

  public openResetPasswordModal() {
    this.generatedTemporaryPassword = null;
    this.showResetPasswordModal = true;
  }

  public resetPassword() {
    if (!this.user?.id) return;
    this.isResettingPassword = true;
    const url = this.bankId
      ? `/banks/${this.bankId}/users/${this.user.id}/reset-password`
      : `/users/${this.user.id}/reset-password`;

    this.http.patch(url, {})
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isResettingPassword = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (res: any) => {
          this.generatedTemporaryPassword = res?.data?.temporaryPassword || null;
          this.messageService.add({ severity: 'success', summary: this.translate.instant('COMMON.SUCCESS'), detail: res.message || this.translate.instant('USER_DETAIL.GENERAL.TOASTS.TEMP_PASSWORD_GENERATED') });
        },
        error: (err) => {
          const msg = Array.isArray(err.error?.message) ? err.error.message[0] : err.error?.message;
          this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: msg || this.translate.instant('USER_DETAIL.GENERAL.TOASTS.RESET_PASSWORD_FAILED') });
        },
      });
  }

  public executeDelete() {
    this.isDeleting = true;
    // Platform-level users (no bankId) have no bank-scoped route or bank
    // detail page to fall back to — use the global delete route and return
    // to the Manage Users list instead.
    const deleteUrl = this.bankId
      ? `/banks/${this.bankId}/users/${this.user.id}/delete`
      : `/users/${this.user.id}`;

    this.http.delete(deleteUrl)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isDeleting = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: () => {
          this.messageService.add({ severity: 'success', summary: this.translate.instant('COMMON.SUCCESS'), detail: this.translate.instant('USER_DETAIL.GENERAL.TOASTS.ACCESS_REVOKED') });
          this.showDeleteModal = false;
          setTimeout(() => this.router.navigate(this.bankId ? ['/banks', this.bankId] : ['/users']), 1000);
        },
        error: (err) => this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err.error?.message || this.translate.instant('USER_DETAIL.GENERAL.TOASTS.DELETE_FAILED') })
      });
  }

  public isInvalid(field: string): boolean {
    const ctrl = this.editForm.get(field);
    return !!(ctrl?.invalid && (ctrl.dirty || ctrl.touched));
  }

  public errorMsg(field: string, label: string): string {
    const ctrl = this.editForm.get(field);
    if (!ctrl?.errors) return '';
    if (ctrl.errors['pattern'] && !ctrl.errors['required']) {
      if (field === 'phone') return this.translate.instant('VALIDATION.INVALID_MOBILE');
      return this.translate.instant('VALIDATION.INVALID_FORMAT');
    }
    return getFieldErrorMessage(ctrl, label, this.translate);
  }
}
