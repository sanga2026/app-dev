import { Component, Input, Output, EventEmitter, OnInit, OnDestroy, inject, ChangeDetectorRef, HostListener } from '@angular/core';
import { scrollToFirstInvalidField } from '../../../../../../core/utils/form-scroll.util';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, Validators, ReactiveFormsModule, FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { Router, RouterModule } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { Observable, Subject, interval } from 'rxjs';
import { takeUntil, finalize, debounceTime, distinctUntilChanged } from 'rxjs/operators';

import { AppValidators } from '../../../../../../core/utils/app-validators.util';
import { DROPDOWN_OPTIONS } from '../../../../../../shared/constants/dropdown-options.constant';
import { GeographyService } from '../../../../../../shared/services/geography.service';
import { State, Town, Taluk, Village } from '../../../../../../shared/models/geography.model';

import { InputSwitchModule } from 'primeng/inputswitch';
import { HasPermissionDirective } from '../../../../../../shared/directives/has-permission.directive';
import { DigitsOnlyDirective } from '../../../../../../shared/directives/digits-only.directive';
import { getFieldErrorMessage } from '../../../../../../shared/utils/validation.util';
import { WeeklyScheduleEditorComponent, WeeklySchedule, DayOfWeek } from '../../../../../../shared/components/weekly-schedule-editor/weekly-schedule-editor.component';
import { roleTypeLabel } from '../../../../../../shared/utils/role-type-label.util';
import { RecordLockService } from '../../../../../../shared/services/record-lock.service';
import { ReferenceListService, DropdownOption } from '../../../../../../core/services/reference-list.service';
import { GlobalSettingsService } from '../../../../../../core/services/global-settings.service';
import { CopyButtonComponent } from '../../../../../../shared/components/ui/copy-button/copy-button.component';
import { SearchSelectComponent, SearchSelectOption } from '../../../../../../shared/components/ui/search-select/search-select.component';
import { AuditTrailComponent } from '../../../../../../shared/components/ui/audit-trail/audit-trail.component';
import { ButtonComponent } from '../../../../../../shared/components/ui/button/button.component';
import { ModalShellComponent } from '../../../../../../shared/components/ui/modal-shell/modal-shell.component';
import { AuthService } from '../../../../../auth/auth.service';
import { TooltipModule } from 'primeng/tooltip';
import { TranslitPreviewComponent } from '../../../../../../shared/components/ui/translit-preview/translit-preview.component';
import { TransliterationService } from '../../../../../../core/services/transliteration.service';
import { collectLocalizedNames } from '../../../../../../shared/utils/transliterable-form.util';

/** Same closed field list as the branch onboarding modal — see
 *  BRANCH_LOCALIZABLE_NAME_FIELDS on the backend. `city` stays excluded. */
const BRANCH_TRANSLITERABLE_FIELDS = ['name', 'addressLine1', 'addressLine2'];

@Component({
  selector: 'app-branch-general',
  standalone: true,
  imports: [
    CommonModule, ReactiveFormsModule, FormsModule, TranslateModule, RouterModule,
    InputSwitchModule, HasPermissionDirective, WeeklyScheduleEditorComponent,
    DigitsOnlyDirective, CopyButtonComponent, SearchSelectComponent, AuditTrailComponent,
    ButtonComponent, ModalShellComponent, TooltipModule,
    TranslitPreviewComponent,
  ],
  templateUrl: './branch-general.component.html'
})
export class BranchGeneralComponent implements OnInit, OnDestroy {
  @Input() branch: any;
  @Input() bankId!: string;
  @Input() branchId!: string;          // needed to scope manager search to this branch
  @Input() currentLayout: string = 'standard';
  @Output() refreshData = new EventEmitter<void>();

  /** The branch's own manager is always staff of this same branch. */
  get managerLink(): any[] | null {
    if (!this.branch?.managerId || !this.bankId || !this.branchId) return null;
    return ['/banks', this.bankId, 'branches', this.branchId, 'staff', this.branch.managerId];
  }

  private http = inject(HttpClient);
  private fb   = inject(FormBuilder);
  private cdr  = inject(ChangeDetectorRef);
  readonly translit = inject(TransliterationService);
  private messageService = inject(MessageService);
  private globalSettings = inject(GlobalSettingsService);
  private translate = inject(TranslateService);
  private router  = inject(Router);
  private geoService = inject(GeographyService);
  private recordLockService = inject(RecordLockService);
  private referenceListSvc = inject(ReferenceListService);
  public authService = inject(AuthService);
  private destroy$   = new Subject<void>();

  public isEditing  = false;
  public isSaving   = false;
  public isDeleting = false;
  public showDeleteModal = false;
  public editForm!: FormGroup;

