import {
  Component, OnInit, OnDestroy, inject, signal, ChangeDetectorRef, ChangeDetectionStrategy,
} from '@angular/core';
import { scrollToFirstInvalidField } from '../../../../core/utils/form-scroll.util';
import { CommonModule, DecimalPipe, TitleCasePipe } from '@angular/common';
import { FormsModule, ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { ActivatedRoute, RouterLink, Router } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { Subject, interval } from 'rxjs';
import { takeUntil, finalize, debounceTime } from 'rxjs/operators';
import { MessageService } from 'primeng/api';
import { TranslateService } from '@ngx-translate/core';
import { DialogModule } from 'primeng/dialog';
import { TooltipModule } from 'primeng/tooltip';
import { HasPermissionDirective } from '../../../../shared/directives/has-permission.directive';
import { StatusBadgeComponent } from '../../../../shared/components/ui/status-badge/status-badge.component';
import { BackButtonComponent } from '../../../../shared/components/ui/back-button/back-button.component';
import { isDailyLoanFrequency } from '../../../../shared/utils/format.util';
import { RecordLockService } from '../../../../shared/services/record-lock.service';
import { CurrenciesService } from '../../../../shared/services/currencies.service';
import { getFieldErrorMessage } from '../../../../shared/utils/validation.util';

// ── Static data (same as bank-account-products) ──────────────────────────────
const ACCOUNT_TYPES = [
  { value: 'SAVINGS',           label: 'Savings Account',       category: 'DEPOSIT' },
  { value: 'SAVINGS_BASIC',     label: 'Basic Savings (PMJDY)', category: 'DEPOSIT' },
  { value: 'CURRENT',           label: 'Current Account',       category: 'DEPOSIT' },
  { value: 'FIXED_DEPOSIT',     label: 'Fixed Deposit (FD)',    category: 'DEPOSIT' },
  { value: 'RECURRING_DEPOSIT', label: 'Recurring Deposit (RD)',category: 'DEPOSIT' },
  { value: 'NRE_SAVINGS',       label: 'NRE Savings',           category: 'DEPOSIT' },
  { value: 'NRO_SAVINGS',       label: 'NRO Savings',           category: 'DEPOSIT' },
  { value: 'SHARE',             label: 'Share Account',         category: 'DEPOSIT' },
  { value: 'CASH_CREDIT',       label: 'Cash Credit (CC)',      category: 'LOAN'    },
  { value: 'OVERDRAFT',         label: 'Overdraft (OD)',        category: 'LOAN'    },
  { value: 'HOME_LOAN',         label: 'Home Loan',             category: 'LOAN'    },
  { value: 'PERSONAL_LOAN',     label: 'Personal Loan',         category: 'LOAN'    },
  { value: 'AUTO_LOAN',         label: 'Auto / Vehicle Loan',   category: 'LOAN'    },
  { value: 'GOLD_LOAN',         label: 'Gold Loan',             category: 'LOAN'    },
  { value: 'EDUCATION_LOAN',    label: 'Education Loan',        category: 'LOAN'    },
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
  SAVINGS:           ['REGULAR','SALARY','BSBD_PMJDY','SENIOR_CITIZEN','MINOR','NRI'],
  SAVINGS_BASIC:     ['REGULAR','BSBD_PMJDY'],
  CURRENT:           ['REGULAR','PREMIUM','STARTUP','CORPORATE','FLEXI'],
  FIXED_DEPOSIT:     ['REGULAR','SENIOR_CITIZEN','TAX_SAVER_80C','FLEXI_FD','CUMULATIVE','NON_CUMULATIVE','RECURRING'],
  RECURRING_DEPOSIT: ['REGULAR','FLEXIBLE','SENIOR_CITIZEN'],
  NRE_SAVINGS:       ['REGULAR','PREMIUM','JOINT'],
  NRO_SAVINGS:       ['REGULAR','PREMIUM'],
  SHARE:             ['REGULAR'],
  HOME_LOAN:         ['REGULAR','TOP_UP','PLOT_PURCHASE','UNDER_CONSTRUCTION','BALANCE_TRANSFER','NRI'],
  PERSONAL_LOAN:     ['REGULAR','SALARY','PENSIONER','GOLD_SECURITY','DOCTOR_LOAN','CONSUMER_DURABLE'],
  AUTO_LOAN:         ['CAR_NEW','CAR_USED','TWO_WHEELER','COMMERCIAL_VEHICLE','ELECTRIC_VEHICLE'],
  GOLD_LOAN:         ['REGULAR','OVERDRAFT_AGAINST_GOLD','BULLET_REPAYMENT'],
  EDUCATION_LOAN:    ['DOMESTIC','ABROAD','VOCATIONAL','SKILL_DEVELOPMENT'],
  CASH_CREDIT:       ['AGAINST_STOCK','AGAINST_PROPERTY','AGAINST_RECEIVABLES'],
  OVERDRAFT:         ['AGAINST_FD','AGAINST_SALARY','AGAINST_PROPERTY','AGAINST_SHARES'],
  LOAN_AGAINST_DEPOSIT: ['REGULAR'],
};

const LOAN_TYPES = [
  'CASH_CREDIT','OVERDRAFT','HOME_LOAN','PERSONAL_LOAN','AUTO_LOAN','GOLD_LOAN','EDUCATION_LOAN',
  'AGRICULTURE_LOAN','MICROFINANCE','CONSUMER_DURABLE_LOAN','TERM_LOAN','WORKING_CAPITAL',
  'TRADE_FINANCE','SYNDICATED_LOAN','BILL_DISCOUNTING','LOAN_AGAINST_DEPOSIT',
];
const DEPOSIT_WITH_TENURE = ['FIXED_DEPOSIT','RECURRING_DEPOSIT'];

@Component({
  selector: 'app-account-product-detail',
  standalone: true,
  imports: [
    CommonModule, FormsModule, ReactiveFormsModule, RouterLink,
    DialogModule, HasPermissionDirective, TooltipModule,
    DecimalPipe, TitleCasePipe, BackButtonComponent,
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
  private destroy$ = new Subject<void>();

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
  currencySearch = '';
  showCurrencyDropdown = false;

  // Simulation
  showSimPanel = false;
  simAmount    = 100000;
  simTenure    = 12;
  simClosureDays = 30;
  simResults: any = null;

  readonly featuresList = [
    { key: 'debitCard',     label: 'Debit Card' },
    { key: 'chequebook',    label: 'Cheque Book' },
    { key: 'sweepFacility', label: 'Sweep Facility' },
    { key: 'tdsApplicable', label: 'TDS Applicable' },
    { key: 'form15gAllowed',label: 'Form 15G/H Allowed' },
    { key: 'netBanking',    label: 'Net Banking' },
    { key: 'upiEnabled',    label: 'UPI Enabled' },
    { key: 'taxBenefit80C', label: 'Tax Benefit (80C)' },
    { key: 'dematLinked',   label: 'Demat Linked' },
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
    interestRate:            [null],
    interestRateType:        ['FIXED'],
    interestPayoutFreq:      ['QUARTERLY'],
    compoundingFreq:         ['QUARTERLY'],
    accrualTimingMode:       ['ROLLING_24H'],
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

  get isLoanType(): boolean {
    return LOAN_TYPES.includes(this.product?.accountType ?? '');
  }

  get isDepositWithTenure(): boolean {
    return DEPOSIT_WITH_TENURE.includes(this.product?.accountType ?? '');
  }

  // A DAILY-accrual LOAN (microfinance/daily-collection style) is naturally
  // measured in days, not months — deposits always stay in months regardless
  // of compounding frequency (a daily-compounding FD is still multi-month).
  get isDailyLoanTenure(): boolean {
    return this.isLoanType && isDailyLoanFrequency(this.form.get('compoundingFreq')?.value);
  }
  get tenureUnitLabelValue(): 'Days' | 'Months' {
    return this.isDailyLoanTenure ? 'Days' : 'Months';
  }

  get availableSubtypes(): string[] {
    return SUBTYPE_MAP[this.product?.accountType] ?? [];
  }

  getTypeLabel(type: string): string {
    return ACCOUNT_TYPES.find(t => t.value === type)?.label ?? type;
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

  computeSimulation() {
    const r          = parseFloat(String(this.form.get('interestRate')?.value ?? '')) || 0;
    const rateType   = this.form.get('interestRateType')?.value || 'FIXED';
    const compFreq   = this.form.get('compoundingFreq')?.value || 'QUARTERLY';
    const payFreq    = this.form.get('interestPayoutFreq')?.value || 'AT_MATURITY';
    const seniorEx   = parseFloat(String(this.form.get('seniorCitizenExtraRate')?.value ?? '')) || 0;
    const procFeePct = parseFloat(String(this.form.get('processingFeePercent')?.value ?? '')) || 0;
    const foreclosePct = parseFloat(String(this.form.get('foreclosureChargePercent')?.value ?? '')) || 0;
    const penalRate  = parseFloat(String(this.form.get('penalInterestRate')?.value ?? '')) || 0;
    const minTenure  = parseInt(String(this.form.get('minTenureMonths')?.value ?? '')) || 0;
    const maxTenure  = parseInt(String(this.form.get('maxTenureMonths')?.value ?? '')) || 0;

    const P = this.simAmount || 0;
    let   N = this.simTenure || 12;
    if (minTenure > 0 && N < minTenure) N = minTenure;
    if (maxTenure > 0 && N > maxTenure) N = maxTenure;

    if (!r || !P) { this.simResults = null; this.cdr.detectChanges(); return; }

    const compPerYear: Record<string, number> = { DAILY:365, MONTHLY:12, QUARTERLY:4, HALF_YEARLY:2, YEARLY:1 };
    const payPerYear:  Record<string, number> = { MONTHLY:12, QUARTERLY:4, HALF_YEARLY:2, YEARLY:1, AT_MATURITY:0 };
    const n  = compPerYear[compFreq] ?? 4;
    const pp = payPerYear[payFreq] ?? 0;
    const t  = N / 12;

    if (this.isLoanType) {
      // Mirrors the real system exactly (loan-interest.util.ts computeAccrual())
      // — flexible accrual, no fixed EMI. compoundingFreq doubles as the
      // loan's interest-accrual frequency.
      const PERIOD_DAYS: Record<string, number> = { DAILY:1, WEEKLY:7, MONTHLY:30, QUARTERLY:90, HALF_YEARLY:182, YEARLY:365 };
      const periodDays = PERIOD_DAYS[compFreq] ?? 30;

      const procFeeType  = this.form.get('processingFeeType')?.value || null;
      const procFeeValue = parseFloat(String(this.form.get('processingFeeValue')?.value ?? '')) || 0;
      const shareType     = this.form.get('shareCreditType')?.value || null;
      const shareValue    = parseFloat(String(this.form.get('shareCreditValue')?.value ?? '')) || 0;
      const computeCharge = (type: string | null, value: number) => (!type || !value) ? 0 : (type === 'FLAT' ? value : P * value / 100);
      const processingFee = computeCharge(procFeeType, procFeeValue);
      const shareCredit   = computeCharge(shareType, shareValue);
      const netToWallet   = P - processingFee - shareCredit;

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

      const closureDays = this.simClosureDays || 30;
      const closureAccrual = accrueTo(closureDays);
      const closureInterest = closureAccrual.total;
      const closurePenalty = closureAccrual.penalty;
      const forecloseFee = foreclosePct > 0 ? (P * foreclosePct / 100) : 0;
      const totalPayableToClose = P + closureInterest + forecloseFee;
      const isOverdue = closureDays > dueDateDays;

      const milestoneDays = [7, 30, 90, 180, 365, dueDateDays].filter((d, i, arr) => d > 0 && arr.indexOf(d) === i).sort((a, b) => a - b);
      const accrualOverTime = milestoneDays.map(days => {
        const a = accrueTo(days);
        return { days, interest: a.total, penalty: a.penalty, total: P + a.total, pastDue: days > dueDateDays };
      });

      this.simResults = {
        processingFee, shareCredit, netToWallet,
        closureDays, closureInterest, closurePenalty, forecloseFee, totalPayableToClose, isOverdue,
        accrualOverTime, periodDays, compFreq,
        penalRate, rateType, foreclosePct, N, minTenure, maxTenure, dueDateDays,
      };
    } else {
      const maturityAmount   = P * Math.pow(1 + (r/100)/n, n*t);
      const compoundInterest = maturityAmount - P;
      const simpleInterest   = P * r / 100 * t;
      const effectiveRate    = (Math.pow(1 + (r/100)/n, n) - 1) * 100;
      const growthPercent    = Math.round((compoundInterest/P)*100*10)/10;

      const payoutSchedule: any[] = [];
      if (pp > 0) {
        const perPeriod = P * (r/100) / pp;
        const periodsInTenure = t * pp;
        const totalPaidOut = perPeriod * periodsInTenure;
        const lbl: Record<string,string> = { MONTHLY:'Per Month', QUARTERLY:'Per Quarter', HALF_YEARLY:'Per 6 Months', YEARLY:'Per Year' };
        payoutSchedule.push({ label: lbl[payFreq]||'Per Period', amount: perPeriod, highlight: true });
        payoutSchedule.push({ label: `Total over ${N}m (${periodsInTenure.toFixed(0)} payouts)`, amount: totalPaidOut, highlight: false });
        payoutSchedule.push({ label: 'Principal at maturity', amount: P, highlight: false });
        payoutSchedule.push({ label: 'Net total received', amount: P + totalPaidOut, highlight: true });
      } else {
        payoutSchedule.push({ label: 'Maturity (Principal + Interest)', amount: maturityAmount, highlight: true });
      }

      let seniorMaturity=0, seniorInterest=0, seniorExtra2=0;
      if (seniorEx > 0) {
        const sr = r + seniorEx;
        seniorMaturity  = P * Math.pow(1 + (sr/100)/n, n*t);
        seniorInterest  = seniorMaturity - P;
        seniorExtra2    = seniorInterest - compoundInterest;
      }

      const yearGrowth: any[] = [];
      for (let y=1; y<=Math.ceil(t); y++) {
        const yt = Math.min(y, t);
        const amt = P * Math.pow(1+(r/100)/n, n*yt);
        const sAmt = seniorEx > 0 ? P * Math.pow(1+((r+seniorEx)/100)/n, n*yt) : null;
        yearGrowth.push({ year:y, amount:Math.round(amt), interest:Math.round(amt-P), seniorAmount:sAmt?Math.round(sAmt):null });
      }

      this.simResults = { maturityAmount, compoundInterest, simpleInterest, effectiveRate, growthPercent, payFreq, payoutSchedule, seniorExtra:seniorEx, seniorMaturity, seniorInterest, seniorExtra2, yearGrowth, compFreq, n, rateType, N, minTenure, maxTenure };
    }
    this.cdr.detectChanges();
  }
}
