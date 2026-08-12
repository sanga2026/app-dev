import {
  Component, OnInit, OnDestroy, OnChanges, SimpleChanges,
  Input, Output, EventEmitter, inject, ChangeDetectorRef, ChangeDetectionStrategy,
  ViewChild, ElementRef,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, Validators, ReactiveFormsModule, FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { Subject } from 'rxjs';
import { takeUntil, finalize, debounceTime, distinctUntilChanged } from 'rxjs/operators';

import { AppValidators } from '../../../../core/utils/app-validators.util';
import { DROPDOWN_OPTIONS } from '../../../../shared/constants/dropdown-options.constant';
import { GeographyService } from '../../../../shared/services/geography.service';
import { Country, State, Town, Village } from '../../../../shared/models/geography.model';
import { scrollToFirstInvalidField, scrollContainerToTop } from '../../../../core/utils/form-scroll.util';
import { ReferenceListService, DropdownOption } from '../../../../core/services/reference-list.service';

import { DialogModule }      from 'primeng/dialog';
import { InputSwitchModule } from 'primeng/inputswitch';
import { ToastModule }       from 'primeng/toast';
import { WeeklyScheduleEditorComponent, WeeklySchedule } from '../../weekly-schedule-editor/weekly-schedule-editor.component';
import { DigitsOnlyDirective } from '../../../directives/digits-only.directive';
import { getFieldErrorMessage } from '../../../utils/validation.util';
import { SearchSelectComponent, SearchSelectOption } from '../../ui/search-select/search-select.component';
import { ButtonComponent } from '../../ui/button/button.component';

@Component({
  selector: 'app-branch-onboard-modal',
  standalone: true,
  imports: [
    CommonModule, ReactiveFormsModule, FormsModule, TranslateModule,
    DialogModule, InputSwitchModule, ToastModule,
    WeeklyScheduleEditorComponent, DigitsOnlyDirective, SearchSelectComponent, ButtonComponent,
  ],
  changeDetection: ChangeDetectionStrategy.Default,
  templateUrl: './branch-onboard-modal.component.html',
})
export class BranchOnboardModalComponent implements OnInit, OnDestroy, OnChanges {
  @Input() visible = false;
  @Input() bankId!: string;

  @Output() visibleChange   = new EventEmitter<boolean>();
  @Output() onBranchCreated = new EventEmitter<any>();

  @ViewChild('modalBody') private modalBody?: ElementRef<HTMLElement>;

  // Fixed banner right below the header (outside the scrollable body) so an
  // API failure stays visible regardless of step/scroll position.
  public apiError: string | null = null;

  private fb     = inject(FormBuilder);
  private http   = inject(HttpClient);
  private msg    = inject(MessageService);
  private translate = inject(TranslateService);
  private cdr    = inject(ChangeDetectorRef);
  private geoSvc = inject(GeographyService);
  private referenceListSvc = inject(ReferenceListService);
  private destroy$ = new Subject<void>();

  // ── Wizard ──────────────────────────────────────────────────────────────
  currentStep = 0;
  readonly steps = [
    { label: 'BANK_DETAIL.BRANCH_MODAL.STEPS.IDENTITY',   icon: 'pi-id-card'    },
    { label: 'BANK_DETAIL.BRANCH_MODAL.STEPS.LOCATION',   icon: 'pi-map-marker' },
    { label: 'BANK_DETAIL.BRANCH_MODAL.STEPS.OPERATIONS', icon: 'pi-cog'        },
    { label: 'BANK_DETAIL.BRANCH_MODAL.STEPS.REVIEW',     icon: 'pi-eye'        },
  ];
  get isLastStep(): boolean { return this.currentStep === this.steps.length - 1; }

  // ── Forms ────────────────────────────────────────────────────────────────
  public branchForm!: FormGroup;
  public isSubmitting      = false;
  public stepDirection: 'forward' | 'backward' = 'forward';

  // ── Dropdowns ────────────────────────────────────────────────────────────
  public countryCodes = DROPDOWN_OPTIONS.COUNTRY_CODES;
  public tiers        = DROPDOWN_OPTIONS.TIERS;

  // ── Platform-managed (Reference Data) ────────────────────────────────────
  public branchTypes: DropdownOption[] = [];

  public countries:            Country[] = [];
  public branchStates:         State[]   = [];
  public filteredBranchCities: Town[]    = [];
  public filteredBranchVillages: Village[] = [];
  public isLoadingCountries  = false;
  public isLoadingStates     = false;
  public isLoadingCities     = false;
  public isLoadingVillages   = false;
  public get countryOptions(): SearchSelectOption[] {
    return this.countries.map((c) => ({ value: c.code, label: `${c.flag} ${c.name}` }));
  }
  public get stateOptions(): SearchSelectOption[] {
    return this.branchStates.map((s) => ({ value: s.id, label: s.name }));
  }
  public get cityOptions(): SearchSelectOption[] {
    return this.filteredBranchCities.map((t) => ({ value: t.id, label: t.name }));
  }
  public get villageOptions(): SearchSelectOption[] {
    return this.filteredBranchVillages.map((v) => ({ value: v.id, label: v.name }));
  }

  // Other branches of this bank, for the "Reports To" (parentBranchId)
  // picker — same list branch-general.component.ts's Detail edit form uses,
  // just without a "self" to exclude since this branch doesn't exist yet.
  public siblingBranches: any[] = [];
  private loadSiblingBranches() {
    if (!this.bankId) return;
    this.http.get<any>(`/banks/${this.bankId}/branches?limit=200&offset=0`)
      .pipe(takeUntil(this.destroy$))
      .subscribe({ next: (r) => { this.siblingBranches = r.data ?? r ?? []; this.cdr.detectChanges(); } });
  }

  // Manager autocomplete — bank-level search only (no branchId to scope to
  // yet, unlike the Detail page's version of this same picker).
  public managerQuery            = '';
  public managerSuggestions: any[] = [];
  public showManagerDropdown     = false;
  public isSearchingManager      = false;
  private managerSearch$         = new Subject<string>();

  ngOnInit() {
    this.initForms();
    this.resetForm();
    this.loadCountries();
    this.loadSiblingBranches();
    this.referenceListSvc.options('BRANCH_TYPE').pipe(takeUntil(this.destroy$)).subscribe((opts) => { this.branchTypes = opts; this.cdr.detectChanges(); });

    this.managerSearch$.pipe(
      debounceTime(300), distinctUntilChanged(), takeUntil(this.destroy$)
    ).subscribe(q => this._searchManagers(q));

    // app-search-select has no native (change) event to bind in the template
    // — react to each control's own valueChanges instead.
    this.branchForm.get('countryCode')?.valueChanges.pipe(takeUntil(this.destroy$)).subscribe((code) => this.onCountryChange(code));
    this.branchForm.get('stateId')?.valueChanges.pipe(takeUntil(this.destroy$)).subscribe((stateId) => this.onBranchStateChange(stateId));
    this.branchForm.get('city')?.valueChanges.pipe(takeUntil(this.destroy$)).subscribe((townId) => this.onBranchCityChange(townId));
    this.branchForm.get('village')?.valueChanges.pipe(takeUntil(this.destroy$)).subscribe((villageId) => this.onBranchVillageChange(villageId));
  }

  ngOnChanges(changes: SimpleChanges) {
    if (changes['visible']?.currentValue === true) {
      this.currentStep  = 0;
      if (this.branchForm) this.resetForm();
      this.loadSiblingBranches();
    }
  }

  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  // ── Init ─────────────────────────────────────────────────────────────────

  private initForms() {
    this.branchForm = this.fb.group({
      // Step 1
      name:        ['', [Validators.required, Validators.minLength(3), Validators.maxLength(255)]],
      branchType:  ['RETAIL_BRANCH', Validators.required],
      openingDate: ['', Validators.required],
      tier:        ['URBAN', Validators.required],
      // Optional — a branch of a cooperative bank/credit society that isn't
      // a NEFT/RTGS participant has no IFSC at all. Format is still
      // enforced whenever a value IS entered.
      ifsc:        ['', [Validators.pattern(AppValidators.FULL_IFSC_REGEX)]],
      micrCode:    ['', [Validators.pattern(AppValidators.MICR_CODE_REGEX)]],
      swiftCode:   ['', [Validators.pattern(AppValidators.SWIFT_CODE_REGEX)]],

      // Step 2
      phoneCode:   ['+91', Validators.required],
      phone:       ['', [Validators.required, Validators.pattern(AppValidators.MOBILE_REGEX)]],
      email:       ['', [Validators.pattern(AppValidators.EMAIL_REGEX), Validators.maxLength(150)]],
      addressLine1:['', [Validators.required, Validators.maxLength(255)]],
      addressLine2:['', Validators.maxLength(255)],
      countryCode: ['', Validators.required],
      stateId:     [{ value: '', disabled: true }, Validators.required],
      city:        [{ value: '', disabled: true }, Validators.required],
      village:     [{ value: '', disabled: true }],
      postalCode:  ['', [Validators.required, Validators.pattern(AppValidators.POSTAL_CODE_REGEX)]],

      // Step 3
      parentBranchId:     [''],
      managerName:        [''],
      managerId:          [''],
      gstin:              [''],
      cashRetentionLimit: [null, [Validators.min(0)]],
      weeklySchedule:     [null as WeeklySchedule | null],
      isAtmAvailable:     [false],
    });
  }

  private resetForm() {
    this.branchForm?.reset({
      branchType: 'RETAIL_BRANCH', tier: 'URBAN',
      phoneCode: '+91', weeklySchedule: null, isAtmAvailable: false,
    });
    ['stateId','city','village'].forEach(f => {
      this.branchForm?.get(f)?.disable();
      this.branchForm?.get(f)?.setValue('');
    });
    this.branchStates = []; this.filteredBranchCities = []; this.filteredBranchVillages = [];
    this.apiError = null;
    this.managerQuery = ''; this.managerSuggestions = []; this.showManagerDropdown = false;
  }

  // ── Wizard navigation ────────────────────────────────────────────────────

  get stepFields(): string[][] {
    return [
      ['name','branchType','openingDate','tier','ifsc','micrCode','swiftCode'],
      ['phoneCode','phone','email','addressLine1','addressLine2','countryCode','stateId','city','postalCode'],
      [],
      [],
    ];
  }

  /** Label/value summary for the final Review step — mirrors the Customer
   * onboarding modal's reviewSections pattern. */
  get reviewSections(): { title: string; rows: { label: string; value: string }[] }[] {
    const val = this.branchForm?.getRawValue() ?? {};
    const selectedCountry = this.countries.find(c => c.code === val.countryCode);
    const selectedState   = this.branchStates.find(s => s.id === val.stateId);
    const selectedCity    = this.filteredBranchCities.find(t => t.id === val.city);
    const selectedVillage = this.filteredBranchVillages.find(v => v.id === val.village);
    const selectedType    = this.branchTypes.find(t => t.value === val.branchType);
    const selectedParent  = this.siblingBranches.find(b => b.id === val.parentBranchId);

    return [
      {
        title: this.translate.instant('BANK_DETAIL.BRANCH_MODAL.STEPS.IDENTITY'),
        rows: [
          { label: this.translate.instant('BANK_DETAIL.BRANCH_MODAL.IDENTITY.NAME_LABEL'), value: val.name || '—' },
          { label: this.translate.instant('BANK_DETAIL.BRANCH_MODAL.IDENTITY.BRANCH_TYPE'), value: selectedType ? this.translate.instant(selectedType.label) : (val.branchType || '—') },
          { label: this.translate.instant('BANK_DETAIL.BRANCH_MODAL.IDENTITY.INAUGURATION_DATE'), value: val.openingDate || '—' },
          { label: this.translate.instant('BANK_DETAIL.BRANCH_MODAL.IDENTITY.TIER_LABEL'), value: val.tier ? this.translate.instant('DROPDOWN_VALUES.TIERS.' + val.tier) : '—' },
          { label: this.translate.instant('BANK_DETAIL.BRANCH_MODAL.IDENTITY.IFSC_LABEL'), value: val.ifsc || '—' },
          { label: this.translate.instant('BANK_DETAIL.BRANCH_MODAL.IDENTITY.MICR_CODE'), value: val.micrCode || '—' },
          { label: this.translate.instant('BANK_DETAIL.BRANCH_MODAL.IDENTITY.SWIFT_CODE'), value: val.swiftCode || '—' },
        ],
      },
      {
        title: this.translate.instant('BANK_DETAIL.BRANCH_MODAL.STEPS.LOCATION'),
        rows: [
          { label: this.translate.instant('COMMON.FORM.PHONE'), value: val.phone ? `${val.phoneCode} ${val.phone}` : '—' },
          { label: this.translate.instant('BANK_DETAIL.BRANCH_MODAL.LOCATION.EMAIL_LABEL'), value: val.email || '—' },
          { label: this.translate.instant('BANK_DETAIL.BRANCH_MODAL.LOCATION.ADDRESS_1_LABEL'), value: val.addressLine1 || '—' },
          { label: this.translate.instant('BANK_DETAIL.BRANCH_MODAL.LOCATION.ADDRESS_2_LABEL'), value: val.addressLine2 || '—' },
          { label: this.translate.instant('BANK_DETAIL.BRANCH_MODAL.STEPS.LOCATION'), value: [selectedVillage?.name, selectedCity?.name, selectedState?.name, selectedCountry?.name].filter(Boolean).join(', ') || '—' },
          { label: this.translate.instant('BANK_DETAIL.BRANCH_MODAL.LOCATION.PIN_LABEL'), value: val.postalCode || '—' },
        ],
      },
      {
        title: this.translate.instant('BANK_DETAIL.BRANCH_MODAL.STEPS.OPERATIONS'),
        rows: [
          { label: this.translate.instant('BANK_DETAIL.BRANCH_MODAL.OPERATIONS.MANAGER_LABEL'), value: val.managerName || '—' },
          { label: this.translate.instant('BRANCH_DETAIL.GENERAL.LABELS.REPORTS_TO'), value: selectedParent?.name || '—' },
          { label: this.translate.instant('BANK_DETAIL.BRANCH_MODAL.OPERATIONS.GSTIN_LABEL'), value: val.gstin || '—' },
          { label: this.translate.instant('BANK_DETAIL.BRANCH_MODAL.OPERATIONS.VAULT_LIMIT_LABEL'), value: val.cashRetentionLimit != null && val.cashRetentionLimit !== '' ? `₹${val.cashRetentionLimit}` : '—' },
          { label: this.translate.instant('BANK_DETAIL.BRANCH_MODAL.OPERATIONS.ATM_LABEL'), value: val.isAtmAvailable ? 'Yes' : 'No' },
        ],
      },
    ];
  }

  nextStep() {
    const fields = this.stepFields[this.currentStep];
    let invalid = false;
    fields.forEach(f => {
      const ctrl = this.branchForm.get(f);
      ctrl?.markAsTouched();
      if (ctrl?.invalid) invalid = true;
    });
    if (invalid) {
      this.cdr.detectChanges();
      scrollToFirstInvalidField(this.modalBody?.nativeElement || document.body);
      return;
    }
    if (this.currentStep < this.steps.length - 1) {
      this.stepDirection = 'forward';
      this.currentStep++;
      this.apiError = null;
      this.cdr.detectChanges();
      scrollContainerToTop(this.modalBody?.nativeElement);
    }
  }

  prevStep() {
    if (this.currentStep > 0) {
      this.stepDirection = 'backward';
      this.currentStep--;
      this.cdr.detectChanges();
      scrollContainerToTop(this.modalBody?.nativeElement);
    }
  }

  getProgress(): number { return ((this.currentStep + 1) / this.steps.length) * 100; }

  // ── Geography cascade ────────────────────────────────────────────────────

  private loadCountries() {
    this.isLoadingCountries = true;
    this.geoSvc.getCountries(true)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingCountries = false; this.cdr.detectChanges(); }))
      .subscribe({ next: (c) => { this.countries = c; this.cdr.detectChanges(); } });
  }

  public onCountryChange(code: string) {
    const s = this.branchForm.get('stateId'); const c = this.branchForm.get('city'); const v = this.branchForm.get('village');
    this.branchStates = []; this.filteredBranchCities = []; this.filteredBranchVillages = [];
    s?.setValue(''); s?.disable(); c?.setValue(''); c?.disable(); v?.setValue(''); v?.disable();
    if (!code) return;
    this.isLoadingStates = true;
    this.geoSvc.getStates(code, true)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingStates = false; this.cdr.detectChanges(); }))
      .subscribe({ next: (st) => { this.branchStates = st; if (st.length) s?.enable(); this.cdr.detectChanges(); } });
  }

  public onBranchStateChange(stateId: string) {
    const c = this.branchForm.get('city'); const v = this.branchForm.get('village');
    this.filteredBranchCities = []; this.filteredBranchVillages = [];
    c?.setValue(''); c?.disable(); v?.setValue(''); v?.disable();
    if (!stateId) return;
    this.isLoadingCities = true;
    this.geoSvc.getTowns(stateId, true)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingCities = false; this.cdr.detectChanges(); }))
      .subscribe({ next: (t) => { this.filteredBranchCities = t; if (t.length) c?.enable(); this.cdr.detectChanges(); } });
  }

  public onBranchCityChange(townId: string) {
    const v = this.branchForm.get('village');
    this.filteredBranchVillages = []; v?.setValue(''); v?.disable();

    const town = this.filteredBranchCities.find(t => t.id === townId);
    if (town?.pinCode) {
      this.branchForm.get('postalCode')?.setValue(town.pinCode);
    }

    if (!townId) return;
    this.isLoadingVillages = true;
    this.geoSvc.getVillages(townId, true)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingVillages = false; this.cdr.detectChanges(); }))
      .subscribe({ next: (vl) => { this.filteredBranchVillages = vl; if (vl.length) v?.enable(); this.cdr.detectChanges(); } });
  }

  public onBranchVillageChange(villageId: string) {
    const village = this.filteredBranchVillages.find(v => v.id === villageId);
    if (village?.pinCode) {
      this.branchForm.get('postalCode')?.setValue(village.pinCode);
    }
  }

  // ── Manager autocomplete (bank-level — no branchId exists yet) ──────────

  public onManagerQueryChange(query: string) {
    this.managerQuery = query;
    if (this.branchForm.get('managerId')?.value) {
      this.branchForm.patchValue({ managerId: '' });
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
    this.http.get<any>(`/banks/${this.bankId}/users?search=${encodeURIComponent(query)}&limit=10&offset=0&isManager=true`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isSearchingManager = false; this.cdr.detectChanges(); }))
      .subscribe({ next: (r) => { this.managerSuggestions = r.data || r || []; this.cdr.detectChanges(); } });
  }

  public selectManager(user: any) {
    const fullName = [user.firstName, user.middleName, user.lastName].filter(Boolean).join(' ');
    this.managerQuery = fullName;
    this.branchForm.patchValue({ managerName: fullName, managerId: user.id });
    this.managerSuggestions = []; this.showManagerDropdown = false;
    this.cdr.detectChanges();
  }

  public clearManager() {
    this.managerQuery = '';
    this.branchForm.patchValue({ managerName: '', managerId: '' });
    this.managerSuggestions = []; this.showManagerDropdown = false;
    this.cdr.detectChanges();
  }

  // ── Submit branch ─────────────────────────────────────────────────────────

  public submitBranch() {
    this.branchForm.markAllAsTouched();
    if (this.branchForm.invalid) {
      this.msg.add({ severity: 'warn', summary: this.translate.instant('BRANCH_ONBOARD_MODAL.TOASTS.VALIDATION_TITLE'), detail: this.translate.instant('BRANCH_ONBOARD_MODAL.TOASTS.VALIDATION') });
      this.cdr.detectChanges();
      scrollToFirstInvalidField(this.modalBody?.nativeElement || document.body);
      return;
    }
    this.apiError = null;
    this.isSubmitting = true;
    const vals = this.branchForm.getRawValue();

    const selectedCountry = this.countries.find(c => c.code === vals.countryCode);
    const selectedState   = this.branchStates.find(s => s.id === vals.stateId);
    const selectedCity    = this.filteredBranchCities.find(t => t.id === vals.city);
    const selectedVillage = this.filteredBranchVillages.find(v => v.id === vals.village);

    const payload = {
      name:         vals.name.trim(),
      branchType:   vals.branchType,
      openingDate:  vals.openingDate,
      ifsc:         vals.ifsc?.trim() ? vals.ifsc.toUpperCase().trim() : null,
      micrCode:     vals.micrCode?.toUpperCase().trim() || null,
      swiftCode:    vals.swiftCode?.toUpperCase().trim() || null,
      addressLine1: vals.addressLine1.trim(),
      addressLine2: vals.addressLine2?.trim() || null,
      country:      selectedCountry?.name ?? vals.countryCode,
      state:        selectedState?.name   ?? '',
      city:         selectedCity?.name    ?? vals.city,
      village:      selectedVillage?.name ?? null,
      postalCode:   vals.postalCode.trim(),
      phone:        `${vals.phoneCode}${vals.phone.trim()}`,
      email:        vals.email?.trim() || null,
      parentBranchId: vals.parentBranchId || null,
      metadata: {
        tier:               vals.tier,
        managerName:        vals.managerName?.trim() || null,
        managerId:          vals.managerId || null,
        gstin:              vals.gstin?.toUpperCase().trim() || null,
        cashRetentionLimit: vals.cashRetentionLimit || null,
        weeklySchedule:     vals.weeklySchedule,
        isAtmAvailable:     vals.isAtmAvailable,
      },
    };

    this.http.post(`/banks/${this.bankId}/branches`, payload)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isSubmitting = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (res: any) => {
          const branch = res.data || res;
          this.msg.add({ severity: 'success', summary: this.translate.instant('BRANCH_ONBOARD_MODAL.TOASTS.BRANCH_CREATED_TITLE'), detail: res.message || this.translate.instant('BRANCH_ONBOARD_MODAL.TOASTS.BRANCH_CREATED') });
          this.onBranchCreated.emit(branch);
          this.closeModal();
        },
        error: (err) => {
          const m = Array.isArray(err.error?.message) ? err.error.message[0] : err.error?.message;
          const detail = m || this.translate.instant('BRANCH_ONBOARD_MODAL.TOASTS.FAILED');
          this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail });
          this.apiError = detail;
          scrollContainerToTop(this.modalBody?.nativeElement);
        },
      });
  }

  public closeModal() {
    this.visible = false;
    this.visibleChange.emit(false);
    this.currentStep = 0;
    this.resetForm();
  }

  public isInvalid(path: string): boolean {
    const ctrl = this.branchForm.get(path);
    return !!(ctrl?.invalid && (ctrl.dirty || ctrl.touched));
  }

  public getBranchTypeLabel(val: string): string {
    return this.branchTypes.find(t => t.value === val)?.label || val;
  }

  public errorMsg(path: string, labelKey: string): string {
    const ctrl = this.branchForm.get(path);
    if (!ctrl?.errors) return '';
    if (ctrl.errors['pattern'] && !ctrl.errors['required']) {
      if (path.includes('ifsc'))       return this.translate.instant('BANK_DETAIL.BRANCH_MODAL.IDENTITY.IFSC_ERROR');
      if (path.includes('micr'))       return this.translate.instant('BANK_DETAIL.BRANCH_MODAL.IDENTITY.MICR_ERROR');
      if (path.includes('swift'))      return this.translate.instant('BANK_DETAIL.BRANCH_MODAL.IDENTITY.SWIFT_ERROR');
      if (path.includes('phone'))      return this.translate.instant('BANK_DETAIL.BRANCH_MODAL.LOCATION.PHONE_ERROR');
      if (path.includes('email'))      return this.translate.instant('BANK_DETAIL.BRANCH_MODAL.LOCATION.EMAIL_ERROR');
      if (path.includes('postal'))     return this.translate.instant('BANK_DETAIL.BRANCH_MODAL.LOCATION.PIN_ERROR');
    }
    return getFieldErrorMessage(ctrl, this.translate.instant(labelKey), this.translate);
  }
}
