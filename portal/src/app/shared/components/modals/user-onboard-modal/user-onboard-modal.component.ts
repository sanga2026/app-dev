import { CustomFieldsInputsComponent } from '../../custom-fields/custom-fields-inputs/custom-fields-inputs.component';
import { activeDefs, buildCustomFieldsGroup, customFieldsPayload } from '../../custom-fields/custom-fields.util';
import { CustomFieldsService } from '../../../services/custom-fields.service';
import { CustomFieldDefinition } from '../../../models/custom-field.model';
import {
  Component, OnInit, OnDestroy, OnChanges, SimpleChanges,
  Input, Output, EventEmitter, inject, ChangeDetectorRef, HostListener,
  ViewChild, ElementRef,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, Validators, ReactiveFormsModule, FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { Subject } from 'rxjs';
import { takeUntil, finalize, debounceTime, distinctUntilChanged } from 'rxjs/operators';
import { MessageService } from 'primeng/api';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

import { AppValidators } from '../../../../core/utils/app-validators.util';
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
  PLATFORM_OWNER: 4,
  BANK_ADMIN: 3,
  BRANCH_MANAGER: 2,
  LOAN_OFFICER: 1,
  KYC_OFFICER: 1,
  AUDITOR: 1,
  STAFF: 1,
  SUPPORT: 1,
  PLATFORM_BILLING: 1,
  CUSTOMER: 0,
};

// Mirrors RoleHierarchy.seniorLevelOf() — the exact "who reports to whom"
// chain: Staff -> Branch Manager -> Bank Admin -> Platform Owner. L1 has no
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
import { ButtonComponent } from '../../ui/button/button.component';
import { ModalShellComponent } from '../../ui/modal-shell/modal-shell.component';
import { BankFilterComponent } from '../../ui/bank-filter/bank-filter.component';
import { BranchFilterComponent } from '../../ui/branch-filter/branch-filter.component';
import { SearchSelectComponent, SearchSelectOption } from '../../ui/search-select/search-select.component';
import { TranslitPreviewComponent } from '../../ui/translit-preview/translit-preview.component';
import { TransliterationService } from '../../../../core/services/transliteration.service';
import { collectLocalizedNames } from '../../../utils/transliterable-form.util';

/** The staff/admin's own free-text name fields — no address, unlike a
 *  customer/bank/branch (see USER_LOCALIZABLE_NAME_FIELDS on the backend). */
const USER_TRANSLITERABLE_FIELDS = ['firstName', 'middleName', 'lastName'];

interface RoleOption {
  id: string; role: string; name: string;
  isSystemRole: boolean; isActive: boolean; bankId: string | null;
}

@Component({
  selector: 'app-user-onboard-modal',
  standalone: true,
  imports: [
    CustomFieldsInputsComponent,
    CommonModule, ReactiveFormsModule, FormsModule,
    TranslateModule, DigitsOnlyDirective, ButtonComponent, ModalShellComponent,
    BankFilterComponent, BranchFilterComponent, SearchSelectComponent,
    TranslitPreviewComponent,
  ],
  templateUrl: './user-onboard-modal.component.html',
})
export class UserOnboardModalComponent implements OnInit, OnDestroy, OnChanges {

  // When bankId is passed → bank is pre-selected (user is being created under a bank)
  // When branchId is passed → both bank + branch are pre-selected (branch-level user)
  // When neither is passed → Platform Owner can search and pick any bank/branch
  @Input() visible = false;
  @Input() bankId?: string;       // optional — auto-fills bank when provided
  @Input() branchId?: string;     // optional — auto-fills branch when provided
  @Input() modalContext: 'ADMIN' | 'STAFF' = 'ADMIN';

  @Output() visibleChange = new EventEmitter<boolean>();
  @Output() onUserCreated = new EventEmitter<any>();

  private fb   = inject(FormBuilder);
  private customFieldsSvc = inject(CustomFieldsService);
  private http = inject(HttpClient);
  private msg  = inject(MessageService);
  private translate = inject(TranslateService);
  private cdr  = inject(ChangeDetectorRef);
  readonly translit = inject(TransliterationService);
  private globalSettings = inject(GlobalSettingsService);
  private authService = inject(AuthService);
  private languageSvc = inject(PlatformLanguageService);
  private elRef = inject(ElementRef);
  private destroy$ = new Subject<void>();
  readonly roleTypeLabel = roleTypeLabel;

