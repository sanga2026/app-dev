// src/app/features/admin/banks/banks.component.ts

import { Component, OnInit, OnDestroy, inject, ChangeDetectionStrategy, ChangeDetectorRef } from '@angular/core';
import { scrollToFirstInvalidField } from '../../../core/utils/form-scroll.util';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, Validators, ReactiveFormsModule, FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { Router, ActivatedRoute } from '@angular/router';
import { MessageService } from 'primeng/api';
import { Subject, EMPTY } from 'rxjs';
import { takeUntil, finalize, catchError, debounceTime, distinctUntilChanged } from 'rxjs/operators';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

import { AppValidators } from '../../../core/utils/app-validators.util';
import { readListFilters, writeListFilters } from '../../../core/utils/list-filter-sync.util';
import { GeographyService } from '../../../shared/services/geography.service';
import { RealtimeService } from '../../../core/services/realtime.service';
import { State, Town, Village } from '../../../shared/models/geography.model';
import { CurrenciesService } from '../../../shared/services/currencies.service';
import { Currency } from '../../../shared/models/currency.model';
import { SubscriptionPlansService } from '../../../shared/services/subscription-plans.service';
import { SubscriptionPlan, BillingCycle } from '../../../shared/models/bank.model';
import { getFieldErrorMessage } from '../../../shared/utils/validation.util';

// PrimeNG Modules
import { TableModule } from 'primeng/table';
import { DialogModule } from 'primeng/dialog';
import { StepsModule } from 'primeng/steps';
import { ToastModule } from 'primeng/toast';
import { InputSwitchModule } from 'primeng/inputswitch'; // 🚀 Added InputSwitchModule
import { TooltipModule } from 'primeng/tooltip';
import { HasPermissionDirective } from '../../../shared/directives/has-permission.directive';
import { InfiniteScrollDirective } from '../../../shared/directives/infinite-scroll.directive';
import { DigitsOnlyDirective } from '../../../shared/directives/digits-only.directive';
import { ConfirmModalComponent } from '../../../shared/components/modals/confirm-modal/confirm-modal.component';
import { RecordCountComponent } from '../../../shared/components/ui/record-count/record-count.component';

