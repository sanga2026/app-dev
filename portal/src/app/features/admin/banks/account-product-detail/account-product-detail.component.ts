import {
  Component, OnInit, OnDestroy, inject, signal, ChangeDetectorRef, ChangeDetectionStrategy,
} from '@angular/core';
import { scrollToFirstInvalidField } from '../../../../core/utils/form-scroll.util';
import { AuthService } from '../../../auth/auth.service';
import { CommonModule, DecimalPipe, TitleCasePipe } from '@angular/common';
import { FormsModule, ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { Subject, interval } from 'rxjs';
import { takeUntil, finalize, debounceTime } from 'rxjs/operators';
import { MessageService } from 'primeng/api';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { DialogModule } from 'primeng/dialog';
import { TooltipModule } from 'primeng/tooltip';
import { HasPermissionDirective } from '../../../../shared/directives/has-permission.directive';
import { StatusBadgeComponent } from '../../../../shared/components/ui/status-badge/status-badge.component';
import { BackButtonComponent } from '../../../../shared/components/ui/back-button/back-button.component';
import { MultiTrendChartComponent, TrendSeries } from '../../../../shared/components/charts/multi-trend-chart/multi-trend-chart.component';
import { getLoanTenureUnit, LoanTenureUnit, formatEnumLabel } from '../../../../shared/utils/format.util';
import { RecordLockService } from '../../../../shared/services/record-lock.service';
import { CurrenciesService } from '../../../../shared/services/currencies.service';
import { getFieldErrorMessage } from '../../../../shared/utils/validation.util';
import { SearchSelectComponent, SearchSelectOption } from '../../../../shared/components/ui/search-select/search-select.component';
import { enumSelectOptions } from '../../../../shared/utils/select-options.util';
import {
  ACCOUNT_TYPE_OPTIONS as ACCOUNT_TYPES,
  ACCOUNT_SUBTYPE_MAP as SUBTYPE_MAP,
  LOAN_TYPE_VALUES as LOAN_TYPES,
  DEPOSIT_WITH_TENURE_VALUES as DEPOSIT_WITH_TENURE,
} from '../../../../shared/constants/account-type-options.constant';
import { AuditTrailComponent } from '../../../../shared/components/ui/audit-trail/audit-trail.component';
import { ButtonComponent } from '../../../../shared/components/ui/button/button.component';
import { ModalShellComponent } from '../../../../shared/components/ui/modal-shell/modal-shell.component';
import { CopyButtonComponent } from '../../../../shared/components/ui/copy-button/copy-button.component';

@Component({
  selector: 'app-account-product-detail',
  standalone: true,
  imports: [
    CommonModule, FormsModule, ReactiveFormsModule, TranslateModule,
    HasPermissionDirective, TooltipModule,
    DecimalPipe, TitleCasePipe, BackButtonComponent,
    MultiTrendChartComponent, SearchSelectComponent, AuditTrailComponent,
    ButtonComponent, ModalShellComponent, CopyButtonComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './account-product-detail.component.html',
})
export class AccountProductDetailComponent implements OnInit, OnDestroy {
  private route  = inject(ActivatedRoute);
  private router = inject(Router);
  private http   = inject(HttpClient);
  private fb     = inject(FormBuilder);
  private msg    = inject(MessageService);
  private translate = inject(TranslateService);
  private currenciesService = inject(CurrenciesService);
  readonly cdr   = inject(ChangeDetectorRef);
  private recordLockService = inject(RecordLockService);
  private authService = inject(AuthService);
  private destroy$ = new Subject<void>();

  /** Drives the persistent header's title size, matching bank-detail/
   * branch-detail/user-detail's own compact/standard responsiveness — see
   * AuthService.dashboardLayout$. */
  currentLayout: string = 'standard';

  bankId    = '';
  productId = '';
  product: any = null;

  // Reached via `/account-products/:productId` (no bankId segment) when opened
  // from the global "Bank Products" page — vs `/banks/:bankId/account-products/:productId`
  // from a bank's own Account Products tab. Same component, same edit-in-place
  // UI either way; only which endpoints it talks to and where Back goes differ.
  get isGlobalMode(): boolean { return !this.bankId; }

  /** Viewing a platform-level template (bankId null) through a bank's own tab —
   * findOneForBank() lets that read succeed (it's a reusable template this bank
   * is actually using), but only a Platform Admin may edit/delete/toggle it. */
  get isPlatformTemplateViewedFromBank(): boolean {
    return !this.isGlobalMode && !!this.product && !this.product.bankId;
  }

  private productUrl(suffix = ''): string {
    return this.isGlobalMode
      ? `/account-products/${this.productId}${suffix}`
      : `/banks/${this.bankId}/account-products/${this.productId}${suffix}`;
  }

  loading = signal(true);
  saving  = signal(false);
  deleting = signal(false);

  showDeleteConfirm = false;
  showStatusConfirm = false;
  isEditing = false;

  // Currencies from API
  currencies: any[] = [];

  // Simulation — backed entirely by POST /account-products/simulate, which
  // calls the exact same computeAccrual()/computeDepositAccrual() the real
  // interest-crediting job uses (see interest-simulation.util.ts on the
  // API). See bank-account-products.component.ts's identical panel for the
  // full rationale — this used to be a second, independently-drifted
  // hand-written copy of the same accrual math.
  showSimPanel = false;
  simAmount    = 100000;
  simTenure    = 12;
  simClosureDays = 30;
  simResults: any = null;
  simLoading   = false;
  private simRequest$ = new Subject<void>();

  // Labels are translate KEYS, not resolved text — see the identical comment
  // in bank-account-products.component.ts's featuresList for why.
  readonly featuresList = [
    { key: 'debitCard',     label: 'ACCOUNT_PRODUCT_FIELDS.FEATURES.DEBIT_CARD' },
    { key: 'chequebook',    label: 'ACCOUNT_PRODUCT_FIELDS.FEATURES.CHEQUEBOOK' },
    { key: 'sweepFacility', label: 'ACCOUNT_PRODUCT_FIELDS.FEATURES.SWEEP_FACILITY' },
    { key: 'tdsApplicable', label: 'ACCOUNT_PRODUCT_FIELDS.FEATURES.TDS_APPLICABLE' },
    { key: 'form15gAllowed',label: 'ACCOUNT_PRODUCT_FIELDS.FEATURES.FORM_15G_ALLOWED' },
    { key: 'netBanking',    label: 'ACCOUNT_PRODUCT_FIELDS.FEATURES.NET_BANKING' },
    { key: 'upiEnabled',    label: 'ACCOUNT_PRODUCT_FIELDS.FEATURES.UPI_ENABLED' },
    { key: 'taxBenefit80C', label: 'ACCOUNT_PRODUCT_FIELDS.FEATURES.TAX_BENEFIT_80C' },
    { key: 'dematLinked',   label: 'ACCOUNT_PRODUCT_FIELDS.FEATURES.DEMAT_LINKED' },
  ];

  features: Record<string, any> = {};

  form = this.fb.group({
    productName:             ['', [Validators.required, Validators.maxLength(100)]],
    description:             [''],
    accountSubtype:          [''],
    currency:                ['INR', Validators.required],
    minimumOpeningAmount:    [0],
    minimumBalance:          [0],
    maximumBalance:          [null],
    penaltyChargeType:       ['NONE'],
    penaltyChargeValue:      [0],
    interestRate:            [null],
    interestRateType:        ['FIXED'],
    interestPayoutFreq:      ['YEARLY'],
    compoundingFreq:         [''],
    accrualTimingMode:       ['CALENDAR_BOUNDARY'],
    seniorCitizenExtraRate:  [null],
    minTenureMonths:         [null],
    maxTenureMonths:         [null],
    defaultTenureMonths:     [null],
    autoRenewalEnabled:               [false],
    autoRenewalRateAdjustmentPercent: [0],
    minLoanAmount:           [null],
    maxLoanAmount:           [null],
    foreclosureChargePercent:[null],
    penalInterestRate:       [null],
    processingFeeType:       [''],
    processingFeeValue:      [null],
    shareCreditType:         [''],
    shareCreditValue:        [null],
    dailyWithdrawalLimit:    [25000],
    atmDailyLimit:           [10000],
    onlineTxnDailyLimit:     [200000],
    overdraftLimit:          [null],
    seniorCitizenOnly:       [false],
    nriOnly:                 [false],
  });

  ngOnInit() {
    this.authService.dashboardLayout$?.pipe(takeUntil(this.destroy$)).subscribe((layout) => {
      this.currentLayout = layout || 'standard';
      this.cdr.markForCheck();
    });

    // Extract route params
    let cur: any = this.route.root;
    let params: any = {};
    while (cur) { if (cur.snapshot?.params) params = { ...params, ...cur.snapshot.params }; cur = cur.firstChild; }
    this.bankId    = params['bankId'] || '';
    this.productId = params['productId'] || '';

    this.loadCurrencies();
    this.loadProduct();

    // Reactive simulation
    this.form.valueChanges.pipe(debounceTime(200), takeUntil(this.destroy$))
      .subscribe(() => { if (this.showSimPanel) this.computeSimulation(); });
    // computeSimulation() is also called directly from plain [(ngModel)]
    // sim inputs on every keystroke — funnel every trigger through one
    // shared debounce before it actually calls the API.
    this.simRequest$.pipe(debounceTime(250), takeUntil(this.destroy$))
      .subscribe(() => this.runSimulation());

    // Keep the edit lock alive while the form stays open.
    interval(180_000).pipe(takeUntil(this.destroy$)).subscribe(() => {
      if (this.isEditing && this.productId) {
        this.recordLockService.heartbeat('account-products', this.productId, this.product?.productName)
          .pipe(takeUntil(this.destroy$))
          .subscribe({ error: () => {} });
      }
    });
  }

  ngOnDestroy() {
    if (this.isEditing && this.productId) {
      this.recordLockService.release('account-products', this.productId).subscribe({ error: () => {} });
    }
    this.destroy$.next();
    this.destroy$.complete();
  }

  loadProduct() {
    this.loading.set(true);
    this.http.get<any>(this.productUrl())
      .pipe(takeUntil(this.destroy$), finalize(() => { this.loading.set(false); this.cdr.detectChanges(); }))
      .subscribe({
        next: (res) => {
          this.product  = res.data ?? res;
          this.features = this.product.features ?? {};
          this.form.patchValue({ ...this.product });
          // A loan product with no/zero rate is unusable — rejected the
          // moment a customer applies (create-loan-application.dto.ts's own
          // "Interest Rate must be greater than zero"). Requiring it here
          // too stops an existing loan product from being edited BACK into
          // that broken state. accountType is immutable on this page, so
          // this only needs setting once per load, unlike the wizard.
          const rateCtrl = this.form.get('interestRate');
          rateCtrl?.setValidators(this.isLoanType ? [Validators.required, Validators.min(0.01)] : []);
          rateCtrl?.updateValueAndValidity({ emitEvent: false });
          this.simAmount  = this.product.minimumOpeningAmount || 100000;
          this.simTenure  = this.product.defaultTenureMonths || 12;
          this.isEditing  = false;
          // Start in read-only / display mode
          this.form.disable({ emitEvent: false });
          this.cdr.detectChanges();
        },
        error: (err) => {
          this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('ACCOUNT_PRODUCT_DETAIL.TOASTS.LOAD_FAILED') });
          this.goBack();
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

  // ── Fixed-enum options for this form's remaining app-search-select fields ──
  get penaltyChargeTypeOptions(): SearchSelectOption[] {
    return enumSelectOptions(this.translate, 'ACCOUNT_PRODUCT_FIELDS', ['NONE', 'FLAT', 'PERCENTAGE'],
      (v) => (v === 'NONE' ? 'NONE_OPTION' : `PENALTY_TYPE.${v}`));
  }
  get interestRateTypeOptions(): SearchSelectOption[] {
    return enumSelectOptions(this.translate, 'ACCOUNT_PRODUCT_FIELDS.RATE_TYPE_OPTIONS', ['FIXED', 'FLOATING']);
  }
  get interestPayoutFreqOptions(): SearchSelectOption[] {
    return enumSelectOptions(this.translate, 'ACCOUNT_PRODUCT_FIELDS.FREQ_OPTIONS', ['MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'YEARLY', 'AT_MATURITY']);
  }
  get compoundingFreqOptions(): SearchSelectOption[] {
    return [
      { value: '', label: this.translate.instant('ACCOUNT_PRODUCT_FIELDS.SELECT_DASH_OPTION') },
      ...enumSelectOptions(this.translate, 'ACCOUNT_PRODUCT_FIELDS.FREQ_OPTIONS', ['DAILY', 'WEEKLY', 'MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'YEARLY']),
    ];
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

  /** "PERSONAL_LOAN" -> "Personal Loan" / "DEPOSIT" -> "Deposit" — business-
   * readable header labels instead of the raw stored enum values. */
  readonly formatEnumLabel = formatEnumLabel;

  get isLoanType(): boolean {
    return LOAN_TYPES.includes(this.product?.accountType ?? '');
  }

  get isDepositWithTenure(): boolean {
    return DEPOSIT_WITH_TENURE.includes(this.product?.accountType ?? '');
  }

  // Overdraft/sanction limit is meaningful ONLY for a Current account's
  // overdraft facility — accounts.service.ts's postTransaction() DEBIT
  // check honors it. Deliberately NOT shown for loan types (including CC/
  // OD): loan disbursement never copies it onto the resulting loan account,
  // and repayments/settlement don't go through postTransaction() at all —
  // a real CC/OD revolving-drawdown facility isn't supported yet.
  get isCurrentAccount(): boolean {
    return this.product?.accountType === 'CURRENT';
  }

  // A DAILY-accrual LOAN (microfinance/daily-collection style) is naturally
  // measured in days, not months — deposits always stay in months regardless
  // of compounding frequency (a daily-compounding FD is still multi-month).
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
  // raw ASCII letter, not translated: a compact numeric suffix, not prose.
  get tenureUnitAbbrev(): 'd' | 'w' | 'm' {
    const unit = this.loanTenureUnit;
    return unit === 'DAYS' ? 'd' : unit === 'WEEKS' ? 'w' : 'm';
  }
  tenurePlaceholder(days: string, weeks: string, months: string): string {
    const unit = this.loanTenureUnit;
    const value = unit === 'DAYS' ? days : unit === 'WEEKS' ? weeks : months;
    return this.translate.instant('ACCOUNT_PRODUCT_FIELDS.EXAMPLE_PREFIX', { value });
  }
  get tenureUnitSingular(): string {
    const unit = this.loanTenureUnit;
    const key = unit === 'DAYS' ? 'ACCOUNT_PRODUCT_FIELDS.TENURE_UNIT_SINGULAR.DAY' : unit === 'WEEKS' ? 'ACCOUNT_PRODUCT_FIELDS.TENURE_UNIT_SINGULAR.WEEK' : 'ACCOUNT_PRODUCT_FIELDS.TENURE_UNIT_SINGULAR.MONTH';
    return this.translate.instant(key);
  }
  get annualRateTooltip(): string {
    const cycleKey = this.loanTenureUnit === 'DAYS' ? 'ACCOUNT_PRODUCT_FIELDS.TENURE_UNIT_SINGULAR.DAY' : 'ACCOUNT_PRODUCT_FIELDS.TENURE_UNIT_SINGULAR.WEEK';
    const cycle = this.translate.instant(cycleKey);
    return this.translate.instant('ACCOUNT_PRODUCT_FIELDS.ANNUAL_RATE_TOOLTIP', { cycle });
  }

  get availableSubtypes(): string[] {
    return SUBTYPE_MAP[this.product?.accountType] ?? [];
  }

  getTypeLabel(type: string): string {
    const key = ACCOUNT_TYPES.find(t => t.value === type)?.label;
    return key ? this.translate.instant(key) : type;
  }

  getFeature(key: string): boolean { return !!this.features[key]; }
  setFeature(key: string, val: boolean) { this.features = { ...this.features, [key]: val }; }

  // Mirrors bank-account-products.component.ts's isInvalid()/errorMsg() — the
  // create wizard shows a red border + inline error under productName/currency
  // once touched; this edit form validates the same two fields (required +
  // maxLength(100) on productName, required on currency) but was rendering no
  // visual feedback at all, so an invalid value just silently disabled Save.
  isInvalid(f: string): boolean { const c = this.form.get(f); return !!(c?.invalid && (c.dirty || c.touched)); }
  errorMsg(f: string, label: string): string { return getFieldErrorMessage(this.form.get(f), label, this.translate); }

  save() {
    if (this.form.invalid) { this.form.markAllAsTouched(); this.cdr.detectChanges(); scrollToFirstInvalidField(document.body); return; }
    this.saving.set(true);
    const { accountType: _immutable, ...editableFields } = this.form.getRawValue() as any;
    const val: any = { ...editableFields, features: this.features };
    // Empty-string sentinels from the "None" option must become null, not ''
    // — @IsIn(['FLAT','PERCENTAGE']) would otherwise reject an empty string.
    if (!val.processingFeeType) { val.processingFeeType = null; val.processingFeeValue = null; }
    if (!val.shareCreditType) { val.shareCreditType = null; val.shareCreditValue = null; }
    // Same sentinel — Compounding Frequency can be genuinely unset (see the
    // wizard's identical comment); '' must become null or @IsEnum rejects it.
    if (!val.compoundingFreq) { val.compoundingFreq = null; }
    this.http.patch(this.productUrl(), val)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.saving.set(false); this.cdr.detectChanges(); }))
      .subscribe({
        next: () => {
          this.msg.add({ severity: 'success', summary: this.translate.instant('ACCOUNT_PRODUCT_DETAIL.TOASTS.SAVED_TITLE'), detail: this.translate.instant('ACCOUNT_PRODUCT_DETAIL.TOASTS.SAVED') });
          this.isEditing = false;
          this.loadProduct();
        },
        error: (err) => {
          const m = Array.isArray(err.error?.message) ? err.error.message[0] : err.error?.message;
          this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: m || this.translate.instant('ACCOUNT_PRODUCT_DETAIL.TOASTS.SAVE_FAILED') });
        },
      });
  }

  startEdit() {
    this.recordLockService.acquire('account-products', this.productId, this.product?.productName, this.bankId || undefined)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: () => {
          this.isEditing = true;
          this.form.enable({ emitEvent: false });
          this.cdr.detectChanges();
        },
        error: (err) => this.msg.add({
          severity: 'error',
          summary: this.translate.instant('COMMON.ERROR'),
          detail: err?.error?.message || this.translate.instant('ACCOUNT_PRODUCT_DETAIL.TOASTS.SAVE_FAILED'),
        }),
      });
  }

  cancelEdit() {
    this.isEditing = false;
    // Revert to saved values and re-disable
    this.form.patchValue({ ...this.product }, { emitEvent: false });
    this.features = { ...this.product.features ?? {} };
    this.form.disable({ emitEvent: false });
    this.cdr.detectChanges();
    this.recordLockService.release('account-products', this.productId).pipe(takeUntil(this.destroy$)).subscribe({ error: () => {} });
  }

  goBack() {
    if (this.isGlobalMode) { this.router.navigate(['/account-products']); return; }
    this.router.navigate(['/banks', this.bankId], { queryParams: { tab: 'accountproducts' } });
  }

  deleteProduct() {
    this.deleting.set(true);
    this.http.delete(this.productUrl())
      .pipe(takeUntil(this.destroy$), finalize(() => { this.deleting.set(false); this.cdr.detectChanges(); }))
      .subscribe({
        next: () => {
          this.msg.add({ severity: 'success', summary: this.translate.instant('ACCOUNT_PRODUCT_DETAIL.TOASTS.DELETED_TITLE'), detail: this.translate.instant('ACCOUNT_PRODUCT_DETAIL.TOASTS.DELETED', { name: this.product.productName }) });
          this.showDeleteConfirm = false;
          setTimeout(() => this.goBack(), 800);
        },
        error: (err) => {
          const m = Array.isArray(err.error?.message) ? err.error.message[0] : err.error?.message;
          this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: m || this.translate.instant('ACCOUNT_PRODUCT_DETAIL.TOASTS.DELETE_FAILED') });
        },
      });
  }

  toggleProductStatus() {
    const newStatus = !this.product.isActive;
    this.saving.set(true);
    this.http.patch(this.productUrl('/status'), { isActive: newStatus })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.saving.set(false); this.cdr.detectChanges(); }))
      .subscribe({
        next: () => {
          this.product = { ...this.product, isActive: newStatus };
          this.showStatusConfirm = false;
          this.msg.add({ severity: 'success', summary: this.translate.instant('ACCOUNT_PRODUCT_DETAIL.TOASTS.UPDATED_TITLE'), detail: this.translate.instant(newStatus ? 'ACCOUNT_PRODUCT_DETAIL.TOASTS.ACTIVATED' : 'ACCOUNT_PRODUCT_DETAIL.TOASTS.DEACTIVATED') });
          this.cdr.detectChanges();
        },
        error: (err) => {
          const m = Array.isArray(err.error?.message) ? err.error.message[0] : err.error?.message;
          this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: m || this.translate.instant('ACCOUNT_PRODUCT_DETAIL.TOASTS.STATUS_UPDATE_FAILED') });
        },
      });
  }

  toggleSim() {
    this.showSimPanel = !this.showSimPanel;
    if (this.showSimPanel) { this.seedSimInputs(); this.computeSimulation(); }
    this.cdr.detectChanges();
  }

  // ── Simulation (same formulas as bank-account-products) ────────────────
  seedSimInputs() {
    if (this.isLoanType) {
      const minL = parseFloat(String(this.form.get('minLoanAmount')?.value ?? '')) || 0;
      const maxL = parseFloat(String(this.form.get('maxLoanAmount')?.value ?? '')) || 0;
      this.simAmount = minL && maxL ? Math.round((minL + maxL) / 2) : (minL || maxL || 500000);
    } else {
      const mo = parseFloat(String(this.form.get('minimumOpeningAmount')?.value ?? '')) || 0;
      this.simAmount = mo >= 1000 ? mo : 100000;
    }
    const def = parseInt(String(this.form.get('defaultTenureMonths')?.value ?? '')) || 0;
    const mn  = parseInt(String(this.form.get('minTenureMonths')?.value ?? '')) || 0;
    const mx  = parseInt(String(this.form.get('maxTenureMonths')?.value ?? '')) || 0;
    this.simTenure = def > 0 ? def : (mn && mx ? Math.round((mn + mx) / 2) : (mx || mn || 12));
  }

  /** Public trigger — see bank-account-products.component.ts's identical
   * method for the full rationale. Just queues a debounced request;
   * runSimulation() (subscribed in ngOnInit) does the actual work. */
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

    if (this.isLoanType) {
      const compFreq = this.form.get('compoundingFreq')?.value || 'MONTHLY';
      const penalRate = parseFloat(String(this.form.get('penalInterestRate')?.value ?? '')) || 0;
      const foreclosePct = parseFloat(String(this.form.get('foreclosureChargePercent')?.value ?? '')) || 0;
      const procFeeType = this.form.get('processingFeeType')?.value || null;
      const procFeeValue = parseFloat(String(this.form.get('processingFeeValue')?.value ?? '')) || 0;
      const shareType = this.form.get('shareCreditType')?.value || null;
      const shareValue = parseFloat(String(this.form.get('shareCreditValue')?.value ?? '')) || 0;
      const closureDays = this.simClosureDays || 30;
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
      }).pipe(takeUntil(this.destroy$), finalize(() => { this.simLoading = false; this.cdr.detectChanges(); }))
        .subscribe({
          next: (res) => {
            this.simResults = {
              ...res,
              compFreq, periodDays: PERIOD_DAYS_LABEL[compFreq] ?? 30, penalRate,
              rateType, foreclosePct, N, minTenure, maxTenure,
            };
            this.cdr.detectChanges();
          },
          error: () => { this.simResults = null; this.cdr.detectChanges(); },
        });
      return;
    }

    // ── DEPOSIT products ─────────────────────────────────────────────────
    // See the wizard's identical comment — computeDepositAccrual() already
    // falls back to Payout Frequency (then Quarterly) when Compounding
    // Frequency is unset, so this passes it through as-is rather than
    // blocking, and flags the preview as provisional via compFreqChosen.
    const compFreqChosen = this.form.get('compoundingFreq')?.value || null;
    const payFreq = this.form.get('interestPayoutFreq')?.value || 'YEARLY';
    const seniorEx = parseFloat(String(this.form.get('seniorCitizenExtraRate')?.value ?? '')) || 0;

    this.simLoading = true;
    this.http.post<any>('/account-products/simulate', {
      category: 'DEPOSIT',
      principal: P,
      annualRatePercent: r,
      compoundingFreq: compFreqChosen,
      payoutFreq: payFreq,
      accrualTimingMode,
      tenureMonths: N,
      seniorCitizenExtraRatePercent: seniorEx || undefined,
    }).pipe(takeUntil(this.destroy$), finalize(() => { this.simLoading = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (res) => {
          this.simResults = {
            ...res,
            compFreq: compFreqChosen || payFreq, compFreqChosen, payFreq, seniorExtra: seniorEx, rateType, N, minTenure, maxTenure,
            seniorExtra2: res.seniorTotalInterest != null ? res.seniorTotalInterest - res.totalInterest : 0,
          };
          this.cdr.detectChanges();
        },
        error: () => { this.simResults = null; this.cdr.detectChanges(); },
      });
  }

  // ── Simulation charts — see bank-account-products.component.ts's
  // identical methods for the full rationale. ─────────────────────────────
  loanAccrualChartCategories(): string[] {
    return (this.simResults?.accrualOverTime ?? []).map((a: any) => a.label ?? `${a.days}d`);
  }
  loanAccrualChartSeries(): TrendSeries[] {
    const rows = this.simResults?.accrualOverTime ?? [];
    if (!rows.length) return [];
    return [
      { name: this.translate.instant('ACCOUNT_PRODUCT_DETAIL.SIMULATOR.TOTAL_PAYABLE_SERIES'), color: '#dc2626', data: rows.map((a: any) => a.total) },
      { name: this.translate.instant('ACCOUNT_PRODUCT_DETAIL.SIMULATOR.PRINCIPAL_LABEL'), color: '#94a3b8', data: rows.map(() => this.simAmount), dashed: true },
    ];
  }

  // See the wizard's identical methods for the full rationale — when no
  // Compounding Frequency is chosen, headline figures switch to Simple
  // Interest instead of the compound-at-Payout-Frequency fallback.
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
  depositGrowthChartSeries(): TrendSeries[] {
    if (this.simResults && !this.simResults.compFreqChosen) {
      const principal = this.simResults.principal ?? this.simAmount;
      return [
        { name: this.translate.instant('ACCOUNT_PRODUCT_DETAIL.SIMULATOR.MATURITY_SIMPLE_SERIES'), color: '#10b981', data: [principal, this.depositHeroMaturityAmount()] },
        { name: this.translate.instant('ACCOUNT_PRODUCT_DETAIL.SIMULATOR.PRINCIPAL_LABEL'), color: '#94a3b8', data: [principal, principal], dashed: true },
      ];
    }
    const rows = this.simResults?.yearGrowth ?? [];
    if (!rows.length) return [];
    const series: TrendSeries[] = [
      { name: this.translate.instant('ACCOUNT_PRODUCT_DETAIL.SIMULATOR.BALANCE_LABEL'), color: '#10b981', data: rows.map((r: any) => r.balance) },
    ];
    if (this.simResults?.seniorExtra > 0) {
      series.push({ name: this.translate.instant('ACCOUNT_PRODUCT_DETAIL.SIMULATOR.SENIOR_BALANCE_LABEL'), color: '#14b8a6', data: rows.map((r: any) => r.seniorBalance ?? r.balance) });
    }
    series.push({ name: this.translate.instant('ACCOUNT_PRODUCT_DETAIL.SIMULATOR.PRINCIPAL_LABEL'), color: '#94a3b8', data: rows.map(() => this.simAmount), dashed: true });
    return series;
  }
}
