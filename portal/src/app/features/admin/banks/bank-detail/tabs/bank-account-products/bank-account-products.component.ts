import { scrollToFirstInvalidField } from '../../../../../../core/utils/form-scroll.util';
import {
  Component, Input, OnInit, OnDestroy, OnChanges, SimpleChanges,
  inject, signal, ChangeDetectorRef, ViewChild, ElementRef
} from '@angular/core';

import { CommonModule, DecimalPipe, TitleCasePipe } from '@angular/common';
import { FormsModule, ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { RouterLink, Router, ActivatedRoute } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { HttpClient } from '@angular/common/http';
import { Subject } from 'rxjs';
import { takeUntil, finalize, debounceTime, distinctUntilChanged } from 'rxjs/operators';
import { MessageService } from 'primeng/api';
import { DialogModule }      from 'primeng/dialog';
import { TooltipModule } from 'primeng/tooltip';
import { AuthService } from '../../../../../auth/auth.service';
import { CurrenciesService } from '../../../../../../shared/services/currencies.service';
import { HasPermissionDirective }   from '../../../../../../shared/directives/has-permission.directive';
import { StatusBadgeComponent }     from '../../../../../../shared/components/ui/status-badge/status-badge.component';
import { EmptyStateComponent }      from '../../../../../../shared/components/ui/empty-state/empty-state.component';
import { LoadingSkeletonComponent } from '../../../../../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { BankFilterComponent } from '../../../../../../shared/components/ui/bank-filter/bank-filter.component';
import { getLoanTenureUnit, LoanTenureUnit, formatEnumLabel, formatCurrencyRounded, frequencyLabel } from '../../../../../../shared/utils/format.util';
import { getFieldErrorMessage } from '../../../../../../shared/utils/validation.util';
import { RecordCountComponent } from '../../../../../../shared/components/ui/record-count/record-count.component';
import { MultiTrendChartComponent, TrendSeries } from '../../../../../../shared/components/charts/multi-trend-chart/multi-trend-chart.component';
import { GlobalSettingsService } from '../../../../../../core/services/global-settings.service';
import {
  ACCOUNT_TYPE_OPTIONS as ACCOUNT_TYPES,
  ACCOUNT_SUBTYPE_MAP as SUBTYPE_MAP,
  LOAN_TYPE_VALUES as LOAN_TYPES,
  DEPOSIT_WITH_TENURE_VALUES as DEPOSIT_WITH_TENURE,
  INTEREST_BEARING_ACCOUNT_TYPES,
} from '../../../../../../shared/constants/account-type-options.constant';
import { InfiniteScrollDirective } from '../../../../../../shared/directives/infinite-scroll.directive';
import { SearchSelectComponent, SearchSelectOption } from '../../../../../../shared/components/ui/search-select/search-select.component';
import { ButtonComponent } from '../../../../../../shared/components/ui/button/button.component';
import { enumSelectOptions } from '../../../../../../shared/utils/select-options.util';

@Component({
  selector: 'app-bank-account-products',
  standalone: true,
  imports: [
    CommonModule, FormsModule, ReactiveFormsModule, TranslateModule, RouterLink,
    DialogModule, TooltipModule, DecimalPipe, TitleCasePipe,
    HasPermissionDirective, EmptyStateComponent, LoadingSkeletonComponent, BankFilterComponent, RecordCountComponent,
    MultiTrendChartComponent, InfiniteScrollDirective, SearchSelectComponent, ButtonComponent,
    ],
  templateUrl: './bank-account-products.component.html',
})
export class BankAccountProductsComponent implements OnInit, OnDestroy, OnChanges {
  // When bound (Bank Detail "Account Products" tab) → strictly bank-scoped.
  // When omitted (global "Manage Bank Products" page) → global mode: lists/creates
  // across banks + platform templates, and the dialog exposes a Bank-scope picker.
  @Input() bankId?: string | null;

  get isGlobalMode(): boolean { return !this.bankId; }
  /**
   * Bank is only ever freely searchable for a platform user (no bankId of
   * their own) creating a brand-new product — that's the one case where
   * "leave empty for platform-level" is a real choice. Editing locks it
   * (immutable once a product exists), and a bank-scoped user (Bank Admin
   * etc.) never gets a choice at all: the backend forces their own bank
   * regardless of what's submitted, so showing an open search field there
   * would just be misleading — it's auto-filled and locked instead.
   */
  get bankFieldLocked(): boolean { return !!this.editing || !!this.currentUserBankId; }

  /** The list page's own "All Banks" filter dropdown is only meaningful for
   * a genuinely platform-scoped viewer (no bankId of their own) who can
   * actually see products across MULTIPLE banks — isGlobalMode alone isn't
   * enough to gate it, since a Bank Admin still lands on this exact
   * component in "global mode" via the standalone /account-products sidebar
   * route (no :bankId in that URL) even though the backend already
   * restricts every result to their own one bank. Showing a bank-picker
   * with a single always-selected option there is pure clutter. */
  get showListBankFilter(): boolean { return this.isGlobalMode && !this.currentUserBankId; }

  private http = inject(HttpClient);
  private copyRoute = inject(ActivatedRoute);
  private fb   = inject(FormBuilder);
  private cdr  = inject(ChangeDetectorRef);
  private msg  = inject(MessageService);
  private translate = inject(TranslateService);
  private authService = inject(AuthService);
  private currenciesService = inject(CurrenciesService);
  private globalSettings = inject(GlobalSettingsService);
  private destroy$ = new Subject<void>();

  /** The logged-in user's own bank — null for a platform user (Platform Owner). */
  currentUserBankId: string | null = null;

  loading  = signal(true);
  saving   = signal(false);
  products = signal<any[]>([]);
  /** Last save failure, shown as a persistent banner in the dialog itself (not just a toast). */
  saveError: string | null = null;

  showDialog   = false;
  editing: any = null;
  currentStep  = 0;
  activeCategory = 'ALL';
  activeStatusFilter = '';
  readonly statusFilters = [{ label: 'BANK_ACCOUNT_PRODUCTS.FILTERS.STATUS_ALL', value: '' }, { label: 'COMMON.ACTIVE', value: 'true' }, { label: 'COMMON.INACTIVE', value: 'false' }];

  // Second-level filter, WITHIN the active Deposits/Loans category — '' means
  // every type in that category. Deliberately never a hardcoded type list
  // (see feedback_dynamic_filters_from_data): as more account types get
  // configured (Savings, FD, RD, Share, ... on the deposit side alone), the
  // chip row grows to match whatever this bank/platform actually has,
  // instead of silently missing new ones or showing empty chips for types
  // nobody has created yet.
  activeTypeFilter = '';

  selectCategory(cat: string) {
    this.activeCategory = cat;
    this.activeTypeFilter = ''; // available types differ per category — a stale selection from the previous category would just silently match nothing
  }

  /** Every distinct accountType actually present within the active category
   * (or across everything, under 'ALL'), each with its own live count —
   * only shown as a second-row filter once there's more than one, since a
   * single-type category has nothing to narrow down. */
  typesInActiveCategory(): { type: string; count: number }[] {
    const inCategory = this.activeCategory === 'ALL'
      ? this.products()
      : this.products().filter((p: any) => p.productCategory === this.activeCategory);
    const counts = new Map<string, number>();
    for (const p of inCategory) counts.set(p.accountType, (counts.get(p.accountType) ?? 0) + 1);
    return Array.from(counts.entries())
      .map(([type, count]) => ({ type, count }))
      .sort((a, b) => this.getTypeLabel(a.type).localeCompare(this.getTypeLabel(b.type)));
  }

  get statusSelectOptions(): SearchSelectOption[] {
    return this.statusFilters.map((f) => ({ value: f.value, label: this.translate.instant(f.label) }));
  }

  /** Row-level equivalents of isLoanType/isDepositWithTenure (those two are
   * scoped to the wizard form's own accountType, not usable against an
   * arbitrary listed product) — same constant arrays, applied per-row for
   * the list table's Amount/Tenure columns. */
  rowIsLoanType(p: any): boolean {
    return LOAN_TYPES.includes(p.accountType);
  }
  rowIsDepositWithTenure(p: any): boolean {
    return DEPOSIT_WITH_TENURE.includes(p.accountType);
  }
  /** Global-mode-only list filter — distinct from resolvedBank/bankQuery below,
   * which scope the create/edit dialog's own bank picker, not this list. */
  listBankFilter: string | null = null;
  onListBankFilterChange(bankId: string | null) { this.listBankFilter = bankId; }

  hasActiveFilters(): boolean {
    return this.activeCategory !== 'ALL' || !!this.activeTypeFilter || !!this.activeStatusFilter || !!this.listBankFilter;
  }

  clearFilters() {
    this.activeCategory = 'ALL';
    this.activeTypeFilter = '';
    this.activeStatusFilter = '';
    this.listBankFilter = null;
  }

  // ── Bank scope picker (global mode only) ────────────────────────────────
  resolvedBank: any = null;   // { id, name, ifscPrefix } | null = platform-level
  bankQuery             = '';
  bankSuggestions: any[] = [];
  showBankDropdown      = false;
  isSearchingBank       = false;
  private bankSearch$   = new Subject<string>();

  // ── Simulation panel ───────────────────────────────────────────────────
  // Backed entirely by POST /account-products/simulate, which itself calls
  // the exact same computeAccrual()/computeDepositAccrual() the real
  // interest-crediting job uses — see interest-simulation.util.ts on the
  // API. This panel used to reimplement the accrual math by hand in
  // TypeScript and had drifted out of sync with the real system across
  // several frequencies (a flat ×30-day due-date approximation for loans, a
  // continuous compound-interest formula for deposits vs the backend's
  // discrete per-period accrual) — a preview built on the real function
  // structurally can't drift again.
  showSimPanel   = false;
  simAmount      = 100000;
  simTenure      = 12;
  simClosureDays = 30;
  simResults: any = null;
  simLoading     = false;
  private simRequest$ = new Subject<void>();

  // ── Custom subtype ─────────────────────────────────────────────────────
  showCustomSubtypeInput = false;
  customSubtypeInput     = '';

  // ── Custom account type per group ──────────────────────────────────────
  showCustomTypeInput: Record<string, boolean> = { DEPOSIT: false, LOAN: false };
  customTypeInput: Record<string, string>      = { DEPOSIT: '', LOAN: '' };
  // Which category has a custom type active (null = none, 'DEPOSIT' or 'LOAN')
  customTypeActive: string | null = null;
  // The slug entered for the active custom type (used as product code prefix)
  customTypeSlug = '';

  // ── Type-picker collapse ─────────────────────────────────────────────────
  // The full 24-tile Deposit/Loan grid stays open until the admin actually
  // picks something (selectType()/selectCustomType()), then collapses to a
  // one-line summary + "Change" link — keeps every field below it (sub-type,
  // product code, name, and now the target-product pickers) reachable
  // without scrolling past a huge always-open grid. Starts true on a fresh
  // dialog (openCreateDialog() resets it) even though accountType already
  // has a default value ('SAVINGS') — collapsing only on an explicit click
  // is the point, not on the pre-filled default.
  typeGridExpanded = true;
  expandTypeGrid() { this.typeGridExpanded = true; this.selectedUiCategory = null; this.cdr.detectChanges(); }

  // ── Currencies from API ─────────────────────────────────────────────────
  currencies: any[] = [];

  readonly steps = [
    'BANK_ACCOUNT_PRODUCTS.WIZARD.STEPS.PRODUCT_IDENTITY', 'BANK_ACCOUNT_PRODUCTS.WIZARD.STEPS.FINANCIAL_CONFIG',
    'BANK_ACCOUNT_PRODUCTS.WIZARD.STEPS.LIMITS_ELIGIBILITY', 'BANK_ACCOUNT_PRODUCTS.WIZARD.STEPS.REVIEW',
  ];

  @ViewChild('wizardBody') wizardBodyRef?: ElementRef<HTMLDivElement>;

  readonly typeGroups = [
    { label: 'DROPDOWN_VALUES.ACCOUNT_TYPE_GROUPS.DEPOSIT', types: ACCOUNT_TYPES.filter(t => t.category === 'DEPOSIT') },
    { label: 'DROPDOWN_VALUES.ACCOUNT_TYPE_GROUPS.LOAN',    types: ACCOUNT_TYPES.filter(t => t.category === 'LOAN') },
  ];

  // ── UI-only category picker ──────────────────────────────────────────────
  // Purely a presentation layer over the exact same ACCOUNT_TYPE_OPTIONS
  // list/values above — does NOT change AccountType, ProductCategory, or how
  // productCode is generated (all untouched). A cooperative bank names its
  // OWN products (productName is free text) rather than picking from a
  // predefined type catalog, so picking a category is the ONLY step here —
  // no second tile-grid of specific types/sub-types to scan. Each category
  // resolves straight to `defaultAccountType`, the single most representative
  // AccountType enum value for it, via selectType() (unchanged, reused
  // as-is) — exactly the same "pick one real stand-in type, name the rest
  // yourself" shape the existing "+Custom Type" escape hatch already used,
  // just made the ONLY path instead of an alternative to a tile grid.
  //
  // Two of `defaultAccountType`'s underlying values are NOT interchangeable
  // with anything else in the same category, though — collapsing them away
  // would be a real functional regression, not just a labeling change:
  //   - SAVINGS vs CURRENT: CURRENT is deliberately excluded from
  //     INTEREST_BEARING_ACCOUNT_TYPES and NOMINEE_REQUIRED_ACCOUNT_TYPES
  //     (deposit-interest.util.ts) — a "Current Account" product created
  //     under a silent SAVINGS stand-in would incorrectly start accruing
  //     interest and demanding a nominee.
  //   - PERSONAL_LOAN vs LOAN_AGAINST_DEPOSIT: LOAN_AGAINST_DEPOSIT is the
  //     one loan type with genuinely different application-time behavior
  //     (linked-deposit picker, 90% LTV cap — loan-onboarding.controller.ts)
  //     — every other loan type behaves identically regardless of name.
  // Both get one small inline toggle instead of a tile grid (see
  // isCurrentAccountToggle/isLoanAgainstDepositToggle below) so those two
  // real capabilities stay reachable without resurrecting a type-tile grid
  // for everything else. NRE/NRO/Basic-Savings and Recurring-Deposit-vs-
  // Fixed-Deposit carry NO such divergent logic anywhere in the app (both
  // members of RENEWABLE_DEPOSIT_TYPES behave identically) — those really
  // do just collapse to their category's one stand-in, exactly as asked.
  readonly uiCategories: { key: string; label: string; icon: string; defaultAccountType: string }[] = [
    { key: 'SAVINGS_CURRENT', label: 'BANK_ACCOUNT_PRODUCTS.WIZARD.CATEGORIES.SAVINGS_CURRENT', icon: 'pi-wallet', defaultAccountType: 'SAVINGS' },
    { key: 'TERM_DEPOSIT', label: 'BANK_ACCOUNT_PRODUCTS.WIZARD.CATEGORIES.TERM_DEPOSIT', icon: 'pi-lock', defaultAccountType: 'FIXED_DEPOSIT' },
    { key: 'SHARE', label: 'BANK_ACCOUNT_PRODUCTS.WIZARD.CATEGORIES.SHARE', icon: 'pi-percentage', defaultAccountType: 'SHARE' },
    { key: 'LOAN', label: 'BANK_ACCOUNT_PRODUCTS.WIZARD.CATEGORIES.LOAN', icon: 'pi-money-bill', defaultAccountType: 'PERSONAL_LOAN' },
  ];
  /** Which UI category is currently active — drives which of the two small
   * inline toggles (below) can show, and which category card reads as
   * selected on the collapsed summary. Reset to null whenever the picker
   * re-expands (see expandTypeGrid()/openCreateDialog()) so "Change" always
   * starts back at the category level. */
  selectedUiCategory: string | null = null;

  selectUiCategory(key: string) {
    this.selectedUiCategory = key;
    const cat = this.uiCategories.find(c => c.key === key)!;
    this.selectType(cat.defaultAccountType);
  }

  get currentUiCategory() {
    return this.uiCategories.find(c => c.key === this.selectedUiCategory) ?? null;
  }

  /** The two real (not merely cosmetic) exceptions — see uiCategories's own
   * doc comment. Reading/writing straight off form.accountType (via the
   * unchanged selectType()) rather than a separate flag keeps this in sync
   * with literally everything else that already depends on accountType. */
  get isCurrentAccountToggle(): boolean {
    return this.form.get('accountType')?.value === 'CURRENT';
  }
  setCurrentAccountToggle(isCurrent: boolean) {
    this.selectType(isCurrent ? 'CURRENT' : 'SAVINGS');
  }
  /** Pigmy = a savings account the member pays into daily (₹10, ₹100…),
   *  collected at their door by a branch agent with the Pigmy mobile app. */
  get isPigmyToggle(): boolean {
    return this.form.get('accountType')?.value === 'PIGMY';
  }
  setPigmyToggle(isPigmy: boolean) {
    this.selectType(isPigmy ? 'PIGMY' : 'SAVINGS');
  }
  get isLoanAgainstDepositToggle(): boolean {
    return this.form.get('accountType')?.value === 'LOAN_AGAINST_DEPOSIT';
  }
  setLoanAgainstDepositToggle(isSecured: boolean) {
    this.selectType(isSecured ? 'LOAN_AGAINST_DEPOSIT' : 'PERSONAL_LOAN');
  }

  // Labels are translate KEYS, not resolved text — the template pipes them
  // through `| translate` so this list re-renders live on a language switch,
  // the same as every other translated string on this page. A prior version
  // resolved them once via translate.instant() here, which froze the text at
  // whatever language was active when this field initialized.
  readonly featuresList = [
    { key: 'debitCard',        label: 'ACCOUNT_PRODUCT_FIELDS.FEATURES.DEBIT_CARD' },
    { key: 'chequebook',       label: 'ACCOUNT_PRODUCT_FIELDS.FEATURES.CHEQUEBOOK' },
    { key: 'sweepFacility',    label: 'ACCOUNT_PRODUCT_FIELDS.FEATURES.SWEEP_FACILITY' },
    { key: 'tdsApplicable',    label: 'ACCOUNT_PRODUCT_FIELDS.FEATURES.TDS_APPLICABLE' },
    { key: 'form15gAllowed',   label: 'ACCOUNT_PRODUCT_FIELDS.FEATURES.FORM_15G_ALLOWED' },
    { key: 'netBanking',       label: 'ACCOUNT_PRODUCT_FIELDS.FEATURES.NET_BANKING' },
    { key: 'upiEnabled',       label: 'ACCOUNT_PRODUCT_FIELDS.FEATURES.UPI_ENABLED' },
    { key: 'taxBenefit80C',    label: 'ACCOUNT_PRODUCT_FIELDS.FEATURES.TAX_BENEFIT_80C' },
    { key: 'dematLinked',      label: 'ACCOUNT_PRODUCT_FIELDS.FEATURES.DEMAT_LINKED' },
  ];

  form = this.fb.group({
    accountType:    ['SAVINGS', Validators.required],
    accountSubtype: [''],
    productName:    ['', [Validators.required, Validators.maxLength(100)]],
    description:    [''],
    currency:       ['INR', Validators.required],
    // Balance
    minimumOpeningAmount: [0],
    minimumBalance:       [0],
    maximumBalance:       [null],
    penaltyChargeType:    ['NONE'],
    penaltyChargeValue:   [0],
    // Interest
    interestRate:         [null],
    interestRateType:     ['FIXED'],
    // Meaningful for FD/RD, Loan, and every interest-bearing deposit type
    // (Savings/Basic/NRE/NRO) — see isInterestMethodApplicable; ignored for
    // Current/Share, which never accrue interest at all. Default SIMPLE for
    // every newly-configured product, per this app's stated default.
    interestCalculationMethod: ['SIMPLE'],
    interestPayoutFreq:   ['YEARLY'],
    // No default — compounding frequency is the field that actually drives
    // real interest calculation (unlike Payout Frequency, display-only —
    // see the "always compounds" note wherever this is shown), so a bank
    // admin must consciously choose it rather than silently inherit a
    // pre-picked value that may not match what they intend.
    compoundingFreq:      [''],
    accrualTimingMode:    ['CALENDAR_BOUNDARY'],
    seniorCitizenExtraRate: [null],
    // Tenure
    minTenureMonths:     [null],
    maxTenureMonths:     [null],
    defaultTenureMonths: [null],
    // Renewal (FD/RD)
    autoRenewalEnabled:               [false],
    autoRenewalRateAdjustmentPercent: [0],
    prematureClosurePenaltyRate:      [null],
    // Loan
    minLoanAmount:           [null],
    maxLoanAmount:           [null],
    foreclosureChargePercent:[null],
    penalInterestRate:       [null],
    processingFeeType:       [''],
    processingFeeValue:      [null],
    shareCreditType:         [''],
    shareCreditValue:        [null],
    // Which specific Savings/Share product this loan product credits at
    // disbursement — Savings becomes required dynamically in selectType()
    // when isLoanType, Share always stays optional (blank = no share credit
    // at all, see maker-checker.service.ts's disbursement branching).
    targetSavingsProductId:  [null],
    targetShareProductId:    [null],
    // Limits — 0 means unlimited (see postTransaction()'s `> 0` gate), not
    // "block everything"; there's no realistic universal default withdrawal
    // cap, so this starts unrestricted and a bank admin opts into a limit.
    dailyWithdrawalLimit:  [0],
    atmDailyLimit:         [0],
    onlineTxnDailyLimit:   [0],
    overdraftLimit:        [null],
    // Eligibility
    seniorCitizenOnly: [false],
    nriOnly:           [false],
  });

  // Track features separately (not in FormGroup — stored as JSON)
  features: Record<string, any> = {};

  ngOnInit() {
    this.currentUserBankId = this.authService.getUserProfile()?.bankId ?? null;
    this.load();
    this.loadCurrencies();
    // Reactive simulation — recompute when form financial fields change
    this.form.valueChanges.pipe(
      debounceTime(200), takeUntil(this.destroy$)
    ).subscribe(() => { if (this.showSimPanel) this.computeSimulation(); });
    this.bankSearch$.pipe(debounceTime(300), distinctUntilChanged(), takeUntil(this.destroy$))
      .subscribe(q => this._searchBanks(q));
    // computeSimulation() is also called directly from 3 plain [(ngModel)]
    // inputs (Amount/Tenure/Closure Days — not reactive-form controls, so
    // they don't already benefit from the form.valueChanges debounce above)
    // on every keystroke — funnel every trigger through one shared debounce
    // before it actually calls the API, rather than firing a request per
    // keystroke.
    this.simRequest$.pipe(debounceTime(250), takeUntil(this.destroy$))
      .subscribe(() => this.runSimulation());

    // A Share Account Credit configured with no Share product to credit it
    // into is a silent no-op at disbursement (maker-checker.service.ts only
    // credits a Share account when targetShareProductId is actually set) —
    // exactly the kind of "looks configured, does nothing" gap already
    // closed for other fields this session. Required the moment either
    // half of Share Account Credit (type or amount) is set; blank/empty
    // (no share credit configured at all) keeps it genuinely optional.
    this.form.get('shareCreditType')?.valueChanges.pipe(takeUntil(this.destroy$))
      .subscribe(() => this.updateTargetShareValidator());
    this.form.get('shareCreditValue')?.valueChanges.pipe(takeUntil(this.destroy$))
      .subscribe(() => this.updateTargetShareValidator());
    // Switching a deposit product between SIMPLE/COMPOUND hides exactly one
    // of Payout/Compounding Frequency (see hideCompoundingFreqField/
    // hidePayoutFreqField) — clear the hidden one's value and update
    // Compounding Frequency's required-ness at the same moment, so a stale
    // value never silently survives behind a hidden field and COMPOUND can't
    // be saved with no real frequency configured.
    this.form.get('interestCalculationMethod')?.valueChanges.pipe(takeUntil(this.destroy$))
      .subscribe(() => this.updateInterestMethodFieldState());
  }

  /** See the valueChanges subscription above — also called once from
   * openCreateDialog()/selectType() so a freshly-reset/newly-selected
   * account type starts with the correct field visibility/validators
   * instead of waiting for the user to touch Interest Calculation first. */
  private updateInterestMethodFieldState() {
    if (this.hideCompoundingFreqField) {
      this.form.get('compoundingFreq')?.setValue('', { emitEvent: false });
    }
    if (this.hidePayoutFreqField) {
      this.form.get('interestPayoutFreq')?.setValue(null, { emitEvent: false });
    } else if (this.isInterestBearingDeposit && !this.form.get('interestPayoutFreq')?.value) {
      // Unlike Compounding Frequency (deliberately no default — see below),
      // Payout Frequency DOES have one ('YEARLY', matching the form group's
      // own initial value). Without restoring it here, switching a product
      // to COMPOUND (which nulls this out above) and then back to SIMPLE
      // left it permanently null — the field renders visibly empty even
      // though it's the one frequency SIMPLE actually needs, and nothing
      // stops a save in that state (this control has no required
      // validator), silently falling back to QUARTERLY in production
      // instead of whatever the admin actually intended. Gated on
      // isInterestBearingDeposit (not just "not hidden") so this never
      // touches the field for a LOAN/CURRENT/SHARE product, where it's
      // irrelevant and genuinely should stay null.
      this.form.get('interestPayoutFreq')?.setValue('YEARLY', { emitEvent: false });
    }
    // Compounding Frequency has no default (see the form group's comment)
    // precisely so a bank admin never inherits a silent pre-pick — but once
    // COMPOUND is actually the chosen method for a deposit, "no frequency
    // configured" stops being a legitimate in-progress state and becomes a
    // real gap (the product would fall back to Payout Frequency, which is
    // now hidden/cleared and no longer a meaningful fallback target either).
    const compoundingCtrl = this.form.get('compoundingFreq');
    const requireCompoundingFreq = this.isInterestBearingDeposit && !this.isSimpleInterestMethod;
    compoundingCtrl?.setValidators(requireCompoundingFreq ? [Validators.required] : []);
    compoundingCtrl?.updateValueAndValidity({ emitEvent: false });
  }

  private updateTargetShareValidator() {
    const hasShareCredit = !!this.form.get('shareCreditType')?.value || this.form.get('shareCreditValue')?.value != null;
    const ctrl = this.form.get('targetShareProductId');
    ctrl?.setValidators(hasShareCredit ? [Validators.required] : []);
    ctrl?.updateValueAndValidity({ emitEvent: false });
  }
  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }
  ngOnChanges(c: SimpleChanges) { if (c['bankId'] && !c['bankId'].firstChange) this.load(); }

  // ── Bank search (global mode) ───────────────────────────────────────────
  onBankQueryChange(q: string) {
    this.bankQuery = q;
    if (this.resolvedBank) this.resolvedBank = null;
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

  selectBank(bank: any) {
    this.resolvedBank     = bank;
    this.bankQuery        = bank.name;
    this.bankSuggestions  = [];
    this.showBankDropdown = false;
    if (bank?.id) this.loadTargetableProducts(bank.id);
  }

  clearBank() {
    this.resolvedBank = null;
    this.bankQuery    = '';
    this.targetableProducts.set([]);
  }

  onBankBlur() {
    setTimeout(() => { this.showBankDropdown = false; this.cdr.detectChanges(); }, 200);
  }

  /** Bank-scoped users never get a choice — silently resolve + lock their own bank. */
  private _prefillOwnBank() {
    this.http.get<any>(`/banks/${this.currentUserBankId}`)
      .pipe(takeUntil(this.destroy$))
      .subscribe({ next: (r) => {
        this.resolvedBank = r.data ?? r; this.bankQuery = this.resolvedBank?.name ?? '';
        if (this.resolvedBank?.id) this.loadTargetableProducts(this.resolvedBank.id);
        this.cdr.detectChanges();
      } });
  }

  /** Savings/Share product pickers' data source in GLOBAL mode only — the
   * page's own `products()` list (loaded by load() above) is scoped to
   * "own bank + platform templates" for a bank-scoped viewer or "platform
   * templates only" for a Platform Owner (findAllGlobal()'s own scoping),
   * never to whichever OTHER bank a Platform Owner is creating a product
   * FOR via the bank-picker — so it would never contain that target bank's
   * real Savings/Share products. Fetched fresh whenever the picked bank
   * changes. Bank-scoped mode never needs this — `products()` is already
   * correctly scoped to `this.bankId` there. */
  targetableProducts = signal<any[]>([]);
  loadTargetableProducts(bankId: string) {
    this.http.get<any>(`/banks/${bankId}/account-products?activeOnly=true`)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (r) => { this.targetableProducts.set(r.data ?? r ?? []); this.cdr.detectChanges(); },
        error: () => { this.targetableProducts.set([]); this.cdr.detectChanges(); },
      });
  }

  load() {
    this.loading.set(true);
    const url = this.isGlobalMode ? `/account-products` : `/banks/${this.bankId}/account-products`;
    this.http.get<any>(url)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.loading.set(false); this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => {
          this.products.set(r.data ?? r ?? []);
          this.cdr.detectChanges();
          // "Copy" pressed on a standard product's own page arrives as ?copy=<id>.
          const copyId = this.copyRoute.snapshot.queryParamMap.get('copy');
          const src = copyId ? this.products().find((x: any) => x.id === copyId && !x.bankId) : null;
          if (src) this.openCopyDialog(src);
        },
        // Platform-scoped viewer with no active support-access grant for
        // this bank — see the identical note in bank-users.component.ts.
        error: (err) => {
          this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('COMMON.TOASTS.OPERATION_FAILED') });
        },
      });
  }

  loadCurrencies() {
    // Shared, cached service (CurrenciesService) — currencies rarely change,
    // and this platform bills tenants per API call, so every component that
    // needs this list reuses one cached fetch instead of each making its own.
    this.currenciesService.getAll(true)
      .pipe(takeUntil(this.destroy$))
      .subscribe({ next: (res) => { this.currencies = res ?? []; this.cdr.detectChanges(); } });
  }

  /** Currency name resolved to the viewer's current language — a
   * currency's real display name lives in its `labels` map now, not a
   * single hardcoded `.name`. */
  resolveCurrencyLabel = (c: any) => this.currenciesService.resolveLabel(c);

  /** Platform-managed data (CurrenciesService, editable live by a Super
   * Admin) — rendered via app-search-select, not a hand-rolled filter
   * input, so this field visually reads as platform config. */
  get currencyOptions(): SearchSelectOption[] {
    return this.currencies.map((c) => ({ value: c.code, label: `${c.code} — ${this.resolveCurrencyLabel(c)}`, sublabel: c.symbol }));
  }

  /** This bank's own active SAVINGS-type products — matches
   * BanksService.getDeployChecklist()'s own SAVINGS definition exactly
   * (accountType === 'SAVINGS' strictly, not SAVINGS_BASIC). Bank-scoped
   * mode reads from `products()` (already scoped to this.bankId by
   * load()); global mode reads from `targetableProducts()` (see that
   * signal's own comment for why `products()` alone isn't enough there). */
  get savingsProductOptions(): SearchSelectOption[] {
    const source = this.isGlobalMode ? this.targetableProducts() : this.products();
    return source
      .filter((p: any) => p.accountType === 'SAVINGS' && p.isActive)
      .map((p: any) => ({ value: p.id, label: p.productName, sublabel: p.productCode }));
  }

  /** Same as savingsProductOptions but for SHARE-type products. */
  get shareProductOptions(): SearchSelectOption[] {
    const source = this.isGlobalMode ? this.targetableProducts() : this.products();
    return source
      .filter((p: any) => p.accountType === 'SHARE' && p.isActive)
      .map((p: any) => ({ value: p.id, label: p.productName, sublabel: p.productCode }));
  }

  /** Review step's own resolved display name for the two target-product
   * pickers — the form only holds the raw id, and the Review step (unlike
   * the picker fields themselves) has no app-search-select to show the
   * label automatically. */
  get targetSavingsProductLabel(): string | null {
    const id: string | null | undefined = this.form.get('targetSavingsProductId')?.value;
    if (!id) return null;
    return this.savingsProductOptions.find(o => o.value === id)?.label ?? null;
  }
  get targetShareProductLabel(): string | null {
    const id: string | null | undefined = this.form.get('targetShareProductId')?.value;
    if (!id) return null;
    return this.shareProductOptions.find(o => o.value === id)?.label ?? null;
  }

  // ── Fixed-enum options for the wizard's remaining app-search-select fields ──
  get penaltyChargeTypeOptions(): SearchSelectOption[] {
    return enumSelectOptions(this.translate, 'ACCOUNT_PRODUCT_FIELDS', ['NONE', 'FLAT', 'PERCENTAGE'],
      (v) => (v === 'NONE' ? 'NONE_OPTION' : `PENALTY_TYPE.${v}`));
  }
  get interestRateTypeOptions(): SearchSelectOption[] {
    // FLOATING (MCLR-linked) removed — not a real product cooperative banks
    // offer; FIXED is the only rate type this app supports going forward.
    return enumSelectOptions(this.translate, 'ACCOUNT_PRODUCT_FIELDS.RATE_TYPE_OPTIONS', ['FIXED']);
  }
  get interestCalculationMethodOptions(): SearchSelectOption[] {
    return enumSelectOptions(this.translate, 'ACCOUNT_PRODUCT_FIELDS.INTEREST_METHOD_OPTIONS', ['SIMPLE', 'COMPOUND']);
  }
  // Simple vs Compound is a well-defined choice for FD/RD, Loan, AND any
  // transactional interest-bearing deposit (Savings/Basic/NRE/NRO) — for
  // the latter, SIMPLE means interest computes off interestPrincipalBase (a
  // running tally of the customer's own money, adjusted by every real
  // transaction but left untouched by a credited-interest movement — see
  // accounts.service.ts's postTransaction()) instead of the live
  // currentBalance. CURRENT/SHARE are excluded — they never accrue interest
  // at all, so the concept doesn't map to a real product decision there
  // (see InterestCalculationMethod's own doc comment, accrual-period.util.ts
  // on the API side).
  get isInterestBearingDeposit(): boolean {
    return INTEREST_BEARING_ACCOUNT_TYPES.includes(this.form.get('accountType')?.value ?? '');
  }
  get isInterestMethodApplicable(): boolean {
    return this.isInterestBearingDeposit || this.isLoanType;
  }
  get isSimpleInterestMethod(): boolean {
    return this.form.get('interestCalculationMethod')?.value === 'SIMPLE';
  }
  // Compounding Frequency only means something for a DEPOSIT once it's
  // actually compounding — under SIMPLE, interest never folds back into the
  // balance, so there's nothing left for this field to configure (Payout
  // Frequency alone still drives the accrual period, via
  // computeDepositAccrual()'s own fallback). A LOAN's identically-named
  // field means something different (its interest ACCRUAL/posting cadence,
  // needed either way) and is never hidden by this.
  get hideCompoundingFreqField(): boolean {
    return this.isInterestBearingDeposit && this.isSimpleInterestMethod;
  }
  // Mirror image of hideCompoundingFreqField — once a deposit is actually
  // COMPOUND, "Payout Frequency" is a second, redundant frequency selector:
  // computeDepositAccrual() ALWAYS folds interest straight into the balance
  // at whatever cadence actually drives the calculation (Compounding
  // Frequency once it's set), so asking for a separate payout cadence too
  // would just be a second answer to the same question. SIMPLE is the
  // mirror case — Payout Frequency is then the ONLY frequency that matters
  // (the fixed-base periodic driver), so it stays visible and
  // Compounding Frequency hides instead (see hideCompoundingFreqField).
  get hidePayoutFreqField(): boolean {
    return this.isInterestBearingDeposit && !this.isSimpleInterestMethod;
  }
  get interestPayoutFreqOptions(): SearchSelectOption[] {
    return enumSelectOptions(this.translate, 'ACCOUNT_PRODUCT_FIELDS.FREQ_OPTIONS', ['MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'YEARLY', 'AT_MATURITY']);
  }
  // No blank placeholder — this field is now either hidden entirely
  // (hideCompoundingFreqField, SIMPLE deposits) or mandatory
  // (updateInterestMethodFieldState()'s Validators.required, COMPOUND
  // deposits), so offering "— Select —" as if it were a real choice would
  // just invite leaving a required field looking picked when it isn't.
  get compoundingFreqOptions(): SearchSelectOption[] {
    return enumSelectOptions(this.translate, 'ACCOUNT_PRODUCT_FIELDS.FREQ_OPTIONS', ['DAILY', 'WEEKLY', 'MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'YEARLY']);
  }
  get accrualTimingModeOptions(): SearchSelectOption[] {
    return enumSelectOptions(this.translate, 'ACCOUNT_PRODUCT_FIELDS.POSTING_TIMING_OPTIONS', ['ROLLING_24H', 'CALENDAR_BOUNDARY'],
      (v) => (v === 'ROLLING_24H' ? 'ROLLING' : 'CALENDAR'));
  }
  get feeTypeOptions(): SearchSelectOption[] {
    return [
      { value: '', label: this.translate.instant('ACCOUNT_PRODUCT_FIELDS.NONE_OPTION') },
      ...enumSelectOptions(this.translate, 'ACCOUNT_PRODUCT_FIELDS.FEE_TYPE_OPTIONS', ['FLAT', 'PERCENTAGE']),
    ];
  }

  get availableSubtypes(): string[] {
    const type = this.form.get('accountType')?.value;
    return type ? (SUBTYPE_MAP[type] ?? []) : [];
  }

  get isLoanType(): boolean {
    return LOAN_TYPES.includes(this.form.get('accountType')?.value ?? '');
  }
  get isDepositWithTenure(): boolean {
    return DEPOSIT_WITH_TENURE.includes(this.form.get('accountType')?.value ?? '');
  }
  // Overdraft/sanction limit is meaningful ONLY for a Current account's
  // overdraft facility — accounts.service.ts's postTransaction() DEBIT
  // check honors it. Deliberately NOT shown for loan types (including CC/
  // OD): loan disbursement never copies it onto the resulting loan account,
  // and repayments/settlement don't go through postTransaction() at all —
  // a real CC/OD revolving-drawdown facility isn't supported yet.
  get isCurrentAccount(): boolean {
    return this.form.get('accountType')?.value === 'CURRENT';
  }

  // A DAILY or WEEKLY-accrual LOAN (microfinance/frequent-collection style)
  // is naturally measured in that same unit, not months — see
  // getLoanTenureUnit() for why this deliberately excludes deposits (a
  // daily-compounding FD is still a multi-month product).
  get loanTenureUnit(): LoanTenureUnit {
    return this.isLoanType ? getLoanTenureUnit(this.form.get('compoundingFreq')?.value) : 'MONTHS';
  }
  get isDailyLoanTenure(): boolean {
    return this.loanTenureUnit !== 'MONTHS';
  }
  get tenureUnitLabelValue(): string {
    const unit = this.loanTenureUnit;
    const key = unit === 'DAYS' ? 'ACCOUNT_PRODUCT_FIELDS.TENURE_UNIT.DAYS' : unit === 'WEEKS' ? 'ACCOUNT_PRODUCT_FIELDS.TENURE_UNIT.WEEKS' : 'ACCOUNT_PRODUCT_FIELDS.TENURE_UNIT.MONTHS';
    return this.translate.instant(key);
  }
  // Single-letter unit abbreviation (12d / 26w / 6m) — deliberately left as a
  // raw ASCII letter rather than a translated string: it's a compact numeric
  // suffix, not prose, and every locale this app ships with still reads Latin
  // digits/units in these tight badge contexts.
  get tenureUnitAbbrev(): 'd' | 'w' | 'm' {
    const unit = this.loanTenureUnit;
    return unit === 'DAYS' ? 'd' : unit === 'WEEKS' ? 'w' : 'm';
  }
  /** e.g. `tenurePlaceholder('30', '4', '6')` -> "e.g. 30" for a DAILY loan,
   * "e.g. 4" for WEEKLY, "e.g. 6" for a MONTHLY/QUARTERLY/etc. loan or any
   * deposit. */
  tenurePlaceholder(days: string, weeks: string, months: string): string {
    const unit = this.loanTenureUnit;
    const value = unit === 'DAYS' ? days : unit === 'WEEKS' ? weeks : months;
    return this.translate.instant('ACCOUNT_PRODUCT_FIELDS.EXAMPLE_PREFIX', { value });
  }
  get annualRateTooltip(): string {
    const cycleKey = this.loanTenureUnit === 'DAYS' ? 'ACCOUNT_PRODUCT_FIELDS.TENURE_UNIT_SINGULAR.DAY' : 'ACCOUNT_PRODUCT_FIELDS.TENURE_UNIT_SINGULAR.WEEK';
    const cycle = this.translate.instant(cycleKey);
    return this.translate.instant('ACCOUNT_PRODUCT_FIELDS.ANNUAL_RATE_TOOLTIP', { cycle });
  }

  selectType(value: string) {
    this.customTypeActive = null; this.customTypeSlug = '';
    this.typeGridExpanded = false;
    const patch: Record<string, any> = { accountType: value, accountSubtype: '' };
    // Loan products need SOME accrual frequency just to resolve their
    // tenure unit (see getLoanTenureUnit()) — Daily accrual is the sane
    // starting point (matches the microfinance daily-collection convention
    // this system already assumes). Deposits get NO default: Compounding
    // Frequency is the one field that actually drives real interest math
    // (unlike Payout Frequency, display-only), so a bank admin must
    // consciously choose it rather than silently inherit a value. Only
    // pre-fill while the user hasn't touched this field themselves
    // (pristine) so switching account type never clobbers a deliberate
    // choice; Interest Posting Timing always defaults to Calendar Boundary
    // regardless of type (set once at form init), so no per-type override
    // is needed here anymore.
    const freqCtrl = this.form.get('compoundingFreq');
    const isLoan = LOAN_TYPES.includes(value);
    if (freqCtrl?.pristine) patch['compoundingFreq'] = isLoan ? 'DAILY' : '';
    this.form.patchValue(patch);
    this.applyTypeDependentValidators(value);
    this.updateInterestMethodFieldState();
  }

  /** Sets/clears the two validators that depend on which account type is
   * currently selected — interestRate (required only for a loan; a deposit
   * mid-setup with no rate yet is a legitimate, already-handled state, see
   * the "currently earns no interest" note elsewhere in this form) and
   * targetSavingsProductId (required only for a loan, per
   * AccountProductsService.assertTargetProducts()). Factored out of
   * selectType() so openCreateDialog() can also call it — the dialog's
   * form.reset({accountType: 'SAVINGS', ...}) only resets VALUES, not
   * validators, so without this a stale `required` from a PREVIOUS loan
   * product being configured earlier in the same page session would leak
   * into the next dialog open and incorrectly block a plain Savings Account
   * (which never called selectType() itself, since 'SAVINGS' is already
   * the default and nothing was clicked). */
  private applyTypeDependentValidators(value: string) {
    const isLoan = LOAN_TYPES.includes(value);
    // A loan product with no/zero rate is unusable — it's rejected the
    // moment a customer applies (create-loan-application.dto.ts's own
    // "Interest Rate must be greater than zero"). Requiring it here, at
    // creation, instead of only downstream at application time, is what
    // stops a product like that from ever being saved in the first place.
    const rateCtrl = this.form.get('interestRate');
    rateCtrl?.setValidators(isLoan ? [Validators.required, Validators.min(0.01)] : []);
    rateCtrl?.updateValueAndValidity();

    // A loan product must name which Savings product it credits its
    // disbursed proceeds against (backend enforces this the same way —
    // AccountProductsService.assertTargetProducts()); the Share product
    // picker stays optional for every type, including loans (see
    // targetShareProductId's own form-control comment above).
    const targetSavingsCtrl = this.form.get('targetSavingsProductId');
    targetSavingsCtrl?.setValidators(isLoan ? [Validators.required] : []);
    targetSavingsCtrl?.updateValueAndValidity();
  }

  previewProductCode(): string {
    if (this.customTypeActive) {
      // Custom type: prefix = slug they typed, suffix = subtype (if selected)
      const prefix = this.customTypeSlug || 'CUSTOM';
      const sub    = this.form.get('accountSubtype')?.value || '';
      return sub ? `${prefix}_${sub.toUpperCase()}` : prefix;
    }
    // Predefined type: prefix = accountType enum, suffix = subtype — except
    // for loans, which all code as LOAN. The wizard offers one Loan bucket
    // and the society names the product, so the stand-in enum value
    // (PERSONAL_LOAN) is an implementation detail, not the product's code.
    // Mirrors generateProductCode() on the server, which is what actually
    // persists; this preview has to agree with it or it misleads.
    const type = this.form.get('accountType')?.value || '';
    const stem = LOAN_TYPES.includes(type) ? 'LOAN' : type;
    const sub  = this.form.get('accountSubtype')?.value || '';
    return sub ? `${stem}_${sub.toUpperCase()}` : stem || 'SELECT_TYPE';
  }

  getCategoryCount(cat: string): number {
    if (cat === 'ALL') return this.products().length;
    return this.products().filter((p: any) => p.productCategory === cat).length;
  }

  filteredProducts(): any[] {
    let list = this.products();
    if (this.activeCategory !== 'ALL') list = list.filter((p: any) => p.productCategory === this.activeCategory);
    if (this.activeTypeFilter) list = list.filter((p: any) => p.accountType === this.activeTypeFilter);
    if (this.listBankFilter) list = list.filter((p: any) => p.bankId === this.listBankFilter);
    if (this.activeStatusFilter) list = list.filter((p: any) => String(p.isActive) === this.activeStatusFilter);
    return list;
  }

  readonly pageSize = this.globalSettings.getDefaultPageSize();
  visibleCount = this.pageSize;
  get hasMoreVisible(): boolean { return this.visibleCount < this.filteredProducts().length; }
  loadMoreVisible() {
    this.visibleCount = Math.min(this.visibleCount + this.pageSize, this.filteredProducts().length);
    this.cdr.detectChanges();
  }

  /**
   * What to call a product's type in a list.
   *
   * Every loan reads simply "Loan". The wizard offers one Loan bucket and
   * the society names the product itself, so the stand-in enum the bucket
   * resolves to (PERSONAL_LOAN) is an implementation detail — printing it
   * told a society that its Gold Loan product was a personal loan. The
   * product's own name, right beside this column, is the real identity; the
   * subtype after it carries any distinction the society typed.
   */
  getTypeLabel(type: string): string {
    if (LOAN_TYPES.includes(type)) {
      return this.translate.instant('BANK_ACCOUNT_PRODUCTS.WIZARD.CATEGORIES.LOAN');
    }
    const key = ACCOUNT_TYPES.find(t => t.value === type)?.label;
    return key ? this.translate.instant(key) : type;
  }

  readonly formatEnumLabel = formatEnumLabel;
  readonly formatCurrencyRounded = formatCurrencyRounded;
  // Translated frequency name ("Half-Yearly", not the raw "HALF_YEARLY"
  // business key) — bound instance method (not a plain field alias like the
  // two above) since frequencyLabel() itself needs `this.translate`.
  freqLabel(value: string | null | undefined): string {
    return frequencyLabel(value, this.translate);
  }

  getTypeIcon(type: string): string {
    const m: Record<string, string> = {
      SAVINGS: 'pi-wallet', SAVINGS_BASIC: 'pi-wallet', CURRENT: 'pi-building',
      FIXED_DEPOSIT: 'pi-lock', RECURRING_DEPOSIT: 'pi-calendar',
      NRE_SAVINGS: 'pi-globe', NRO_SAVINGS: 'pi-globe', SHARE: 'pi-percentage',
      HOME_LOAN: 'pi-home', PERSONAL_LOAN: 'pi-user', AUTO_LOAN: 'pi-car',
      GOLD_LOAN: 'pi-star', EDUCATION_LOAN: 'pi-book',
      CASH_CREDIT: 'pi-credit-card', OVERDRAFT: 'pi-arrows-h',
    };
    return m[type] ?? 'pi-wallet';
  }

  getFeature(key: string): boolean { return !!this.features[key]; }
  setFeature(key: string, val: boolean) { this.features = { ...this.features, [key]: val }; }

  toggleSimPanel() {
    this.showSimPanel = !this.showSimPanel;
    if (this.showSimPanel) {
      this.seedSimInputs();
      this.computeSimulation();
    }
    this.cdr.detectChanges();
    // The very FIRST time this panel mounts with no rate entered yet, the
    // "no rate" empty-state card (*ngIf="!form.get('interestRate')?.value")
    // can get stuck permanently painted with its light-mode background even
    // though `.dark` is present and its OWN computed style is provably
    // correct (rgb(15,23,42), verified via computed-style inspection, not
    // just eyeballing a screenshot) — a browser paint bug on that node's
    // first-ever insertion, confirmed NOT fixed by extra time (tested up to
    // 3s) or extra change-detection passes with no data change, but reliably
    // cleared by forcing Angular to actually destroy and recreate that same
    // *ngIf/else pair once — flipping interestRate truthy then back is the
    // cheapest way to do that without touching anything the user can see
    // (emitEvent:false so no validator/simulation side effects fire twice).
    if (this.showSimPanel && !this.form.get('interestRate')?.value) {
      const rateCtrl = this.form.get('interestRate');
      setTimeout(() => {
        rateCtrl?.setValue(1 as any, { emitEvent: false });
        this.cdr.detectChanges();
        rateCtrl?.setValue(null, { emitEvent: false });
        this.cdr.detectChanges();
      }, 50);
    }
  }

  // Wizard
  // Which controls are mandatory on a given step — checked live against the
  // form's own current validators (dynamically set in selectType(), e.g.
  // interestRate/targetSavingsProductId only become required for a loan
  // type), so this never has to duplicate that isLoanType logic itself.
  private stepMandatoryControls(step: number): string[] {
    switch (step) {
      case 0: return ['accountType', 'productName', 'currency'];
      case 1: return ['interestRate', 'targetSavingsProductId', 'compoundingFreq'];
      default: return [];
    }
  }

  /** Marks this step's mandatory controls touched and reports whether any
   * are invalid — used to block advancing past a step with something
   * required still unfilled, and to re-check before Save (see save()). */
  private validateStep(step: number): boolean {
    let ok = true;
    for (const name of this.stepMandatoryControls(step)) {
      const ctrl = this.form.get(name);
      ctrl?.markAsTouched();
      if (ctrl?.invalid) ok = false;
    }
    return ok;
  }

  nextStep() {
    if (!this.validateStep(this.currentStep)) {
      this.cdr.detectChanges();
      scrollToFirstInvalidField(this.wizardBodyRef?.nativeElement || document.body);
      return;
    }
    if (this.currentStep < this.steps.length - 1) {
      this.currentStep++;
      this.scrollWizardBodyToTop();
      this.cdr.detectChanges();
    }
  }
  prevStep() {
    if (this.currentStep > 0) {
      this.currentStep--;
      this.scrollWizardBodyToTop();
      this.cdr.detectChanges();
    }
  }
  /** Review step's per-section "Edit" links — jump straight to that step. */
  goToStep(step: number) {
    this.currentStep = step;
    this.scrollWizardBodyToTop();
    this.cdr.detectChanges();
  }
  private scrollWizardBodyToTop() {
    // Runs after the *ngIf swap so the new step's content is already in the
    // DOM — otherwise scrollTop would apply to the outgoing step's content.
    setTimeout(() => this.wizardBodyRef?.nativeElement.scrollTo({ top: 0 }));
  }
  hasAnyFeature(): boolean {
    return this.featuresList.some(f => this.getFeature(f.key));
  }

  openCreateDialog() {
    this.editing    = null;
    this.currentStep = 0;
    this.features   = {};
    this.showSimPanel = false;
    this.simResults   = null;
    this.simAmount    = 100000;
    this.simTenure    = 12;
    this.simClosureDays = 30;
    this.showCustomSubtypeInput = false;
    this.customSubtypeInput = '';
    this.showCustomTypeInput = { DEPOSIT: false, LOAN: false };
    this.customTypeInput     = { DEPOSIT: '', LOAN: '' };
    this.customTypeActive = null; this.customTypeSlug = '';
    this.typeGridExpanded = true;
    this.selectedUiCategory = null;
    this.resolvedBank = null; this.bankQuery = '';
    if (this.isGlobalMode && this.currentUserBankId) this._prefillOwnBank();
    // FormGroup.reset(partial) nulls out every control NOT listed here — it does
    // NOT fall back to the control's original fb.group() initial value (a classic
    // Angular gotcha: FormControl.reset() defaults its argument to null, and JS
    // substitutes that default whenever reset(undefined) is called for an omitted
    // key). Every non-nullable-with-a-default column must be listed explicitly or
    // it gets submitted as literal null and the DB rejects the insert outright.
    this.form.reset({
      accountType: 'SAVINGS', currency: 'INR', interestRateType: 'FIXED',
      interestCalculationMethod: 'SIMPLE',
      interestPayoutFreq: 'YEARLY', compoundingFreq: '',
      accrualTimingMode: 'CALENDAR_BOUNDARY',
      autoRenewalEnabled: false, autoRenewalRateAdjustmentPercent: 0,
      minimumOpeningAmount: 0, minimumBalance: 0,
      penaltyChargeType: 'NONE', penaltyChargeValue: 0,
      dailyWithdrawalLimit: 0, atmDailyLimit: 0, onlineTxnDailyLimit: 0,
      seniorCitizenOnly: false, nriOnly: false,
      processingFeeType: '', processingFeeValue: null,
      shareCreditType: '', shareCreditValue: null,
      targetSavingsProductId: null, targetShareProductId: null,
    });
    // form.reset() above only resets VALUES — it does NOT clear whatever
    // dynamic validators a PREVIOUS dialog session left on interestRate/
    // targetSavingsProductId (e.g. still `required` from configuring a loan
    // product earlier). Explicitly recompute them for the just-reset
    // default type ('SAVINGS', a deposit), or a stale requirement leaks
    // into this fresh dialog and incorrectly blocks a plain deposit product
    // that never called selectType() itself.
    this.applyTypeDependentValidators('SAVINGS');
    this.updateTargetShareValidator();
    this.updateInterestMethodFieldState();
    this.saveError = null;
    this.showDialog = true;
  }

  /**
   * "Copy" on a standard (platform) product: opens the new-product form filled
   * with its settings, so the bank saves its own Custom product and can change
   * anything. The standard product itself stays untouched. Products it links
   * to (savings / share product) are left empty: the bank picks its own.
   */
  openCopyDialog(p: any, ev?: Event) {
    ev?.stopPropagation();
    ev?.preventDefault();
    this.openCreateDialog();
    const skip = new Set(['bankId', 'targetSavingsProductId', 'targetShareProductId']);
    const patch: Record<string, any> = {};
    for (const k of Object.keys(this.form.controls)) {
      if (skip.has(k) || p[k] === undefined) continue;
      patch[k] = p[k];
    }
    patch['productName'] = `${p.productName} (${this.translate.instant('BANK_ACCOUNT_PRODUCTS.COPY_SUFFIX')})`;
    this.selectType(p.accountType);
    this.form.patchValue(patch);
    this.features = { ...(p.features ?? {}) };
    this.applyTypeDependentValidators(p.accountType);
    this.updateTargetShareValidator();
    this.updateInterestMethodFieldState();
    this.cdr.detectChanges();
  }

  /** Row/chevron destination — bank-scoped tab keeps its bankId-prefixed route; the
   * global "Bank Products" page navigates to the flat `/account-products/:id` route. */
  productLink(p: any): any[] {
    return this.isGlobalMode ? ['/account-products', p.id] : ['/banks', this.bankId, 'account-products', p.id];
  }

  save() {
    if (this.form.get('accountType')?.invalid || this.form.get('productName')?.invalid || this.form.get('currency')?.invalid || this.form.get('interestRate')?.invalid || this.form.get('targetSavingsProductId')?.invalid || this.form.get('targetShareProductId')?.invalid || this.form.get('compoundingFreq')?.invalid) {
      this.form.markAllAsTouched();
      // The invalid field's own input only exists in the DOM while its
      // step is showing (each step is an *ngIf block) — scrollToFirstInvalidField()
      // finds nothing to scroll to from Review (step 3) otherwise, so
      // "Create Product" would silently do nothing with zero visible
      // feedback. Interest Rate, Compounding Frequency (required once
      // COMPOUND is selected — see updateInterestMethodFieldState()), and the
      // target-Savings/Share-product pickers all live on step 1 (Financial
      // Config); the other three guarded fields are all on step 0.
      if ((this.form.get('interestRate')?.invalid || this.form.get('targetSavingsProductId')?.invalid || this.form.get('targetShareProductId')?.invalid || this.form.get('compoundingFreq')?.invalid) && this.currentStep !== 1) {
        this.goToStep(1);
      } else if (this.currentStep !== 0) {
        this.goToStep(0);
      }
      this.cdr.detectChanges();
      scrollToFirstInvalidField(this.wizardBodyRef?.nativeElement || document.body);
      return;
    }
    this.saving.set(true);
    this.saveError = null;
    const val: any = { ...this.form.getRawValue(), features: this.features };
    // Empty-string sentinels from the "None" option in the FLAT/PERCENTAGE
    // selects must become null, not '' — @IsIn(['FLAT','PERCENTAGE']) would
    // otherwise reject an empty string as an invalid enum value.
    if (!val.processingFeeType) { val.processingFeeType = null; val.processingFeeValue = null; }
    if (!val.shareCreditType) { val.shareCreditType = null; val.shareCreditValue = null; }
    // Same empty-string sentinel — Compounding Frequency has no default (see
    // the form group's comment) so a LOAN (or a deposit still on SIMPLE) can
    // be saved with it genuinely unset; '' must become null, not the bare
    // string, or @IsEnum(CompoundingFreq) rejects it outright. A COMPOUND
    // deposit can never reach here with it empty — Validators.required
    // (updateInterestMethodFieldState()) already blocked Save above.
    if (!val.compoundingFreq) { val.compoundingFreq = null; }
    // Defense-in-depth mirror of hideCompoundingFreqField/hidePayoutFreqField
    // — a deposit only ever persists ONE of the two frequencies, matching
    // whichever one Interest Calculation actually made visible, even if a
    // stale value somehow survived the other field being hidden.
    if (this.isInterestBearingDeposit && val.interestCalculationMethod === 'SIMPLE') { val.compoundingFreq = null; }
    if (this.isInterestBearingDeposit && val.interestCalculationMethod === 'COMPOUND') { val.interestPayoutFreq = null; }
    // No Annual Rate configured on a deposit product = it earns no interest
    // (computeDepositAccrual short-circuits on rate<=0 regardless of these) —
    // don't persist a confident-looking Payout/Compounding default alongside
    // a blank rate, since neither performs any role without one.
    if (!this.isLoanType && !val.interestRate) { val.interestPayoutFreq = null; val.compoundingFreq = null; }
    if (this.isGlobalMode && !this.editing) val.bankId = this.resolvedBank?.id ?? null;
    const base = this.isGlobalMode ? `/account-products` : `/banks/${this.bankId}/account-products`;

    const req = this.editing
      ? this.http.patch(`${base}/${this.editing.id}`, val)
      : this.http.post(base, val);

    req.pipe(takeUntil(this.destroy$), finalize(() => { this.saving.set(false); this.cdr.detectChanges(); }))
      .subscribe({
        next: (r: any) => {
          const product = r.data ?? r;
          this.msg.add({ severity: 'success', summary: this.translate.instant(this.editing ? 'BANK_ACCOUNT_PRODUCTS.TOASTS.UPDATED_TITLE' : 'BANK_ACCOUNT_PRODUCTS.TOASTS.CREATED_TITLE'),
            detail: this.editing
              ? this.translate.instant('BANK_ACCOUNT_PRODUCTS.TOASTS.UPDATED', { name: product.productName })
              : this.translate.instant('BANK_ACCOUNT_PRODUCTS.TOASTS.CREATED', { name: product.productName, code: product.productCode }) });
          this.showDialog = false;
          this.load();
        },
        error: (err) => {
          const m = Array.isArray(err.error?.message) ? err.error.message.join(' ') : err.error?.message;
          const errorText: string = m || this.translate.instant('BANK_ACCOUNT_PRODUCTS.TOASTS.SAVE_FAILED');
          this.saveError = errorText;
          this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: errorText });
        },
      });
  }

  // ── Custom subtype ────────────────────────────────────────────────────

  selectCustomSubtype() {
    const val = this.customSubtypeInput.trim().toUpperCase().replace(/\s+/g, '_');
    if (val) {
      this.form.get('accountSubtype')?.setValue(val);
    }
    this.showCustomSubtypeInput = false;
    this.customSubtypeInput = '';
    this.cdr.detectChanges();
  }

  clearCustomType() {
    this.customTypeActive = null; this.customTypeSlug = '';
    this.form.patchValue({ accountSubtype: '' });
    this.cdr.detectChanges();
  }

  /** Select a custom product type label — stored as accountSubtype, no base type card highlighted */
  selectCustomType(category: string) {
    const raw = this.customTypeInput[category]?.trim();
    if (!raw) { this.showCustomTypeInput[category] = false; return; }

    const slug = raw.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '');

    // Close any other group's custom input
    this.showCustomTypeInput = { DEPOSIT: false, LOAN: false };

    // Mark this category as active, store the slug as the product code prefix
    this.customTypeActive = category;
    this.customTypeSlug   = slug;

    // Set nearest valid base type for API enum. accountType is a strict
    // Postgres enum column (account-product.entity.ts) — it can never hold
    // an arbitrary typed string, so the base type is always one of these two
    // stand-ins. What the admin actually TYPED must still go somewhere real:
    // accountSubtype is free-form varchar (the one field that can), and the
    // backend derives the real productCode from accountType+accountSubtype
    // (account-products.service.ts's generateProductCode()) — so writing the
    // slug here is what makes previewProductCode()'s preview above actually
    // match what gets persisted, not just a cosmetic label that gets thrown
    // away on save. (Previously patched accountSubtype to '', silently
    // discarding whatever the admin typed here the moment they saved.)
    const defaultBase = category === 'LOAN' ? 'PERSONAL_LOAN' : 'SAVINGS';
    this.form.patchValue({ accountType: defaultBase, accountSubtype: slug });

    this.customTypeInput[category] = '';
    this.typeGridExpanded = false;
    this.cdr.detectChanges();
  }

  // ── Financial Simulation ──────────────────────────────────────────────

  /** Seed simulation inputs from the form's current financial values */
  seedSimInputs() {
    const isLoan = this.isLoanType;
    if (isLoan) {
      const minL = parseFloat(String(this.form.get('minLoanAmount')?.value ?? '')) || 0;
      const maxL = parseFloat(String(this.form.get('maxLoanAmount')?.value ?? '')) || 0;
      // Use midpoint of min/max range, fallback to 500000
      this.simAmount = minL && maxL ? Math.round((minL + maxL) / 2) : (minL || maxL || 500000);
    } else {
      const minOp = parseFloat(String(this.form.get('minimumOpeningAmount')?.value ?? '')) || 0;
      this.simAmount = minOp >= 1000 ? minOp : 100000;
    }
    const defTenure = parseInt(String(this.form.get('defaultTenureMonths')?.value ?? '')) || 0;
    const minTenure = parseInt(String(this.form.get('minTenureMonths')?.value ?? '')) || 0;
    const maxTenure = parseInt(String(this.form.get('maxTenureMonths')?.value ?? '')) || 0;
    if (defTenure > 0) {
      this.simTenure = defTenure;
    } else if (minTenure > 0 && maxTenure > 0) {
      this.simTenure = Math.round((minTenure + maxTenure) / 2);
    } else if (maxTenure > 0) {
      this.simTenure = maxTenure;
    } else if (minTenure > 0) {
      this.simTenure = minTenure;
    } else {
      this.simTenure = 12;
    }
  }

  /** Public trigger — called from the 3 plain-ngModel sim inputs and the
   * reactive form's valueChanges subscription. Just queues a debounced
   * request; runSimulation() (subscribed in ngOnInit) does the actual work,
   * so every trigger source shares one debounce instead of firing an API
   * call per keystroke. */
  computeSimulation() {
    this.simRequest$.next();
  }

  private runSimulation() {
    const r = parseFloat(String(this.form.get('interestRate')?.value ?? '')) || 0;
    const rateType = this.form.get('interestRateType')?.value || 'FIXED';
    const minTenure = parseInt(String(this.form.get('minTenureMonths')?.value ?? '')) || 0;
    const maxTenure = parseInt(String(this.form.get('maxTenureMonths')?.value ?? '')) || 0;

    const P = this.simAmount || 0;
    let N = this.simTenure || 12;
    if (minTenure > 0 && N < minTenure) N = minTenure;
    if (maxTenure > 0 && N > maxTenure) N = maxTenure;

    if (!r || !P) { this.simResults = null; this.cdr.detectChanges(); return; }

    const accrualTimingMode = this.form.get('accrualTimingMode')?.value || 'ROLLING_24H';
    const interestCalculationMethod = this.form.get('interestCalculationMethod')?.value || 'SIMPLE';

    if (this.isLoanType) {
      const compFreq = this.form.get('compoundingFreq')?.value || 'MONTHLY';
      const penalRate = parseFloat(String(this.form.get('penalInterestRate')?.value ?? '')) || 0;
      const foreclosePct = parseFloat(String(this.form.get('foreclosureChargePercent')?.value ?? '')) || 0;
      const procFeeType = this.form.get('processingFeeType')?.value || null;
      const procFeeValue = parseFloat(String(this.form.get('processingFeeValue')?.value ?? '')) || 0;
      const shareType = this.form.get('shareCreditType')?.value || null;
      const shareValue = parseFloat(String(this.form.get('shareCreditValue')?.value ?? '')) || 0;
      const closureDays = this.simClosureDays || 30;
      // Display-only lookup (picks a word for "once a whole X has elapsed")
      // — no math happens here, the real periodDays live entirely inside the
      // backend's interest-simulation.util.ts, same file the real job uses.
      const PERIOD_DAYS_LABEL: Record<string, number> = { DAILY: 1, WEEKLY: 7, MONTHLY: 30, QUARTERLY: 90, HALF_YEARLY: 182, YEARLY: 365 };

      this.simLoading = true;
      this.http.post<any>('/account-products/simulate', {
        category: 'LOAN',
        principal: P,
        annualRatePercent: r,
        accrualFrequency: compFreq,
        accrualTimingMode,
        penalInterestRate: penalRate,
        tenureMonths: N,
        closureDays,
        foreclosureChargePercent: foreclosePct,
        processingFeeType: procFeeType,
        processingFeeValue: procFeeValue,
        shareCreditType: shareType,
        shareCreditValue: shareValue,
        interestCalculationMethod,
      }).pipe(takeUntil(this.destroy$), finalize(() => { this.simLoading = false; this.cdr.detectChanges(); }))
        .subscribe({
          next: (res) => {
            this.simResults = {
              ...res,
              compFreq, periodDays: PERIOD_DAYS_LABEL[compFreq] ?? 30, penalRate,
              rateType, procFeePct: procFeeType === 'PERCENTAGE' ? procFeeValue : 0, foreclosePct,
              N, minTenure, maxTenure,
            };
            this.cdr.detectChanges();
          },
          error: () => { this.simResults = null; this.cdr.detectChanges(); },
        });
      return;
    }

    // ── DEPOSIT products ─────────────────────────────────────────────────
    // Compounding Frequency has no default (see the form group's comment) —
    // but the REAL system (computeDepositAccrual()) already falls back to
    // Payout Frequency (then Quarterly) whenever it's unset, so a blank
    // value here isn't a dead end: pass it through as-is and let the same
    // real fallback compute an accurate preview, rather than blocking the
    // simulation. `compFreqChosen` just tracks whether the admin picked one
    // explicitly, so the UI can flag that this preview is provisional.
    const compFreqChosen = this.form.get('compoundingFreq')?.value || null;
    const payFreq = this.form.get('interestPayoutFreq')?.value || 'YEARLY';
    const seniorExtra = parseFloat(String(this.form.get('seniorCitizenExtraRate')?.value ?? '')) || 0;

    this.simLoading = true;
    this.http.post<any>('/account-products/simulate', {
      category: 'DEPOSIT',
      principal: P,
      annualRatePercent: r,
      compoundingFreq: compFreqChosen,
      payoutFreq: payFreq,
      accrualTimingMode,
      tenureMonths: N,
      seniorCitizenExtraRatePercent: seniorExtra || undefined,
      interestCalculationMethod,
    }).pipe(takeUntil(this.destroy$), finalize(() => { this.simLoading = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (res) => {
          this.simResults = {
            ...res,
            compFreq: compFreqChosen || payFreq, compFreqChosen, payFreq, seniorExtra, rateType, N, minTenure, maxTenure,
            // Extra interest the senior rate earns over the regular rate —
            // derived from the two real simulated totals, not a separate
            // formula, so it can't disagree with the numbers shown either
            // side of it.
            seniorExtra2: res.seniorTotalInterest != null ? res.seniorTotalInterest - res.totalInterest : 0,
          };
          this.cdr.detectChanges();
        },
        error: () => { this.simResults = null; this.cdr.detectChanges(); },
      });
  }

  // ── Simulation charts — turns the accrual-over-time / year-growth tables
  // into real interactive visuals (hover tooltips, animated draw, legend
  // toggle) on top of the same simResults data, not a separate calculation. ─
  loanAccrualChartCategories(): string[] {
    // Frequency-relative label ("1 Month", "3 Quarters") from the backend —
    // each milestone is snapped to a real accrual-period boundary of the
    // selected frequency, not a generic day count, so the label reads
    // naturally regardless of which frequency is chosen.
    return (this.simResults?.accrualOverTime ?? []).map((a: any) => a.label ?? `${a.days}d`);
  }
  loanAccrualChartSeries(): TrendSeries[] {
    const rows = this.simResults?.accrualOverTime ?? [];
    if (!rows.length) return [];
    return [
      { name: this.translate.instant('BANK_ACCOUNT_PRODUCTS.SIMULATOR.COL_TOTAL_PAYABLE'), color: '#dc2626', data: rows.map((a: any) => a.total) },
      { name: this.translate.instant('BANK_ACCOUNT_PRODUCTS.SIMULATOR.PRINCIPAL_LABEL'), color: '#94a3b8', data: rows.map(() => this.simAmount), dashed: true },
    ];
  }

  // When no Compounding Frequency is chosen, the headline figures and chart
  // switch to Simple Interest (P × r × t, already computed by the backend
  // as simpleInterestAmount) instead of the compound-at-Payout-Frequency
  // fallback — otherwise the hero card would show a compounded number while
  // implying nothing compounds, which is exactly the kind of dishonest
  // preview this session has been eliminating everywhere else. A SAVED
  // product still compounds at Payout Frequency in production either way —
  // this system has no true non-compounding product mode yet — the note
  // shown alongside these figures says so explicitly.
  depositHeroMaturityAmount(): number {
    if (!this.simResults) return 0;
    return this.simResults.compFreqChosen
      ? this.simResults.maturityAmount
      : Number((this.simResults.principal + this.simResults.simpleInterestAmount).toFixed(2));
  }
  depositHeroInterest(): number {
    if (!this.simResults) return 0;
    return this.simResults.compFreqChosen ? this.simResults.totalInterest : this.simResults.simpleInterestAmount;
  }
  depositGrowthChartCategories(): string[] {
    if (this.simResults && !this.simResults.compFreqChosen) return ['Opening', 'Maturity'];
    return (this.simResults?.yearGrowth ?? []).map((r: any) => r.year === 0 ? 'Opening' : `Yr ${r.year}`);
  }
  // Calendar-date difference, matching the backend's day-count convention
  // for Simple Interest/Effective Annual Rate (see simulateDepositInterest()'s
  // doc comment) — NOT the raw millisecond gap, which would show a different
  // (and misleadingly "off") day-count than what the interest figures above
  // actually assume.
  depositTenureDays(): number | null {
    if (!this.simResults?.maturityDate || !this.simResults?.openedAt) return null;
    const opened = new Date(this.simResults.openedAt);
    const matures = new Date(this.simResults.maturityDate);
    const openedDateOnly = new Date(opened.getFullYear(), opened.getMonth(), opened.getDate());
    const maturesDateOnly = new Date(matures.getFullYear(), matures.getMonth(), matures.getDate());
    return Math.round((maturesDateOnly.getTime() - openedDateOnly.getTime()) / 86400000);
  }
  // Client-side, deliberately not a backend round-trip — this mirrors
  // computePrematureClosureInterest() (deposit-interest.util.ts) exactly:
  // day-prorated SIMPLE interest over simClosureDays at
  // max(0, contractedRate - penaltyRate), penalty waived once simClosureDays
  // reaches the full tenure (i.e. the simulated deposit has "matured"). Pure
  // arithmetic on already-loaded form/sim values, so there's no reason to
  // round-trip the API just to preview what a real closeDeposit() call would
  // pay out for this hypothetical product.
  depositClosurePreview(): {
    effectiveRate: number; penaltyRate: number; contractedRate: number;
    interest: number; payout: number; isMatured: boolean; daysHeld: number;
  } | null {
    if (!this.simResults || this.isLoanType || !this.isDepositWithTenure) return null;
    const contractedRate = parseFloat(String(this.form.get('interestRate')?.value ?? '')) || 0;
    const configuredPenalty = parseFloat(String(this.form.get('prematureClosurePenaltyRate')?.value ?? '')) || 0;
    const daysHeld = this.simClosureDays || 30;
    const tenureDays = this.depositTenureDays();
    const isMatured = tenureDays != null && daysHeld >= tenureDays;
    const penaltyRate = isMatured ? 0 : configuredPenalty;
    const effectiveRate = Math.max(0, contractedRate - penaltyRate);
    const principal = this.simAmount || 0;
    const interest = Number((principal * (effectiveRate / 100) * (daysHeld / 365)).toFixed(2));
    const payout = Number((principal + interest).toFixed(2));
    return { effectiveRate, penaltyRate, contractedRate, interest, payout, isMatured, daysHeld };
  }
  depositGrowthChartSeries(): TrendSeries[] {
    if (this.simResults && !this.simResults.compFreqChosen) {
      const principal = this.simResults.principal ?? this.simAmount;
      return [
        { name: this.translate.instant('BANK_ACCOUNT_PRODUCTS.SIMULATOR.YEAR_GROWTH_TITLE_SIMPLE'), color: '#10b981', data: [principal, this.depositHeroMaturityAmount()] },
        { name: this.translate.instant('BANK_ACCOUNT_PRODUCTS.SIMULATOR.PRINCIPAL_LABEL'), color: '#94a3b8', data: [principal, principal], dashed: true },
      ];
    }
    const rows = this.simResults?.yearGrowth ?? [];
    if (!rows.length) return [];
    const series: TrendSeries[] = [
      { name: this.translate.instant('BANK_ACCOUNT_PRODUCTS.SIMULATOR.BALANCE_LABEL'), color: '#10b981', data: rows.map((r: any) => r.balance) },
    ];
    if (this.simResults?.seniorExtra > 0) {
      series.push({ name: this.translate.instant('BANK_ACCOUNT_PRODUCTS.SIMULATOR.SENIOR_BALANCE_LABEL'), color: '#14b8a6', data: rows.map((r: any) => r.seniorBalance ?? r.balance) });
    }
    series.push({ name: this.translate.instant('BANK_ACCOUNT_PRODUCTS.SIMULATOR.PRINCIPAL_LABEL'), color: '#94a3b8', data: rows.map(() => this.simAmount), dashed: true });
    return series;
  }

  isInvalid(f: string) { const c = this.form.get(f); return !!(c?.invalid && (c.dirty || c.touched)); }

  errorMsg(f: string, label: string) { return getFieldErrorMessage(this.form.get(f), label, this.translate); }
}