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
import { getLoanTenureUnit, LoanTenureUnit, formatEnumLabel, formatCurrencyRounded, frequencyLabel } from '../../../../shared/utils/format.util';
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
  INTEREST_BEARING_ACCOUNT_TYPES,
} from '../../../../shared/constants/account-type-options.constant';
import { AuditTrailComponent } from '../../../../shared/components/ui/audit-trail/audit-trail.component';
import { ButtonComponent } from '../../../../shared/components/ui/button/button.component';
import { ModalShellComponent } from '../../../../shared/components/ui/modal-shell/modal-shell.component';
import { ChangeHistoryModalComponent } from '../../../../shared/components/modals/change-history-modal/change-history-modal.component';

@Component({
  selector: 'app-account-product-detail',
  standalone: true,
  imports: [
    CommonModule, FormsModule, ReactiveFormsModule, TranslateModule,
    HasPermissionDirective, TooltipModule,
    DecimalPipe, TitleCasePipe, BackButtonComponent,
    MultiTrendChartComponent, SearchSelectComponent, AuditTrailComponent,
    ButtonComponent, ModalShellComponent, ChangeHistoryModalComponent,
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

  /** Viewing a platform-level template (bankId null) as a non-platform
   * (bank-scoped) user — the backend lets that READ succeed either way
   * (findOneForBank() for a bank's own tab, findAllGlobal() for the global
   * page, which deliberately includes platform templates so a bank can see
   * what it's using), but only a Platform Admin may ever edit/delete/toggle
   * one — AccountProductsService.findOneGlobal()'s own PLATFORM_TEMPLATE_
   * MODIFY_DENIED check is the real, authoritative enforcement of that.
   *
   * Previously gated on `!isGlobalMode` (route-based) instead of who's
   * actually viewing — a Bank Administrator reaching the SAME platform
   * template via the global `/account-products/:id` page (their role's
   * `account-products:read`/`update` grants let them navigate there and
   * findAllGlobal() lists platform templates alongside their own bank's)
   * saw live Edit/Activate buttons with no ownership awareness at all,
   * only discovering the block after submitting and getting a 403 toast.
   * Keying this off the VIEWING USER's own bankId instead — null only for
   * genuine platform staff — makes the read-only badge and hidden actions
   * appear consistently regardless of which route got them here. */
  get isPlatformTemplateViewedFromBank(): boolean {
    return !!this.product && !this.product.bankId && !!this.authService.getUserProfile()?.bankId;
  }

  /** Whether the VIEWING user is genuine platform staff (bankId null) —
   * same "key off who's actually looking, not the route" fix as
   * isPlatformTemplateViewedFromBank above, applied to the header's bank-
   * name badge. A Bank Administrator reaching their own product via the
   * global `/account-products/:id` route (isGlobalMode) already knows which
   * bank they're in — showing their own bank's name back at them was pure
   * noise. Only a real platform user, who could be looking at any bank's
   * product, benefits from that label. */
  get isPlatformViewer(): boolean {
    return !this.authService.getUserProfile()?.bankId;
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
  showChangeHistory = false;
  isEditing = false;

  /** Already-translated field-key → label map for the shared change-history
   * modal — see that component's own doc comment on why it stays
   * caller-supplied rather than hardcoded there. */
  get changeHistoryFieldLabels(): Record<string, string> {
    const keys = [
      'productName', 'description', 'accountSubtype', 'currency',
      'minimumOpeningAmount', 'minimumBalance', 'maximumBalance', 'penaltyChargeType', 'penaltyChargeValue',
      'interestRate', 'interestRateType', 'interestCalculationMethod', 'interestPayoutFreq', 'compoundingFreq',
      'accrualTimingMode', 'seniorCitizenExtraRate', 'minTenureMonths', 'maxTenureMonths', 'defaultTenureMonths',
      'autoRenewalEnabled', 'autoRenewalRateAdjustmentPercent', 'prematureClosurePenaltyRate',
      'minLoanAmount', 'maxLoanAmount', 'foreclosureChargePercent', 'penalInterestRate',
      'processingFeeType', 'processingFeeValue', 'shareCreditType', 'shareCreditValue',
      'dailyWithdrawalLimit', 'atmDailyLimit', 'onlineTxnDailyLimit', 'overdraftLimit',
      'seniorCitizenOnly', 'nriOnly', 'isActive',
    ];
    const map: Record<string, string> = {};
    for (const k of keys) {
      const key = 'ACCOUNT_PRODUCT_DETAIL.CHANGE_LOG.FIELDS.' + k;
      const translated = this.translate.instant(key);
      // ngx-translate returns the key itself when missing — only keep it when
      // a real translation exists, so an unlisted field falls through to the
      // shared modal's own humanized-camelCase fallback instead of showing
      // this raw dotted key string.
      if (translated !== key) map[k] = translated;
    }
    return map;
  }
  // Surfaced inline (pinned above the scrollable modal body via
  // modal-shell's error slot) alongside the existing toast — a toast alone
  // can auto-dismiss or go unnoticed before the user reads it, leaving the
  // modal just silently still open with no visible explanation.
  statusError: string | null = null;
  deleteError: string | null = null;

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
    interestCalculationMethod: ['SIMPLE'],
    interestPayoutFreq:      ['YEARLY'],
    compoundingFreq:         [''],
    accrualTimingMode:       ['CALENDAR_BOUNDARY'],
    seniorCitizenExtraRate:  [null],
    minTenureMonths:         [null],
    maxTenureMonths:         [null],
    defaultTenureMonths:     [null],
    autoRenewalEnabled:               [false],
    autoRenewalRateAdjustmentPercent: [0],
    prematureClosurePenaltyRate:      [null],
    minLoanAmount:           [null],
    maxLoanAmount:           [null],
    foreclosureChargePercent:[null],
    penalInterestRate:       [null],
    processingFeeType:       [''],
    processingFeeValue:      [null],
    shareCreditType:         [''],
    shareCreditValue:        [null],
    targetSavingsProductId:  [null],
    targetShareProductId:    [null],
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
    // Bank-scoped route already knows its bankId — global mode ("Bank
    // Products" page, no bankId segment) only learns the owning bank once
    // loadProduct() resolves, see that method's own call to this.
    if (this.bankId) this.loadOtherProducts(this.bankId);

    // Reactive simulation
    this.form.valueChanges.pipe(debounceTime(200), takeUntil(this.destroy$))
      .subscribe(() => { if (this.showSimPanel) this.computeSimulation(); });
    // computeSimulation() is also called directly from plain [(ngModel)]
    // sim inputs on every keystroke — funnel every trigger through one
    // shared debounce before it actually calls the API.
    this.simRequest$.pipe(debounceTime(250), takeUntil(this.destroy$))
      .subscribe(() => this.runSimulation());
    // Switching a deposit product between SIMPLE/COMPOUND hides exactly one
    // of Payout/Compounding Frequency (see hideCompoundingFreqField/
    // hidePayoutFreqField) — see the wizard's identical subscription for the
    // full rationale (clears the hidden field, updates required-ness).
    this.form.get('interestCalculationMethod')?.valueChanges.pipe(takeUntil(this.destroy$))
      .subscribe(() => this.updateInterestMethodFieldState());

    // A Share Account Credit configured with no Share product to credit it
    // into is a silent no-op at disbursement (maker-checker.service.ts only
    // credits a Share account when targetShareProductId is actually set) —
    // required the moment either half of Share Account Credit (type or
    // amount) is set; blank/empty (no share credit configured) stays
    // genuinely optional. Mirrors the identical check in the creation
    // wizard (bank-account-products.component.ts's own updateTargetShareValidator()).
    this.form.get('shareCreditType')?.valueChanges.pipe(takeUntil(this.destroy$))
      .subscribe(() => this.updateTargetShareValidator());
    this.form.get('shareCreditValue')?.valueChanges.pipe(takeUntil(this.destroy$))
      .subscribe(() => this.updateTargetShareValidator());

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

  private updateTargetShareValidator() {
    const hasShareCredit = !!this.form.get('shareCreditType')?.value || this.form.get('shareCreditValue')?.value != null;
    const ctrl = this.form.get('targetShareProductId');
    ctrl?.setValidators(hasShareCredit ? [Validators.required] : []);
    ctrl?.updateValueAndValidity({ emitEvent: false });
  }

  /** See the wizard's identical method (bank-account-products.component.ts)
   * for the full rationale — mirrors it exactly for this page's edit form. */
  private updateInterestMethodFieldState() {
    if (this.hideCompoundingFreqField) {
      this.form.get('compoundingFreq')?.setValue('', { emitEvent: false });
    }
    if (this.hidePayoutFreqField) {
      this.form.get('interestPayoutFreq')?.setValue(null, { emitEvent: false });
    } else if (this.isInterestBearingDeposit && !this.form.get('interestPayoutFreq')?.value) {
      // Restore the default once Payout Frequency is relevant again — see
      // the wizard's identical branch for the full rationale (toggling to
      // COMPOUND and back to SIMPLE otherwise left this permanently null).
      // Gated on isInterestBearingDeposit so this never touches the field
      // for a LOAN/CURRENT/SHARE product, where it's genuinely irrelevant.
      this.form.get('interestPayoutFreq')?.setValue('YEARLY', { emitEvent: false });
    }
    const compoundingCtrl = this.form.get('compoundingFreq');
    const requireCompoundingFreq = this.isInterestBearingDeposit && !this.isSimpleInterestMethod;
    compoundingCtrl?.setValidators(requireCompoundingFreq ? [Validators.required] : []);
    compoundingCtrl?.updateValueAndValidity({ emitEvent: false });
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
          const targetSavingsCtrl = this.form.get('targetSavingsProductId');
          targetSavingsCtrl?.setValidators(this.isLoanType ? [Validators.required] : []);
          targetSavingsCtrl?.updateValueAndValidity({ emitEvent: false });
          this.updateTargetShareValidator();
          // Global mode only learns the owning bank here — a platform
          // template (bankId null) has no "this bank's own products" scope
          // to pick from at all, so the picker just stays empty for it.
          if (this.isGlobalMode && this.product.bankId) this.loadOtherProducts(this.product.bankId);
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

  /** This bank's own active account-products, for the target-Savings/Share
   * pickers below — this page only ever loads the SINGLE product being
   * viewed (unlike the create wizard, which already has a full list), so a
   * dedicated fetch is needed. Bank-scoped mode fetches immediately
   * (bankId is already known from the route); global mode waits for
   * loadProduct() to resolve the owning bank first. */
  otherProducts = signal<any[]>([]);
  loadOtherProducts(bankId: string) {
    this.http.get<any>(`/banks/${bankId}/account-products?activeOnly=true`)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (r) => { this.otherProducts.set(r.data ?? r ?? []); this.cdr.detectChanges(); },
        error: () => { this.otherProducts.set([]); this.cdr.detectChanges(); },
      });
  }

  /** Matches BanksService.getDeployChecklist()'s own SAVINGS definition
   * exactly (accountType === 'SAVINGS' strictly, not SAVINGS_BASIC) —
   * excludes this product itself (a product can't target its own account). */
  get savingsProductOptions(): SearchSelectOption[] {
    return this.otherProducts()
      .filter((p: any) => p.accountType === 'SAVINGS' && p.isActive && p.id !== this.productId)
      .map((p: any) => ({ value: p.id, label: p.productName, sublabel: p.productCode }));
  }
  get shareProductOptions(): SearchSelectOption[] {
    return this.otherProducts()
      .filter((p: any) => p.accountType === 'SHARE' && p.isActive && p.id !== this.productId)
      .map((p: any) => ({ value: p.id, label: p.productName, sublabel: p.productCode }));
  }

  // ── Fixed-enum options for this form's remaining app-search-select fields ──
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
  get interestPayoutFreqOptions(): SearchSelectOption[] {
    return enumSelectOptions(this.translate, 'ACCOUNT_PRODUCT_FIELDS.FREQ_OPTIONS', ['MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'YEARLY', 'AT_MATURITY']);
  }
  // No blank placeholder — see the wizard's identical getter for why
  // (this field is now either hidden or mandatory, never optionally blank).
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

  /** "PERSONAL_LOAN" -> "Personal Loan" / "DEPOSIT" -> "Deposit" — business-
   * readable header labels instead of the raw stored enum values. */
  readonly formatEnumLabel = formatEnumLabel;
  readonly formatCurrencyRounded = formatCurrencyRounded;
  // Translated frequency name ("Half-Yearly", not the raw "HALF_YEARLY"
  // business key) — bound instance method since frequencyLabel() itself
  // needs `this.translate`.
  freqLabel(value: string | null | undefined): string {
    return frequencyLabel(value, this.translate);
  }

  get isLoanType(): boolean {
    return LOAN_TYPES.includes(this.product?.accountType ?? '');
  }

  get isDepositWithTenure(): boolean {
    return DEPOSIT_WITH_TENURE.includes(this.product?.accountType ?? '');
  }

  // Simple vs Compound is a well-defined choice for FD/RD, Loan, AND any
  // transactional interest-bearing deposit (Savings/Basic/NRE/NRO) — see the
  // wizard's own identical getter for the full rationale.
  get isInterestBearingDeposit(): boolean {
    return INTEREST_BEARING_ACCOUNT_TYPES.includes(this.product?.accountType ?? '');
  }
  get isInterestMethodApplicable(): boolean {
    return this.isInterestBearingDeposit || this.isLoanType;
  }
  get isSimpleInterestMethod(): boolean {
    return this.form.get('interestCalculationMethod')?.value === 'SIMPLE';
  }
  get hideCompoundingFreqField(): boolean {
    return this.isInterestBearingDeposit && this.isSimpleInterestMethod;
  }
  // Mirror of hideCompoundingFreqField — see the wizard's identical getter
  // for the full rationale (once COMPOUND, Payout Frequency is a redundant
  // second answer to the same question computeDepositAccrual() only asks
  // once).
  get hidePayoutFreqField(): boolean {
    return this.isInterestBearingDeposit && !this.isSimpleInterestMethod;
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
    // Defense-in-depth mirror of hideCompoundingFreqField/hidePayoutFreqField
    // — a deposit only ever persists ONE of the two frequencies, matching
    // whichever one Interest Calculation actually made visible.
    if (this.isInterestBearingDeposit && val.interestCalculationMethod === 'SIMPLE') { val.compoundingFreq = null; }
    if (this.isInterestBearingDeposit && val.interestCalculationMethod === 'COMPOUND') { val.interestPayoutFreq = null; }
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
    this.deleteError = null;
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
          const errorText = m || this.translate.instant('ACCOUNT_PRODUCT_DETAIL.TOASTS.DELETE_FAILED');
          this.deleteError = errorText;
          this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: errorText });
        },
      });
  }

  toggleProductStatus() {
    const newStatus = !this.product.isActive;
    this.saving.set(true);
    this.statusError = null;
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
          const errorText = m || this.translate.instant('ACCOUNT_PRODUCT_DETAIL.TOASTS.STATUS_UPDATE_FAILED');
          this.statusError = errorText;
          this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: errorText });
        },
      });
  }

  toggleSim() {
    this.showSimPanel = !this.showSimPanel;
    if (this.showSimPanel) { this.seedSimInputs(); this.computeSimulation(); }
    this.cdr.detectChanges();
    // See the wizard's identical nudge (bank-account-products.component.ts's
    // toggleSimPanel()) for the full rationale — the "no rate" empty-state
    // card can get stuck painted light-mode on its first-ever mount even
    // though `.dark` is present and its own computed style is correct.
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
    // "At full term" — no free-form closure-day input anymore (this
    // illustration only ever shows the product's own already-configured
    // terms, never a hypothetical), so the payoff/closure preview defaults
    // to the full configured tenure converted to days (nominal 30-day
    // month, matching PERIOD_DAYS.MONTHLY in deposit-interest.util.ts /
    // loan-interest.util.ts on the backend) rather than an arbitrary 30.
    this.simClosureDays = this.simTenure > 0 ? this.simTenure * 30 : 30;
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
      interestCalculationMethod,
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
  // Same day-count convention as the wizard's identical method — calendar-date
  // difference, not raw milliseconds, matching the backend's Simple Interest/
  // Effective Annual Rate math.
  depositTenureDays(): number | null {
    if (!this.simResults?.maturityDate || !this.simResults?.openedAt) return null;
    const opened = new Date(this.simResults.openedAt);
    const matures = new Date(this.simResults.maturityDate);
    const openedDateOnly = new Date(opened.getFullYear(), opened.getMonth(), opened.getDate());
    const maturesDateOnly = new Date(matures.getFullYear(), matures.getMonth(), matures.getDate());
    return Math.round((maturesDateOnly.getTime() - openedDateOnly.getTime()) / 86400000);
  }
  // See the wizard's identical method for the full rationale — client-side
  // mirror of computePrematureClosureInterest() (deposit-interest.util.ts).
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
