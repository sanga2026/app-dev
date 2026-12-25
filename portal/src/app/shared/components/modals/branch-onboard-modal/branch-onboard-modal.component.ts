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
import { takeUntil, finalize } from 'rxjs/operators';

import { AppValidators } from '../../../../core/utils/app-validators.util';
import { DROPDOWN_OPTIONS } from '../../../../shared/constants/dropdown-options.constant';
import { GeographyService } from '../../../../shared/services/geography.service';
import { Country, State, Town, Taluk, Village } from '../../../../shared/models/geography.model';
import { scrollToFirstInvalidField, scrollContainerToTop } from '../../../../core/utils/form-scroll.util';
import { ReferenceListService, DropdownOption } from '../../../../core/services/reference-list.service';
import { SubscriptionPlansService } from '../../../../shared/services/subscription-plans.service';
import { PromotionsService } from '../../../../shared/services/promotions.service';
import { BankOffer } from '../../../../shared/models/bank.model';
import { PlanOption, PlanFeature, BillingCycle } from '../../../../shared/models/bank.model';
import { BILLING_CYCLE_OPTIONS } from '../../../../shared/constants/billing-cycle-options.constant';

import { DialogModule }      from 'primeng/dialog';
import { InputSwitchModule } from 'primeng/inputswitch';
import { ToastModule }       from 'primeng/toast';
import { WeeklyScheduleEditorComponent, WeeklySchedule } from '../../weekly-schedule-editor/weekly-schedule-editor.component';
import { DigitsOnlyDirective } from '../../../directives/digits-only.directive';
import { getFieldErrorMessage } from '../../../utils/validation.util';
import { SearchSelectComponent, SearchSelectOption } from '../../ui/search-select/search-select.component';
import { ButtonComponent } from '../../ui/button/button.component';
import { ModalShellComponent } from '../../ui/modal-shell/modal-shell.component';
import { PlatformLanguageService, PlatformLanguage } from '../../../../core/services/platform-language.service';