  public countryCodes = DROPDOWN_OPTIONS.COUNTRY_CODES;
  public tiers        = DROPDOWN_OPTIONS.TIERS;
  readonly roleTypeLabel = roleTypeLabel;

  // Platform-managed (Reference Data > BRANCH_TYPE).
  public branchTypes: DropdownOption[] = [];

  // Geography from API — full cascade
  public countries:        any[]     = [];
  public branchStates:     State[]   = [];
  public filteredCities:   Town[]    = [];
  public filteredTaluks:   Taluk[]   = [];
  public filteredVillages: Village[] = [];
  public isLoadingCountries = false;
  public isLoadingStates    = false;
  public isLoadingCities    = false;
  public isLoadingVillages  = false;
  public isLoadingTaluks    = false;
  public get countryOptions(): SearchSelectOption[] {
    return this.countries.map((c) => ({ value: c.code, label: `${c.flag} ${c.name}` }));
  }
  public get stateOptions(): SearchSelectOption[] {
    return this.branchStates.map((s) => ({ value: s.id, label: s.name }));
  }
  public get cityOptions(): SearchSelectOption[] {
    return this.filteredCities.map((t) => ({ value: t.id, label: t.name }));
  }
  public get talukOptions(): SearchSelectOption[] {
    return this.filteredTaluks.map((t) => ({ value: t.id, label: t.name }));
  }
  public get villageOptions(): SearchSelectOption[] {
    return this.filteredVillages.map((v) => ({ value: v.id, label: v.name }));
  }
  public get tierOptions(): SearchSelectOption[] {
    return this.tiers.map((t) => ({ value: t.value, label: this.translate.instant(t.label) }));
  }

