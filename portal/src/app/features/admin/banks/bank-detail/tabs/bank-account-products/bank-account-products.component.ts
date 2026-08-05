import { scrollToFirstInvalidField } from '../../../../../../core/utils/form-scroll.util';
import {
  Component, Input, OnInit, OnDestroy, OnChanges, SimpleChanges,
  inject, signal, ChangeDetectorRef, ViewChild, ElementRef
} from '@angular/core';
import { CommonModule, DecimalPipe, TitleCasePipe } from '@angular/common';
import { FormsModule, ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { RouterLink, Router } from '@angular/router';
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
import { isDailyLoanFrequency } from '../../../../../../shared/utils/format.util';
import { getFieldErrorMessage } from '../../../../../../shared/utils/validation.util';
import { RecordCountComponent } from '../../../../../../shared/components/ui/record-count/record-count.component';

// ─── Static data ──────────────────────────────────────────────────────────────

const ACCOUNT_TYPES = [
  // Deposits
  { value: 'SAVINGS',           label: 'Savings Account',        category: 'DEPOSIT' },
  { value: 'SAVINGS_BASIC',     label: 'Basic Savings (PMJDY)',   category: 'DEPOSIT' },
  { value: 'CURRENT',           label: 'Current Account',         category: 'DEPOSIT' },
  { value: 'FIXED_DEPOSIT',     label: 'Fixed Deposit (FD)',      category: 'DEPOSIT' },
  { value: 'RECURRING_DEPOSIT', label: 'Recurring Deposit (RD)', category: 'DEPOSIT' },
  { value: 'NRE_SAVINGS',       label: 'NRE Savings',             category: 'DEPOSIT' },
  { value: 'NRO_SAVINGS',       label: 'NRO Savings',             category: 'DEPOSIT' },
  { value: 'SHARE',             label: 'Share Account',           category: 'DEPOSIT' },
  // Loans
  { value: 'CASH_CREDIT',       label: 'Cash Credit (CC)',        category: 'LOAN'    },
  { value: 'OVERDRAFT',         label: 'Overdraft (OD)',          category: 'LOAN'    },
  { value: 'HOME_LOAN',         label: 'Home Loan',               category: 'LOAN'    },
  { value: 'PERSONAL_LOAN',     label: 'Personal Loan',           category: 'LOAN'    },
  { value: 'AUTO_LOAN',         label: 'Auto / Vehicle Loan',     category: 'LOAN'    },
  { value: 'GOLD_LOAN',         label: 'Gold Loan',               category: 'LOAN'    },
  { value: 'EDUCATION_LOAN',    label: 'Education Loan',          category: 'LOAN'    },
  { value: 'AGRICULTURE_LOAN',      label: 'Agriculture Loan',        category: 'LOAN' },
  { value: 'MICROFINANCE',          label: 'Microfinance',           category: 'LOAN' },
  { value: 'CONSUMER_DURABLE_LOAN', label: 'Consumer Durable Loan',  category: 'LOAN' },
  { value: 'TERM_LOAN',             label: 'Corporate Term Loan',    category: 'LOAN' },
  { value: 'WORKING_CAPITAL',       label: 'Working Capital / OD',   category: 'LOAN' },
  { value: 'TRADE_FINANCE',         label: 'Trade Finance',          category: 'LOAN' },
  { value: 'SYNDICATED_LOAN',       label: 'Syndicated Loan',        category: 'LOAN' },
  { value: 'BILL_DISCOUNTING',      label: 'Bill Discounting',       category: 'LOAN' },
  { value: 'LOAN_AGAINST_DEPOSIT',  label: 'Loan Against Deposit',   category: 'LOAN' },
];

const SUBTYPE_MAP: Record<string, string[]> = {
  SAVINGS:           ['REGULAR', 'SALARY', 'BSBD_PMJDY', 'SENIOR_CITIZEN', 'MINOR', 'NRI'],
  SAVINGS_BASIC:     ['REGULAR', 'BSBD_PMJDY'],
  CURRENT:           ['REGULAR', 'PREMIUM', 'STARTUP', 'CORPORATE', 'FLEXI'],
  FIXED_DEPOSIT:     ['REGULAR', 'SENIOR_CITIZEN', 'TAX_SAVER_80C', 'FLEXI_FD', 'CUMULATIVE', 'NON_CUMULATIVE', 'RECURRING'],
  RECURRING_DEPOSIT: ['REGULAR', 'FLEXIBLE', 'SENIOR_CITIZEN'],
  NRE_SAVINGS:       ['REGULAR', 'PREMIUM', 'JOINT'],
  NRO_SAVINGS:       ['REGULAR', 'PREMIUM'],
  SHARE:             ['REGULAR'],
  HOME_LOAN:         ['REGULAR', 'TOP_UP', 'PLOT_PURCHASE', 'UNDER_CONSTRUCTION', 'BALANCE_TRANSFER', 'NRI'],
  PERSONAL_LOAN:     ['REGULAR', 'SALARY', 'PENSIONER', 'GOLD_SECURITY', 'DOCTOR_LOAN', 'CONSUMER_DURABLE'],
  AUTO_LOAN:         ['CAR_NEW', 'CAR_USED', 'TWO_WHEELER', 'COMMERCIAL_VEHICLE', 'ELECTRIC_VEHICLE'],
  GOLD_LOAN:         ['REGULAR', 'OVERDRAFT_AGAINST_GOLD', 'BULLET_REPAYMENT'],
  EDUCATION_LOAN:    ['DOMESTIC', 'ABROAD', 'VOCATIONAL', 'SKILL_DEVELOPMENT'],
  CASH_CREDIT:       ['AGAINST_STOCK', 'AGAINST_PROPERTY', 'AGAINST_RECEIVABLES'],
  OVERDRAFT:         ['AGAINST_FD', 'AGAINST_SALARY', 'AGAINST_PROPERTY', 'AGAINST_SHARES'],
  LOAN_AGAINST_DEPOSIT: ['REGULAR'],
};

const LOAN_TYPES = [
  'CASH_CREDIT','OVERDRAFT','HOME_LOAN','PERSONAL_LOAN','AUTO_LOAN','GOLD_LOAN','EDUCATION_LOAN',
  'AGRICULTURE_LOAN','MICROFINANCE','CONSUMER_DURABLE_LOAN','TERM_LOAN','WORKING_CAPITAL',
  'TRADE_FINANCE','SYNDICATED_LOAN','BILL_DISCOUNTING','LOAN_AGAINST_DEPOSIT',
];
const DEPOSIT_WITH_TENURE = ['FIXED_DEPOSIT','RECURRING_DEPOSIT'];

@Component({
  selector: 'app-bank-account-products',
  standalone: true,
  imports: [
    CommonModule, FormsModule, ReactiveFormsModule, TranslateModule, RouterLink,
    DialogModule, TooltipModule, DecimalPipe, TitleCasePipe,
    HasPermissionDirective, EmptyStateComponent, LoadingSkeletonComponent, BankFilterComponent, RecordCountComponent,
  ],
  providers: [MessageService],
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

  private http = inject(HttpClient);
  private fb   = inject(FormBuilder);
  private cdr  = inject(ChangeDetectorRef);
  private msg  = inject(MessageService);
  private translate = inject(TranslateService);
  private authService = inject(AuthService);
  private currenciesService = inject(CurrenciesService);
  private destroy$ = new Subject<void>();

  /** The logged-in user's own bank — null for a platform user (Super Admin). */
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
  readonly statusFilters = [{ label: 'All', value: '' }, { label: 'Active', value: 'true' }, { label: 'Inactive', value: 'false' }];
  /** Global-mode-only list filter — distinct from resolvedBank/bankQuery below,
   * which scope the create/edit dialog's own bank picker, not this list. */
  listBankFilter: string | null = null;
  onListBankFilterChange(bankId: string | null) { this.listBankFilter = bankId; }

  hasActiveFilters(): boolean {
    return this.activeCategory !== 'ALL' || !!this.activeStatusFilter || !!this.listBankFilter;
  }

  clearFilters() {
    this.activeCategory = 'ALL';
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
  showSimPanel   = false;
  simAmount      = 100000;
  simTenure      = 12;
  simClosureDays = 30;
  simResults: any = null;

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

  // ── Currencies from API ─────────────────────────────────────────────────
  currencies: any[] = [];
  currencySearch = '';
  showCurrencyDropdown = false;

  readonly steps = ['Product Identity', 'Financial Config', 'Limits & Eligibility', 'Review'];

  @ViewChild('wizardBody') wizardBodyRef?: ElementRef<HTMLDivElement>;

  readonly typeGroups = [
    { label: '💰 Deposit Products', types: ACCOUNT_TYPES.filter(t => t.category === 'DEPOSIT') },
    { label: '🏦 Loan Products',    types: ACCOUNT_TYPES.filter(t => t.category === 'LOAN') },
  ];

  readonly featuresList = [
    { key: 'debitCard',        label: 'Debit Card' },
    { key: 'chequebook',       label: 'Cheque Book' },
    { key: 'sweepFacility',    label: 'Sweep Facility' },
    { key: 'tdsApplicable',    label: 'TDS Applicable' },
    { key: 'form15gAllowed',   label: 'Form 15G/H Allowed' },
    { key: 'netBanking',       label: 'Net Banking' },
    { key: 'upiEnabled',       label: 'UPI Enabled' },
    { key: 'taxBenefit80C',    label: 'Tax Benefit (80C)' },
    { key: 'dematLinked',      label: 'Demat Linked' },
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
    interestPayoutFreq:   ['QUARTERLY'],
    compoundingFreq:      ['QUARTERLY'],
    accrualTimingMode:    ['ROLLING_24H'],
    seniorCitizenExtraRate: [null],
    // Tenure
    minTenureMonths:     [null],
    maxTenureMonths:     [null],
    defaultTenureMonths: [null],
    // Renewal (FD/RD)
    autoRenewalEnabled:               [false],
    autoRenewalRateAdjustmentPercent: [0],
    // Loan
    minLoanAmount:           [null],
    maxLoanAmount:           [null],
    foreclosureChargePercent:[null],
    penalInterestRate:       [null],
    processingFeeType:       [''],
    processingFeeValue:      [null],
    shareCreditType:         [''],
    shareCreditValue:        [null],
    // Limits
    dailyWithdrawalLimit:  [25000],
    atmDailyLimit:         [10000],
    onlineTxnDailyLimit:   [200000],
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
    this.http.get<any>(`/banks?search=${encodeURIComponent(q)}&limit=8&offset=0`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isSearchingBank = false; this.cdr.detectChanges(); }))
      .subscribe({ next: (r) => { this.bankSuggestions = r.data || r || []; this.cdr.detectChanges(); } });
  }

  selectBank(bank: any) {
    this.resolvedBank     = bank;
    this.bankQuery        = bank.name;
    this.bankSuggestions  = [];
    this.showBankDropdown = false;
  }

  clearBank() {
    this.resolvedBank = null;
    this.bankQuery    = '';
  }

  onBankBlur() {
    setTimeout(() => { this.showBankDropdown = false; this.cdr.detectChanges(); }, 200);
  }

  /** Bank-scoped users never get a choice — silently resolve + lock their own bank. */
  private _prefillOwnBank() {
    this.http.get<any>(`/banks/${this.currentUserBankId}`)
      .pipe(takeUntil(this.destroy$))
      .subscribe({ next: (r) => { this.resolvedBank = r.data ?? r; this.bankQuery = this.resolvedBank?.name ?? ''; this.cdr.detectChanges(); } });
  }

  load() {
    this.loading.set(true);
    const url = this.isGlobalMode ? `/account-products` : `/banks/${this.bankId}/account-products`;
    this.http.get<any>(url)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.loading.set(false); this.cdr.detectChanges(); }))
      .subscribe({ next: (r) => { this.products.set(r.data ?? r ?? []); this.cdr.detectChanges(); } });
  }

  loadCurrencies() {
    // Shared, cached service (CurrenciesService) — currencies rarely change,
    // and this platform bills tenants per API call, so every component that
    // needs this list reuses one cached fetch instead of each making its own.
    this.currenciesService.getAll(true)
      .pipe(takeUntil(this.destroy$))
      .subscribe({ next: (res) => { this.currencies = res ?? []; this.cdr.detectChanges(); } });
  }

  filteredCurrencies(): any[] {
    const q = this.currencySearch.toLowerCase();
    return this.currencies.filter(c =>
      !q || c.code.toLowerCase().includes(q) || c.name.toLowerCase().includes(q)
    ).slice(0, 20);
  }

  selectCurrency(c: any) {
    this.form.get('currency')?.setValue(c.code);
    this.currencySearch = '';
    this.showCurrencyDropdown = false;
    this.cdr.detectChanges();
  }

  onCurrencyBlur() {
    setTimeout(() => { this.showCurrencyDropdown = false; this.cdr.detectChanges(); }, 200);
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

  // A DAILY-accrual LOAN (microfinance/daily-collection style) is naturally
  // measured in days, not months — see isDailyLoanFrequency() for why this
  // deliberately excludes deposits (a daily-compounding FD is still a
  // multi-month product).
  get isDailyLoanTenure(): boolean {
    return this.isLoanType && isDailyLoanFrequency(this.form.get('compoundingFreq')?.value);
  }
  get tenureUnitLabelValue(): 'Days' | 'Months' {
    return this.isDailyLoanTenure ? 'Days' : 'Months';
  }

  selectType(value: string) {
    this.customTypeActive = null; this.customTypeSlug = '';
    this.form.patchValue({ accountType: value, accountSubtype: '' });
  }

  previewProductCode(): string {
    if (this.customTypeActive) {
      // Custom type: prefix = slug they typed, suffix = subtype (if selected)
      const prefix = this.customTypeSlug || 'CUSTOM';
      const sub    = this.form.get('accountSubtype')?.value || '';
      return sub ? `${prefix}_${sub.toUpperCase()}` : prefix;
    }
    // Predefined type: prefix = accountType enum, suffix = subtype
    const type = this.form.get('accountType')?.value || '';
    const sub  = this.form.get('accountSubtype')?.value || '';
    return sub ? `${type}_${sub.toUpperCase()}` : type || 'SELECT_TYPE';
  }

  getCategoryCount(cat: string): number {
    if (cat === 'ALL') return this.products().length;
    return this.products().filter((p: any) => p.productCategory === cat).length;
  }

  filteredProducts(): any[] {
    let list = this.products();
    if (this.activeCategory !== 'ALL') list = list.filter((p: any) => p.productCategory === this.activeCategory);
    if (this.listBankFilter) list = list.filter((p: any) => p.bankId === this.listBankFilter);
    if (this.activeStatusFilter) list = list.filter((p: any) => String(p.isActive) === this.activeStatusFilter);
    return list;
  }

  getTypeLabel(type: string): string {
    return ACCOUNT_TYPES.find(t => t.value === type)?.label ?? type;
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
  }

  // Wizard
  nextStep() {
    if (this.currentStep === 0) {
      this.form.get('productName')?.markAsTouched();
      this.form.get('currency')?.markAsTouched();
      if (!this.form.get('accountType')?.value || !this.form.get('productName')?.value || !this.form.get('currency')?.value) {
        this.cdr.detectChanges(); return;
      }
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
      interestPayoutFreq: 'QUARTERLY', compoundingFreq: 'QUARTERLY',
      accrualTimingMode: 'ROLLING_24H',
      autoRenewalEnabled: false, autoRenewalRateAdjustmentPercent: 0,
      minimumOpeningAmount: 0, minimumBalance: 0,
      penaltyChargeType: 'NONE', penaltyChargeValue: 0,
      dailyWithdrawalLimit: 25000, atmDailyLimit: 10000, onlineTxnDailyLimit: 200000,
      seniorCitizenOnly: false, nriOnly: false,
      processingFeeType: '', processingFeeValue: null,
      shareCreditType: '', shareCreditValue: null,
    });
    this.saveError = null;
    this.showDialog = true;
  }

  /** Row/chevron destination — bank-scoped tab keeps its bankId-prefixed route; the
   * global "Bank Products" page navigates to the flat `/account-products/:id` route. */
  productLink(p: any): any[] {
    return this.isGlobalMode ? ['/account-products', p.id] : ['/banks', this.bankId, 'account-products', p.id];
  }

  save() {
    if (this.form.get('accountType')?.invalid || this.form.get('productName')?.invalid || this.form.get('currency')?.invalid) {
      this.form.markAllAsTouched(); this.cdr.detectChanges(); scrollToFirstInvalidField(document.body); return;
    }
    this.saving.set(true);
    this.saveError = null;
    const val: any = { ...this.form.getRawValue(), features: this.features };
    // Empty-string sentinels from the "None" option in the FLAT/PERCENTAGE
    // selects must become null, not '' — @IsIn(['FLAT','PERCENTAGE']) would
    // otherwise reject an empty string as an invalid enum value.
    if (!val.processingFeeType) { val.processingFeeType = null; val.processingFeeValue = null; }
    if (!val.shareCreditType) { val.shareCreditType = null; val.shareCreditValue = null; }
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

    // Set nearest valid base type for API enum + clear subtype ready for new selection
    const defaultBase = category === 'LOAN' ? 'PERSONAL_LOAN' : 'SAVINGS';
    this.form.patchValue({ accountType: defaultBase, accountSubtype: '' });

    this.customTypeInput[category] = '';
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

  computeSimulation() {
    const r         = parseFloat(String(this.form.get('interestRate')?.value ?? '')) || 0;
    const rateType  = this.form.get('interestRateType')?.value || 'FIXED';
    const compFreq  = this.form.get('compoundingFreq')?.value  || 'QUARTERLY';
    const payFreq   = this.form.get('interestPayoutFreq')?.value || 'AT_MATURITY';
    const seniorExtra = parseFloat(String(this.form.get('seniorCitizenExtraRate')?.value ?? '')) || 0;
    const procFeePct  = parseFloat(String(this.form.get('processingFeePercent')?.value ?? '')) || 0;
    const foreclosePct = parseFloat(String(this.form.get('foreclosureChargePercent')?.value ?? '')) || 0;
    const penalRate   = parseFloat(String(this.form.get('penalInterestRate')?.value ?? '')) || 0;
    const minTenure   = parseInt(String(this.form.get('minTenureMonths')?.value ?? '')) || 0;
    const maxTenure   = parseInt(String(this.form.get('maxTenureMonths')?.value ?? '')) || 0;

    const P = this.simAmount || 0;
    let   N = this.simTenure || 12;

    // Clamp tenure to product's min/max
    if (minTenure > 0 && N < minTenure) N = minTenure;
    if (maxTenure > 0 && N > maxTenure) N = maxTenure;

    if (!r || !P) { this.simResults = null; this.cdr.detectChanges(); return; }

    const compPerYear: Record<string, number> = {
      DAILY: 365, MONTHLY: 12, QUARTERLY: 4, HALF_YEARLY: 2, YEARLY: 1
    };
    const payPerYear: Record<string, number> = {
      MONTHLY: 12, QUARTERLY: 4, HALF_YEARLY: 2, YEARLY: 1, AT_MATURITY: 0
    };

    const n = compPerYear[compFreq] ?? 4;
    const t = N / 12;
    const pp = payPerYear[payFreq] ?? 0;

    // ── LOAN products ────────────────────────────────────────────────────
    // Mirrors the REAL system exactly (api/src/modules/loans/loan-interest.util.ts
    // computeAccrual()) — flexible accrual on outstanding principal, no fixed
    // EMI schedule. "Interest Accrual Frequency" reuses the compoundingFreq
    // control for loan products; DAILY/WEEKLY count every elapsed day/week,
    // MONTHLY+ only count once a whole period has passed (no proration).
    if (this.isLoanType) {
      const PERIOD_DAYS: Record<string, number> = { DAILY: 1, WEEKLY: 7, MONTHLY: 30, QUARTERLY: 90, HALF_YEARLY: 182, YEARLY: 365 };
      const periodDays = PERIOD_DAYS[compFreq] ?? 30;

      const procFeeType  = this.form.get('processingFeeType')?.value || null;
      const procFeeValue = parseFloat(String(this.form.get('processingFeeValue')?.value ?? '')) || 0;
      const shareType    = this.form.get('shareCreditType')?.value || null;
      const shareValue   = parseFloat(String(this.form.get('shareCreditValue')?.value ?? '')) || 0;
      const computeCharge = (type: string | null, value: number) => (!type || !value) ? 0 : (type === 'FLAT' ? value : P * value / 100);
      const processingFee = computeCharge(procFeeType, procFeeValue);
      const shareCredit   = computeCharge(shareType, shareValue);
      const netToWallet   = P - processingFee - shareCredit;

      // The sanctioned tenure end, in days — same "due date" concept as the
      // real system (disbursedAt + tenureMonths). Periods after this point
      // cost base + penalty rate, same split-at-boundary logic as the backend.
      // N is already a day-count for a DAILY-accrual product (see
      // isDailyLoanTenure) — only converts via the ×30 approximation
      // otherwise, mirroring maker-checker.service.ts's disburseRequest().
      const dueDateDays = this.isDailyLoanTenure ? N : N * 30;

      // Returns total interest AND the penalty-only slice of it — i.e. just
      // the extra amount attributable to penalRate itself during overdue
      // periods, not the base-rate interest that would've accrued anyway.
      const accrueTo = (days: number): { total: number; penalty: number } => {
        const elapsedPeriods = Math.floor(days / periodDays);
        if (elapsedPeriods === 0) return { total: 0, penalty: 0 };
        const periodsBeforeDue = Math.floor(Math.min(days, dueDateDays) / periodDays);
        const periodsAtBase = Math.min(elapsedPeriods, Math.max(0, periodsBeforeDue));
        const periodsAtPenalty = elapsedPeriods - periodsAtBase;
        const base = periodsAtBase * P * (r / 100) * (periodDays / 365);
        const penaltyOnly = periodsAtPenalty * P * (penalRate / 100) * (periodDays / 365);
        const overduePortionAtBaseRate = periodsAtPenalty * P * (r / 100) * (periodDays / 365);
        return { total: base + overduePortionAtBaseRate + penaltyOnly, penalty: penaltyOnly };
      };

      // Primary scenario the user asked for — "ready to pay in N days".
      const closureDays = this.simClosureDays || 30;
      const closureAccrual = accrueTo(closureDays);
      const closureInterest = closureAccrual.total;
      const closurePenalty = closureAccrual.penalty;
      const forecloseFee = foreclosePct > 0 ? (P * foreclosePct / 100) : 0;
      const totalPayableToClose = P + closureInterest + forecloseFee;
      const isOverdue = closureDays > dueDateDays;

      // Illustrative accrual-over-time table — replaces the old fixed-EMI
      // amortization table, which doesn't apply to this flexible model.
      const milestoneDays = [7, 30, 90, 180, 365, dueDateDays].filter((d, i, arr) => d > 0 && arr.indexOf(d) === i).sort((a, b) => a - b);
      const accrualOverTime = milestoneDays.map(days => {
        const a = accrueTo(days);
        return { days, interest: a.total, penalty: a.penalty, total: P + a.total, pastDue: days > dueDateDays };
      });

      this.simResults = {
        // core
        processingFee, shareCredit, netToWallet,
        closureDays, closureInterest, closurePenalty, forecloseFee, totalPayableToClose, isOverdue,
        accrualOverTime, periodDays, compFreq,
        // penal
        penalRate,
        // meta
        rateType, procFeePct: procFeeType === 'PERCENTAGE' ? procFeeValue : 0, foreclosePct, N, minTenure, maxTenure, dueDateDays,
      };

    // ── DEPOSIT products ─────────────────────────────────────────────────
    } else {
      // Compound maturity
      const maturityAmount  = P * Math.pow(1 + (r / 100) / n, n * t);
      const compoundInterest = maturityAmount - P;
      const simpleInterest   = P * r / 100 * t;
      const effectiveRate    = (Math.pow(1 + (r / 100) / n, n) - 1) * 100;
      const growthPercent    = Math.round((compoundInterest / P) * 100 * 10) / 10;

      // Payout schedule based on interestPayoutFreq
      // For non-cumulative (payout ≠ AT_MATURITY): simple interest per period
      const payoutSchedule: any[] = [];
      if (pp > 0) {
        // Non-cumulative: bank pays out simple interest every period
        const periodsInTenure = t * pp;
        const perPeriod = P * (r / 100) / pp;
        const totalPaidOut = perPeriod * periodsInTenure;
        const periodLabel: Record<string, string> = {
          MONTHLY: 'Per Month', QUARTERLY: 'Per Quarter',
          HALF_YEARLY: 'Per 6 Months', YEARLY: 'Per Year'
        };
        payoutSchedule.push({ label: periodLabel[payFreq] || 'Per Period', amount: perPeriod, highlight: true });
        payoutSchedule.push({ label: `Total over ${N} months (${periodsInTenure.toFixed(0)} payouts)`, amount: totalPaidOut, highlight: false });
        payoutSchedule.push({ label: 'Principal returned at maturity', amount: P, highlight: false });
        payoutSchedule.push({ label: 'Net total received', amount: P + totalPaidOut, highlight: true });
      } else {
        // Cumulative / AT_MATURITY — compound growth
        payoutSchedule.push({ label: 'Interest accrued at maturity', amount: compoundInterest, highlight: false });
        payoutSchedule.push({ label: 'Maturity amount (Principal + Interest)', amount: maturityAmount, highlight: true });
      }

      // Senior citizen scenario
      let seniorMaturity = 0, seniorInterest = 0, seniorExtra2 = 0;
      if (seniorExtra > 0) {
        const sRate = r + seniorExtra;
        seniorMaturity  = P * Math.pow(1 + (sRate / 100) / n, n * t);
        seniorInterest  = seniorMaturity - P;
        seniorExtra2    = seniorInterest - compoundInterest;
      }

      // Year-by-year growth table
      const yearGrowth: any[] = [];
      for (let y = 1; y <= Math.ceil(t); y++) {
        const yt = Math.min(y, t);
        const amt = P * Math.pow(1 + (r / 100) / n, n * yt);
        const sAmt = seniorExtra > 0 ? P * Math.pow(1 + ((r + seniorExtra) / 100) / n, n * yt) : null;
        yearGrowth.push({ year: y, amount: Math.round(amt), interest: Math.round(amt - P), seniorAmount: sAmt ? Math.round(sAmt) : null });
      }

      this.simResults = {
        // core
        maturityAmount, compoundInterest, simpleInterest, effectiveRate, growthPercent,
        // payout
        payFreq, payoutSchedule,
        // senior
        seniorExtra, seniorMaturity, seniorInterest, seniorExtra2,
        // year growth
        yearGrowth,
        // meta
        compFreq, n, rateType,
        N, minTenure, maxTenure,
      };
    }

    this.cdr.detectChanges();
  }

  isInvalid(f: string) { const c = this.form.get(f); return !!(c?.invalid && (c.dirty || c.touched)); }

  errorMsg(f: string, label: string) { return getFieldErrorMessage(this.form.get(f), label, this.translate); }
}