  public userForm!: FormGroup;
  public isSubmitting   = false;
  public isLoadingRoles = false;
  /** Surfaced inline (pinned above the scrollable form via modal-shell's
   * error slot), not just as a toast — this form is tall enough that a
   * toast alone can go unnoticed by someone scrolled down to the Create
   * button at the bottom. */
  public serverError: string | null = null;
  public availableRoles: RoleOption[] = [];
  public countryCodes = DROPDOWN_OPTIONS.COUNTRY_CODES;
  public languages: PlatformLanguage[] = [];
  public get languageOptions(): SearchSelectOption[] {
    return this.languages.map((l) => ({ value: l.code, label: `${l.name} (${l.nativeName})` }));
  }

  // ── Derived hierarchy level (read-only preview — see computeClientHierarchyLevel) ──
  public get effectiveBankId(): string | null {
    return (this.isBankLocked ? this.bankId : this.selectedBankId) ?? null;
  }
  public get effectiveBranchId(): string | null {
    return (this.isBranchLocked ? this.branchId : this.selectedBranchId) ?? null;
  }
  public get effectiveBankName(): string {
    return this.isBankLocked ? this.lockedBankName : (this.selectedBankName ?? '');
  }
  public get effectiveBranchName(): string {
    return this.isBranchLocked ? this.lockedBranchName : (this.selectedBranchName ?? '');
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

  // ── Bank/branch scoping — BankFilterComponent/BranchFilterComponent own
  // their own search/dropdown state entirely (including the teleport-to-
  // body positioning that keeps their suggestion panels from being clipped
  // by this modal's scrollable body — see BranchFilterComponent's own doc
  // comment for why that matters specifically inside a modal). This
  // component only needs the resolved id/name once something is picked.
  // When bankId/branchId arrive as @Inputs (locked), the picker isn't
  // rendered at all — a plain read-only badge shows the resolved name
  // instead (see applyInputScoping()). ─────────────────────────────────────
  public isBankLocked   = false;  // true when bankId was passed as @Input
  public isBranchLocked = false;  // true when branchId was passed as @Input
  public lockedBankName   = '';
  public lockedBranchName = '';
  public selectedBankId:     string | null = null;
  public selectedBankName:   string | null = null;
  public selectedBranchId:   string | null = null;
  public selectedBranchName: string | null = null;

  // ── Reports-To autocomplete (optional — who this new user's manager is) ────
  // Kept hand-rolled (no shared component covers "search users") but
  // teleported to document.body the same way BankFilterComponent's own
  // dropdown is, for the identical reason — see openReportsToDropdown().
  public resolvedReportsTo:      any = null;  // { id, firstName, lastName, username, role }
  public reportsToQuery           = '';
  public reportsToSuggestions: any[] = [];
  public showReportsToDropdown    = false;
  public isSearchingReportsTo     = false;
  private reportsToSearch$        = new Subject<string>();

  @ViewChild('reportsToInputWrap') reportsToInputWrap?: ElementRef<HTMLElement>;
  // 🛡️ Must NOT be { static: true } — this panel lives inside
  // *ngIf="visible", which is false on first render (visible defaults to
  // false and this modal instance is never destroyed, just toggled). A
  // static query resolves once, before ngOnInit, so it would permanently
  // bind to undefined the very first time the modal opens. Non-static lets
  // Angular re-resolve it once the *ngIf block actually renders — same bug
  // class, and same fix, as roleDropdownPanel below.
  @ViewChild('reportsToDropdownPanel') reportsToDropdownPanel!: ElementRef<HTMLElement>;
  public reportsToMenuTop = 0;
  public reportsToMenuLeft = 0;
  public reportsToMenuWidth = 0;

  private openReportsToDropdown() {
    this.showReportsToDropdown = true;
    if (this.reportsToInputWrap) {
      const rect = this.reportsToInputWrap.nativeElement.getBoundingClientRect();
      this.reportsToMenuTop = rect.bottom + 4;
      this.reportsToMenuLeft = rect.left;
      this.reportsToMenuWidth = rect.width;
    }
    document.body.appendChild(this.reportsToDropdownPanel.nativeElement);
  }

  private restoreReportsToPanel() {
    if (this.reportsToDropdownPanel?.nativeElement.parentElement === document.body) {
      this.elRef.nativeElement.appendChild(this.reportsToDropdownPanel.nativeElement);
    }
  }

  // ── Assigned Role autocomplete ──────────────────────────────────────────
  // Was a PrimeNG p-dropdown with appendTo="body" — same root cause as the
  // pre-fix ReportsTo/Bank/Branch pickers: PrimeNG's own overlay z-index
  // sits below app-modal-shell's z-[1200] backdrop, so the panel opened but
  // rendered fully invisible behind the modal (reported live: "roles are
  // not loading... looks like roles are hiding behind"). availableRoles is
  // already fully loaded client-side (see fetchRoles()), so this filters
  // in-memory rather than re-querying the server per keystroke.
  public resolvedRole: RoleOption | null = null;
  public roleQuery = '';
  public showRoleDropdown = false;

  @ViewChild('roleInputWrap') roleInputWrap?: ElementRef<HTMLElement>;
  // 🛡️ Must NOT be { static: true } — same bug class as
  // reportsToDropdownPanel above: this panel lives inside *ngIf="visible",
  // false on first render, so a static query would permanently resolve to
  // undefined the first time the modal opens (static queries resolve once,
  // before the *ngIf's content ever exists, and never re-resolve).
  @ViewChild('roleDropdownPanel') roleDropdownPanel!: ElementRef<HTMLElement>;
  public roleMenuTop = 0;
  public roleMenuLeft = 0;
  public roleMenuWidth = 0;

  public get roleSuggestions(): RoleOption[] {
    const q = this.roleQuery.trim().toLowerCase();
    if (!q || (this.resolvedRole && this.roleQuery === this.resolvedRole.name)) return this.availableRoles;
    return this.availableRoles.filter(r => r.name.toLowerCase().includes(q));
  }

  private openRoleDropdown() {
    this.showRoleDropdown = true;
    if (this.roleInputWrap) {
      const rect = this.roleInputWrap.nativeElement.getBoundingClientRect();
      this.roleMenuTop = rect.bottom + 4;
      this.roleMenuLeft = rect.left;
      this.roleMenuWidth = rect.width;
    }
    document.body.appendChild(this.roleDropdownPanel.nativeElement);
  }

  private restoreRolePanel() {
    if (this.roleDropdownPanel?.nativeElement.parentElement === document.body) {
      this.elRef.nativeElement.appendChild(this.roleDropdownPanel.nativeElement);
    }
  }

  public onRoleFocus() {
    if (this.isLoadingRoles) return;
    this.openRoleDropdown();
  }

  public onRoleQueryChange(q: string) {
    this.roleQuery = q;
    if (this.resolvedRole && q !== this.resolvedRole.name) {
      this.resolvedRole = null;
      this.userForm.get('roleId')?.setValue('');
    }
    this.openRoleDropdown();
  }

  public selectRole(role: RoleOption) {
    this.resolvedRole = role;
    this.roleQuery = role.name;
    this.userForm.get('roleId')?.setValue(role.id);
    this.showRoleDropdown = false;
    this.restoreRolePanel();
  }

  public clearRole() {
    this.resolvedRole = null;
    this.roleQuery = '';
    this.userForm.get('roleId')?.setValue('');
  }

  // Close the Reports-To/Role dropdowns on outside click (Bank/Branch's own
  // dropdowns close themselves via their own onBlur — no longer this
  // component's concern now that they're BankFilterComponent/
  // BranchFilterComponent instances).
  @HostListener('document:click', ['$event'])
  onDocumentClick(e: MouseEvent) {
    const t = e.target as HTMLElement;
    if (!t.closest('.reportsto-autocomplete')) {
      this.showReportsToDropdown = false;
      this.reportsToTouched = true;
      this.restoreReportsToPanel();
    }
    if (!t.closest('.role-autocomplete')) {
      this.showRoleDropdown = false;
      this.restoreRolePanel();
    }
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
      // Branch staff names follow their branch's data entry setting;
      // bank-level staff (no branch) are kept in English only.
      this.translit.useBranch(this.effectiveBranchId);
      this.loadUserCustomFields();
    }
  }