@Component({
  selector: 'app-branch-onboard-modal',
  standalone: true,
  imports: [
    CommonModule, ReactiveFormsModule, FormsModule, TranslateModule,
    DialogModule, InputSwitchModule, ToastModule,
    WeeklyScheduleEditorComponent, DigitsOnlyDirective, SearchSelectComponent, ButtonComponent, ModalShellComponent,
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
  private subscriptionPlansService = inject(SubscriptionPlansService);
  private promotionsService = inject(PromotionsService);
  /** Offers this bank can use (its own chosen ones, plus all-bank offers that apply on their own). */
  public bankOffers: BankOffer[] = [];
  /** The offer code typed or picked for this branch's plan. */
  public promoCode = '';
  private languageSvc = inject(PlatformLanguageService);
  private destroy$ = new Subject<void>();

  // ── Wizard ──────────────────────────────────────────────────────────────
  currentStep = 0;
  private readonly allSteps = [
    { label: 'BANK_DETAIL.BRANCH_MODAL.STEPS.IDENTITY',     icon: 'pi-id-card'    },
    { label: 'BANK_DETAIL.BRANCH_MODAL.STEPS.LOCATION',     icon: 'pi-map-marker' },
    { label: 'BANK_DETAIL.BRANCH_MODAL.STEPS.MANAGER',      icon: 'pi-user-plus'  },
    { label: 'BANK_DETAIL.BRANCH_MODAL.STEPS.OPERATIONS',   icon: 'pi-cog'        },
    { label: 'BANK_DETAIL.BRANCH_MODAL.STEPS.SUBSCRIPTION', icon: 'pi-wallet'     },
    { label: 'BANK_DETAIL.BRANCH_MODAL.STEPS.REVIEW',       icon: 'pi-eye'        },
  ];
  // Subscription step only shown when the target bank has opted into
  // per-branch billing (BranchBillingMode.BANK_AND_BRANCH on the backend) —
  // see fetchBankBillingMode(). Defaults to hidden (BANK_ONLY, the
  // platform-wide default) until the bank's actual mode is fetched, to
  // match this modal's original zero-friction behavior for the common case.
  /** Make the branch's number series together with the branch (one step). */
  public setupNumberRanges = true;
  /** Financial year shown in the example number (April start). */
  public readonly fyStart = (() => { const d = new Date(); return d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1; })();

  public get steps() {
    return this.branchBillingMode === 'BANK_AND_BRANCH' ? this.allSteps : this.allSteps.filter(s => s.label !== 'BANK_DETAIL.BRANCH_MODAL.STEPS.SUBSCRIPTION');
  }

  /** -1 (never matches currentStep) when the Subscription step is hidden —
   * see the template's step-4 *ngIf, which must not fall back to a fixed
   * literal index or it collides with the Review step's *ngIf="isLastStep"
   * once Subscription is filtered out and Review shifts into its slot. */
  public get subscriptionStepIndex(): number {
    return this.steps.findIndex(s => s.label === 'BANK_DETAIL.BRANCH_MODAL.STEPS.SUBSCRIPTION');
  }

  // ── Subscription plan — mandatory only when the target bank has opted
  // into BranchBillingMode.BANK_AND_BRANCH; see fetchBankBillingMode() and
  // BranchesService.create()'s mirroring mandatory-plan check on the
  // backend. For the default BANK_ONLY mode this whole step is skipped. ──
  public branchBillingMode: 'BANK_ONLY' | 'BANK_AND_BRANCH' = 'BANK_ONLY';
  public availablePlans: PlanOption[] = [];
  /** Feature names for the plan cards (core = every plan, optional = per plan). */
  public planFeatureCatalogue: { core: PlanFeature[]; optional: PlanFeature[] } = { core: [], optional: [] };
  public isLoadingPlans = false;
  public readonly billingCycles = BILLING_CYCLE_OPTIONS;

  private fetchBankBillingMode() {
    if (!this.bankId) return;
    this.http.get<any>(`/banks/${this.bankId}`)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (res) => {
          const bank = res.data ?? res;
          this.branchBillingMode = bank?.branchBillingMode === 'BANK_AND_BRANCH' ? 'BANK_AND_BRANCH' : 'BANK_ONLY';
          const planCtrl = this.branchForm.get('planId');
          const cycleCtrl = this.branchForm.get('billingCycle');
          if (this.branchBillingMode === 'BANK_AND_BRANCH') {
            planCtrl?.setValidators(Validators.required);
            cycleCtrl?.setValidators(Validators.required);
          } else {
            planCtrl?.clearValidators();
            cycleCtrl?.clearValidators();
          }
          planCtrl?.updateValueAndValidity();
          cycleCtrl?.updateValueAndValidity();
          this.cdr.detectChanges();
        },
        error: () => { this.branchBillingMode = 'BANK_ONLY'; },
      });
  }
  private loadSubscriptionPlans() {
    this.isLoadingPlans = true;
    // The bank-readable catalogue: a bank admin may not read the platform's
    // plan list, but may always see the plans its branches can choose.
    this.loadOffers();
    this.subscriptionPlansService.forBank(this.bankId)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingPlans = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (cat) => {
          const plans = (cat?.plans ?? []).filter((p) => p.isActive && !p.contactPlatform);
          this.availablePlans = plans;
          this.planFeatureCatalogue = { core: cat?.core ?? [], optional: cat?.optional ?? [] };
          if (!this.branchForm.get('planId')?.value && plans.length) {
            this.branchForm.get('planId')?.setValue(plans[0].id);
          }
          this.cdr.detectChanges();
        },
        // A caller without permission to list plans (e.g. a role scoped
        // below platform level) gets a 403 here — this step only shows up
        // at all when branchBillingMode is BANK_AND_BRANCH, so leaving
        // availablePlans empty just means an empty picker rather than an
        // uncaught HttpErrorResponse crashing the modal.
        error: () => { this.availablePlans = []; },
      });
  }
  private loadOffers() {
    this.promotionsService.forBank(this.bankId)
      .pipe(takeUntil(this.destroy$))
      .subscribe({ next: (o) => { this.bankOffers = o; this.cdr.detectChanges(); }, error: () => { this.bankOffers = []; } });
  }
  /** Offers that fit the chosen frequency. */
  /** Search entries for the offers that fit the chosen frequency; rebuilt only when either changes. */
  private offerOptsKey = '';
  private offerOptsCache: SearchSelectOption[] = [];
  get offerOptions(): SearchSelectOption[] {
    const key = this.chosenCycle + '|' + this.bankOffers.map((o) => o.id).join(',');
    if (key !== this.offerOptsKey) {
      this.offerOptsKey = key;
      this.offerOptsCache = PromotionsService.searchOptions(this.offersForCycle, this.translate);
    }
    return this.offerOptsCache;
  }
  get offersForCycle(): BankOffer[] {
    return this.bankOffers.filter((o) => !o.applicableBillingCycles?.length || o.applicableBillingCycles.includes(this.chosenCycle));
  }
  public useOffer(o: BankOffer) {
    this.promoCode = this.promoCode === o.code ? '' : o.code;
    this.cdr.detectChanges();
  }
  public selectPlan(planId: string) {
    this.branchForm.get('planId')?.setValue(planId);
  }

  // ── Plan step helpers ────────────────────────────────────────────────────
  get chosenCycle(): BillingCycle { return (this.branchForm?.get('billingCycle')?.value || 'MONTHLY') as BillingCycle; }
  get chosenPlan(): PlanOption | null {
    const id = this.branchForm?.get('planId')?.value;
    return this.availablePlans.find((p) => p.id === id) ?? null;
  }
  /** The plan's price for the chosen frequency (its own price, or monthly x months). */
  public planPrice(plan: PlanOption | null): { total: number; perMonth: number; months: number; savePercent: number } {
    const p = plan?.prices?.find((x) => x.cycle === this.chosenCycle);
    return p ? { total: Number(p.total), perMonth: Number(p.perMonth), months: Number(p.months), savePercent: Number(p.savePercent || 0) }
             : { total: 0, perMonth: 0, months: 1, savePercent: 0 };
  }
  public planDeposit(plan: PlanOption | null): number { return Number(plan?.onboardingFee ?? 0); }
  /** Optional features this plan includes, with their names. */
  public planOptionalFeatures(plan: PlanOption | null): PlanFeature[] {
    const keys = new Set(plan?.features ?? []);
    return this.planFeatureCatalogue.optional.filter((f) => keys.has(f.key));
  }
  public planMissingFeatures(plan: PlanOption | null): PlanFeature[] {
    const keys = new Set(plan?.features ?? []);
    return this.planFeatureCatalogue.optional.filter((f) => !keys.has(f.key));
  }
  public usersText(plan: PlanOption | null): string {
    const inc = plan?.includedUsersPerBranch;
    const max = plan?.maxUsersPerBranch;
    if (inc === null || inc === undefined) return this.translate.instant('PLAN_LIMITS.UNLIMITED');
    return max ? this.translate.instant('BANK_DETAIL.BRANCH_MODAL.SUBSCRIPTION.USERS_INC_MAX', { inc, max })
               : this.translate.instant('BANK_DETAIL.BRANCH_MODAL.SUBSCRIPTION.USERS_INC', { inc });
  }
  get stepSubtitle(): string {
    const step = this.steps[this.currentStep];
    return this.translate.instant('COMMON.MISC.STEP_X_OF_Y', { current: this.currentStep + 1, total: this.steps.length })
      + (step ? ' · ' + this.translate.instant(step.label) : '');
  }
  /** The scrolling body of the shared modal (for scroll-to-top / first error). */
  private get scrollHost(): HTMLElement | undefined {
    return (this.modalBody?.nativeElement?.closest('.modal-scrollbar') as HTMLElement) ?? this.modalBody?.nativeElement;
  }
  get isLastStep(): boolean { return this.currentStep === this.steps.length - 1; }

  // ── Forms ────────────────────────────────────────────────────────────────
  public branchForm!: FormGroup;
  public isSubmitting      = false;
  /** Next is checking this step's answers against existing branches and users. */
  public checkingStep      = false;
  public stepDirection: 'forward' | 'backward' = 'forward';

  // ── Dropdowns ────────────────────────────────────────────────────────────
  public countryCodes = DROPDOWN_OPTIONS.COUNTRY_CODES;
  public tiers        = DROPDOWN_OPTIONS.TIERS;

  // ── Platform-managed (Reference Data) ────────────────────────────────────
  public branchTypes: DropdownOption[] = [];

  public countries:            Country[] = [];
  public branchStates:         State[]   = [];
  public filteredBranchCities: Town[]    = [];
  public filteredBranchTaluks:   Taluk[]   = [];
  public filteredBranchVillages: Village[] = [];
  public isLoadingCountries  = false;
  public isLoadingStates     = false;
  public isLoadingCities     = false;
  public isLoadingVillages   = false;
  public isLoadingTaluks     = false;
  public get countryOptions(): SearchSelectOption[] {
    return this.countries.map((c) => ({ value: c.code, label: `${c.flag} ${c.name}` }));
  }
  public get stateOptions(): SearchSelectOption[] {
    return this.branchStates.map((s) => ({ value: s.id, label: s.name }));
  }
  public get cityOptions(): SearchSelectOption[] {
    return this.filteredBranchCities.map((t) => ({ value: t.id, label: t.name }));
  }
  public get talukOptions(): SearchSelectOption[] {
    return this.filteredBranchTaluks.map((t) => ({ value: t.id, label: t.name }));
  }
  public get villageOptions(): SearchSelectOption[] {
    return this.filteredBranchVillages.map((v) => ({ value: v.id, label: v.name }));
  }
  public get tierOptions(): SearchSelectOption[] {
    return this.tiers.map((t) => ({ value: t.value, label: this.translate.instant(t.label) }));
  }

  // Other branches of this bank, for the "Reports To" (parentBranchId)
  // picker — same list branch-general.component.ts's Detail edit form uses,
  // just without a "self" to exclude since this branch doesn't exist yet.
  public siblingBranches: any[] = [];
  public get siblingBranchOptions(): SearchSelectOption[] {
    return this.siblingBranches.map((b) => ({ value: b.id, label: `${b.name} (${this.getBranchTypeLabel(b.branchType)})` }));
  }
  private loadSiblingBranches() {
    if (!this.bankId) return;
    this.http.get<any>(`/banks/${this.bankId}/branches?limit=200&offset=0`)
      .pipe(takeUntil(this.destroy$))
      .subscribe({ next: (r) => { this.siblingBranches = r.data ?? r ?? []; this.cdr.detectChanges(); } });
  }

  // Every branch now gets a brand-new Branch Manager account provisioned
  // atomically with it — same shape/UX as the bank-onboarding wizard's
  // mandatory Admin step, no "assign an existing staff member instead"
  // option (that path never actually staffed the branch — it only recorded
  // a display-only metadata.managerId/managerName, the person's own
  // branchId never changed — so it couldn't satisfy BranchesService's
  // minimum-staffing requirement for activation; see its deploy-checklist
  // STAFF check). No password field — the new manager gets a one-time "set
  // your password" link the same way the bank admin does (see
  // UsersService.deliverNewAccountCredentials()).
  public languages: PlatformLanguage[] = [];
  public get languageOptions(): SearchSelectOption[] {
    return this.languages.map((l) => ({ value: l.code, label: `${l.name} (${l.nativeName})` }));
  }

  ngOnInit() {
    this.initForms();
    this.resetForm();
    this.loadCountries();
    this.loadSiblingBranches();
    this.loadSubscriptionPlans();
    this.fetchBankBillingMode();
    this.referenceListSvc.options('BRANCH_TYPE').pipe(takeUntil(this.destroy$)).subscribe((opts) => { this.branchTypes = opts; this.cdr.detectChanges(); });

    this.languageSvc.getAll().pipe(takeUntil(this.destroy$)).subscribe({
      next: (langs) => {
        this.languages = langs;
        const current = this.branchForm.get('managerUser.language')?.value;
        if (!current) {
          const def = langs.find(l => l.isDefault) ?? langs[0];
          if (def) this.branchForm.get('managerUser.language')?.setValue(def.code);
        }
        this.cdr.detectChanges();
      },
    });

    // app-search-select has no native (change) event to bind in the template
    // — react to each control's own valueChanges instead.
    this.branchForm.get('countryCode')?.valueChanges.pipe(takeUntil(this.destroy$)).subscribe((code) => this.onCountryChange(code));
    this.branchForm.get('stateId')?.valueChanges.pipe(takeUntil(this.destroy$)).subscribe((stateId) => this.onBranchStateChange(stateId));
    this.branchForm.get('city')?.valueChanges.pipe(takeUntil(this.destroy$)).subscribe((townId) => this.onBranchCityChange(townId));
    this.branchForm.get('taluk')?.valueChanges.pipe(takeUntil(this.destroy$)).subscribe((talukId) => this.onBranchTalukChange(talukId));
    this.branchForm.get('village')?.valueChanges.pipe(takeUntil(this.destroy$)).subscribe((villageId) => this.onBranchVillageChange(villageId));
  }

  ngOnChanges(changes: SimpleChanges) {
    if (changes['visible']?.currentValue === true) {
      this.currentStep  = 0;
      if (this.branchForm) this.resetForm();
      this.loadSiblingBranches();
      this.fetchBankBillingMode();
      this.loadPlanQuote();
    }
  }

  // ── The bank's plan: is this branch included, extra (charged), or over the limit?
  public planQuote: any = null;
  public acceptPlanCharges = false;
  private loadPlanQuote() {
    this.planQuote = null;
    this.acceptPlanCharges = false;
    if (!this.bankId) return;
    this.http.get<any>(`/banks/${this.bankId}/plan-summary`).pipe(takeUntil(this.destroy$)).subscribe({
      next: (res) => { this.planQuote = res?.data?.branchQuote ?? null; this.cdr.detectChanges(); },
      error: () => { this.planQuote = null; },
    });
  }
  public get planBlocksSubmit(): boolean {
    return !!this.planQuote && (this.planQuote.allowed === false || (this.planQuote.needsConsent && !this.acceptPlanCharges));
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
      // Required only when the district has taluks on file.
      taluk:       [{ value: '', disabled: true }],
      village:     [{ value: '', disabled: true }],
      postalCode:  ['', [Validators.required, Validators.pattern(AppValidators.POSTAL_CODE_REGEX)]],

      // Step 3 — Branch Manager (mandatory, mirrors the bank-onboarding
      // wizard's Admin step)
      managerUser: this.fb.group({
        firstName:   ['', [Validators.required, Validators.pattern(AppValidators.FIRST_NAME_REGEX), Validators.maxLength(100)]],
        middleName:  ['', [Validators.pattern(AppValidators.MIDDLE_NAME_REGEX), Validators.maxLength(100)]],
        lastName:    ['', [Validators.required, Validators.pattern(AppValidators.LAST_NAME_REGEX), Validators.maxLength(100)]],
        email:       ['', [Validators.required, Validators.pattern(AppValidators.EMAIL_REGEX), Validators.maxLength(100)]],
        phoneCode:   ['+91', Validators.required],
        phoneNumber: ['', [Validators.required, Validators.pattern(AppValidators.MOBILE_REGEX)]],
        language:    ['', Validators.required],
      }),

      // Step 4 — Operations & Limits
      parentBranchId:     [''],
      gstin:              [''],
      cashRetentionLimit: [null, [Validators.min(0)]],
      weeklySchedule:     [null as WeeklySchedule | null],
      isAtmAvailable:     [false],

      // Step 4 — required only when the target bank is BANK_AND_BRANCH; see
      // fetchBankBillingMode(), which sets/clears these validators once the
      // bank's actual mode is known, mirroring BranchesService.create()'s
      // own mode-conditional mandatory-plan check on the backend.
      planId:       [''],
      billingCycle: ['MONTHLY'],
    });
  }

  private resetForm() {
    const defaultLangCode = this.languages.find(l => l.isDefault)?.code ?? this.languages[0]?.code ?? '';
    this.promoCode = '';
    this.branchForm?.reset({
      branchType: 'RETAIL_BRANCH', tier: 'URBAN',
      phoneCode: '+91', weeklySchedule: null, isAtmAvailable: false,
      planId: this.availablePlans[0]?.id ?? '', billingCycle: 'MONTHLY',
      managerUser: { phoneCode: '+91', language: defaultLangCode },
    });
    ['stateId','city','taluk','village'].forEach(f => {
      this.branchForm?.get(f)?.disable();
      this.branchForm?.get(f)?.setValue('');
    });
    this.branchStates = []; this.filteredBranchCities = []; this.filteredBranchTaluks = []; this.filteredBranchVillages = [];
    this.pickOnlyCountry();
    this.apiError = null;
  }

  // ── Wizard navigation ────────────────────────────────────────────────────

  get stepFields(): string[][] {
    const fields = [
      ['name','branchType','openingDate','tier','ifsc','micrCode','swiftCode'],
      ['phoneCode','phone','email','addressLine1','addressLine2','countryCode','stateId','city','taluk','postalCode'],
      ['managerUser.firstName','managerUser.lastName','managerUser.email','managerUser.phoneNumber','managerUser.language'],
      [],
      ['planId','billingCycle'],
      [],
    ];
    return this.branchBillingMode === 'BANK_AND_BRANCH' ? fields : fields.filter((_, i) => i !== 4);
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

    const sections = [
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
          { label: this.translate.instant('BANK_DETAIL.BRANCH_MODAL.STEPS.LOCATION'), value: [selectedVillage?.name, this.filteredBranchTaluks.find(t => t.id === val.taluk)?.name, selectedCity?.name, selectedState?.name, selectedCountry?.name].filter(Boolean).join(', ') || '—' },
          { label: this.translate.instant('BANK_DETAIL.BRANCH_MODAL.LOCATION.PIN_LABEL'), value: val.postalCode || '—' },
        ],
      },
      {
        title: this.translate.instant('BANK_DETAIL.BRANCH_MODAL.STEPS.MANAGER'),
        rows: [
          { label: this.translate.instant('COMMON.FORM.FIRST_NAME'), value: [val.managerUser?.firstName, val.managerUser?.middleName, val.managerUser?.lastName].filter(Boolean).join(' ') || '—' },
          { label: this.translate.instant('COMMON.FORM.EMAIL'), value: val.managerUser?.email || '—' },
          { label: this.translate.instant('COMMON.FORM.PHONE'), value: val.managerUser?.phoneNumber ? `${val.managerUser.phoneCode} ${val.managerUser.phoneNumber}` : '—' },
          { label: this.translate.instant('USER_ONBOARD_MODAL.LANGUAGE_LABEL'), value: this.languages.find(l => l.code === val.managerUser?.language)?.name || '—' },
        ],
      },
      {
        title: this.translate.instant('BANK_DETAIL.BRANCH_MODAL.STEPS.OPERATIONS'),
        rows: [
          { label: this.translate.instant('BRANCH_DETAIL.GENERAL.LABELS.REPORTS_TO'), value: selectedParent?.name || '—' },
          { label: this.translate.instant('BANK_DETAIL.BRANCH_MODAL.OPERATIONS.GSTIN_LABEL'), value: val.gstin || '—' },
          { label: this.translate.instant('BANK_DETAIL.BRANCH_MODAL.OPERATIONS.VAULT_LIMIT_LABEL'), value: val.cashRetentionLimit != null && val.cashRetentionLimit !== '' ? `₹${val.cashRetentionLimit}` : '—' },
          { label: this.translate.instant('BANK_DETAIL.BRANCH_MODAL.OPERATIONS.ATM_LABEL'), value: val.isAtmAvailable ? 'Yes' : 'No' },
        ],
      },
      {
        title: this.translate.instant('BANK_DETAIL.BRANCH_MODAL.STEPS.SUBSCRIPTION'),
        rows: [
          { label: this.translate.instant('BANK_DETAIL.BRANCH_MODAL.SUBSCRIPTION.PLAN_LABEL'), value: this.availablePlans.find(p => p.id === val.planId)?.name || '—' },
          { label: this.translate.instant('BANKS.FORM.BILLING_CYCLE'), value: val.billingCycle ? this.translate.instant('DROPDOWN_VALUES.BILLING_CYCLES.' + val.billingCycle) : '—' },
          { label: this.translate.instant('BANK_DETAIL.BRANCH_MODAL.SUBSCRIPTION.OFFER_LABEL'), value: this.promoCode.trim() ? this.promoCode.trim().toUpperCase() : '—' },
        ],
      },
    ];
    return this.branchBillingMode === 'BANK_AND_BRANCH' ? sections : sections.filter(s => s.title !== this.translate.instant('BANK_DETAIL.BRANCH_MODAL.STEPS.SUBSCRIPTION'));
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
      scrollToFirstInvalidField(this.scrollHost || document.body);
      return;
    }
    const check = this.stepCheck(this.currentStep);
    if (check) {
      this.runOnboardCheck(check);
      return;
    }
    this.advanceStep();
  }

  /** What step 1 (Identity) and step 3 (Manager) check before going on. */
  private stepCheck(step: number): Record<string, string> | null {
    const v = this.branchForm.getRawValue();
    if (step === 0) return { name: (v.name ?? '').trim(), ifsc: (v.ifsc ?? '').trim(), micrCode: (v.micrCode ?? '').trim() };
    if (step === 2) return { managerEmail: (v.managerUser?.email ?? '').trim() };
    return null;
  }

  private runOnboardCheck(body: Record<string, string>) {
    if (this.checkingStep) return;
    this.checkingStep = true;
    this.cdr.detectChanges();
    this.http.post<any>(`/banks/${this.bankId}/branches/onboard-check`, body)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.checkingStep = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (res) => {
          const conflicts: { field: string; message: string }[] = res?.data?.conflicts ?? [];
          if (!conflicts.length) { this.advanceStep(); return; }
          conflicts.forEach((c) => this.markTaken(c.field, c.message));
          this.cdr.detectChanges();
          scrollToFirstInvalidField(this.scrollHost || document.body);
        },
        // The check is a help, not a gate: the final Create runs it again.
        error: () => this.advanceStep(),
      });
  }

  /** Marks a field as already used; typing in it clears the mark (validators re-run). */
  private markTaken(field: string, message: string) {
    const ctrl = this.branchForm.get(field);
    if (!ctrl) return;
    ctrl.setErrors({ ...(ctrl.errors ?? {}), taken: message });
    ctrl.markAsTouched();
  }

  private advanceStep() {
    if (this.currentStep < this.steps.length - 1) {
      this.stepDirection = 'forward';
      this.currentStep++;
      this.apiError = null;
      this.cdr.detectChanges();
      scrollContainerToTop(this.scrollHost);
    }
  }

  prevStep() {
    if (this.currentStep > 0) {
      this.stepDirection = 'backward';
      this.currentStep--;
      this.cdr.detectChanges();
      scrollContainerToTop(this.scrollHost);
    }
  }

  getProgress(): number { return ((this.currentStep + 1) / this.steps.length) * 100; }

  // ── Geography cascade ────────────────────────────────────────────────────

  private loadCountries() {
    this.isLoadingCountries = true;
    this.geoSvc.getCountries(true)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingCountries = false; this.cdr.detectChanges(); }))
      .subscribe({ next: (c) => { this.countries = c; this.pickOnlyCountry(); this.cdr.detectChanges(); } });
  }

  // Only one country kept → choose it; each level below does the same.
  private pickOnlyCountry() {
    const cc = this.branchForm?.get('countryCode');
    if (this.countries.length === 1 && cc && !cc.value) cc.setValue(this.countries[0].code);
  }

  public onCountryChange(code: string) {
    const s = this.branchForm.get('stateId'); const c = this.branchForm.get('city'); const v = this.branchForm.get('village');
    this.branchStates = []; this.filteredBranchCities = []; this.filteredBranchVillages = [];
    s?.setValue(''); s?.disable(); c?.setValue(''); c?.disable(); v?.setValue(''); v?.disable();
    this.resetBranchTaluk();
    if (!code) return;
    this.isLoadingStates = true;
    this.geoSvc.getStates(code, true)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingStates = false; this.cdr.detectChanges(); }))
      .subscribe({ next: (st) => { this.branchStates = st; if (st.length) s?.enable(); if (st.length === 1) s?.setValue(st[0].id); this.cdr.detectChanges(); } });
  }

  public onBranchStateChange(stateId: string) {
    const c = this.branchForm.get('city'); const v = this.branchForm.get('village');
    this.filteredBranchCities = []; this.filteredBranchVillages = [];
    c?.setValue(''); c?.disable(); v?.setValue(''); v?.disable();
    this.resetBranchTaluk();
    if (!stateId) return;
    this.isLoadingCities = true;
    this.geoSvc.getTowns(stateId, true)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingCities = false; this.cdr.detectChanges(); }))
      .subscribe({ next: (t) => { this.filteredBranchCities = t; if (t.length) c?.enable(); if (t.length === 1) c?.setValue(t[0].id); this.cdr.detectChanges(); } });
  }

  private resetBranchTaluk() {
    const tk = this.branchForm.get('taluk');
    this.filteredBranchTaluks = [];
    tk?.setValue('', { emitEvent: false }); tk?.disable({ emitEvent: false });
    tk?.clearValidators(); tk?.updateValueAndValidity({ emitEvent: false });
  }

  // District → Taluk → Village.
  public onBranchCityChange(townId: string) {
    const v = this.branchForm.get('village');
    const tk = this.branchForm.get('taluk');
    this.filteredBranchVillages = []; v?.setValue(''); v?.disable();
    this.resetBranchTaluk();

    const town = this.filteredBranchCities.find(t => t.id === townId);
    if (town?.pinCode) {
      this.branchForm.get('postalCode')?.setValue(town.pinCode);
    }

    if (!townId) return;
    this.isLoadingTaluks = true;
    this.geoSvc.getTaluks(townId, true)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingTaluks = false; this.cdr.detectChanges(); }))
      .subscribe({ next: (tl) => {
        this.filteredBranchTaluks = tl;
        if (tl.length) { tk?.setValidators(Validators.required); tk?.enable(); }
        if (tl.length === 1) tk?.setValue(tl[0].id);
        this.cdr.detectChanges();
      } });
  }

  public onBranchTalukChange(talukId: string) {
    const v = this.branchForm.get('village');
    this.filteredBranchVillages = []; v?.setValue(''); v?.disable();
    const taluk = this.filteredBranchTaluks.find(t => t.id === talukId);
    if (taluk?.pinCode) this.branchForm.get('postalCode')?.setValue(taluk.pinCode);
    if (!talukId) return;
    this.isLoadingVillages = true;
    this.geoSvc.getTalukVillages(talukId, true)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingVillages = false; this.cdr.detectChanges(); }))
      .subscribe({ next: (vl) => { this.filteredBranchVillages = vl; if (vl.length) v?.enable(); if (vl.length === 1) v?.setValue(vl[0].id); this.cdr.detectChanges(); } });
  }

  public onBranchVillageChange(villageId: string) {
    const village = this.filteredBranchVillages.find(v => v.id === villageId);
    if (village?.pinCode) {
      this.branchForm.get('postalCode')?.setValue(village.pinCode);
    }
  }

  // ── Submit branch ─────────────────────────────────────────────────────────

  public submitBranch() {
    this.branchForm.markAllAsTouched();
    if (this.branchForm.invalid) {
      this.msg.add({ severity: 'warn', summary: this.translate.instant('BRANCH_ONBOARD_MODAL.TOASTS.VALIDATION_TITLE'), detail: this.translate.instant('BRANCH_ONBOARD_MODAL.TOASTS.VALIDATION') });
      this.cdr.detectChanges();
      scrollToFirstInvalidField(this.scrollHost || document.body);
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
      setupNumberRanges: this.setupNumberRanges,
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
      taluk:        this.filteredBranchTaluks.find(t => t.id === vals.taluk)?.name ?? null,
      village:      selectedVillage?.name ?? null,
      postalCode:   vals.postalCode.trim(),
      phone:        `${vals.phoneCode}${vals.phone.trim()}`,
      email:        vals.email?.trim() || null,
      parentBranchId: vals.parentBranchId || null,
      // Only sent when the bank opted into per-branch billing — for
      // BANK_ONLY these stay unset, matching CreateBranchDto's optional
      // fields on the backend (see BranchesService.create()).
      ...(this.branchBillingMode === 'BANK_AND_BRANCH' ? { planId: vals.planId, billingCycle: vals.billingCycle } : {}),
      ...(this.branchBillingMode === 'BANK_AND_BRANCH' && this.promoCode.trim() ? { promoCode: this.promoCode.trim().toUpperCase() } : {}),
      ...(this.planQuote?.needsConsent && this.acceptPlanCharges ? { acceptPlanCharges: true } : {}),
      // Real BranchEntity columns as of the 2026-08 metadata-to-columns
      // migration — no more nested metadata object. managerId/managerName
      // aren't sent at all: the new manager account doesn't exist until
      // after this request, and BranchesService.create() fills both in
      // itself once it's created (see that method's own comment).
      tier:               vals.tier,
      gstin:              vals.gstin?.toUpperCase().trim() || null,
      cashRetentionLimit: vals.cashRetentionLimit || null,
      weeklySchedule:     vals.weeklySchedule,
      isAtmAvailable:     vals.isAtmAvailable,
      managerUser: {
        firstName:   vals.managerUser.firstName.trim(),
        middleName:  vals.managerUser.middleName?.trim() || null,
        lastName:    vals.managerUser.lastName.trim(),
        email:       vals.managerUser.email.trim(),
        phoneNumber: `${vals.managerUser.phoneCode}${vals.managerUser.phoneNumber.trim()}`,
        language:    vals.managerUser.language,
        // No password field — BranchesService.create() generates a random
        // one and emails/texts a one-time "set your password" link, same as
        // the bank-admin creation flow.
      },
    };

    this.http.post(`/banks/${this.bankId}/branches`, payload)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isSubmitting = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (res: any) => {
          this.loadPlanQuote();
          const branch = res.data || res;
          this.msg.add({ severity: 'success', summary: this.translate.instant('BRANCH_ONBOARD_MODAL.TOASTS.BRANCH_CREATED_TITLE'), detail: res.message || this.translate.instant('BRANCH_ONBOARD_MODAL.TOASTS.BRANCH_CREATED') });
          this.onBranchCreated.emit(branch);
          this.closeModal();
        },
        error: (err) => {
          const m = Array.isArray(err.error?.message) ? err.error.message[0] : err.error?.message;
          const detail = m || this.translate.instant('BRANCH_ONBOARD_MODAL.TOASTS.FAILED');
          // A clash found only at Create: go back to that field and mark it.
          const field: string | undefined = err.error?.field;
          const fieldStep = field ? (['name', 'ifsc', 'micrCode'].includes(field) ? 0 : field.startsWith('managerUser.') ? 2 : -1) : -1;
          if (field && fieldStep >= 0 && m) {
            this.stepDirection = 'backward';
            this.currentStep = fieldStep;
            this.apiError = null;
            setTimeout(() => { this.markTaken(field, m); this.cdr.detectChanges(); scrollToFirstInvalidField(this.scrollHost || document.body); });
            return;
          }
          this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail });
          this.apiError = detail;
          scrollContainerToTop(this.scrollHost);
        },
      });
  }

  public closeModal() {
    this.visible = false;
    this.visibleChange.emit(false);
    this.currentStep = 0;
    this.setupNumberRanges = true;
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
    if (typeof ctrl.errors['taken'] === 'string') return ctrl.errors['taken'];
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
