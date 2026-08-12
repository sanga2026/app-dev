import {
  Component, OnInit, OnDestroy, OnChanges, SimpleChanges,
  Input, Output, EventEmitter, inject, ChangeDetectorRef, HostListener
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, Validators, ReactiveFormsModule, FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { Subject } from 'rxjs';
import { takeUntil, finalize, debounceTime, distinctUntilChanged } from 'rxjs/operators';
import { MessageService } from 'primeng/api';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

import { AppValidators } from '../../../../core/utils/app-validators.util';
import { SecurityUtils } from '../../../../core/utils/security.util';
import { DROPDOWN_OPTIONS } from '../../../../shared/constants/dropdown-options.constant';
import { AuthService } from '../../../../features/auth/auth.service';
import { scrollToFirstInvalidField } from '../../../../core/utils/form-scroll.util';
import { roleTypeLabel } from '../../../../shared/utils/role-type-label.util';
import { DigitsOnlyDirective } from '../../../../shared/directives/digits-only.directive';
import { getFieldErrorMessage } from '../../../utils/validation.util';
import { GlobalSettingsService } from '../../../../core/services/global-settings.service';
import { PlatformLanguageService, PlatformLanguage } from '../../../../core/services/platform-language.service';

/**
 * Mirrors api/src/common/utils/role-hierarchy.util.ts's RANK table — kept in
 * sync manually since the two run in different runtimes. Only used here to
 * hide roles the current viewer has no authority to assign (the actual
 * enforcement is server-side in RoleHierarchy.assertCanCreate); unrecognized
 * (bank-custom) slugs default to the lowest rank, same as the backend.
 */
const CLIENT_ROLE_RANK: Record<string, number> = {
  SUPER_ADMIN: 4,
  BANK_ADMIN: 3,
  BRANCH_MANAGER: 2,
  LOAN_OFFICER: 1,
  KYC_OFFICER: 1,
  AUDITOR: 1,
  STAFF: 1,
  CUSTOMER: 0,
};

// Mirrors RoleHierarchy.seniorLevelOf() — the exact "who reports to whom"
// chain: Staff -> Branch Manager -> Bank Admin -> Super Admin. L1 has no
// entry (top of the chart, nobody to report to), matching the backend's
// mandatory-unless-L1 rule.
const SENIOR_LEVEL_OF: Record<string, string> = { L2: 'L1', L3: 'L2', L4: 'L3' };

const HIERARCHY_LEVEL_LABELS: Record<string, string> = {
  L1: 'Platform Owner', L2: 'Bank Owner', L3: 'Branch Manager', L4: 'Branch Staff',
};

/**
 * Client-side mirror of RoleHierarchy.computeLevel() — hierarchyLevel is NOT
 * a field the user picks; it's purely a derived fact of bankId/branchId (+
 * role, for the L3-manager-vs-L4-staff split). Used here only for UX (Reports
 * To search filtering, a read-only preview badge) — the server recomputes
 * and enforces the real value independently.
 */
function computeClientHierarchyLevel(
  bankId: string | null | undefined,
  branchId: string | null | undefined,
  role: string | null | undefined,
): string | null {
  if (!role) return null;
  if (!bankId && !branchId) return 'L1';
  if (bankId && !branchId) return 'L2';
  return role === 'BRANCH_MANAGER' ? 'L3' : 'L4';
}

import { DropdownModule } from 'primeng/dropdown';
import { ButtonComponent } from '../../ui/button/button.component';
import { ModalShellComponent } from '../../ui/modal-shell/modal-shell.component';

interface RoleOption {
  id: string; role: string; name: string;
  isSystemRole: boolean; isActive: boolean; bankId: string | null;
}

@Component({
  selector: 'app-user-onboard-modal',
  standalone: true,
  imports: [
    CommonModule, ReactiveFormsModule, FormsModule,
    TranslateModule, DropdownModule, DigitsOnlyDirective, ButtonComponent, ModalShellComponent,
  ],
  templateUrl: './user-onboard-modal.component.html',
})
export class UserOnboardModalComponent implements OnInit, OnDestroy, OnChanges {

  // When bankId is passed → bank is pre-selected (user is being created under a bank)
  // When branchId is passed → both bank + branch are pre-selected (branch-level user)
  // When neither is passed → Super Admin can search and pick any bank/branch
  @Input() visible = false;
  @Input() bankId?: string;       // optional — auto-fills bank when provided
  @Input() branchId?: string;     // optional — auto-fills branch when provided
  @Input() modalContext: 'ADMIN' | 'STAFF' = 'ADMIN';

  @Output() visibleChange = new EventEmitter<boolean>();
  @Output() onUserCreated = new EventEmitter<any>();

  private fb   = inject(FormBuilder);
  private http = inject(HttpClient);
  private msg  = inject(MessageService);
  private translate = inject(TranslateService);
  private cdr  = inject(ChangeDetectorRef);
  private globalSettings = inject(GlobalSettingsService);
  private authService = inject(AuthService);
  private languageSvc = inject(PlatformLanguageService);
  private destroy$ = new Subject<void>();
  readonly roleTypeLabel = roleTypeLabel;

  public userForm!: FormGroup;
  public isSubmitting   = false;
  public isLoadingRoles = false;
  public showPassword   = false;
  public availableRoles: RoleOption[] = [];
  public countryCodes = DROPDOWN_OPTIONS.COUNTRY_CODES;
  public languages: PlatformLanguage[] = [];

  // ── Derived hierarchy level (read-only preview — see computeClientHierarchyLevel) ──
  public get effectiveBankId(): string | null {
    return (this.isBankLocked ? this.bankId : this.resolvedBank?.id) ?? null;
  }
  public get effectiveBranchId(): string | null {
    return (this.isBranchLocked ? this.branchId : this.resolvedBranch?.id) ?? null;
  }
  public get selectedRoleSlug(): string | null {
    const roleId = this.userForm?.get('roleId')?.value;
    return this.availableRoles.find(r => r.id === roleId)?.role ?? null;
  }
  public get computedHierarchyLevel(): string | null {
    return computeClientHierarchyLevel(this.effectiveBankId, this.effectiveBranchId, this.selectedRoleSlug);
  }
  public get computedHierarchyLevelLabel(): string {
    const level = this.computedHierarchyLevel;
    return level ? `${level} — ${HIERARCHY_LEVEL_LABELS[level] ?? ''}` : '';
  }

  // ── Resolved scoping (from search or from @Input) ──────────────────────────
  public resolvedBank:   any = null;   // { id, name, ifscPrefix }
  public resolvedBranch: any = null;   // { id, name, branchCode }

  // ── Bank autocomplete ──────────────────────────────────────────────────────
  public bankQuery             = '';
  public bankSuggestions:  any[] = [];
  public showBankDropdown      = false;
  public isSearchingBank       = false;
  public isBankLocked          = false;  // true when bankId was passed as @Input
  private bankSearch$          = new Subject<string>();

  // ── Branch autocomplete ────────────────────────────────────────────────────
  public branchQuery             = '';
  public branchSuggestions:  any[] = [];
  public showBranchDropdown      = false;
  public isSearchingBranch       = false;
  public isBranchLocked          = false; // true when branchId was passed as @Input

  private branchSearch$          = new Subject<string>();

  // ── Reports-To autocomplete (optional — who this new user's manager is) ────
  public resolvedReportsTo:      any = null;  // { id, firstName, lastName, username, role }
  public reportsToQuery           = '';
  public reportsToSuggestions: any[] = [];
  public showReportsToDropdown    = false;
  public isSearchingReportsTo     = false;
  private reportsToSearch$        = new Subject<string>();

  // Close dropdowns on outside click
  @HostListener('document:click', ['$event'])
  onDocumentClick(e: MouseEvent) {
    const t = e.target as HTMLElement;
    if (!t.closest('.bank-autocomplete'))   { this.showBankDropdown   = false; }
    if (!t.closest('.branch-autocomplete')) { this.showBranchDropdown = false; }
    if (!t.closest('.reportsto-autocomplete')) { this.showReportsToDropdown = false; this.reportsToTouched = true; }
    this.cdr.detectChanges();
  }

  ngOnInit() {
    this.initForm();
    this.wireSearchStreams();
    // Default language is mandatory (see USER_ONBOARD_MODAL.LANGUAGE_LABEL) —
    // pre-select the platform's own default once the list loads, same as a
    // brand-new user would get if nobody ever touched this field, but the
    // admin creating this account can still override it before submitting.
    this.languageSvc.getAll().pipe(takeUntil(this.destroy$)).subscribe({
      next: (langs) => {
        this.languages = langs;
        const current = this.userForm.get('language')?.value;
        if (!current) {
          const def = langs.find(l => l.isDefault) ?? langs[0];
          if (def) this.userForm.patchValue({ language: def.code });
        }
        this.cdr.detectChanges();
      },
    });
  }

  ngOnChanges(changes: SimpleChanges) {
    if (changes['visible']?.currentValue === true) {
      this.resetScopingState();
      this.applyInputScoping();
    }
  }

  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  // ── Init ──────────────────────────────────────────────────────────────────

  private initForm() {
    this.userForm = this.fb.group({
      firstName:  ['', [Validators.required, Validators.pattern(AppValidators.FIRST_NAME_REGEX), Validators.maxLength(100)]],
      middleName: ['', [Validators.pattern(AppValidators.MIDDLE_NAME_REGEX), Validators.maxLength(100)]],
      lastName:   ['', [Validators.required, Validators.pattern(AppValidators.LAST_NAME_REGEX), Validators.maxLength(100)]],
      email:      ['', [Validators.pattern(AppValidators.EMAIL_REGEX), Validators.maxLength(100)]],
      phoneCode:  ['+91', Validators.required],
      phone:      ['', [Validators.required, Validators.pattern(AppValidators.MOBILE_REGEX)]],
      language:   ['', Validators.required],
      roleId:     ['', Validators.required],
      password:   ['', [Validators.required, Validators.pattern(AppValidators.PASSWORD_REGEX), Validators.maxLength(25)]],
      isLoanApprover: [false],
      isKycApprover:  [false],
      isManager:      [false],
    });

    // Reports-To's required senior level depends on the derived hierarchy
    // level (see computedHierarchyLevel) — clear any stale pick whenever the
    // role changes so a Staff-tier manager can't survive a switch to Branch
    // Manager tier (which needs a Bank Admin instead).
    this.userForm.get('roleId')?.valueChanges.subscribe(() => this.onScopeOrRoleChanged());
  }

  /** Re-syncs Reports-To + the isManager default whenever role/bank/branch — and
   * therefore the derived hierarchy level — changes. */
  private onScopeOrRoleChanged(): void {
    this.clearReportsTo();
    this.reportsToTouched = false;
    const level = this.computedHierarchyLevel;
    // Sensible default, not a hard rule — L1/L2/L3 tiers usually DO manage
    // the tier below (and need isManager=true to ever be pickable as someone's
    // "Reports To"), L4 usually doesn't. Admin can still override before submitting.
    this.userForm.get('isManager')?.setValue(level === 'L1' || level === 'L2' || level === 'L3');
  }

  // ── Reports-To requirement (mandatory unless L1 — top of the org chart) ───

  public reportsToTouched = false;

  public get reportsToRequiredLevel(): string | null {
    const level = this.computedHierarchyLevel;
    return level ? (SENIOR_LEVEL_OF[level] ?? null) : null;
  }

  public get reportsToRequired(): boolean {
    const level = this.computedHierarchyLevel;
    return !!level && level !== 'L1';
  }

  public get reportsToInvalid(): boolean {
    return this.reportsToRequired && !this.resolvedReportsTo && this.reportsToTouched;
  }

  private wireSearchStreams() {
    this.bankSearch$.pipe(debounceTime(300), distinctUntilChanged(), takeUntil(this.destroy$))
      .subscribe(q => this._searchBanks(q));

    this.branchSearch$.pipe(debounceTime(300), distinctUntilChanged(), takeUntil(this.destroy$))
      .subscribe(q => this._searchBranches(q));

    this.reportsToSearch$.pipe(debounceTime(300), distinctUntilChanged(), takeUntil(this.destroy$))
      .subscribe(q => this._searchReportsTo(q));
  }

  /** Called on every modal open — resolves scoping from @Inputs */
  private applyInputScoping() {
    if (this.bankId) {
      // Bank was provided → lock it, fetch its name
      this.isBankLocked = true;
      this.http.get<any>(`/banks/${this.bankId}`)
        .pipe(takeUntil(this.destroy$))
        .subscribe({
          next: (res) => {
            this.resolvedBank = res.data ?? res;
            this.bankQuery    = this.resolvedBank.name;
            this.fetchRoles(this.bankId!);
            this.cdr.detectChanges();
          },
        });
    } else {
      this.isBankLocked = false;
      this.fetchRoles(); // load global/system roles when no bank context
    }

    if (this.branchId && this.bankId) {
      // Branch was provided → lock it, fetch its name
      this.isBranchLocked = true;
      this.http.get<any>(`/banks/${this.bankId}/branches/${this.branchId}`)
        .pipe(takeUntil(this.destroy$))
        .subscribe({
          next: (res) => {
            this.resolvedBranch = res.data ?? res;
            this.branchQuery    = this.resolvedBranch.name;
            this.cdr.detectChanges();
          },
        });
    } else {
      this.isBranchLocked = false;
    }
  }

  private resetScopingState() {
    this.resolvedBank     = null;
    this.resolvedBranch   = null;
    this.bankQuery        = '';
    this.branchQuery      = '';
    this.bankSuggestions  = [];
    this.branchSuggestions= [];
    this.showBankDropdown = false;
    this.showBranchDropdown = false;
    this.availableRoles   = [];
    const defaultLangCode = this.languages.find(l => l.isDefault)?.code ?? this.languages[0]?.code ?? '';
    this.userForm?.reset({ phoneCode: '+91', language: defaultLangCode, roleId: '', isLoanApprover: false, isKycApprover: false, isManager: false });
    this.showPassword = false;
    this.resolvedReportsTo    = null;
    this.reportsToQuery       = '';
    this.reportsToSuggestions = [];
    this.showReportsToDropdown = false;
    this.reportsToTouched     = false;
  }

  // ── Bank search ────────────────────────────────────────────────────────────

  public onBankQueryChange(q: string) {
    this.bankQuery = q;
    if (this.resolvedBank) { this.resolvedBank = null; this.resolvedBranch = null; this.branchQuery = ''; this.availableRoles = []; }
    if (!q || q.length < 2) { this.bankSuggestions = []; this.showBankDropdown = false; this.cdr.detectChanges(); return; }
    this.bankSearch$.next(q);
  }

  private _searchBanks(q: string) {
    this.isSearchingBank  = true;
    this.showBankDropdown = true;
    const limit = this.globalSettings.getSearchSuggestionsLimit();
    this.http.get<any>(`/banks?search=${encodeURIComponent(q)}&limit=${limit}&offset=0`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isSearchingBank = false; this.cdr.detectChanges(); }))
      .subscribe({ next: (r) => { this.bankSuggestions = r.data || r || []; this.cdr.detectChanges(); } });
  }

  public selectBank(bank: any) {
    this.resolvedBank       = bank;
    this.bankQuery          = bank.name;
    this.bankSuggestions    = [];
    this.showBankDropdown   = false;
    // Reset branch + reports-to when bank changes — both were scoped to the old bank
    this.resolvedBranch     = null;
    this.branchQuery        = '';
    this.branchSuggestions  = [];
    this.resolvedReportsTo    = null;
    this.reportsToQuery       = '';
    this.reportsToSuggestions = [];
    this.userForm.patchValue({ roleId: '' });
    this.fetchRoles(bank.id);
    this.cdr.detectChanges();
  }

  public clearBank() {
    this.resolvedBank = null; this.bankQuery = '';
    this.resolvedBranch = null; this.branchQuery = '';
    this.resolvedReportsTo = null; this.reportsToQuery = '';
    this.availableRoles = []; this.userForm.patchValue({ roleId: '' });
    this.cdr.detectChanges();
  }

  // ── Branch search ──────────────────────────────────────────────────────────

  public onBranchQueryChange(q: string) {
    this.branchQuery = q;
    if (this.resolvedBranch) this.resolvedBranch = null;
    if (!q || q.length < 2 || !this.resolvedBank) {
      this.branchSuggestions = []; this.showBranchDropdown = false; this.cdr.detectChanges(); return;
    }
    this.branchSearch$.next(q);
  }

  private _searchBranches(q: string) {
    if (!this.resolvedBank) return;
    this.isSearchingBranch  = true;
    this.showBranchDropdown = true;
    const limit = this.globalSettings.getSearchSuggestionsLimit();
    this.http.get<any>(`/banks/${this.resolvedBank.id}/branches?search=${encodeURIComponent(q)}&limit=${limit}&offset=0`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isSearchingBranch = false; this.cdr.detectChanges(); }))
      .subscribe({ next: (r) => { this.branchSuggestions = r.data || r || []; this.cdr.detectChanges(); } });
  }

  public selectBranch(branch: any) {
    this.resolvedBranch       = branch;
    this.branchQuery          = branch.name;
    this.branchSuggestions    = [];
    this.showBranchDropdown   = false;
    this.onScopeOrRoleChanged();
    this.cdr.detectChanges();
  }

  public clearBranch() {
    this.resolvedBranch = null; this.branchQuery = '';
    this.onScopeOrRoleChanged();
    this.cdr.detectChanges();
  }

  // ── Reports-To search (mandatory unless L1 — same-bank users only) ─────────

  public get reportsToSearchDisabled(): boolean {
    if (!this.isBankLocked && !this.resolvedBank) return true;
    // Nothing to search until a role is chosen — the derived hierarchy level
    // (and therefore the required senior tier filter) isn't known yet.
    return !this.computedHierarchyLevel;
  }

  public onReportsToQueryChange(q: string) {
    this.reportsToQuery = q;
    if (this.resolvedReportsTo) this.resolvedReportsTo = null;
    if (!q || q.length < 2 || this.reportsToSearchDisabled) {
      this.reportsToSuggestions = []; this.showReportsToDropdown = false; this.cdr.detectChanges(); return;
    }
    this.reportsToSearch$.next(q);
  }

  private _searchReportsTo(q: string) {
    const effectiveBankId = this.isBankLocked ? this.bankId : this.resolvedBank?.id;
    if (!effectiveBankId) return;
    const level = this.reportsToRequiredLevel;
    if (!level) return; // L1 subjects have nobody senior to report to
    this.isSearchingReportsTo  = true;
    this.showReportsToDropdown = true;
    const limit = this.globalSettings.getSearchSuggestionsLimit();
    this.http.get<any>(`/banks/${effectiveBankId}/users?search=${encodeURIComponent(q)}&limit=${limit}&offset=0&isManager=true&hierarchyLevel=${level}`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isSearchingReportsTo = false; this.cdr.detectChanges(); }))
      .subscribe({ next: (r) => { this.reportsToSuggestions = r.data || r || []; this.cdr.detectChanges(); } });
  }

  public selectReportsTo(user: any) {
    this.resolvedReportsTo    = user;
    this.reportsToQuery       = `${user.firstName} ${user.lastName}`.trim();
    this.reportsToSuggestions = [];
    this.showReportsToDropdown = false;
    this.cdr.detectChanges();
  }

  public clearReportsTo() {
    this.resolvedReportsTo = null; this.reportsToQuery = '';
    this.cdr.detectChanges();
  }

  // ── Roles ──────────────────────────────────────────────────────────────────

  public fetchRoles(bankId?: string) {
    this.isLoadingRoles = true;
    const url = bankId ? `/roles?bankId=${bankId}` : `/roles`;
    this.http.get<any>(url)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingRoles = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (res) => {
          const raw: RoleOption[] = res.data || res || [];
          // A platform-scoped viewer (hierarchyLevel L1) may onboard any role
          // (including another platform-level one); everyone else can only be
          // offered roles at their own rank or below — matches
          // RoleHierarchy.assertCanCreate on the backend, so the picker never
          // dangles an option the server would reject.
          const viewerRank = CLIENT_ROLE_RANK[this.authService.getUserProfile()?.roleType ?? ''] ?? 0;
          const isPlatformScopedViewer = this.authService.getUserProfile()?.hierarchyLevel === 'L1';
          this.availableRoles = raw
            .filter(r => r.isActive !== false)
            .filter(r => isPlatformScopedViewer || (CLIENT_ROLE_RANK[r.role] ?? 0) <= viewerRank)
            .sort((a, b) => (b.isSystemRole ? 1 : 0) - (a.isSystemRole ? 1 : 0));
          this.cdr.detectChanges();
        },
        error: (err) => this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('USER_ONBOARD_MODAL.TOASTS.ROLES_LOAD_FAILED') }),
      });
  }

  // ── Password ───────────────────────────────────────────────────────────────

  public generatePassword() {
    this.userForm.patchValue({ password: SecurityUtils.generateSecurePassword(12) });
    this.showPassword = true;
    this.cdr.detectChanges();
  }

  public copyPassword() {
    const pwd = this.userForm.get('password')?.value;
    if (pwd) navigator.clipboard.writeText(pwd).then(() =>
      this.msg.add({ severity: 'success', summary: this.translate.instant('USER_ONBOARD_MODAL.TOASTS.COPIED_TITLE'), detail: this.translate.instant('USER_ONBOARD_MODAL.TOASTS.COPIED') })
    );
  }

  // ── Submit ─────────────────────────────────────────────────────────────────

  public submitUser() {
    if (this.userForm.invalid) {
      this.userForm.markAllAsTouched();
      this.cdr.detectChanges();
      // p-dialog renders with appendTo="body", so the visible markup lives
      // outside this component's own host element in the DOM — search from
      // document.body instead of this.elRef.
      scrollToFirstInvalidField(document.body);
      return;
    }

    // Reports To is mandatory below L1 (see reportsToRequired) — this isn't a
    // plain formControl (it's tracked via the resolved-object autocomplete
    // pattern used elsewhere in this modal), so it needs its own check here.
    if (this.reportsToRequired && !this.resolvedReportsTo) {
      this.reportsToTouched = true;
      this.cdr.detectChanges();
      scrollToFirstInvalidField(document.body);
      return;
    }

    // Resolve effective bankId and branchId
    const effectiveBankId   = this.isBankLocked   ? this.bankId   : this.resolvedBank?.id;
    const effectiveBranchId = this.isBranchLocked ? this.branchId : this.resolvedBranch?.id ?? null;

    const val = this.userForm.getRawValue();
    const selectedRole = this.availableRoles.find(r => r.id === val.roleId);
    // Super Admin and Support are the only two roles allowed to have no bank
    // at all (both are platform-scoped identities) — matches the backend's
    // own bankId-mandatory check in UsersController.createUser(). Every
    // other role, including any bank-custom one, still needs a bank.
    const isPlatformLevelUser = selectedRole?.role === 'SUPER_ADMIN' || selectedRole?.role === 'SUPPORT';

    if (!effectiveBankId && !isPlatformLevelUser) {
      this.msg.add({ severity: 'warn', summary: this.translate.instant('USER_ONBOARD_MODAL.TOASTS.BANK_REQUIRED_TITLE'),
        detail: this.translate.instant('USER_ONBOARD_MODAL.TOASTS.BANK_REQUIRED') });
      return;
    }

    this.isSubmitting = true;

    const payload = {
      firstName:   val.firstName.trim(),
      middleName:  val.middleName?.trim() || null,
      lastName:    val.lastName.trim(),
      email:       val.email?.trim() || null,
      phoneNumber: `${val.phoneCode}${val.phone.trim()}`,
      password:    val.password,
      // roleId (val.roleId) is only ever used locally above to resolve
      // selectedRole — the backend's createUser() resolves the role purely
      // from roleType (a slug lookup) and never reads a roleId at creation,
      // so it's never sent on the wire.
      roleType:    selectedRole?.role ?? null,
      bankId:      effectiveBankId ?? null,
      branchId:    effectiveBranchId,
      reportsToUserId: this.resolvedReportsTo?.id ?? null,
      isLoanApprover: val.isLoanApprover,
      isKycApprover:  val.isKycApprover,
      isManager:      val.isManager,
      // Same preferences.language slot the user's own Profile page later
      // reads/writes via self-service — see auth.service.ts's login-time
      // setLanguageState(user.preferences.language) for where this is applied.
      preferences: { language: val.language },
    };

    // Platform-level (Super Admin) creation has no bank to scope the URL to —
    // use the generic /users/onboard route instead of the bank-scoped one.
    const submitUrl = effectiveBankId ? `/banks/${effectiveBankId}/users/onboard` : `/users/onboard`;

    this.http.post(submitUrl, payload)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isSubmitting = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (res: any) => {
          this.msg.add({ severity: 'success', summary: this.translate.instant('USER_ONBOARD_MODAL.TOASTS.USER_CREATED_TITLE'),
            detail: this.resolvedBranch ? this.translate.instant('USER_ONBOARD_MODAL.TOASTS.USER_CREATED_WITH_BRANCH', { branch: this.resolvedBranch.name }) : this.translate.instant('USER_ONBOARD_MODAL.TOASTS.USER_CREATED') });
          this.onUserCreated.emit(res.data || res);
          this.closeModal();
        },
        error: (err) => {
          const m = Array.isArray(err.error?.message) ? err.error.message[0] : err.error?.message;
          this.msg.add({ severity: 'error', summary: this.translate.instant('USER_ONBOARD_MODAL.TOASTS.PROVISION_FAILED_TITLE'), detail: m || this.translate.instant('USER_ONBOARD_MODAL.TOASTS.PROVISION_FAILED') });
        },
      });
  }

  public closeModal() {
    this.visible = false;
    this.visibleChange.emit(false);
    this.resetScopingState();
  }

  public isInvalid(field: string): boolean {
    const ctrl = this.userForm.get(field);
    return !!(ctrl?.invalid && (ctrl.dirty || ctrl.touched));
  }

  public errorMsg(field: string, label: string): string {
    const ctrl = this.userForm.get(field);
    if (!ctrl?.errors) return '';
    if (ctrl.errors['pattern']) {
      if (field === 'email')    return 'Enter a valid email address.';
      if (field === 'phone')    return 'Enter a valid 10-digit mobile number.';
      if (field === 'password') return 'Min 8 chars: uppercase, lowercase, number & special char.';
    }
    return getFieldErrorMessage(ctrl, label, this.translate);
  }
}