  // Other branches of this bank, for the "Reports To" (parentBranchId) picker —
  // excludes this branch itself, populated lazily when edit mode opens.
  public siblingBranches: any[] = [];
  public get siblingBranchOptions(): SearchSelectOption[] {
    return this.siblingBranches.map((b) => ({ value: b.id, label: `${b.name} (${this.getBranchTypeLabel(b.branchType)})` }));
  }
  private loadSiblingBranches() {
    if (!this.bankId) return;
    this.http.get<any>(`/banks/${this.bankId}/branches?limit=200&offset=0`)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (r) => {
          this.siblingBranches = (r.data ?? r ?? []).filter((b: any) => b.id !== this.branch?.id);
          this.cdr.markForCheck();
        },
      });
  }

  // Manager autocomplete
  public managerQuery            = '';
  public managerSuggestions: any[] = [];
  public showManagerDropdown     = false;
  public isSearchingManager      = false;
  private managerSearch$         = new Subject<string>();

  @HostListener('document:click', ['$event'])
  onDocumentClick(e: MouseEvent) {
    if (!(e.target as HTMLElement).closest('.manager-autocomplete')) {
      this.showManagerDropdown = false;
      this.cdr.detectChanges();
    }
  }

  // ── Branch Manager identity card — see BranchesService.getPrimaryManager()'s
  // doc comment for exactly why this bypasses the usual Support Access grant
  // requirement (branch-tier counterpart of bank-general.component.ts's
  // Bank Admin card). Gated by 'branches':'viewManager', not 'users':'read'
  // — loadPrimaryManager() itself skips the network call entirely for a
  // role that lacks the permission. ──────────────────────────────────────
  public primaryManager: any = null;
  public loadingPrimaryManager = false;
  public isResendingManagerWelcome = false;
  public isResettingManagerPassword = false;

  private loadPrimaryManager() {
    if (!this.bankId || !this.branchId || !this.authService.hasPermission('branches', 'viewManager')) return;
    this.loadingPrimaryManager = true;
    this.http.get<any>(`/banks/${this.bankId}/branches/${this.branchId}/primary-manager`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.loadingPrimaryManager = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => { this.primaryManager = r.data ?? null; this.cdr.detectChanges(); },
        error: () => { this.primaryManager = null; this.cdr.detectChanges(); },
      });
  }

  public resendManagerWelcome() {
    if (!this.bankId || !this.branchId) return;
    this.isResendingManagerWelcome = true;
    this.http.post(`/banks/${this.bankId}/branches/${this.branchId}/primary-manager/resend-welcome`, {})
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isResendingManagerWelcome = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (res: any) => {
          this.messageService.add({ severity: 'success', summary: this.translate.instant('BRANCH_DETAIL.GENERAL.MANAGER_CARD.RESENT_TITLE'), detail: res?.message || this.translate.instant('BRANCH_DETAIL.GENERAL.MANAGER_CARD.RESENT_DETAIL') });
        },
        error: (err) => this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('COMMON.TOASTS.OPERATION_FAILED') }),
      });
  }

  public resetManagerPassword() {
    if (!this.bankId || !this.branchId) return;
    this.isResettingManagerPassword = true;
    this.http.post(`/banks/${this.bankId}/branches/${this.branchId}/primary-manager/reset-password`, {})
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isResettingManagerPassword = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (res: any) => {
          this.messageService.add({ severity: 'success', summary: this.translate.instant('BRANCH_DETAIL.GENERAL.MANAGER_CARD.RESET_TITLE'), detail: res?.message || this.translate.instant('BRANCH_DETAIL.GENERAL.MANAGER_CARD.RESET_DETAIL') });
        },
        error: (err) => this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('COMMON.TOASTS.OPERATION_FAILED') }),
      });
  }

  // ── Data entry: how this branch writes member names ────────────────────
  //
  // The branch manager's one setting, replacing the per-form switch. Saved on
  // click; the server re-checks branch scope and the bank's Google consent.
  /** Endonyms on purpose — each language named the way its readers write it. */
  readonly dataEntryLanguages = [
    { value: 'en', label: 'English' },
    { value: 'kn', label: 'ಕನ್ನಡ' },
    { value: 'hi', label: 'हिन्दी' },
  ] as const;
  public dataEntryBankAllowsOnline = false;
  public isSavingDataEntry = false;

  get dataEntryLanguage(): string { return this.branch?.dataEntryLanguage ?? 'en'; }
  get transliterationEngine(): string { return this.branch?.transliterationEngine ?? 'OFFLINE'; }
  get canEditDataEntry(): boolean { return this.authService.hasPermission('branches', 'update'); }

  /** Only needed for the Google option: whether the bank allows it at all. */
  private loadDataEntryConfig(): void {
    if (!this.branchId) return;
    this.http.get<{ bankAllowsOnline?: boolean }>('/transliteration/config', { params: { branchId: this.branchId } })
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (cfg) => { this.dataEntryBankAllowsOnline = !!cfg?.bankAllowsOnline; this.cdr.markForCheck(); },
        error: () => { this.dataEntryBankAllowsOnline = false; },
      });
  }

  public saveDataEntry(language: string, engine: string): void {
    if (!this.bankId || !this.branchId || this.isSavingDataEntry) return;
    if (language === this.dataEntryLanguage && engine === this.transliterationEngine) return;
    this.isSavingDataEntry = true;
    this.http.patch<any>(`/banks/${this.bankId}/branches/${this.branchId}/data-entry`, { language, engine })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isSavingDataEntry = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (res) => {
          if (this.branch) {
            this.branch.dataEntryLanguage = res?.data?.dataEntryLanguage ?? language;
            this.branch.transliterationEngine = res?.data?.transliterationEngine ?? engine;
          }
          // Forms already open elsewhere pick the new rule up on their next read.
          this.translit.invalidate(this.branchId);
          this.messageService.add({
            severity: 'success',
            summary: this.translate.instant('COMMON.SUCCESS'),
            detail: this.translate.instant('BRANCH_DETAIL.GENERAL.DATA_ENTRY.SAVED'),
          });
        },
        error: (err) => {
          this.messageService.add({
            severity: 'error',
            summary: this.translate.instant('COMMON.ERROR'),
            detail: err?.error?.message ?? this.translate.instant('COMMON.ERRORS.GENERIC'),
          });
        },
      });
  }

  ngOnInit() {
    this.initForm();
    this.loadDataEntryConfig();
    this.loadCountries();
    this.loadPrimaryManager();
    this.referenceListSvc.options('BRANCH_TYPE').pipe(takeUntil(this.destroy$)).subscribe((opts) => { this.branchTypes = opts; this.cdr.markForCheck(); });

    // app-search-select has no native (change) event to bind in the template
    // — react to each control's own valueChanges instead. enterEditMode()'s
    // own name→id resolve chain patches these same controls with
    // {emitEvent:false} specifically so it doesn't double-trigger this.
    this.editForm.get('countryCode')?.valueChanges.pipe(takeUntil(this.destroy$)).subscribe((code) => this.onCountryChange(code));
    this.editForm.get('stateId')?.valueChanges.pipe(takeUntil(this.destroy$)).subscribe((stateId) => this.onStateChange(stateId));
    this.editForm.get('city')?.valueChanges.pipe(takeUntil(this.destroy$)).subscribe((townId) => this.onCityChange(townId));
    this.editForm.get('taluk')?.valueChanges.pipe(takeUntil(this.destroy$)).subscribe((talukId) => this.onTalukChange(talukId));
    this.editForm.get('village')?.valueChanges.pipe(takeUntil(this.destroy$)).subscribe((villageId) => this.onVillageChange(villageId));

    // Debounced manager search — scoped to this bank + branch
    this.managerSearch$.pipe(
      debounceTime(300), distinctUntilChanged(), takeUntil(this.destroy$)
    ).subscribe(q => this._searchManagers(q));

    this.startLockHeartbeat();
  }

  ngOnDestroy() {
    if (this.isEditing && this.branchId) {
      this.recordLockService.release('branches', this.branchId).subscribe({ error: () => {} });
    }
    this.destroy$.next();
    this.destroy$.complete();
  }

  private startLockHeartbeat() {
    interval(180_000).pipe(takeUntil(this.destroy$)).subscribe(() => {
      if (this.isEditing) {
        this.recordLockService.heartbeat('branches', this.branchId, this.branch?.name)
          .pipe(takeUntil(this.destroy$))
          .subscribe({ error: () => {} });
      }
    });
  }

  private initForm() {
    this.editForm = this.fb.group({
      // 1. Identity & Routing (Excludes immutable fields like IFSC and Branch Code)
      name: ['', [Validators.required, Validators.maxLength(255)]],
      branchType: ['RETAIL_BRANCH', Validators.required],
      openingDate: ['', Validators.required],
      ifsc: ['', [Validators.pattern(AppValidators.FULL_IFSC_REGEX)]], // only editable while empty
      micrCode: ['', [Validators.pattern(AppValidators.MICR_CODE_REGEX)]], // Exactly 9 digits if provided
      swiftCode: ['', [Validators.pattern(AppValidators.SWIFT_CODE_REGEX)]], // 8 or 11 alphanumeric if provided
      tier: ['URBAN', Validators.required],

      // 2. Location & Contact
      email:       ['', [Validators.pattern(AppValidators.EMAIL_REGEX), Validators.maxLength(150)]],
      phoneCode:   ['+91', Validators.required],
      phone:       ['', [Validators.required, Validators.pattern(AppValidators.MOBILE_REGEX)]],
      addressLine1:['', [Validators.required, Validators.maxLength(255)]],
      addressLine2:['', Validators.maxLength(255)],
      countryCode: ['', Validators.required],
      stateId:     [{ value: '', disabled: true }, Validators.required],
      city:        [{ value: '', disabled: true }, Validators.required],
      // Required only when the district has taluks on file.
      taluk:       [{ value: '', disabled: true }],
      village:     [{ value: '', disabled: true }, Validators.required],   // mandatory
      postalCode:  ['', [Validators.required, Validators.pattern(AppValidators.POSTAL_CODE_REGEX)]],

      // 3. Operations & Limits — manager is collectible at creation now too
      // (see branch-onboard-modal.component.ts), so it's no longer forced
      // mandatory here: a branch honestly may not have one assigned yet
      // (e.g. a brand-new bank with nobody flagged "Manager" yet), and this
      // used to silently block saving ANY OTHER edit until one was found.
      parentBranchId: [''],
      managerName: [''],
      managerId:   [''],
      gstin:       [''],
      cashRetentionLimit: [null, [Validators.min(0)]],
      weeklySchedule: [null as WeeklySchedule | null],
      isAtmAvailable: [false]
    });
  }

  // Day-by-day "9:00 AM – 5:00 PM" / "Closed" summary for the read-only view.
  private readonly dayLabels: { key: DayOfWeek; label: string }[] = [
    { key: 'MONDAY', label: 'COMMON.DAYS.MONDAY' }, { key: 'TUESDAY', label: 'COMMON.DAYS.TUESDAY' },
    { key: 'WEDNESDAY', label: 'COMMON.DAYS.WEDNESDAY' }, { key: 'THURSDAY', label: 'COMMON.DAYS.THURSDAY' },
    { key: 'FRIDAY', label: 'COMMON.DAYS.FRIDAY' }, { key: 'SATURDAY', label: 'COMMON.DAYS.SATURDAY' }, { key: 'SUNDAY', label: 'COMMON.DAYS.SUNDAY' },
  ];
  private formatTime12h(time24?: string): string {
    if (!time24) return '';
    const [h, m] = time24.split(':').map(Number);
    const period = h >= 12 ? 'PM' : 'AM';
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return `${h12}:${String(m).padStart(2, '0')} ${period}`;
  }
  public scheduleRows(schedule: WeeklySchedule | null | undefined): { day: string; hours: string }[] {
    if (!schedule) return [];
    return this.dayLabels.map(({ key, label }) => {
      const d = schedule[key];
      return { day: this.translate.instant(label), hours: d?.isOpen ? `${this.formatTime12h(d.openTime)} – ${this.formatTime12h(d.closeTime)}` : this.translate.instant('COMMON.STATUS.CLOSED_DAY') };
    });
  }

  private loadCountries() {
    this.isLoadingCountries = true;
    this.geoService.getCountries(true)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingCountries = false; this.cdr.markForCheck(); }))
      .subscribe({ next: (c) => { this.countries = c; this.cdr.markForCheck(); } });
  }

  public onCountryChange(countryCode: string) {
    const stateCtrl   = this.editForm.get('stateId');
    const cityCtrl    = this.editForm.get('city');
    const villageCtrl = this.editForm.get('village');
    this.branchStates = []; this.filteredCities = []; this.filteredVillages = [];
    stateCtrl?.setValue('');   stateCtrl?.disable();
    cityCtrl?.setValue('');    cityCtrl?.disable();
    this.resetTaluk();
    villageCtrl?.setValue(''); villageCtrl?.disable();
    if (!countryCode) return;
    this.isLoadingStates = true;
    this.geoService.getStates(countryCode, true)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingStates = false; this.cdr.markForCheck(); }))
      .subscribe({ next: (s) => { this.branchStates = s; if (s.length) stateCtrl?.enable(); if (s.length === 1) stateCtrl?.setValue(s[0].id); this.cdr.markForCheck(); } });
  }

  // Cascading Dropdown: State (id) → City (towns)
  public onStateChange(stateId: string) {
    const cityCtrl    = this.editForm.get('city');
    const villageCtrl = this.editForm.get('village');
    this.filteredCities = []; this.filteredVillages = [];
    cityCtrl?.setValue('');    cityCtrl?.disable();
    this.resetTaluk();
    villageCtrl?.setValue(''); villageCtrl?.disable();
    if (!stateId) return;
    this.isLoadingCities = true;
    this.geoService.getTowns(stateId, true)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingCities = false; this.cdr.markForCheck(); }))
      .subscribe({ next: (towns) => { this.filteredCities = towns; if (towns.length) cityCtrl?.enable(); if (towns.length === 1) cityCtrl?.setValue(towns[0].id); this.cdr.markForCheck(); } });
  }

  private resetTaluk() {
    const talukCtrl = this.editForm.get('taluk');
    this.filteredTaluks = [];
    talukCtrl?.setValue('', { emitEvent: false }); talukCtrl?.disable({ emitEvent: false });
    talukCtrl?.clearValidators(); talukCtrl?.updateValueAndValidity({ emitEvent: false });
  }

  // Cascading Dropdown: District → Taluk → Village (a single option is chosen for you)
  public onCityChange(townId: string) {
    const villageCtrl    = this.editForm.get('village');
    const talukCtrl      = this.editForm.get('taluk');
    this.filteredVillages = [];
    villageCtrl?.setValue(''); villageCtrl?.disable();
    this.resetTaluk();

    const town = this.filteredCities.find(t => t.id === townId);
    if (town?.pinCode) {
      this.editForm.get('postalCode')?.setValue(town.pinCode);
    }

    if (!townId) return;
    this.isLoadingTaluks = true;
    this.geoService.getTaluks(townId, true)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingTaluks = false; this.cdr.markForCheck(); }))
      .subscribe({ next: (tl) => {
        this.filteredTaluks = tl;
        if (tl.length) { talukCtrl?.setValidators(Validators.required); talukCtrl?.enable(); }
        if (tl.length === 1) talukCtrl?.setValue(tl[0].id);
        // District with no taluks on file → villages hang straight off it.
        if (!tl.length) this.loadVillagesFrom(this.geoService.getVillages(townId, true), true);
        this.cdr.markForCheck();
      } });
  }

  public onTalukChange(talukId: string) {
    const villageCtrl = this.editForm.get('village');
    this.filteredVillages = [];
    villageCtrl?.setValue(''); villageCtrl?.disable();
    const taluk = this.filteredTaluks.find(t => t.id === talukId);
    if (taluk?.pinCode) this.editForm.get('postalCode')?.setValue(taluk.pinCode);
    if (!talukId) return;
    this.loadVillagesFrom(this.geoService.getTalukVillages(talukId, true), true);
  }

  // Loads the village list; pickOnly chooses it when it is the only one,
  // otherwise the branch's saved village (by name) is selected if present.
  private loadVillagesFrom(source: Observable<Village[]>, pickOnly: boolean) {
    const villageCtrl = this.editForm.get('village');
    this.isLoadingVillages = true;
    source
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingVillages = false; this.cdr.markForCheck(); }))
      .subscribe({ next: (villages) => {
        this.filteredVillages = villages;
        if (villages.length) villageCtrl?.enable({ emitEvent: false });
        if (pickOnly && villages.length === 1) villageCtrl?.setValue(villages[0].id);
        else {
          const v = villages.find(x => x.name === this.branch?.village);
          if (v && !villageCtrl?.value) this.editForm.patchValue({ village: v.id }, { emitEvent: false });
        }
        this.cdr.markForCheck();
      }});
  }

  public onVillageChange(villageId: string) {
    const village = this.filteredVillages.find(v => v.id === villageId);
    if (village?.pinCode) {
      this.editForm.get('postalCode')?.setValue(village.pinCode);
    }
  }

  // Reuses the exact same i18n keys the onboarding modal's own errorMsg()
  // uses for these fields (branch-onboard-modal.component.ts), so the
  // wording matches between the two forms instead of drifting.
  public errorMsg(field: string, label: string): string {
    const ctrl = this.editForm.get(field);
    if (!ctrl?.errors) return '';
    if (ctrl.errors['pattern'] && !ctrl.errors['required']) {
      if (field === 'phone')       return this.translate.instant('BANK_DETAIL.BRANCH_MODAL.LOCATION.PHONE_ERROR');
      if (field === 'email')       return this.translate.instant('BANK_DETAIL.BRANCH_MODAL.LOCATION.EMAIL_ERROR');
      if (field === 'micrCode')    return this.translate.instant('BANK_DETAIL.BRANCH_MODAL.IDENTITY.MICR_ERROR');
      if (field === 'swiftCode')   return this.translate.instant('BANK_DETAIL.BRANCH_MODAL.IDENTITY.SWIFT_ERROR');
      if (field === 'postalCode')  return this.translate.instant('BANK_DETAIL.BRANCH_MODAL.LOCATION.PIN_ERROR');
    }
    return getFieldErrorMessage(ctrl, label, this.translate);
  }

  // ── Manager autocomplete (scoped to this bank + branch) ─────────────────

  public onManagerQueryChange(query: string) {
    this.managerQuery = query;
    if (this.editForm.get('managerId')?.value) {
      this.editForm.patchValue({ managerId: '' });
    }
    if (!query || query.trim().length < 2) {
      this.managerSuggestions = []; this.showManagerDropdown = false;
      this.cdr.detectChanges(); return;
    }
    this.managerSearch$.next(query.trim());
  }

  private _searchManagers(query: string) {
    if (!this.bankId) return;
    this.isSearchingManager  = true;
    this.showManagerDropdown = true;
    // Search within this branch first; fall back to bank-level users if needed
    const limit = this.globalSettings.getSearchSuggestionsLimit();
    const url = this.branchId
      ? `/banks/${this.bankId}/branches/${this.branchId}/staff?search=${encodeURIComponent(query)}&limit=${limit}&offset=0&isManager=true`
      : `/banks/${this.bankId}/users?search=${encodeURIComponent(query)}&limit=${limit}&offset=0&isManager=true`;
    this.http.get<any>(url)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isSearchingManager = false; this.cdr.detectChanges(); }))
      .subscribe({ next: (r) => { this.managerSuggestions = r.data || r || []; this.cdr.detectChanges(); } });
  }

  public selectManager(user: any) {
    const fullName = [user.firstName, user.middleName, user.lastName].filter(Boolean).join(' ');
    this.managerQuery = fullName;
    this.editForm.patchValue({ managerName: fullName, managerId: user.id });
    this.managerSuggestions = []; this.showManagerDropdown = false;
    this.cdr.detectChanges();
  }

  public clearManager() {
    this.managerQuery = '';
    this.editForm.patchValue({ managerName: '', managerId: '' });
    this.managerSuggestions = []; this.showManagerDropdown = false;
    this.cdr.detectChanges();
  }

  public toggleEditMode() {
    this.recordLockService.acquire('branches', this.branchId, this.branch?.name, this.bankId, this.branchId)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: () => this.enterEditMode(),
        error: (err) => this.messageService.add({
          severity: 'error',
          summary: this.translate.instant('COMMON.ERROR'),
          detail: err?.error?.message || this.translate.instant('COMMON.TOASTS.OPERATION_FAILED'),
        }),
      });
  }

  private enterEditMode() {
    this.isEditing = true;
    // The branch's own name/address follow its own data entry setting.
    this.translit.useBranch(this.branchId);
    this.loadSiblingBranches();
    // Pre-fill manager autocomplete query from saved data
    this.managerQuery = this.branch.managerName || '';
    this.managerSuggestions = []; this.showManagerDropdown = false;

    // Extract phone code and number
    let pCode = '+91';
    let pNumber = this.branch.phone || this.branch.phoneNumber || '';
    for (const code of ['+91', '+1', '+44', '+971', '+65', '+61']) {
      if (pNumber.startsWith(code)) { pCode = code; pNumber = pNumber.substring(code.length); break; }
    }

    // Formatted date for HTML date input
    const formattedDate = this.branch.openingDate
      ? new Date(this.branch.openingDate).toISOString().split('T')[0] : '';

    // Find country by stored country name
    const countryObj = this.countries.find(c => c.name === this.branch.country);
    const countryCode = countryObj?.code ?? 'IN';

    // Patch non-geo fields immediately. emitEvent:false throughout this
    // method's geo patches — this whole cascade is resolved manually below
    // (name → id per level, matching the branch's already-stored address),
    // so letting these patches also fire the onCountryChange/onStateChange/
    // onCityChange valueChanges subscriptions (wired for live user
    // interaction) would kick off a second, redundant fetch chain per level
    // and race to clear the very value being set here.
    this.editForm.patchValue({
      name:               this.branch.name,
      branchType:         this.branch.branchType || 'RETAIL_BRANCH',
      openingDate:        formattedDate,
      ifsc:               '',
      micrCode:           this.branch.micrCode || '',
      swiftCode:          this.branch.swiftCode || '',
      tier:               this.branch.tier || 'URBAN',
      email:              this.branch.email,
      phoneCode:          pCode,
      phone:              pNumber,
      addressLine1:       this.branch.addressLine1,
      addressLine2:       this.branch.addressLine2 || '',
      countryCode:        countryCode,
      postalCode:         this.branch.postalCode,
      parentBranchId:     this.branch.parentBranchId || '',
      managerName:        this.branch.managerName || '',
      managerId:          this.branch.managerId   || '',
      gstin:              this.branch.gstin || '',
      cashRetentionLimit: this.branch.cashRetentionLimit || null,
      weeklySchedule:     this.branch.weeklySchedule || null,
      isAtmAvailable:     this.branch.isAtmAvailable || false,
    }, { emitEvent: false });

    // Load states for the country, then cascade to city/village
    if (countryCode) {
      this.isLoadingStates = true;
      this.geoService.getStates(countryCode, true)
        .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingStates = false; this.cdr.markForCheck(); }))
        .subscribe({ next: (states) => {
          this.branchStates = states;
          const stateObj = states.find(s => s.name === this.branch.state);
          if (stateObj) {
            this.editForm.get('stateId')?.enable();
            this.editForm.patchValue({ stateId: stateObj.id }, { emitEvent: false });
            // Load cities
            this.isLoadingCities = true;
            this.geoService.getTowns(stateObj.id, true)
              .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingCities = false; this.cdr.markForCheck(); }))
              .subscribe({ next: (towns) => {
                this.filteredCities = towns;
                if (towns.length) this.editForm.get('city')?.enable();
                const cityObj = towns.find(t => t.name === this.branch.city);
                if (cityObj) {
                  this.editForm.patchValue({ city: cityObj.id }, { emitEvent: false });
                  // Load taluks, then the villages of the saved (or only) taluk
                  this.isLoadingTaluks = true;
                  this.geoService.getTaluks(cityObj.id, true)
                    .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingTaluks = false; this.cdr.markForCheck(); }))
                    .subscribe({ next: (taluks) => {
                      this.filteredTaluks = taluks;
                      if (!taluks.length) { this.loadVillagesFrom(this.geoService.getVillages(cityObj.id, true), false); return; }
                      const talukCtrl = this.editForm.get('taluk');
                      talukCtrl?.setValidators(Validators.required); talukCtrl?.enable({ emitEvent: false });
                      const tk = taluks.find(t => t.name === this.branch?.taluk) ?? (taluks.length === 1 ? taluks[0] : undefined);
                      if (!tk) { this.cdr.markForCheck(); return; }
                      this.editForm.patchValue({ taluk: tk.id }, { emitEvent: false });
                      this.loadVillagesFrom(this.geoService.getTalukVillages(tk.id, true), false);
                    }});
                }
                this.cdr.markForCheck();
              }});
          }
          this.cdr.markForCheck();
        }});
    }
  }

  public cancelEditMode() {
    this.isEditing = false;
    this.recordLockService.release('branches', this.branchId).pipe(takeUntil(this.destroy$)).subscribe({ error: () => {} });
  }

  /** The branch's own name/address in the clerk's script, to be saved
   *  alongside what was typed — see BanksComponent.localizedNames() for the
   *  same pattern (editForm here is flat, so no dotted-path remapping is
   *  needed). */
  private localizedNames(): Record<string, Record<string, string>> | null {
    return collectLocalizedNames(this.translit, this.editForm, BRANCH_TRANSLITERABLE_FIELDS);
  }

  public saveDetails() {
    if (this.editForm.invalid) {
      this.editForm.markAllAsTouched();
      this.messageService.add({ severity: 'warn', summary: this.translate.instant('BRANCH_DETAIL.TOASTS.VALIDATION_ERROR_TITLE'), detail: this.translate.instant('BRANCH_DETAIL.TOASTS.VALIDATION_ERROR_DETAIL')});
      this.cdr.detectChanges();
      scrollToFirstInvalidField(document.body);
      return;
    }
    
    this.isSaving = true;
    const vals = this.editForm.getRawValue();

    const payload = {
      name: vals.name.trim(),
      branchType: vals.branchType,
      openingDate: vals.openingDate,
      ...(!this.branch?.ifsc && vals.ifsc?.trim() ? { ifsc: vals.ifsc.toUpperCase().trim() } : {}),
      micrCode: vals.micrCode?.toUpperCase().trim() || null,
      swiftCode: vals.swiftCode?.toUpperCase().trim() || null,

      email: vals.email?.trim() || null,
      phone: `${vals.phoneCode}${vals.phone.trim()}`,
      addressLine1: vals.addressLine1.trim(),
      addressLine2: vals.addressLine2?.trim() || null,
      localizedNames: this.localizedNames() ?? undefined,
      // Fall back to the branch's already-stored name (not the raw, possibly-
      // empty control value) when the cascade found no matching geography
      // record — see bank-general.component.ts's saveBankDetails() for why:
      // a disabled, unmatched control's required validator never runs, so
      // without this fallback the save would silently blank out valid data.
      state:   this.branchStates.find(s => s.id === vals.stateId)?.name   || this.branch?.state || vals.stateId,
      city:    this.filteredCities.find(t => t.id === vals.city)?.name    || this.branch?.city || vals.city,
      taluk:   this.filteredTaluks.find(t => t.id === vals.taluk)?.name || (this.filteredTaluks.length ? null : this.branch?.taluk) || null,
      village: this.filteredVillages.find(v => v.id === vals.village)?.name || this.branch?.village || vals.village?.trim() || null,
      country: this.countries.find(c => c.code === vals.countryCode)?.name || this.branch?.country || vals.countryCode,
      postalCode: vals.postalCode.trim(),
      parentBranchId: vals.parentBranchId || null,

      // Real BranchEntity columns as of the 2026-08 metadata-to-columns
      // migration — no more nested metadata object.
      tier:               vals.tier,
      managerName:        vals.managerName?.trim() || null,
      managerId:          vals.managerId || null,
      gstin:              vals.gstin?.toUpperCase().trim() || null,
      cashRetentionLimit: vals.cashRetentionLimit || null,
      weeklySchedule:     vals.weeklySchedule,
      isAtmAvailable:     vals.isAtmAvailable,
    };

    this.http.patch(`/banks/${this.bankId}/branches/${this.branch.id}`, payload)
      .pipe(takeUntil(this.destroy$), finalize(() => { 
        this.isSaving = false; 
        this.cdr.detectChanges(); 
      }))
      .subscribe({
        next: (res: any) => {
          this.messageService.add({ severity: 'success', summary: this.translate.instant('COMMON.SUCCESS'), detail: res.message || this.translate.instant('BRANCH_DETAIL.TOASTS.UPDATED') });
          this.refreshData.emit();
          this.isEditing = false;
        },
        error: (err) => this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err.error?.message || this.translate.instant('BRANCH_DETAIL.TOASTS.UPDATE_FAILED') })
      });
  }

  public confirmDelete() { 
    this.showDeleteModal = true; 
  }

  public executeDelete() {
    this.isDeleting = true;
    this.http.delete(`/banks/${this.bankId}/branches/${this.branch.id}`)
      .pipe(takeUntil(this.destroy$), finalize(() => { 
        this.isDeleting = false; 
        this.cdr.detectChanges(); 
      }))
      .subscribe({
        next: (res: any) => {
          this.messageService.add({ severity: 'success', summary: this.translate.instant('BRANCH_DETAIL.TOASTS.DELETED_TITLE'), detail: res.message || this.translate.instant('BRANCH_DETAIL.TOASTS.DELETED') });
          this.showDeleteModal = false;
          setTimeout(() => this.router.navigate(['/banks', this.bankId]), 1000);
        },
        error: (err) => this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err.error?.message || this.translate.instant('BRANCH_DETAIL.TOASTS.DELETE_FAILED') })
      });
  }

  public getBranchTypeLabel(val: string): string {
    return this.branchTypes.find(t => t.value === val)?.label || val;
  }

  public getTierLabel(val: string): string {
    return this.tiers.find(t => t.value === val)?.label || val;
  }

  public isFieldInvalid(fieldName: string): boolean {
    const control = this.editForm.get(fieldName);
    return !!(control && control.invalid && (control.dirty || control.touched));
  }
}