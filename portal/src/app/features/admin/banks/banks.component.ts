// src/app/features/admin/banks/banks.component.ts

import { Component, OnInit, OnDestroy, inject, ChangeDetectionStrategy, ChangeDetectorRef, ViewChild, ElementRef } from '@angular/core';
import { scrollToFirstInvalidField, scrollContainerToTop } from '../../../core/utils/form-scroll.util';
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
import { State, Town, Taluk, Village } from '../../../shared/models/geography.model';
import { CurrenciesService } from '../../../shared/services/currencies.service';
import { Currency } from '../../../shared/models/currency.model';
import { SearchSelectComponent, SearchSelectOption } from '../../../shared/components/ui/search-select/search-select.component';
import { SubscriptionPlansService } from '../../../shared/services/subscription-plans.service';
import { SubscriptionPlan, BillingCycle, PlanFeature } from '../../../shared/models/bank.model';
import { BILLING_CYCLE_OPTIONS } from '../../../shared/constants/billing-cycle-options.constant';
import { getFieldErrorMessage } from '../../../shared/utils/validation.util';
import { ReferenceListService } from '../../../core/services/reference-list.service';
import { GlobalSettingsService } from '../../../core/services/global-settings.service';
import { AuthService } from '../../auth/auth.service';
import { PlatformLanguageService, PlatformLanguage } from '../../../core/services/platform-language.service';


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
import { ButtonComponent } from '../../../shared/components/ui/button/button.component';
import { ModalShellComponent } from '../../../shared/components/ui/modal-shell/modal-shell.component';