  // ── The bank's own custom fields for staff users ──────────────────────────
  private allUserCustomDefs: CustomFieldDefinition[] = [];
  userCustomDefs: CustomFieldDefinition[] = [];
  userCustomGroup: FormGroup | null = null;

  private loadUserCustomFields() {
    this.customFieldsSvc.getAll('USER').pipe(takeUntil(this.destroy$)).subscribe({
      next: (defs) => { this.allUserCustomDefs = defs ?? []; this.refreshUserCustomFields(); },
      error: () => { this.allUserCustomDefs = []; this.refreshUserCustomFields(); },
    });
  }

  /** Only the chosen bank's fields (a platform user sees every bank's list). */
  private refreshUserCustomFields() {
    const bankId = this.effectiveBankId;
    const list = bankId ? activeDefs(this.allUserCustomDefs.filter((d) => d.bankId === null || d.bankId === bankId)) : [];
    this.userCustomDefs = list;
    this.userCustomGroup = list.length ? buildCustomFieldsGroup(this.fb, list) : null;
    this.cdr.detectChanges();
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
    this.restoreReportsToPanel();
    this.restoreRolePanel();
  }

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
      isLoanApprover: [false],
      isKycApprover:  [false],
      isVoucherApprover:    [false],
      isAdjustmentApprover: [false],
      isManager:      [false],
    });

    // Reports-To's required senior level depends on the derived hierarchy
    // level (see computedHierarchyLevel) — clear any stale pick whenever the
    // role changes so a Staff-tier manager can't survive a switch to Branch
    // Manager tier (which needs a Bank Admin instead).
    this.userForm.get('roleId')?.valueChanges.subscribe(() => this.onScopeOrRoleChanged());
  }

  /** Re-syncs Reports-To + the eligibility-flag defaults whenever
   * role/bank/branch — and therefore the derived hierarchy level — changes. */
  private onScopeOrRoleChanged(): void {
    this.clearReportsTo();
    this.reportsToTouched = false;
    const level = this.computedHierarchyLevel;
    // Sensible default, not a hard rule — L1/L2/L3 tiers usually DO manage
    // the tier below (and need isManager=true to ever be pickable as someone's
    // "Reports To"), L4 usually doesn't. Admin can still override before submitting.
    this.userForm.get('isManager')?.setValue(level === 'L1' || level === 'L2' || level === 'L3');

    // Same reasoning as BanksService.onboardTenant()/BranchesService.create()'s
    // server-side defaults for these two specific system roles: BANK_ADMIN
    // gets a structural bank-wide bypass for both loan and KYC approval
    // (TenantScope.isBankWideLoanApprover()/isBankWideKycApprover()), so its
    // own flags don't gate anything real, but defaulting them true keeps this
    // path consistent with the dedicated bank-onboarding wizard. BRANCH_MANAGER
    // gets no such bypass — leaving these unchecked here would provision a
    // branch manager with zero approval authority at their own branch, exactly
    // the gap this default closes. Deliberately narrow (checks the selected
    // SYSTEM role's slug directly, not the derived hierarchy level) — a
    // bank-tier or manager-tier CUSTOM role, or a non-approval system role
    // like Auditor that also happens to land on L2, should NOT silently
    // inherit approval eligibility just from its hierarchy tier.
    const isBankAdminOrBranchManager = this.resolvedRole?.isSystemRole
      && (this.resolvedRole.role === 'BANK_ADMIN' || this.resolvedRole.role === 'BRANCH_MANAGER');
    if (isBankAdminOrBranchManager) {
      this.userForm.get('isKycApprover')?.setValue(true);
      this.userForm.get('isLoanApprover')?.setValue(true);
    }
    // Voucher / ledger adjustment eligibility follows what the role can approve
    // (the admin can still untick it).
    const gl = ((this.resolvedRole as any)?.permissions ?? {})['general-ledger'] ?? {};
    this.userForm.get('isVoucherApprover')?.setValue(gl.approveVoucher === true || !!isBankAdminOrBranchManager);
    this.userForm.get('isAdjustmentApprover')?.setValue(gl.approveAdjustment === true || !!isBankAdminOrBranchManager);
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
            this.lockedBankName = (res.data ?? res).name;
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
            this.lockedBranchName = (res.data ?? res).name;
            this.cdr.detectChanges();
          },
        });
    } else {
      this.isBranchLocked = false;
    }
  }

  private resetScopingState() {
    this.selectedBankId = null; this.selectedBankName = null;
    this.selectedBranchId = null; this.selectedBranchName = null;
    this.lockedBankName = ''; this.lockedBranchName = '';
    this.availableRoles   = [];
    this.resolvedRole = null; this.roleQuery = '';
    const defaultLangCode = this.languages.find(l => l.isDefault)?.code ?? this.languages[0]?.code ?? '';
    this.userForm?.reset({ phoneCode: '+91', language: defaultLangCode, roleId: '', isLoanApprover: false, isKycApprover: false, isVoucherApprover: false, isAdjustmentApprover: false, isManager: false });
    this.resolvedReportsTo    = null;
    this.reportsToQuery       = '';
    this.reportsToSuggestions = [];
    this.showReportsToDropdown = false;
    this.reportsToTouched     = false;
  }

  // ── Bank/branch scoping (unlocked, Platform-Owner-picks-freely case) ───────

  /** BankFilterComponent's own (selectedBankIdChange) handler — bankName
   * comes from the template reading the filter's own resolved object
   * (`#bankFilterRef` + `bankFilterRef.resolvedBank?.name`), the same
   * pattern RequestSupportAccessComponent already uses. */
  public onBankChange(bankId: string | null, bankName?: string) {
    this.selectedBankId = bankId;
    this.selectedBankName = bankName ?? null;
    this.refreshUserCustomFields();
    // Branch + reports-to + role were scoped to the old bank — reset all three.
    this.selectedBranchId = null; this.selectedBranchName = null;
    this.resolvedReportsTo = null; this.reportsToQuery = ''; this.reportsToSuggestions = [];
    this.availableRoles = [];
    this.resolvedRole = null; this.roleQuery = '';
    this.userForm.patchValue({ roleId: '' });
    if (bankId) this.fetchRoles(bankId);
    this.cdr.detectChanges();
  }

  public onBranchChange(branchId: string | null, branchName?: string) {
    this.selectedBranchId = branchId;
    this.translit.useBranch(this.effectiveBranchId);
    this.selectedBranchName = branchName ?? null;
    this.onScopeOrRoleChanged();
    this.cdr.detectChanges();
  }

  // ── Reports-To search (mandatory unless L1 — same-bank users only) ─────────

  public get reportsToSearchDisabled(): boolean {
    if (!this.effectiveBankId) return true;
    // Nothing to search until a role is chosen — the derived hierarchy level
    // (and therefore the required senior tier filter) isn't known yet.
    return !this.computedHierarchyLevel;
  }

  public onReportsToQueryChange(q: string) {
    this.reportsToQuery = q;
    if (this.resolvedReportsTo) this.resolvedReportsTo = null;
    if (this.reportsToSearchDisabled) {
      this.reportsToSuggestions = [];
      this.showReportsToDropdown = false;
      this.restoreReportsToPanel();
      this.cdr.detectChanges();
      return;
    }
    // Below 2 characters, fall back to the unfiltered (empty-search) list
    // rather than hiding the dropdown outright — same "show everything
    // eligible, narrow as you type" behavior focusing the field already
    // gives via onReportsToFocus() below, so backspacing to 1 character or
    // to empty doesn't suddenly hide the panel the user just had open.
    this.reportsToSearch$.next(q.length >= 2 ? q : '');
  }

  /** Auto-shows the full eligible-candidate list the moment the field is
   * focused — matches onRoleFocus()'s behavior for the Assigned Role field
   * just above. Without this, a bank/branch with only a handful of eligible
   * managers forced the admin to already know and type part of a name
   * before seeing anyone, even though the backend happily returns the full
   * (unfiltered-by-name) list for an empty `search` param. */
  public onReportsToFocus() {
    if (this.reportsToSearchDisabled) return;
    this.reportsToSearch$.next(this.reportsToQuery.length >= 2 ? this.reportsToQuery : '');
  }

  private _searchReportsTo(q: string) {
    const effectiveBankId = this.effectiveBankId;
    if (!effectiveBankId) return;
    const level = this.reportsToRequiredLevel;
    if (!level) return; // L1 subjects have nobody senior to report to
    this.isSearchingReportsTo = true;
    this.openReportsToDropdown();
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
    this.restoreReportsToPanel();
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

  // ── Submit ─────────────────────────────────────────────────────────────────

  /** The user's own name in the clerk's script, to be saved alongside what
   *  was typed — see BanksComponent.localizedNames() for the same pattern
   *  (userForm here is flat, so no dotted-path remapping is needed). */
  private localizedNames(): Record<string, Record<string, string>> | null {
    return collectLocalizedNames(this.translit, this.userForm, USER_TRANSLITERABLE_FIELDS);
  }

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
    const effectiveBankId   = this.effectiveBankId;
    const effectiveBranchId = this.effectiveBranchId;
    const effectiveBranchName = this.effectiveBranchName;

    const val = this.userForm.getRawValue();
    const selectedRole = this.availableRoles.find(r => r.id === val.roleId);
    // Platform Owner and Support are the only two roles allowed to have no bank
    // at all (both are platform-scoped identities) — matches the backend's
    // own bankId-mandatory check in UsersController.createUser(). Every
    // other role, including any bank-custom one, still needs a bank.
    const isPlatformLevelUser = ['PLATFORM_OWNER', 'PLATFORM_BILLING', 'SUPPORT'].includes(selectedRole?.role ?? '');

    if (!effectiveBankId && !isPlatformLevelUser) {
      this.msg.add({ severity: 'warn', summary: this.translate.instant('USER_ONBOARD_MODAL.TOASTS.BANK_REQUIRED_TITLE'),
        detail: this.translate.instant('USER_ONBOARD_MODAL.TOASTS.BANK_REQUIRED') });
      return;
    }

    if (this.userCustomGroup?.invalid) {
      this.userCustomGroup.markAllAsTouched();
      this.serverError = this.translate.instant('CUSTOM_FIELD_INPUTS.FIX_ERRORS');
      this.cdr.detectChanges();
      return;
    }

    this.isSubmitting = true;
    this.serverError = null;

    const userCustom = this.userCustomGroup ? customFieldsPayload(this.userCustomDefs, this.userCustomGroup.getRawValue()) : {};
    const payload = {
      ...(Object.keys(userCustom).length ? { customFields: userCustom } : {}),
      firstName:   val.firstName.trim(),
      middleName:  val.middleName?.trim() || null,
      lastName:    val.lastName.trim(),
      email:       val.email?.trim() || null,
      phoneNumber: `${val.phoneCode}${val.phone.trim()}`,
      // No password field — UsersService.createUser() generates a random
      // one and emails/texts a one-time "set your password" link (see
      // deliverNewAccountCredentials()).
      // roleId (val.roleId) is only ever used locally above to resolve
      // selectedRole — the backend's createUser() resolves the role purely
      // from roleType (a slug lookup) and never reads a roleId at creation,
      // so it's never sent on the wire.
      roleType:    selectedRole?.role ?? null,
      bankId:      effectiveBankId ?? null,
      branchId:    effectiveBranchId,
      reportsToUserId: this.resolvedReportsTo?.id ?? null,
      localizedNames: this.localizedNames() ?? undefined,
      isLoanApprover: val.isLoanApprover,
      isKycApprover:  val.isKycApprover,
      isVoucherApprover:    !!val.isVoucherApprover,
      isAdjustmentApprover: !!val.isAdjustmentApprover,
      isManager:      val.isManager,
      // Same preferences.language slot the user's own Profile page later
      // reads/writes via self-service — see auth.service.ts's login-time
      // setLanguageState(user.preferences.language) for where this is applied.
      preferences: { language: val.language },
    };

    // Platform-level (Platform Owner) creation has no bank to scope the URL to —
    // use the generic /users/onboard route instead of the bank-scoped one.
    const submitUrl = effectiveBankId ? `/banks/${effectiveBankId}/users/onboard` : `/users/onboard`;

    this.http.post(submitUrl, payload)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isSubmitting = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (res: any) => {
          this.msg.add({ severity: 'success', summary: this.translate.instant('USER_ONBOARD_MODAL.TOASTS.USER_CREATED_TITLE'),
            detail: effectiveBranchName ? this.translate.instant('USER_ONBOARD_MODAL.TOASTS.USER_CREATED_WITH_BRANCH', { branch: effectiveBranchName }) : this.translate.instant('USER_ONBOARD_MODAL.TOASTS.USER_CREATED') });
          this.onUserCreated.emit(res.data || res);
          this.closeModal();
        },
        error: (err) => {
          const m = Array.isArray(err.error?.message) ? err.error.message[0] : err.error?.message;
          const errorText = m || this.translate.instant('USER_ONBOARD_MODAL.TOASTS.PROVISION_FAILED');
          this.serverError = errorText;
          this.msg.add({ severity: 'error', summary: this.translate.instant('USER_ONBOARD_MODAL.TOASTS.PROVISION_FAILED_TITLE'), detail: errorText });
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
      if (field === 'email')    return this.translate.instant('USER_ONBOARD_MODAL.INVALID_EMAIL');
      if (field === 'phone')    return this.translate.instant('USER_ONBOARD_MODAL.INVALID_PHONE');
    }
    return getFieldErrorMessage(ctrl, label, this.translate);
  }
}