@Component({
  selector: 'app-banks-management',
  standalone: true,
  imports: [
    CommonModule,
    ReactiveFormsModule,
    FormsModule, // 🚀 Required for [(ngModel)] in the input switch
    TableModule,
    DialogModule,
    StepsModule,
    ToastModule,
    InputSwitchModule, // 🚀 Required for the toggle UI
    TooltipModule,
    TranslateModule,
    HasPermissionDirective, // 🚀 Added to imports array
    InfiniteScrollDirective,
    ConfirmModalComponent,
    DigitsOnlyDirective,
    RecordCountComponent
  ],
  templateUrl: './banks.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class BanksComponent implements OnInit, OnDestroy {
  /* =========================================================================
   * 1. DEPENDENCY INJECTION
   * ========================================================================= */
  private fb = inject(FormBuilder);
  private http = inject(HttpClient);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private messageService = inject(MessageService);
  private cdr = inject(ChangeDetectorRef);
  private translate = inject(TranslateService);
  private geoService = inject(GeographyService);
  private currenciesService = inject(CurrenciesService);
  private subscriptionPlansService = inject(SubscriptionPlansService);
  private realtimeService = inject(RealtimeService);
  private destroy$ = new Subject<void>();
  private searchSubject = new Subject<string>();

  /* =========================================================================
   * 2. STATE MANAGEMENT & STATIC DATA
   * ========================================================================= */
  public banks: any[] = [];
  public isLoading = false;
  public isLoadingMore = false;
  public limit = 10;
  public offset = 0;
  public hasMoreBanks = true;
  public total = 0;
  public searchQuery = '';
  /** Fixed system enum (every tenant bank shares Active/Suspended), so a
   * static list is correct here — unlike accountType-style filters. */
  public statusFilter = '';
  public readonly statusFilters = [{ value: '', label: 'All' }, { value: 'true', label: 'Active' }, { value: 'false', label: 'Suspended' }];

  public showOnboardModal = false;
  public currentStepIndex = 0;
  public isSubmitting = false;

  public onboardForm!: FormGroup;
  private stepGroups = ['identity', 'contact', 'plan'];

  public readonly steps = [
    'BANKS.STEPS.IDENTITY',
    'BANKS.STEPS.CONTACT',
    'BANKS.STEPS.PLAN',
    'BANKS.STEPS.REVIEW',
  ];

  /** The currently-selected catalog plan object, looked up by id — used by
   * both the Plan step's card grid (to show the selected state) and the
   * Review step's plan summary card. */
  public get selectedPlan(): SubscriptionPlan | undefined {
    const planId = this.onboardForm.get('plan.planId')?.value;
    return this.availablePlans.find(p => p.id === planId);
  }

  public get reviewRows(): { label: string; value: string }[] {
    const v = this.onboardForm.getRawValue();
    const selectedCountry = this.countries.find(c => c.code === v.contact.countryCode);
    const selectedState   = this.states.find(s => s.id === v.contact.stateId);
    const selectedCity    = this.filteredCities.find(t => t.id === v.contact.city);
    return [
      { label: 'BANKS.REVIEW.BANK',     value: v.identity.name },
      { label: 'BANKS.REVIEW.CATEGORY', value: this.bankCategories.find(c => c.value === v.identity.bankCategory)?.label ?? v.identity.bankCategory },
      { label: 'BANKS.REVIEW.IFSC',     value: v.identity.ifscPrefix?.toUpperCase() },
      { label: 'BANKS.REVIEW.TAX_ID',   value: v.identity.taxIdentifier?.toUpperCase() },
      { label: 'BANKS.REVIEW.PAN',      value: v.identity.panNumber?.toUpperCase() },
      { label: 'BANKS.REVIEW.RBI_LICENSE', value: v.identity.rbiLicenseNumber?.toUpperCase() },
      { label: 'BANKS.REVIEW.SWIFT',    value: v.identity.swiftCode?.toUpperCase() },
      { label: 'BANKS.REVIEW.CURRENCY', value: v.identity.baseCurrency },
      { label: 'BANKS.REVIEW.ESTABLISHED_DATE', value: v.identity.establishedDate },
      { label: 'BANKS.REVIEW.EMAIL',    value: v.contact.hqEmail },
      { label: 'BANKS.REVIEW.PHONE',    value: v.contact.hqPhone ? `${v.contact.phoneCode} ${v.contact.hqPhone}` : '' },
      { label: 'BANKS.REVIEW.LOCATION', value: [selectedCity?.name, selectedState?.name, selectedCountry?.name].filter(Boolean).join(', ') },
    ];
  }

  public countryCodes = [
    { label: 'IN (+91)', value: '+91' },
    { label: 'US (+1)', value: '+1' },
    { label: 'UK (+44)', value: '+44' },
    { label: 'UAE (+971)', value: '+971' }
  ];

  // Geography dropdowns — all loaded from API, full cascade
  public countries: any[] = [];
  public states: State[] = [];
  public filteredCities: Town[] = [];
  public filteredVillages: Village[] = [];
  public isLoadingCountries = false;
  public isLoadingStates = false;
  public isLoadingCities = false;
  public isLoadingVillages = false;

  // Loaded from the platform's subscription_plans catalog (Super-Admin
  // managed via the Subscription Plans admin page) — NOT a hardcoded
  // SILVER/GOLD/PLATINUM list. Only active plans are offered here; a
  // retired plan stays valid for whoever's already on it but shouldn't be
  // picked by a NEW tenant.
  public availablePlans: SubscriptionPlan[] = [];
  public isLoadingPlans = false;

  // No hardcoded "(5% off)"-style suffixes — discounts are promotion-driven
  // now, not a fixed cycle percentage (see PromotionEntity on the backend).
  public readonly billingCycles: { value: BillingCycle; label: string }[] = [
    { value: 'MONTHLY',   label: 'Monthly' },
    { value: 'QUARTERLY', label: 'Quarterly' },
    { value: 'ANNUAL',    label: 'Annual' },
  ];

  private loadSubscriptionPlans() {
    this.isLoadingPlans = true;
    this.subscriptionPlansService.getAll(true)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingPlans = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (plans) => {
          this.availablePlans = plans;
          // Default to the first (cheapest — API sorts by basePriceMonthly
          // ascending) active plan once loaded, if nothing's selected yet.
          if (!this.onboardForm.get('plan.planId')?.value && plans.length) {
            this.onboardForm.get('plan.planId')?.setValue(plans[0].id);
          }
          this.cdr.markForCheck();
        },
      });
  }

  // RBI regulatory classification — mirrors BankCategory on the backend.
  public bankCategories = [
    { value: 'PUBLIC_SECTOR',  label: 'Public Sector' },
    { value: 'PRIVATE_SECTOR', label: 'Private Sector' },
    { value: 'COOPERATIVE',    label: 'Cooperative' },
    { value: 'REGIONAL_RURAL', label: 'Regional Rural' },
    { value: 'SMALL_FINANCE',  label: 'Small Finance' },
    { value: 'PAYMENTS_BANK',  label: 'Payments Bank' },
  ];

  // Common IANA zones relevant to an India-first platform that also serves
  // NRE/NRO accounts — not exhaustive, just the realistic set for onboarding.
  public timezones = [
    'Asia/Kolkata', 'Asia/Dubai', 'Asia/Singapore', 'Europe/London',
    'America/New_York', 'Australia/Sydney',
  ];

  // Bounds the "Established Date" date-picker — a bank can't have been
  // established in the future.
  public readonly today = new Date().toISOString().slice(0, 10);

  public currencies: Currency[] = [];
  private loadCurrencies() {
    this.currenciesService.getAll(true)
      .pipe(takeUntil(this.destroy$))
      .subscribe({ next: (c) => { this.currencies = c; this.cdr.markForCheck(); } });
  }

  /* =========================================================================
   * 3. LIFECYCLE HOOKS
   * ========================================================================= */
  ngOnInit() {
    this.initForm();

    // Restore filters from the URL — survives a detail-page-and-back trip
    // (BackButtonComponent's Location.back() lands on this exact URL) and a
    // hard refresh (they're literally part of the current URL already).
    const qp = readListFilters(this.route);
    if (qp['search']) this.searchQuery = qp['search'];
    if (qp['status']) this.statusFilter = qp['status'];

    this.fetchBanks();

    // Live: a bank created/updated anywhere refreshes this list.
    this.realtimeService.onResource('banks')
      .pipe(debounceTime(500), takeUntil(this.destroy$))
      .subscribe(() => this.fetchBanks(false));
    this.loadCountries();
    this.loadCurrencies();
    this.loadSubscriptionPlans();

    this.searchSubject.pipe(takeUntil(this.destroy$), debounceTime(500), distinctUntilChanged())
      .subscribe((query) => {
        this.searchQuery = query;
        this.persistFilters();
        this.fetchBanks(false);
      });
  }

  private persistFilters() {
    writeListFilters(this.router, this.route, { search: this.searchQuery, status: this.statusFilter });
  }

  public onSearch(event: Event) {
    this.searchSubject.next((event.target as HTMLInputElement).value);
  }

  public setStatusFilter(v: string) {
    this.statusFilter = v;
    this.persistFilters();
    this.fetchBanks(false);
  }

  public hasActiveFilters(): boolean {
    return !!this.searchQuery || !!this.statusFilter;
  }

  public clearFilters() {
    this.searchQuery = '';
    this.statusFilter = '';
    this.persistFilters();
    this.fetchBanks(false);
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }

  /* =========================================================================
   * 4. FORM INITIALIZATION
   * ========================================================================= */
  private initForm() {
    this.onboardForm = this.fb.group({
      identity: this.fb.group({
        // maxLength must mirror the backend's BankEntity.name column
        // (varchar 255) and CreateBankDto's @MaxLength(255) — legal names
        // for cooperative/regional institutions can run long.
        name: ['', [Validators.required, Validators.minLength(3), Validators.maxLength(255)]],
        // All three optional: cooperative banks/credit societies commonly
        // have none of IFSC (not NEFT/RTGS participants), CIN (registered
        // under a Cooperative Societies Act, not the Companies Act), or
        // GSTIN (below the registration threshold). Format is still
        // enforced whenever a value IS entered.
        ifscPrefix: ['', [Validators.pattern(AppValidators.IFSC_PREFIX_REGEX)]],
        taxIdentifier: ['', [Validators.pattern(AppValidators.TAX_ID_REGEX)]],
        registrationNumber: ['', [Validators.pattern(AppValidators.CIN_REGEX)]],
        // Also optional: RBI license may not exist yet at onboarding time for
        // a cooperative awaiting its license, and SWIFT only applies to banks
        // doing cross-border wires.
        rbiLicenseNumber: ['', [Validators.pattern(AppValidators.RBI_LICENSE_REGEX)]],
        swiftCode: ['', [Validators.pattern(AppValidators.SWIFT_CODE_REGEX)]],
        panNumber: ['', [Validators.pattern(AppValidators.PAN_REGEX)]],
        bankCategory: ['PRIVATE_SECTOR', Validators.required],
        baseCurrency: ['INR', Validators.required],
        timezone: ['Asia/Kolkata', Validators.required],
        // maxLength mirrors BankEntity.website (varchar 255) — the pattern
        // alone doesn't bound length, so an overlong URL used to pass here
        // and only get rejected by the backend DTO.
        website: ['', [Validators.maxLength(255), Validators.pattern(AppValidators.URL_REGEX)]],
        // Optional — informational only, not used in any deploy/billing logic.
        establishedDate: ['']
      }),
      contact: this.fb.group({
        // maxLength mirrors BankEntity.hqEmail (varchar 100).
        hqEmail:      ['', [Validators.required, Validators.pattern(AppValidators.EMAIL_REGEX), Validators.maxLength(100)]],
        phoneCode:    ['+91', Validators.required],
        hqPhone:      ['', [Validators.required, Validators.pattern(/^[0-9]{10}$/)]],
        // maxLength mirrors BankEntity.addressLine1/2 (varchar 255) — was
        // previously capped at 150, more restrictive than the backend
        // actually allows.
        addressLine1: ['', [Validators.required, Validators.maxLength(255)]],
        addressLine2: ['', Validators.maxLength(255)],
        countryCode:  ['', Validators.required],             // 2-char ISO code e.g. IN
        stateId:      [{ value: '', disabled: true }, Validators.required],
        city:         [{ value: '', disabled: true }, Validators.required],
        village:      [{ value: '', disabled: true }],
        postalCode:   ['', [Validators.required, Validators.pattern(AppValidators.POSTAL_CODE_REGEX)]],
      }),
      plan: this.fb.group({
        planId: ['', Validators.required],
        billingCycle: ['MONTHLY', Validators.required]
      })
    });
  }

  /* =========================================================================
   * 5. GEOGRAPHY CASCADE  (Country → State → City → Village)
   * ========================================================================= */
  private loadCountries() {
    this.isLoadingCountries = true;
    this.geoService.getCountries(true)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingCountries = false; this.cdr.markForCheck(); }))
      .subscribe({ next: (c) => { this.countries = c; this.cdr.markForCheck(); } });
  }

  public onCountryChange(countryCode: string) {
    const stateCtrl   = this.onboardForm.get('contact.stateId');
    const cityCtrl    = this.onboardForm.get('contact.city');
    const villageCtrl = this.onboardForm.get('contact.village');

    this.states = []; this.filteredCities = []; this.filteredVillages = [];
    stateCtrl?.setValue('');   stateCtrl?.disable();
    cityCtrl?.setValue('');    cityCtrl?.disable();
    villageCtrl?.setValue(''); villageCtrl?.disable();

    if (!countryCode) return;
    this.isLoadingStates = true;
    this.geoService.getStates(countryCode, true)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingStates = false; this.cdr.markForCheck(); }))
      .subscribe({ next: (s) => { this.states = s; if (s.length) stateCtrl?.enable(); this.cdr.markForCheck(); } });
  }

  public onStateChange(stateId: string) {
    const cityCtrl    = this.onboardForm.get('contact.city');
    const villageCtrl = this.onboardForm.get('contact.village');

    this.filteredCities = []; this.filteredVillages = [];
    cityCtrl?.setValue('');    cityCtrl?.disable();
    villageCtrl?.setValue(''); villageCtrl?.disable();

    if (!stateId) return;
    this.isLoadingCities = true;
    this.geoService.getTowns(stateId, true)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingCities = false; this.cdr.markForCheck(); }))
      .subscribe({ next: (t) => { this.filteredCities = t; if (t.length) cityCtrl?.enable(); this.cdr.markForCheck(); } });
  }

  public onCityChange(townId: string) {
    const villageCtrl = this.onboardForm.get('contact.village');

    this.filteredVillages = [];
    villageCtrl?.setValue(''); villageCtrl?.disable();

    // Suggest the postal code from the town's own master-data pinCode —
    // still a plain editable field, so the user can override it (e.g. a
    // village-level pinCode differs from its parent town's).
    const town = this.filteredCities.find(t => t.id === townId);
    if (town?.pinCode) {
      this.onboardForm.get('contact.postalCode')?.setValue(town.pinCode);
    }

    if (!townId) return;
    this.isLoadingVillages = true;
    this.geoService.getVillages(townId, true)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingVillages = false; this.cdr.markForCheck(); }))
      .subscribe({ next: (v) => { this.filteredVillages = v; if (v.length) villageCtrl?.enable(); this.cdr.markForCheck(); } });
  }

  public onVillageChange(villageId: string) {
    const village = this.filteredVillages.find(v => v.id === villageId);
    if (village?.pinCode) {
      this.onboardForm.get('contact.postalCode')?.setValue(village.pinCode);
    }
  }

  // deploymentStatus is now a real typed column on the bank (see
  // Bank model) rather than a key inside a `settings` JSONB blob — this
  // helper still guards against a missing/undefined value defensively.
  public deploymentStatusOf(bank: any): 'DRAFT' | 'ACTIVE' {
    return bank?.deploymentStatus === 'DRAFT' ? 'DRAFT' : 'ACTIVE';
  }

  public navigateToBank(bankId: string) {
    if (!bankId) return;
    this.router.navigate(['/banks', bankId]);
  }

  /* =========================================================================
   * 6. DATA FETCHING
   * ========================================================================= */
  public fetchBanks(isLoadMore = false) {
    if ((isLoadMore && this.isLoadingMore) || (!isLoadMore && this.isLoading)) return;

    if (!isLoadMore) {
      this.offset = 0;
      this.banks = [];
      this.hasMoreBanks = true;
      this.isLoading = true;
    } else {
      this.isLoadingMore = true;
    }

    // 🚀 Ensure this matches your interceptor or exact backend route (e.g., /api/v1/banks)
    const searchParam = this.searchQuery ? `&search=${encodeURIComponent(this.searchQuery)}` : '';
    const statusParam = this.statusFilter ? `&isActive=${this.statusFilter}` : '';
    this.http.get<any>(`/banks?limit=${this.limit}&offset=${this.offset}${searchParam}${statusParam}`)
      .pipe(
        takeUntil(this.destroy$),
        finalize(() => {
          this.isLoading = false;
          this.isLoadingMore = false;
          this.cdr.markForCheck();
        })
      )
      .subscribe({
        next: (response) => {
          const newBanks = response.data || [];
          this.banks = [...this.banks, ...newBanks];
          this.offset += this.limit;
          if (newBanks.length < this.limit) this.hasMoreBanks = false;
          this.total = response.total ?? this.banks.length;
        },
        error: (err) => {
          this.hasMoreBanks = false;
          this.showDirectToast('error', 'COMMON.ERROR', err?.error?.message || this.translate.instant('BANKS.VALIDATION.FETCH_FAILED'));
        }
      });
  }

  public loadMoreBanks() {
    this.fetchBanks(true);
  }

  /* =========================================================================
   * 7. WIZARD NAVIGATION & SUBMISSION
   * ========================================================================= */
  public selectPlan(planId: string) {
    this.onboardForm.get('plan.planId')?.setValue(planId);
  }

  public nextStep() {
    const currentGroupName = this.stepGroups[this.currentStepIndex];
    const currentGroup = this.onboardForm.get(currentGroupName) as FormGroup;

    // Safety check: Only validate if the group actually exists (Step 3/Review has no group)
    if (currentGroup && currentGroup.invalid) {
      currentGroup.markAllAsTouched();
      this.showToast('warn', 'BANKS.VALIDATION.ERROR_TITLE', 'BANKS.VALIDATION.ERROR_DETAIL');
      this.cdr.detectChanges();
      scrollToFirstInvalidField(document.body);
      return;
    }

    if (this.currentStepIndex < 3) this.currentStepIndex++;
  }

  public prevStep() {
    if (this.currentStepIndex > 0) this.currentStepIndex--;
  }

  public submitBank() {
    if (this.onboardForm.invalid) {
      this.onboardForm.markAllAsTouched();
      this.showToast('warn', 'BANKS.VALIDATION.ERROR_TITLE', 'BANKS.VALIDATION.ERROR_DETAIL');
      this.cdr.detectChanges();
      scrollToFirstInvalidField(document.body);
      return;
    }
    this.isSubmitting = true;
    const formVals = this.onboardForm.getRawValue();

    // Resolve human-readable names from UUID/code references
    const selectedCountry = this.countries.find(c => c.code === formVals.contact.countryCode);
    const selectedState   = this.states.find(s => s.id === formVals.contact.stateId);
    const selectedCity    = this.filteredCities.find(t => t.id === formVals.contact.city);

    const payload = {
      name:               formVals.identity.name.trim(),
      ifscPrefix:         formVals.identity.ifscPrefix?.trim() ? formVals.identity.ifscPrefix.toUpperCase() : null,
      taxIdentifier:      formVals.identity.taxIdentifier?.trim() ? formVals.identity.taxIdentifier.toUpperCase() : null,
      registrationNumber: formVals.identity.registrationNumber?.trim() ? formVals.identity.registrationNumber.toUpperCase() : null,
      rbiLicenseNumber:   formVals.identity.rbiLicenseNumber?.trim() ? formVals.identity.rbiLicenseNumber.toUpperCase() : null,
      swiftCode:          formVals.identity.swiftCode?.trim() ? formVals.identity.swiftCode.toUpperCase() : null,
      panNumber:          formVals.identity.panNumber?.trim() ? formVals.identity.panNumber.toUpperCase() : null,
      bankCategory:       formVals.identity.bankCategory,
      baseCurrency:       formVals.identity.baseCurrency,
      timezone:           formVals.identity.timezone,
      website:            formVals.identity.website?.trim() || null,
      establishedDate:    formVals.identity.establishedDate || null,
      addressLine1:       formVals.contact.addressLine1.trim(),
      addressLine2:       formVals.contact.addressLine2?.trim() || null,
      country:            selectedCountry?.name ?? formVals.contact.countryCode,
      state:              selectedState?.name   ?? '',
      city:               selectedCity?.name    ?? formVals.contact.city,
      village:            this.filteredVillages.find(v => v.id === formVals.contact.village)?.name ?? null,
      postalCode:         formVals.contact.postalCode.trim(),
      hqEmail:            formVals.contact.hqEmail.trim(),
      hqPhone:            `${formVals.contact.phoneCode}${formVals.contact.hqPhone.trim()}`,
      planId:             formVals.plan.planId,
      billingCycle:       formVals.plan.billingCycle,
    };

    this.http.post('/banks/onboard', payload)
      .pipe(
        takeUntil(this.destroy$),
        finalize(() => {
          this.isSubmitting = false;
          this.cdr.markForCheck();
        }),
        catchError((error) => {
          let backendMsg = error.error?.message;
          backendMsg = Array.isArray(backendMsg) ? backendMsg[0] : backendMsg;
          this.showDirectToast('error', 'BANKS.VALIDATION.ERROR_TITLE', backendMsg || 'Registration failed');
          return EMPTY; 
        })
      )
      .subscribe({
        next: (res: any) => {
          this.showDirectToast('success', 'COMMON.SUCCESS', res.message || 'Bank onboarded successfully.');
          
          // 🚀 THE FIX: Clear UI state properly
          this.showOnboardModal = false;
          this.currentStepIndex = 0;
          this.filteredCities = []; // Prevent state leak!
          
          // Reset keys must match the actual form control names
          // (bankCategory/baseCurrency/timezone, not the old
          // 'category'/'Private Sector' typo which silently failed to
          // reset anything and left the previous bank's category selected
          // when the modal was reopened).
          this.onboardForm.reset({
            plan:     { planId: this.availablePlans[0]?.id ?? '', billingCycle: 'MONTHLY' },
            identity: { bankCategory: 'PRIVATE_SECTOR', baseCurrency: 'INR', timezone: 'Asia/Kolkata' },
            contact:  { phoneCode: '+91' }
          });
          this.states = []; this.filteredCities = []; this.filteredVillages = [];
          this.onboardForm.get('contact.stateId')?.disable();
          this.onboardForm.get('contact.city')?.disable();
          this.onboardForm.get('contact.village')?.disable(); 
          
          this.fetchBanks(false); 
        }
      });
  }

  /* =========================================================================
   * 8. UI HELPERS & ACTIONS
   * ========================================================================= */
  public isFieldInvalid(groupName: string, fieldName: string): boolean {
    const group = this.onboardForm.get(groupName) as FormGroup;
    const control = group?.get(fieldName);
    return !!(control && control.invalid && (control.dirty || control.touched));
  }

  public errorMsg(groupName: string, fieldName: string, label: string): string {
    const group = this.onboardForm.get(groupName) as FormGroup;
    return getFieldErrorMessage(group?.get(fieldName), label, this.translate);
  }

  private showToast(severity: string, summaryKey: string, detailKey: string): void {
    this.messageService.add({
      severity,
      summary: this.translate.instant(summaryKey),
      detail: this.translate.instant(detailKey),
    });
  }

  private showDirectToast(severity: string, summaryKey: string, directDetail: string): void {
    this.messageService.add({
      severity,
      summary: this.translate.instant(summaryKey),
      detail: directDetail,
    });
  }

  public pendingStatusToggle: any = null;
  public showStatusConfirm = false;
  public isTogglingStatus = false;

  public toggleBankStatus(bank: any) {
    if (bank.isUpdatingStatus) return;
    this.pendingStatusToggle = bank;
    this.showStatusConfirm = true;
  }

  public cancelStatusToggle() {
    this.showStatusConfirm = false;
    this.pendingStatusToggle = null;
  }

  public confirmStatusToggle() {
    const bank = this.pendingStatusToggle;
    if (!bank) return;

    // Determine the new status
    const newStatus = !bank.isActive;

    // Optimistically update the UI instantly so the switch animates
    bank.isActive = newStatus;

    // Trigger the loading spinner inside the knob
    bank.isUpdatingStatus = true;
    this.isTogglingStatus = true;
    this.cdr.detectChanges();

    this.http.patch(`/banks/${bank.id}/status`, { isActive: newStatus })
      .pipe(
        takeUntil(this.destroy$),
        finalize(() => {
          bank.isUpdatingStatus = false;
          this.isTogglingStatus = false;
          this.showStatusConfirm = false;
          this.pendingStatusToggle = null;
          this.cdr.detectChanges();
        })
      )
      .subscribe({
        next: (res: any) => {
          this.showDirectToast('success', 'COMMON.SUCCESS', res.message || `${bank.name} has been ${newStatus ? 'activated' : 'suspended'}.`);
        },
        error: (err) => {
          // 🚨 Revert the UI switch if the backend rejects the change!
          bank.isActive = !newStatus;
          this.showDirectToast('error', 'COMMON.ERROR', err.error?.message || 'Failed to update tenant status.');
        }
      });
  }
}