import { DeploymentService } from '../../../core/services/deployment.service';
import { LifecycleReasonComponent, emptyReason, reasonComplete } from '../../../shared/components/ui/lifecycle-reason/lifecycle-reason.component';
@Component({
  selector: 'app-banks-management',
  standalone: true,
  imports: [
    LifecycleReasonComponent,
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
    RecordCountComponent,
    SearchSelectComponent,
    ButtonComponent,
    ModalShellComponent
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
  private auth = inject(AuthService);
  private realtimeService = inject(RealtimeService);
  private referenceListSvc = inject(ReferenceListService);
  private globalSettings = inject(GlobalSettingsService);
  private languageSvc = inject(PlatformLanguageService);
  private deploymentSvc = inject(DeploymentService);
  private destroy$ = new Subject<void>();
  private searchSubject = new Subject<string>();

  /* =========================================================================
   * 2. STATE MANAGEMENT & STATIC DATA
   * ========================================================================= */
  public banks: any[] = [];
  public isLoading = false;
  public isLoadingMore = false;
  public limit = this.globalSettings.getPageSize('banks');
  public offset = 0;
  public hasMoreBanks = true;
  public total = 0;
  public searchQuery = '';
  /** Fixed system enum (every tenant bank shares Active/Inactive), so a
   * static list is correct here — unlike accountType-style filters. */
  public statusFilter = '';
  public readonly statusFilters = [{ value: '', label: 'COMMON.FILTERS.ALL' }, { value: 'true', label: 'COMMON.ACTIVE' }, { value: 'false', label: 'COMMON.INACTIVE' }];
  /** Deploy-stage filter — independent of the Active/Inactive status above:
   * a bank can be DRAFT (still being set up, never gone live) or ACTIVE
   * (deployed), regardless of its isActive suspension state. */
  public deployFilter = '';
  public readonly deployFilters = [{ value: '', label: 'COMMON.FILTERS.ALL' }, { value: 'DRAFT', label: 'BANK_DETAIL.DEPLOY.DRAFT_BADGE' }, { value: 'ACTIVE', label: 'BANK_DETAIL.DEPLOY.ACTIVE_BADGE' }];

  public get statusSelectOptions(): SearchSelectOption[] {
    return this.statusFilters.map((f) => ({ value: f.value, label: this.translate.instant(f.label) }));
  }
  public hostingFilter = '';
  public readonly hostingFilters = [{ value: '', label: 'BANKS.HOSTING.ALL' }, { value: 'CLOUD', label: 'BANKS.HOSTING.CLOUD' }, { value: 'ON_PREMISE', label: 'BANKS.HOSTING.ON_PREMISE' }];
  public get hostingSelectOptions(): SearchSelectOption[] {
    return this.hostingFilters.map((f) => ({ value: f.value, label: this.translate.instant(f.label) }));
  }
  public setHostingFilter(v: string) {
    this.hostingFilter = v;
    this.persistFilters();
    this.fetchBanks(false);
  }
  public get deploySelectOptions(): SearchSelectOption[] {
    return this.deployFilters.map((f) => ({ value: f.value, label: this.translate.instant(f.label) }));
  }

  public showOnboardModal = false;
  public currentStepIndex = 0;
  public isSubmitting = false;
  public justProvisioned = false;
  public languages: PlatformLanguage[] = [];
  public get languageOptions(): SearchSelectOption[] {
    return this.languages.map((l) => ({ value: l.code, label: `${l.name} (${l.nativeName})` }));
  }
  /** Drives which of the two slide keyframes (see styles.scss) the newly-
   * active step's container plays — 'forward' slides in from the right
   * (advancing through the wizard), 'backward' from the left (Back button),
   * so the motion itself reads as "which direction did I just move." */
  public stepDirection: 'forward' | 'backward' = 'forward';

  @ViewChild('onboardModalBody') private onboardModalBody?: ElementRef<HTMLElement>;
  /** Fixed banner right below the header (outside the scrollable body) so an
   * onboarding failure stays visible regardless of step/scroll position. */
  public onboardApiError: string | null = null;

  public onboardForm!: FormGroup;
  private stepGroups = ['identity', 'contact', 'plan', 'adminUser'];

  public readonly steps = [
    'BANKS.STEPS.IDENTITY',
    'BANKS.STEPS.CONTACT',
    'BANKS.STEPS.HOSTING',
    'BANKS.STEPS.ADMIN',
    'BANKS.STEPS.REVIEW',
  ];

  /** Optional features a plan can include (for the plan cards' feature chips). */
  public optionalPlanFeatures: PlanFeature[] = [];

  public onboardCycle(): string {
    return this.onboardForm?.get('plan.billingCycle')?.value || 'MONTHLY';
  }

  public planHas(plan: SubscriptionPlan, key: string): boolean {
    return !Array.isArray(plan.features) || plan.features.includes(key);
  }

  /** The plan's price for the chosen billing frequency. */
  public planCyclePrice(plan: SubscriptionPlan): number {
    const c = this.onboardCycle();
    const months = ({ MONTHLY: 1, QUARTERLY: 3, HALF_YEARLY: 6, ANNUAL: 12 } as Record<string, number>)[c] ?? 1;
    const own = c === 'QUARTERLY' ? plan.priceQuarterly : c === 'HALF_YEARLY' ? plan.priceHalfYearly : c === 'ANNUAL' ? plan.priceAnnual : null;
    return own != null ? Number(own) : Number(plan.basePriceMonthly) * months;
  }

  public planSaving(plan: SubscriptionPlan): number {
    const months = ({ MONTHLY: 1, QUARTERLY: 3, HALF_YEARLY: 6, ANNUAL: 12 } as Record<string, number>)[this.onboardCycle()] ?? 1;
    const full = Number(plan.basePriceMonthly) * months;
    return full > 0 ? Math.max(0, Math.round((1 - this.planCyclePrice(plan) / full) * 100)) : 0;
  }

  /** The currently-selected catalog plan object, looked up by id — used by
   * both the Plan step's card grid (to show the selected state) and the
   * Review step's plan summary card. */
  /** On an office server every bank is ON_PREMISE; the choice is hidden. */
  public get onOfficeServer(): boolean {
    return this.deploymentSvc.isOnPremise();
  }

  public readonly hostingOptions = [
    { value: 'CLOUD' as const,      label: 'BANKS.HOSTING.CLOUD',      hint: 'BANKS.HOSTING.CLOUD_HINT',      icon: 'pi-cloud' },
    { value: 'ON_PREMISE' as const, label: 'BANKS.HOSTING.ON_PREMISE', hint: 'BANKS.HOSTING.ON_PREMISE_HINT', icon: 'pi-building' },
  ];

  public get hostingModel(): 'CLOUD' | 'ON_PREMISE' {
    if (this.onOfficeServer) return 'ON_PREMISE';
    return this.onboardForm?.get('plan.hostingModel')?.value === 'ON_PREMISE' ? 'ON_PREMISE' : 'CLOUD';
  }

  /** Office-server customers need no subscription plan here (they run on a licence). */
  public setHosting(value: 'CLOUD' | 'ON_PREMISE') {
    const plan = this.onboardForm.get('plan') as FormGroup;
    plan.get('hostingModel')?.setValue(value);
    const planCtrl = plan.get('planId');
    planCtrl?.setValidators([]);
    planCtrl?.updateValueAndValidity();
    this.cdr.markForCheck();
  }

  public get selectedPlan(): SubscriptionPlan | undefined {
    const planId = this.onboardForm.get('plan.planId')?.value;
    return this.availablePlans.find(p => p.id === planId);
  }

  public get reviewRows(): { label: string; value: string }[] {
    const v = this.onboardForm.getRawValue();
    const selectedCountry = this.countries.find(c => c.code === v.contact.countryCode);
    const selectedState   = this.states.find(s => s.id === v.contact.stateId);
    const selectedCity    = this.filteredCities.find(t => t.id === v.contact.city);
    // Optional regulatory/contact fields that were left blank are omitted
    // entirely rather than rendered as a label with no value — a bare label
    // followed by empty space reads as "did I forget this?" rather than
    // "you didn't fill this in, and that's fine" (see BANKS.REVIEW.TAX_ID /
    // .PAN — two genuinely distinct fields, GSTIN vs the institution's own
    // PAN, that only look redundant when both show up blank side by side).
    return [
      { label: 'BANKS.REVIEW.BANK',     value: v.identity.name },
      { label: 'BANKS.REVIEW.CATEGORY', value: this.bankCategories.find(c => c.value === v.identity.bankCategory)?.label ?? v.identity.bankCategory },
      { label: 'BANKS.REVIEW.IFSC',     value: v.identity.ifscPrefix?.toUpperCase() },
      { label: 'BANKS.REVIEW.TAX_ID',   value: v.identity.taxIdentifier?.toUpperCase() },
      { label: 'BANKS.REVIEW.RBI_LICENSE', value: v.identity.rbiLicenseNumber?.toUpperCase() },
      { label: 'BANKS.REVIEW.PAN',      value: v.identity.panNumber?.toUpperCase() },
      { label: 'BANKS.REVIEW.SWIFT',    value: v.identity.swiftCode?.toUpperCase() },
      { label: 'BANKS.REVIEW.CURRENCY', value: v.identity.baseCurrency },
      { label: 'BANKS.REVIEW.ESTABLISHED_DATE', value: v.identity.establishedDate },
      { label: 'BANKS.REVIEW.EMAIL',    value: v.contact.hqEmail },
      { label: 'BANKS.REVIEW.PHONE',    value: v.contact.hqPhone ? `${v.contact.phoneCode} ${v.contact.hqPhone}` : '' },
      { label: 'BANKS.REVIEW.LOCATION', value: [this.filteredVillages.find(x => x.id === v.contact.village)?.name, this.filteredTaluks.find(x => x.id === v.contact.taluk)?.name, selectedCity?.name, selectedState?.name, selectedCountry?.name].filter(Boolean).join(', ') },
      { label: 'BANKS.REVIEW.ADMIN_NAME', value: [v.adminUser.firstName, v.adminUser.middleName, v.adminUser.lastName].filter(Boolean).join(' ') },
      { label: 'BANKS.REVIEW.ADMIN_EMAIL', value: v.adminUser.email },
      { label: 'BANKS.REVIEW.ADMIN_PHONE', value: v.adminUser.phoneNumber ? `${v.adminUser.phoneCode} ${v.adminUser.phoneNumber}` : '' },
    ].filter(row => !!row.value);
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
  public filteredTaluks: Taluk[] = [];
  public filteredVillages: Village[] = [];
  public isLoadingCountries = false;
  public isLoadingStates = false;
  public isLoadingCities = false;
  public isLoadingVillages = false;
  public isLoadingTaluks = false;
  public get countryOptions(): SearchSelectOption[] {
    return this.countries.map((c) => ({ value: c.code, label: `${c.flag} ${c.name}` }));
  }
  public get stateOptions(): SearchSelectOption[] {
    return this.states.map((s) => ({ value: s.id, label: s.name }));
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

  // Loaded from the platform's subscription_plans catalog (Platform-Owner
  // managed via the Subscription Plans admin page) — NOT a hardcoded
  // SILVER/GOLD/PLATINUM list. Only active plans are offered here; a
  // retired plan stays valid for whoever's already on it but shouldn't be
  // picked by a NEW tenant.
  public availablePlans: SubscriptionPlan[] = [];
  public isLoadingPlans = false;

  // No hardcoded "(5% off)"-style suffixes — discounts are promotion-driven
  // now, not a fixed cycle percentage (see PromotionEntity on the backend).
  public readonly billingCycles = BILLING_CYCLE_OPTIONS;

  private loadSubscriptionPlans() {
    // Plan prices are billing data: a support user may list banks but not
    // read plans, so don't ask for them (the server would refuse anyway).
    if (!this.auth.hasPermission('subscription-plans', 'read')) return;
    this.isLoadingPlans = true;
    this.subscriptionPlansService.getAll(true)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingPlans = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (plans) => {
          this.availablePlans = plans;
          if (!this.optionalPlanFeatures.length) {
            this.subscriptionPlansService.getFeatures().subscribe({
              next: (f) => { this.optionalPlanFeatures = f.optional; this.cdr.detectChanges(); },
              error: () => { /* chips are extra detail; the plan cards work without them */ },
            });
          }
          // Default to the first (cheapest — API sorts by basePriceMonthly
          // ascending) active plan once loaded, if nothing's selected yet.
          if (!this.onboardForm.get('plan.planId')?.value && plans.length) {
            this.onboardForm.get('plan.planId')?.setValue(plans[0].id);
          }
          this.cdr.markForCheck();
        },
        // /subscription-plans is Platform-Owner-only (403 for anyone else —
        // Bank Admin, Branch Manager, Branch Staff) — this page's own bank
        // list is still fully usable without it, so a non-platform viewer
        // just keeps an empty availablePlans (harmless: only the "New Bank"
        // onboarding form's plan picker would ever read it, and that action
        // itself isn't offered to them either). Swallow rather than let an
        // unhandled 403 surface as a console exception on every page load.
        error: () => { this.availablePlans = []; },
      });
  }

  // RBI regulatory classification — platform-managed (Reference Data > BANK_CATEGORY).
  public bankCategories: { value: string; label: string }[] = [];

  // India-only as of now (platform is India-first) — re-expand once
  // genuinely multi-timezone onboarding is needed.
  public timezones = ['Asia/Kolkata'];
  public get timezoneOptions(): SearchSelectOption[] {
    return this.timezones.map((tz) => ({ value: tz, label: tz }));
  }

  // Bounds the "Established Date" date-picker — a bank can't have been
  // established in the future.
  public readonly today = new Date().toISOString().slice(0, 10);

  public currencies: Currency[] = [];
  private loadCurrencies() {
    this.currenciesService.getAll(true)
      .pipe(takeUntil(this.destroy$))
      .subscribe({ next: (c) => { this.currencies = c; this.cdr.markForCheck(); } });
  }
  /** Currency name resolved to the viewer's current language, for the base-
   * currency picker — a currency's real display name lives in its `labels`
   * map now, not a single hardcoded `.name`. */
  public resolveCurrencyLabel = (c: Currency) => this.currenciesService.resolveLabel(c);
  /** Platform-managed data (Currencies come from CurrenciesService, editable
   * live by a Platform Owner) — rendered via app-search-select, not a plain
   * <select>, so this field visually reads as platform config rather than a
   * hardcoded list. */
  public get currencyOptions(): SearchSelectOption[] {
    return this.currencies.map((c) => ({ value: c.code, label: `${c.code} — ${this.resolveCurrencyLabel(c)}`, sublabel: c.symbol }));
  }

  /* =========================================================================
   * 3. LIFECYCLE HOOKS
   * ========================================================================= */
  ngOnInit() {
    this.initForm();

    this.referenceListSvc.options('BANK_CATEGORY')
      .pipe(takeUntil(this.destroy$))
      .subscribe((opts) => { this.bankCategories = opts; this.cdr.markForCheck(); });

    // app-search-select has no native (change) event to bind in the template
    // — react to each control's own valueChanges instead.
    const contact = this.onboardForm.get('contact');
    contact?.get('countryCode')?.valueChanges.pipe(takeUntil(this.destroy$)).subscribe((code) => this.onCountryChange(code));
    contact?.get('stateId')?.valueChanges.pipe(takeUntil(this.destroy$)).subscribe((stateId) => this.onStateChange(stateId));
    contact?.get('city')?.valueChanges.pipe(takeUntil(this.destroy$)).subscribe((townId) => this.onCityChange(townId));
    contact?.get('taluk')?.valueChanges.pipe(takeUntil(this.destroy$)).subscribe((talukId) => this.onTalukChange(talukId));
    contact?.get('village')?.valueChanges.pipe(takeUntil(this.destroy$)).subscribe((villageId) => this.onVillageChange(villageId));

    // Restore filters from the URL — survives a detail-page-and-back trip
    // (BackButtonComponent's Location.back() lands on this exact URL) and a
    // hard refresh (they're literally part of the current URL already).
    const qp = readListFilters(this.route);
    if (qp['search']) this.searchQuery = qp['search'];
    if (qp['status']) this.statusFilter = qp['status'];
    if (qp['deploy']) this.deployFilter = qp['deploy'];
    if (qp['hosting']) this.hostingFilter = qp['hosting'];

    // Default language is mandatory on the Admin step — pre-select the
    // platform's own default once the list loads, same as user-onboard-modal.
    this.languageSvc.getAll().pipe(takeUntil(this.destroy$)).subscribe({
      next: (langs) => {
        this.languages = langs;
        const current = this.onboardForm.get('adminUser.language')?.value;
        if (!current) {
          const def = langs.find(l => l.isDefault) ?? langs[0];
          if (def) this.onboardForm.get('adminUser.language')?.setValue(def.code);
        }
        this.cdr.markForCheck();
      },
    });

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
    writeListFilters(this.router, this.route, { search: this.searchQuery, status: this.statusFilter, deploy: this.deployFilter, hosting: this.hostingFilter });
  }

  public onSearch(event: Event) {
    this.searchSubject.next((event.target as HTMLInputElement).value);
  }

  public setStatusFilter(v: string) {
    this.statusFilter = v;
    this.persistFilters();
    this.fetchBanks(false);
  }

  public setDeployFilter(v: string) {
    this.deployFilter = v;
    this.persistFilters();
    this.fetchBanks(false);
  }

  public hasActiveFilters(): boolean {
    return !!this.searchQuery || !!this.statusFilter || !!this.deployFilter || !!this.hostingFilter;
  }

  /** Whole-platform counts for the summary cards (GET /banks/counts). */
  public counts: Record<string, number> | null = null;
  public readonly countCards = [
    { key: 'all', label: 'BANKS.COUNTS.ALL', icon: 'pi-building-columns', tone: 'bg-primary-50 text-primary-600 dark:bg-primary-900/30 dark:text-primary-300' },
    { key: 'active', label: 'BANKS.COUNTS.ACTIVE', icon: 'pi-check-circle', tone: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-300' },
    { key: 'suspended', label: 'BANKS.COUNTS.SUSPENDED', icon: 'pi-pause-circle', tone: 'bg-red-50 text-red-600 dark:bg-red-900/30 dark:text-red-300' },
    { key: 'draft', label: 'BANKS.COUNTS.DRAFT', icon: 'pi-hourglass', tone: 'bg-amber-50 text-amber-600 dark:bg-amber-900/30 dark:text-amber-300' },
    { key: 'onPremise', label: 'BANKS.COUNTS.ON_PREMISE', icon: 'pi-server', tone: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300' },
  ];
  public fetchCounts() {
    this.http.get<any>('/banks/counts').pipe(takeUntil(this.destroy$))
      .subscribe({ next: (r) => { this.counts = r?.data ?? null; this.cdr.markForCheck(); }, error: () => { this.counts = null; } });
  }
  /** A card sets only its own filter and clears the others, so the list matches the number shown. */
  public applyCountCard(key: string) {
    this.searchQuery = '';
    this.statusFilter = key === 'active' ? 'true' : key === 'suspended' ? 'false' : '';
    this.deployFilter = key === 'draft' ? 'DRAFT' : '';
    this.hostingFilter = key === 'onPremise' ? 'ON_PREMISE' : '';
    this.persistFilters();
    this.fetchBanks(false);
  }
  public isCountCardOn(key: string): boolean {
    if (this.searchQuery) return false;
    const want = { all: ['', '', ''], active: ['true', '', ''], suspended: ['false', '', ''], draft: ['', 'DRAFT', ''], onPremise: ['', '', 'ON_PREMISE'] }[key];
    return !!want && want[0] === this.statusFilter && want[1] === this.deployFilter && want[2] === this.hostingFilter;
  }

  public clearFilters() {
    this.searchQuery = '';
    this.statusFilter = '';
    this.deployFilter = '';
    this.hostingFilter = '';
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
        // Required only when the district has taluks on file (see onCityChange).
        taluk:        [{ value: '', disabled: true }],
        village:      [{ value: '', disabled: true }],
        postalCode:   ['', [Validators.required, Validators.pattern(AppValidators.POSTAL_CODE_REGEX)]],
      }),
      plan: this.fb.group({
        hostingModel: ['CLOUD'],
        // Plans are chosen per branch now; kept only so older code paths compile.
        planId: [''],
        billingCycle: ['MONTHLY', Validators.required]
      }),
      // The bank's first Bank Admin, provisioned atomically with the bank
      // itself — Platform Owner no longer has standing access to a specific
      // bank's Users tab (see PLATFORM_RESTRICTED_RESOURCES on the
      // backend), so onboarding is the only moment this account gets
      // created; everything after (first branch, further staff, roles,
      // number ranges, the deploy checklist) is this admin's own job.
      adminUser: this.fb.group({
        firstName: ['', [Validators.required, Validators.pattern(AppValidators.FIRST_NAME_REGEX), Validators.maxLength(100)]],
        middleName: ['', [Validators.pattern(AppValidators.MIDDLE_NAME_REGEX), Validators.maxLength(100)]],
        lastName: ['', [Validators.required, Validators.pattern(AppValidators.LAST_NAME_REGEX), Validators.maxLength(100)]],
        email: ['', [Validators.required, Validators.pattern(AppValidators.EMAIL_REGEX), Validators.maxLength(100)]],
        phoneCode: ['+91', Validators.required],
        phoneNumber: ['', [Validators.required, Validators.pattern(AppValidators.MOBILE_REGEX)]],
        language: ['', Validators.required],
      }),
    });
  }

  /* =========================================================================
   * 5. GEOGRAPHY CASCADE  (Country → State → City → Village)
   * ========================================================================= */
  private loadCountries() {
    this.isLoadingCountries = true;
    this.geoService.getCountries(true)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingCountries = false; this.cdr.markForCheck(); }))
      .subscribe({ next: (c) => {
        this.countries = c;
        // Only one country kept → choose it; each level below does the same.
        const cc = this.onboardForm?.get('contact.countryCode');
        if (c.length === 1 && cc && !cc.value) cc.setValue(c[0].code);
        this.cdr.markForCheck();
      } });
  }

  public onCountryChange(countryCode: string) {
    const stateCtrl   = this.onboardForm.get('contact.stateId');
    const cityCtrl    = this.onboardForm.get('contact.city');
    const villageCtrl = this.onboardForm.get('contact.village');
    const talukCtrl   = this.onboardForm.get('contact.taluk');

    this.states = []; this.filteredCities = []; this.filteredTaluks = []; this.filteredVillages = [];
    stateCtrl?.setValue('');   stateCtrl?.disable();
    cityCtrl?.setValue('');    cityCtrl?.disable();
    talukCtrl?.setValue('');   talukCtrl?.disable();
    villageCtrl?.setValue(''); villageCtrl?.disable();

    if (!countryCode) return;
    this.isLoadingStates = true;
    this.geoService.getStates(countryCode, true)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingStates = false; this.cdr.markForCheck(); }))
      .subscribe({ next: (s) => { this.states = s; if (s.length) stateCtrl?.enable(); if (s.length === 1) stateCtrl?.setValue(s[0].id); this.cdr.markForCheck(); } });
  }

  public onStateChange(stateId: string) {
    const cityCtrl    = this.onboardForm.get('contact.city');
    const villageCtrl = this.onboardForm.get('contact.village');
    const talukCtrl   = this.onboardForm.get('contact.taluk');

    this.filteredCities = []; this.filteredTaluks = []; this.filteredVillages = [];
    cityCtrl?.setValue('');    cityCtrl?.disable();
    talukCtrl?.setValue('');   talukCtrl?.disable();
    villageCtrl?.setValue(''); villageCtrl?.disable();

    if (!stateId) return;
    this.isLoadingCities = true;
    this.geoService.getTowns(stateId, true)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingCities = false; this.cdr.markForCheck(); }))
      .subscribe({ next: (t) => { this.filteredCities = t; if (t.length) cityCtrl?.enable(); if (t.length === 1) cityCtrl?.setValue(t[0].id); this.cdr.markForCheck(); } });
  }

  public onCityChange(townId: string) {
    const villageCtrl = this.onboardForm.get('contact.village');
    const talukCtrl   = this.onboardForm.get('contact.taluk');

    this.filteredTaluks = []; this.filteredVillages = [];
    talukCtrl?.setValue('');   talukCtrl?.disable(); talukCtrl?.clearValidators(); talukCtrl?.updateValueAndValidity({ emitEvent: false });
    villageCtrl?.setValue(''); villageCtrl?.disable();

    // Suggest the postal code from the town's own master-data pinCode —
    // still a plain editable field, so the user can override it (e.g. a
    // village-level pinCode differs from its parent town's).
    const town = this.filteredCities.find(t => t.id === townId);
    if (town?.pinCode) {
      this.onboardForm.get('contact.postalCode')?.setValue(town.pinCode);
    }

    if (!townId) return;
    this.isLoadingTaluks = true;
    this.geoService.getTaluks(townId, true)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingTaluks = false; this.cdr.markForCheck(); }))
      .subscribe({ next: (tl) => {
        this.filteredTaluks = tl;
        if (tl.length) { talukCtrl?.setValidators(Validators.required); talukCtrl?.enable(); }
        if (tl.length === 1) talukCtrl?.setValue(tl[0].id);
        this.cdr.markForCheck();
      } });
  }

  public onTalukChange(talukId: string) {
    const villageCtrl = this.onboardForm.get('contact.village');
    this.filteredVillages = [];
    villageCtrl?.setValue(''); villageCtrl?.disable();
    const taluk = this.filteredTaluks.find(t => t.id === talukId);
    if (taluk?.pinCode) this.onboardForm.get('contact.postalCode')?.setValue(taluk.pinCode);
    if (!talukId) return;
    this.isLoadingVillages = true;
    this.geoService.getTalukVillages(talukId, true)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingVillages = false; this.cdr.markForCheck(); }))
      .subscribe({ next: (v) => { this.filteredVillages = v; if (v.length) villageCtrl?.enable(); if (v.length === 1) villageCtrl?.setValue(v[0].id); this.cdr.markForCheck(); } });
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
      if (!this.counts) this.fetchCounts();
    } else {
      this.isLoadingMore = true;
    }

    // 🚀 Ensure this matches your interceptor or exact backend route (e.g., /api/v1/banks)
    const searchParam = this.searchQuery ? `&search=${encodeURIComponent(this.searchQuery)}` : '';
    const statusParam = this.statusFilter ? `&isActive=${this.statusFilter}` : '';
    const deployParam = this.deployFilter ? `&deploymentStatus=${this.deployFilter}` : '';
    const hostingParam = this.hostingFilter ? `&hostingModel=${this.hostingFilter}` : '';
    this.http.get<any>(`/banks?limit=${this.limit}&offset=${this.offset}${searchParam}${statusParam}${deployParam}${hostingParam}`)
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

  /** Fields each step checks against existing banks and users (API field → form control). */
  private readonly stepChecks: Record<string, Record<string, string>> = {
    identity: { name: 'name', registrationNumber: 'registrationNumber', taxIdentifier: 'taxIdentifier', ifscPrefix: 'ifscPrefix',
                rbiLicenseNumber: 'rbiLicenseNumber', swiftCode: 'swiftCode', panNumber: 'panNumber' },
    contact: { hqEmail: 'hqEmail' },
    adminUser: { adminEmail: 'email' },
  };
  public checkingStep = false;

  /** Asks the API whether this step's answers are already used; marks the fields that are. */
  private checkStepThenAdvance(groupName: string, group: FormGroup): void {
    const map = this.stepChecks[groupName];
    const body: Record<string, string> = {};
    for (const [apiField, ctrl] of Object.entries(map)) {
      const v = String(group.get(ctrl)?.value ?? '').trim();
      if (v) body[apiField] = v;
    }
    if (!Object.keys(body).length) { this.advance(); return; }
    this.checkingStep = true;
    this.http.post<any>('/banks/onboard-check', body)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.checkingStep = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (res) => {
          const conflicts: { field: string; message: string }[] = res?.data?.conflicts ?? [];
          for (const w of (res?.data?.warnings ?? []) as { message: string }[])
            this.messageService.add({ severity: 'info', summary: this.translate.instant('BANKS.VALIDATION.NOTE_TITLE'), detail: w.message, life: 7000 });
          if (!conflicts.length) { this.advance(); return; }
          for (const c of conflicts) {
            const ctrl = group.get(map[c.field]);
            if (!ctrl) continue;
            ctrl.setErrors({ ...(ctrl.errors ?? {}), taken: c.message });
            ctrl.markAsTouched();
            // The mark goes as soon as the field is changed.
            const sub = ctrl.valueChanges.pipe(takeUntil(this.destroy$)).subscribe(() => {
              if (ctrl.errors?.['taken']) { const { taken, ...rest } = ctrl.errors; ctrl.setErrors(Object.keys(rest).length ? rest : null); }
              sub.unsubscribe();
            });
          }
          this.showToast('warn', 'BANKS.VALIDATION.ERROR_TITLE', 'BANKS.VALIDATION.ALREADY_USED');
          scrollToFirstInvalidField(this.onboardModalBody?.nativeElement || document.body);
        },
        // The check is a help, not a gate: if it cannot run, Submit still checks.
        error: () => this.advance(),
      });
  }

  private advance(): void {
    if (this.currentStepIndex < 4) {
      this.stepDirection = 'forward';
      this.currentStepIndex++;
      this.onboardApiError = null;
      this.cdr.detectChanges();
      scrollContainerToTop(this.onboardModalBody?.nativeElement);
    }
  }

  public nextStep() {
    if (this.checkingStep) return;
    const currentGroupName = this.stepGroups[this.currentStepIndex];
    const currentGroup = this.onboardForm.get(currentGroupName) as FormGroup;

    // Safety check: Only validate if the group actually exists (Step 3/Review has no group)
    if (currentGroup && currentGroup.invalid) {
      currentGroup.markAllAsTouched();
      this.showToast('warn', 'BANKS.VALIDATION.ERROR_TITLE', 'BANKS.VALIDATION.ERROR_DETAIL');
      this.cdr.detectChanges();
      scrollToFirstInvalidField(this.onboardModalBody?.nativeElement || document.body);
      return;
    }

    if (currentGroup && this.stepChecks[currentGroupName]) { this.checkStepThenAdvance(currentGroupName, currentGroup); return; }
    this.advance();
  }

  public prevStep() {
    if (this.currentStepIndex > 0) {
      this.stepDirection = 'backward';
      this.currentStepIndex--;
      this.cdr.detectChanges();
      scrollContainerToTop(this.onboardModalBody?.nativeElement);
    }
  }

  public submitBank() {
    if (this.onboardForm.invalid) {
      this.onboardForm.markAllAsTouched();
      this.showToast('warn', 'BANKS.VALIDATION.ERROR_TITLE', 'BANKS.VALIDATION.ERROR_DETAIL');
      this.cdr.detectChanges();
      scrollToFirstInvalidField(this.onboardModalBody?.nativeElement || document.body);
      return;
    }
    this.onboardApiError = null;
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
      taluk:              this.filteredTaluks.find(t => t.id === formVals.contact.taluk)?.name ?? null,
      village:            this.filteredVillages.find(v => v.id === formVals.contact.village)?.name ?? null,
      postalCode:         formVals.contact.postalCode.trim(),
      hqEmail:            formVals.contact.hqEmail.trim(),
      hqPhone:            `${formVals.contact.phoneCode}${formVals.contact.hqPhone.trim()}`,
      hostingModel:       this.hostingModel,
      // No plan for the bank itself: each branch picks one when it is onboarded.
      adminUser: {
        firstName:   formVals.adminUser.firstName.trim(),
        middleName:  formVals.adminUser.middleName?.trim() || null,
        lastName:    formVals.adminUser.lastName.trim(),
        email:       formVals.adminUser.email.trim(),
        phoneNumber: `${formVals.adminUser.phoneCode}${formVals.adminUser.phoneNumber.trim()}`,
        language:    formVals.adminUser.language,
        // No password field anymore — UsersService.createUser() generates
        // a random one and emails/texts a one-time "set your password"
        // link (see deliverNewAccountCredentials()).
      },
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
          const detail = backendMsg || 'Registration failed';
          this.showDirectToast('error', 'BANKS.VALIDATION.ERROR_TITLE', detail);
          this.onboardApiError = detail;
          // A duplicate found at Submit: go back to the step that has the field and mark it.
          const field = (error.error?.field ?? error.error?.messageParams?.field) as string | undefined;
          const target = field && Object.entries(this.stepChecks).find(([, m]) => m[field]);
          if (target) {
            const [groupName, map] = target;
            const ctrl = this.onboardForm.get(groupName)?.get(map[field!]);
            ctrl?.setErrors({ ...(ctrl.errors ?? {}), taken: detail });
            ctrl?.markAsTouched();
            this.stepDirection = 'backward';
            this.currentStepIndex = this.stepGroups.indexOf(groupName);
          }
          scrollContainerToTop(this.onboardModalBody?.nativeElement);
          return EMPTY;
        })
      )
      .subscribe({
        next: (res: any) => {
          this.showDirectToast('success', 'COMMON.SUCCESS', res.message || 'Bank onboarded successfully.');
          this.fetchBanks(false);

          // A brief in-modal success state (checkmark + confirmation) reads
          // as a real confirmation of what just happened — an instant close
          // straight to a toast is easy to miss if you're not looking at the
          // corner of the screen. Same "acknowledge, then dismiss" beat as
          // any modern checkout/provisioning flow.
          this.justProvisioned = true;
          this.fetchCounts();
          this.cdr.detectChanges();
          setTimeout(() => {
            this.showOnboardModal = false;
            this.justProvisioned = false;
            this.currentStepIndex = 0;
            this.onboardApiError = null;
            this.filteredCities = []; // Prevent state leak!

            // Reset keys must match the actual form control names
            // (bankCategory/baseCurrency/timezone, not the old
            // 'category'/'Private Sector' typo which silently failed to
            // reset anything and left the previous bank's category selected
            // when the modal was reopened).
            const defaultLangCode = this.languages.find(l => l.isDefault)?.code ?? this.languages[0]?.code ?? '';
            this.onboardForm.reset({
              plan:     { hostingModel: 'CLOUD', planId: this.availablePlans[0]?.id ?? '', billingCycle: 'MONTHLY' },
              identity: { bankCategory: 'PRIVATE_SECTOR', baseCurrency: 'INR', timezone: 'Asia/Kolkata' },
              contact:  { phoneCode: '+91' },
              adminUser: { phoneCode: '+91', language: defaultLangCode }
            });
            this.setHosting('CLOUD');
            this.states = []; this.filteredCities = []; this.filteredVillages = [];
            this.onboardForm.get('contact.stateId')?.disable();
            this.onboardForm.get('contact.city')?.disable();
            this.onboardForm.get('contact.village')?.disable();
            this.cdr.detectChanges();
          }, 1100);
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

  /** "Already used" text the API gave for this field, if any. */
  public takenMsg(groupName: string, fieldName: string): string | null {
    return (this.onboardForm.get(groupName)?.get(fieldName)?.errors?.['taken'] as string) ?? null;
  }

  public errorMsg(groupName: string, fieldName: string, label: string): string {
    const group = this.onboardForm.get(groupName) as FormGroup;
    const control = group?.get(fieldName);
    if (control?.errors?.['taken']) return control.errors['taken'];
    // Same pattern-specific wording as user-onboard-modal's errorMsg() for
    // the fields this step now mirrors from it.
    if (groupName === 'adminUser' && control?.errors?.['pattern']) {
      if (fieldName === 'email')       return this.translate.instant('USER_ONBOARD_MODAL.VALIDATION.EMAIL');
      if (fieldName === 'phoneNumber') return this.translate.instant('USER_ONBOARD_MODAL.VALIDATION.PHONE');
    }
    return getFieldErrorMessage(control, label, this.translate);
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
  public statusReason = emptyReason();
  public statusReasonError = false;

  public toggleBankStatus(bank: any) {
    if (bank.isUpdatingStatus) return;
    this.statusReason = emptyReason();
    this.statusReasonError = false;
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
    // Suspending needs a reason (kept in the bank's life history).
    if (!newStatus && !reasonComplete(this.statusReason)) {
      this.statusReasonError = true;
      this.cdr.detectChanges();
      return;
    }

    // Optimistically update the UI instantly so the switch animates
    bank.isActive = newStatus;

    // Trigger the loading spinner inside the knob
    bank.isUpdatingStatus = true;
    this.isTogglingStatus = true;
    this.cdr.detectChanges();

    this.http.patch(`/banks/${bank.id}/status`, newStatus ? { isActive: true } : { isActive: false, ...this.statusReason })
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
          this.showDirectToast('success', 'COMMON.SUCCESS', res.message || `${bank.name} has been ${newStatus ? 'activated' : 'deactivated'}.`);
          this.fetchCounts();
        },
        error: (err) => {
          // 🚨 Revert the UI switch if the backend rejects the change!
          bank.isActive = !newStatus;
          this.showDirectToast('error', 'COMMON.ERROR', err.error?.message || 'Failed to update tenant status.');
        }
      });
  }
}