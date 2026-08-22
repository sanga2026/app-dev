import { Component, Input, OnInit, OnDestroy, inject, signal, ChangeDetectorRef } from '@angular/core';
import { scrollToFirstInvalidField } from '../../../../../../../core/utils/form-scroll.util';
import { CommonModule, DecimalPipe } from '@angular/common';
import { FormsModule, ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { Router, ActivatedRoute } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { HttpClient } from '@angular/common/http';
import { Subject } from 'rxjs';
import { takeUntil, finalize, debounceTime } from 'rxjs/operators';
import { TooltipModule } from 'primeng/tooltip';
import { MessageService } from 'primeng/api';
import { HasPermissionDirective } from '../../../../../../../shared/directives/has-permission.directive';
import { StatusBadgeComponent }   from '../../../../../../../shared/components/ui/status-badge/status-badge.component';
import { EmptyStateComponent }    from '../../../../../../../shared/components/ui/empty-state/empty-state.component';
import { LoadingSkeletonComponent } from '../../../../../../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { ConfirmModalComponent }  from '../../../../../../../shared/components/modals/confirm-modal/confirm-modal.component';
import { RealtimeService } from '../../../../../../../core/services/realtime.service';
import { AuthService } from '../../../../../../auth/auth.service';
import { frequencyLabel, getLoanTenureUnit, LoanTenureUnit } from '../../../../../../../shared/utils/format.util';
import { ButtonComponent } from '../../../../../../../shared/components/ui/button/button.component';
import { ModalShellComponent } from '../../../../../../../shared/components/ui/modal-shell/modal-shell.component';
import { SearchSelectComponent, SearchSelectOption } from '../../../../../../../shared/components/ui/search-select/search-select.component';
import { enumSelectOptions } from '../../../../../../../shared/utils/select-options.util';

// ─── Types ─────────────────────────────────────────────────────────────────

import {
  ACCOUNT_TYPE_OPTIONS as ACCOUNT_TYPES,
  ACCOUNT_STATUS_OPTIONS as ACCOUNT_STATUSES,
} from '../../../../../../../shared/constants/account-type-options.constant';

const STATUS_BADGE: Record<string, string> = {
  ACTIVE: 'active', DORMANT: 'pending', INOPERATIVE: 'pending',
  FROZEN: 'rejected', BLOCKED: 'rejected', CLOSED: 'inactive',
  NPA: 'rejected', UNDER_LITIGATION: 'rejected',
};

const LOAN_APP_STATUS_BADGE: Record<string, string> = {
  PENDING: 'pending', APPROVED: 'active', REJECTED: 'rejected', DISBURSED: 'active',
};

@Component({
  selector: 'app-customer-accounts',
  standalone: true,
  imports: [
    CommonModule, FormsModule, ReactiveFormsModule, TranslateModule,
    TooltipModule, DecimalPipe,
    HasPermissionDirective, StatusBadgeComponent, EmptyStateComponent, LoadingSkeletonComponent,
    ConfirmModalComponent, ButtonComponent, ModalShellComponent, SearchSelectComponent,
  ],
  providers: [MessageService],
  templateUrl: './customer-accounts.component.html',
})
export class CustomerAccountsComponent implements OnInit, OnDestroy {
  @Input() bankId!: string;
  @Input() branchId!: string;
  @Input() customerId!: string;
  /** When set, pre-filters the account list and hides the category tabs (e.g. 'LOAN' for Loan Facilities tab) */
  @Input() filterCategory: string | null = null;

  private http = inject(HttpClient);
  private fb   = inject(FormBuilder);
  private cdr  = inject(ChangeDetectorRef);
  private msg  = inject(MessageService);
  private translate = inject(TranslateService);
  private realtimeService = inject(RealtimeService);
  private router = inject(Router);
  private route  = inject(ActivatedRoute);
  private authService = inject(AuthService);
  private destroy$ = new Subject<void>();

  loading  = signal(true);
  saving   = signal(false);
  accounts = signal<any[]>([]);
  products = signal<any[]>([]);
  /** Last save failure, shown as a persistent banner in the dialog itself (not just a toast). */
  saveError: string | null = null;

  showFormDialog   = false;
  showStatusDialog = false;
  showDeleteDialog = false;
  deletingAccount: any = null;
  isDeleting = false;
  editing: any     = null;
  selectedAccount: any = null;
  selectedProduct: any = null;   // currently chosen product in create form
  filterCat = 'ALL';             // category filter in product selector

  newStatus   = 'ACTIVE';
  statusReason = '';
  freezeRef    = '';

  readonly accountTypes   = ACCOUNT_TYPES;
  readonly accountStatuses = ACCOUNT_STATUSES;
  readonly STATUS_BADGE   = STATUS_BADGE;
  readonly LOAN_APP_STATUS_BADGE = LOAN_APP_STATUS_BADGE;

  get accountStatusOptions(): SearchSelectOption[] {
    return this.accountStatuses.map((s) => ({ value: s.value, label: this.translate.instant(s.label) }));
  }
  get riskCategoryOptions(): SearchSelectOption[] {
    return enumSelectOptions(this.translate, 'ACCOUNTS', ['LOW', 'MEDIUM', 'HIGH'], (v) => `RISK_${v}`);
  }
  get nomineeRelationshipOptions(): SearchSelectOption[] {
    return enumSelectOptions(this.translate, 'ACCOUNTS', ['SPOUSE', 'SON', 'DAUGHTER', 'FATHER', 'MOTHER', 'SIBLING', 'OTHER'], (v) => `NOMINEE_${v}`);
  }

  loanApplications = signal<any[]>([]);
  showApplyLoanDialog = false;
  isApplyingLoan = false;
  /** Last save failure, shown as a persistent banner in the loan dialog itself (not just a toast). */
  loanSaveError: string | null = null;
  selectedLoanProduct: any = null;   // currently chosen loan product in the apply form

  frequencyLabel(value: string | null | undefined): string { return frequencyLabel(value, this.translate); }

  // A DAILY or WEEKLY-accrual product is a short-cycle/frequent-collection
  // loan — its term is entered and means DAYS/WEEKS, not months (see
  // getLoanTenureUnit()).
  get loanTenureUnit(): LoanTenureUnit {
    return getLoanTenureUnit(this.selectedLoanProduct?.compoundingFreq);
  }
  get isDailyLoanTenure(): boolean {
    return this.loanTenureUnit !== 'MONTHS';
  }

  loanForm = this.fb.group({
    loanType:         ['', Validators.required],   // derived from the selected product, not user-editable
    productId:        [null as string | null, Validators.required],
    // Just a structural "must be positive" floor — the REAL minimum (which
    // varies per product, and may not exist at all) is enforced separately
    // by loanAmountRangeError/loanTermRangeError below. A hardcoded
    // Validators.min(1000)/min(6) here used to silently override a
    // product's own (possibly lower, or unconfigured) bounds.
    requestedAmount:  [null as number | null, [Validators.required, Validators.min(1)]],
    termInMonths:     [null as number | null, [Validators.required, Validators.min(1)]],
    linkedDepositAccountId: [null as string | null],
    notes:            [''],
  });

  /** Loan Against Deposit products require picking one of the customer's
   * existing active FD/RD accounts as collateral — reuses the accounts()
   * signal already loaded for the account-cards grid, no new API call. */
  get isLoanAgainstDeposit(): boolean {
    return this.selectedLoanProduct?.accountType === 'LOAN_AGAINST_DEPOSIT';
  }

  get eligibleDepositAccounts(): any[] {
    return this.accounts().filter((a: any) =>
      (a.accountType === 'FIXED_DEPOSIT' || a.accountType === 'RECURRING_DEPOSIT') && a.status === 'ACTIVE');
  }

  loanProducts: any[] = [];

  // Loan products now live in the Account Products catalog (LOAN category)
  // — the same catalog used to open deposit accounts, filtered here to the
  // loan-only rows so the Apply-for-Loan picker and the Open-Account picker
  // stay two views over one product system.
  private loadLoanProducts() {
    this.http.get<any>(`/banks/${this.bankId}/account-products?activeOnly=true`)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (r) => { this.loanProducts = (r.data ?? r ?? []).filter((p: any) => p.isActive && p.productCategory === 'LOAN'); this.cdr.detectChanges(); },
        error: () => { this.loanProducts = []; },
      });
  }

  /** Product selected — this is the sole source of loanType/interestRate; the
   * bank's configured products are the only loan types offered, and their
   * amount/tenure bounds are enforced authoritatively by the backend too. */
  onLoanProductChange(productId: string) {
    const product = this.loanProducts.find((p) => p.id === productId);
    this.selectedLoanProduct = product ?? null;
    if (!product) return;
    // accountType (PERSONAL_LOAN/HOME_LOAN/LOAN_AGAINST_DEPOSIT/etc.) is what
    // the backend actually persists as loanType — matches productCode for a
    // product with no subtype, but productCode can carry a "_2" suffix for a
    // second product under the same base type, which wouldn't translate.
    this.loanForm.patchValue({ productId: product.id, loanType: product.accountType, linkedDepositAccountId: null });
    this.cdr.detectChanges();
  }

  // Same FLAT/PERCENTAGE math as the backend's disburseRequest() — computed
  // client-side purely for preview, the server recomputes authoritatively
  // (or applies an explicit override) at actual disbursement time.
  private computeCharge(type: 'FLAT' | 'PERCENTAGE' | null | undefined, value: number | null | undefined): number {
    const amount = Number(this.loanForm.get('requestedAmount')?.value) || 0;
    if (!type || value == null) return 0;
    return Number((type === 'FLAT' ? value : amount * (value / 100)).toFixed(2));
  }

  computedProcessingFee(): number {
    return this.computeCharge(this.selectedLoanProduct?.processingFeeType, this.selectedLoanProduct?.processingFeeValue);
  }

  computedShareCredit(): number {
    return this.computeCharge(this.selectedLoanProduct?.shareCreditType, this.selectedLoanProduct?.shareCreditValue);
  }

  // Mirrors the backend's RENEWABLE_DEPOSIT_TYPES (accounts.service.ts) —
  // maturityDate is only ever read/enforced for these two types, so the
  // field is hidden entirely for anything else instead of accepting a
  // value nothing downstream will ever use.
  isFdOrRdProduct(x: any): boolean {
    return x?.accountType === 'FIXED_DEPOSIT' || x?.accountType === 'RECURRING_DEPOSIT';
  }

  computedNetToWallet(): number {
    const amount = Number(this.loanForm.get('requestedAmount')?.value) || 0;
    return Number((amount - this.computedProcessingFee() - this.computedShareCredit()).toFixed(2));
  }

  // Mirrors MakerCheckerService's disburseRequest() dueDate math exactly,
  // using today as a stand-in for disbursedAt — an estimate, since the real
  // disbursement (and so the real due date) happens later, after approval.
  computedDueDate(): Date | null {
    const term = Number(this.loanForm.get('termInMonths')?.value);
    if (!term || term <= 0) return null;
    const now = new Date();
    return this.isDailyLoanTenure
      ? new Date(now.getTime() + term * 86400000)
      : new Date(now.getFullYear(), now.getMonth() + term, now.getDate());
  }

  get loanAmountRangeError(): string | null {
    const p = this.selectedLoanProduct;
    const amt = this.loanForm.get('requestedAmount')?.value;
    if (!p || amt == null) return null;
    if (p.minLoanAmount != null && amt < Number(p.minLoanAmount)) return `Minimum ₹${p.minLoanAmount} for this product.`;
    if (p.maxLoanAmount != null && amt > Number(p.maxLoanAmount)) return `Maximum ₹${p.maxLoanAmount} for this product.`;
    return null;
  }

  get loanTermRangeError(): string | null {
    const p = this.selectedLoanProduct;
    const term = this.loanForm.get('termInMonths')?.value;
    if (!p || term == null) return null;
    // Both bounds are optional on a product — a null bound means "no limit
    // configured", never a limit of zero. Without the != null guard,
    // Number(null) coerces to 0 and every term/amount would incorrectly
    // fail the ">" check for a product with no configured maximum.
    const tenureUnit = getLoanTenureUnit(p.compoundingFreq);
    const unit = tenureUnit === 'DAYS' ? 'days' : tenureUnit === 'WEEKS' ? 'weeks' : 'months';
    if (p.minTenureMonths != null && term < Number(p.minTenureMonths)) return `Minimum ${p.minTenureMonths} ${unit} for this product.`;
    if (p.maxTenureMonths != null && term > Number(p.maxTenureMonths)) return `Maximum ${p.maxTenureMonths} ${unit} for this product.`;
    return null;
  }

  /** "₹min – ₹max", or a sensible fallback when either bound is unconfigured
   * (a product can legitimately have no min/max amount set). */
  formatAmountRange(min: number | null | undefined, max: number | null | undefined): string {
    const fmt = (n: number) => '₹' + Number(n).toLocaleString('en-US', { maximumFractionDigits: 0 });
    if (min != null && max != null) return `${fmt(min)} – ${fmt(max)}`;
    if (min != null) return `${fmt(min)}+`;
    if (max != null) return `Up to ${fmt(max)}`;
    return 'No limit';
  }

  /** Same fallback handling as formatAmountRange(), for tenure bounds.
   * `compoundingFreq` switches the unit to days/weeks for a DAILY/WEEKLY-
   * accrual loan product — see getLoanTenureUnit(). */
  formatTenureRange(min: number | null | undefined, max: number | null | undefined, compoundingFreq?: string | null): string {
    const tenureUnit = getLoanTenureUnit(compoundingFreq);
    const unit = this.translate.instant(
      tenureUnit === 'DAYS' ? 'BANK_DETAIL.PRODUCTS.METRICS.DAYS'
        : tenureUnit === 'WEEKS' ? 'BANK_DETAIL.PRODUCTS.METRICS.WEEKS'
        : 'BANK_DETAIL.PRODUCTS.METRICS.MONTHS',
    );
    if (min != null && max != null) return `${min}–${max} ${unit}`;
    if (min != null) return `${min}+ ${unit}`;
    if (max != null) return `Up to ${max} ${unit}`;
    return 'Flexible';
  }

  form = this.fb.group({
    productId:           [''],    // selected product (auto-fills below fields)
    accountType:         ['SAVINGS', Validators.required],
    accountSubtype:      [''],
    currency:            ['INR'],
    interestRate:        [null],
    interestRateType:    ['FIXED'],
    interestPayoutFreq:  ['QUARTERLY'],
    maturityDate:        [''],
    // The lump-sum principal funded in at opening — required for FD/RD (see
    // isFdOrRdProduct()/onProductSelect()'s conditional validators), optional
    // for every other type (still creatable at ₹0 and funded later, same as
    // before this field existed).
    openingDeposit:      [null],
    minimumBalance:      [0],
    dailyWithdrawalLimit:  [25000],
    atmDailyLimit:         [10000],
    onlineTxnDailyLimit:   [200000],
    overdraftLimit:        [null],
    riskCategory:          [''],
    openedAt:              [''],
    nomineeName:           [''],
    nomineeRelationship:   [''],
  });

  ngOnInit() {
    if (this.filterCategory) this.filterCat = this.filterCategory;
    this.loadAccounts();
    this.loadProducts();
    if (this.filterCategory === 'LOAN') this.loadLoanApplications();

    // Re-run the maturity preview as the teller edits the amount or either
    // date — debounced so it doesn't fire on every keystroke while typing
    // the deposit amount.
    this.maturityPreviewRequest$.pipe(debounceTime(400), takeUntil(this.destroy$))
      .subscribe(() => this.runMaturityPreview());
    ['openingDeposit', 'maturityDate', 'openedAt'].forEach((f) => {
      this.form.get(f)?.valueChanges.pipe(takeUntil(this.destroy$))
        .subscribe(() => this.maturityPreviewRequest$.next());
    });

    // Live: a transaction posted elsewhere (balance change) or an account
    // opened/closed elsewhere refreshes this customer's account cards.
    this.realtimeService.onResource(['accounts', 'transactions'])
      .pipe(debounceTime(500), takeUntil(this.destroy$))
      .subscribe((event) => {
        if (!event.branchId || event.branchId === this.branchId) this.loadAccounts();
      });

    // Live: a loan application this customer applied for gets approved/rejected/
    // disbursed elsewhere (e.g. from My Tasks) — refresh the applications list,
    // and the account list too since disbursement creates a new loan account.
    if (this.filterCategory === 'LOAN') {
      this.realtimeService.onResource('loans')
        .pipe(debounceTime(500), takeUntil(this.destroy$))
        .subscribe((event) => {
          if (!event.branchId || event.branchId === this.branchId) {
            this.loadLoanApplications();
            this.loadAccounts();
          }
        });
    }

    // Live: someone deactivates/deletes/edits an account product — usually a
    // platform template (bankId null, so every bank's branches are affected)
    // or this bank's own product — while a staff member has the "Open Account"
    // picker sitting open. Re-fetch immediately so a deactivated/deleted
    // product can't keep being offered (or silently used) after the fact.
    this.realtimeService.onResource('account-products')
      .pipe(debounceTime(500), takeUntil(this.destroy$))
      .subscribe((event) => {
        if (event.bankId && event.bankId !== this.bankId) return;
        this.loadProducts(true);
      });
  }
  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  loadAccounts() {
    this.loading.set(true);
    this.http.get<any>(`/banks/${this.bankId}/branches/${this.branchId}/customers/${this.customerId}/accounts`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.loading.set(false); this.cdr.detectChanges(); }))
      .subscribe({ next: (r) => { this.accounts.set(r.data ?? r ?? []); this.cdr.detectChanges(); } });
  }

  private readonly loanAccountTypes = [
    'HOME_LOAN','PERSONAL_LOAN','AUTO_LOAN','GOLD_LOAN','EDUCATION_LOAN','CASH_CREDIT','OVERDRAFT',
    'AGRICULTURE_LOAN','MICROFINANCE','CONSUMER_DURABLE_LOAN','TERM_LOAN','WORKING_CAPITAL',
    'TRADE_FINANCE','SYNDICATED_LOAN','BILL_DISCOUNTING','LOAN_AGAINST_DEPOSIT',
  ];

  isLoanAccountType(type: string): boolean {
    return this.loanAccountTypes.includes(type);
  }

  /** Returns accounts filtered by filterCategory (if set as Input), with
   * CLOSED accounts always sunk to the bottom — shared by both the Accounts
   * (deposit) and Loan Facilities tabs, so this one sort covers both.
   * Everything else keeps the backend's original order (a stable sort),
   * just with closed accounts no longer buried among still-relevant ones. */
  get displayAccounts(): any[] {
    const all = this.accounts();
    let filtered = all;
    if (this.filterCategory) {
      const cat = this.filterCategory.toUpperCase();
      if (cat === 'LOAN') filtered = all.filter((a: any) => this.isLoanAccountType(a.accountType));
      else if (cat === 'DEPOSIT') filtered = all.filter((a: any) => !this.isLoanAccountType(a.accountType));
    }
    return [...filtered].sort((a: any, b: any) => (a.status === 'CLOSED' ? 1 : 0) - (b.status === 'CLOSED' ? 1 : 0));
  }

  loadProducts(isLiveUpdate = false) {
    this.http.get<any>(`/banks/${this.bankId}/account-products?activeOnly=true`)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (r) => {
          this.products.set(r.data ?? r ?? []);
          // A live update landed while the picker was open with a product
          // already selected — if that product just dropped out of the
          // (still-active) list, it was deactivated/deleted out from under
          // the form. Don't let the user submit against it silently.
          const stillOffered = !this.selectedProduct
            || this.products().some((p: any) => p.id === this.selectedProduct.id);
          if (isLiveUpdate && this.selectedProduct && !stillOffered) {
            this.selectedProduct = null;
            this.form.patchValue({ productId: '' });
            this.msg.add({
              severity: 'warn', summary: 'Product No Longer Available',
              detail: 'The product you had selected was just deactivated or removed — please choose another.',
            });
          }
          this.cdr.detectChanges();
        },
      });
  }

  loadLoanApplications() {
    this.http.get<any>(`/loans/onboarding/search`, {
      params: { customerId: this.customerId, branchId: this.branchId },
    })
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (r: any) => {
          const apps = r.data ?? r ?? [];
          // A DISBURSED application already has a matching loan account card
          // below — and once that loan is later fully paid off and CLOSED,
          // it's still that same card (now showing CLOSED), never "in
          // progress" again. Excluding only DISBURSED left a settled loan
          // reappearing here after closure — CLOSED is a terminal status
          // just as much as DISBURSED is, just reached one step later.
          this.loanApplications.set(apps.filter((a: any) => a.status !== 'DISBURSED' && a.status !== 'CLOSED'));
          this.cdr.detectChanges();
        },
      });
  }

  openApplyLoanDialog() {
    this.loanForm.reset({ loanType: '', productId: null, requestedAmount: null, termInMonths: null, linkedDepositAccountId: null, notes: '' });
    this.selectedLoanProduct = null;
    this.loanSaveError = null;
    this.loadLoanProducts();
    this.showApplyLoanDialog = true;
  }

  isLoanFieldInvalid(field: string): boolean {
    const c = this.loanForm.get(field);
    return !!(c?.invalid && (c.dirty || c.touched));
  }

  submitLoanApplication() {
    if (this.loanForm.invalid || this.loanAmountRangeError || this.loanTermRangeError) {
      this.loanForm.markAllAsTouched();
      this.cdr.detectChanges();
      scrollToFirstInvalidField(document.body);
      return;
    }
    if (this.isLoanAgainstDeposit && !this.loanForm.get('linkedDepositAccountId')?.value) {
      this.loanSaveError = 'Select the Fixed/Recurring Deposit account securing this loan.';
      this.cdr.detectChanges();
      return;
    }

    this.isApplyingLoan = true;
    this.loanSaveError = null;
    const vals = this.loanForm.getRawValue();
    const payload = {
      loanType:        vals.loanType,
      productId:       vals.productId,
      requestedAmount: vals.requestedAmount,
      interestRate:    this.selectedLoanProduct?.interestRate,
      termInMonths:    vals.termInMonths,
      linkedDepositAccountId: vals.linkedDepositAccountId || undefined,
      notes:           vals.notes || undefined,
      customerId:      this.customerId,
      branchId:        this.branchId,
    };

    this.http.post(`/loans/onboarding/initiate`, payload)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isApplyingLoan = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (res: any) => {
          const status = res.status || res.data?.status;
          this.msg.add({
            severity: 'success',
            summary: this.translate.instant(status === 'APPROVED' ? 'LOAN_APPLICATION.TOASTS.AUTO_APPROVED' : 'LOAN_APPLICATION.TOASTS.APPLICATION_SUBMITTED'),
            detail: res.message || this.translate.instant(status === 'APPROVED' ? 'LOAN_APPLICATION.TOASTS.AUTO_APPROVED_DETAIL' : 'LOAN_APPLICATION.TOASTS.PENDING_DETAIL'),
          });
          this.showApplyLoanDialog = false;
          this.loadLoanApplications();
        },
        error: (err) => {
          const m = Array.isArray(err.error?.message) ? err.error.message[0] : err.error?.message;
          this.loanSaveError = m || this.translate.instant('LOAN_APPLICATION.TOASTS.SUBMIT_FAILED');
          this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: this.loanSaveError as string });
        },
      });
  }

  /** Product selected — auto-fill ALL account fields from the product config */
  onProductSelect(productId: string) {
    const product = this.products().find((p: any) => p.id === productId);
    this.selectedProduct = product ?? null;
    if (!product) return;

    // Auto-fill form with product values
    this.form.patchValue({
      productId:            productId,
      accountType:          product.accountType,
      accountSubtype:       product.accountSubtype ?? '',
      currency:             product.currency       ?? 'INR',
      interestRate:         product.interestRate,
      interestRateType:     product.interestRateType    ?? 'FIXED',
      interestPayoutFreq:   product.interestPayoutFreq  ?? 'QUARTERLY',
      minimumBalance:       product.minimumBalance      ?? 0,
      dailyWithdrawalLimit: product.dailyWithdrawalLimit ?? 25000,
      atmDailyLimit:        product.atmDailyLimit        ?? 10000,
      onlineTxnDailyLimit:  product.onlineTxnDailyLimit  ?? 200000,
      overdraftLimit:       product.overdraftLimit       ?? null,
    });

    // Auto-set maturity date if default tenure is configured
    if (product.defaultTenureMonths) {
      const maturity = new Date();
      maturity.setMonth(maturity.getMonth() + product.defaultTenureMonths);
      this.form.patchValue({ maturityDate: maturity.toISOString().split('T')[0] });
    }

    // Opening Deposit Amount — pre-filled with the product's configured
    // minimum (the customer can always deposit more, never less) and
    // required outright for FD/RD: mirrors AccountsService.create()'s server
    // -side gate exactly (RENEWABLE_DEPOSIT_TYPES), since a Fixed/Recurring
    // Deposit has no meaningful "open empty, fund later" state — the
    // principal IS the product. Every other type stays optional, same as
    // before this field existed.
    const depositCtrl = this.form.get('openingDeposit');
    depositCtrl?.patchValue(product.minimumOpeningAmount || null);
    const minOpen = Number(product.minimumOpeningAmount) || 0;
    depositCtrl?.setValidators(
      this.isFdOrRdProduct(product)
        ? [Validators.required, Validators.min(minOpen || 0.01)]
        : (minOpen > 0 ? [Validators.min(minOpen)] : []),
    );
    depositCtrl?.updateValueAndValidity();

    this.runMaturityPreview();
    this.cdr.detectChanges();
  }

  // ── Maturity preview (FD/RD only) ───────────────────────────────────────
  // Calls the exact same /account-products/simulate endpoint (backed by the
  // real computeDepositAccrual() the scheduled interest job and manual
  // "Calculate & Apply Interest" both use — see account-product-detail.
  // component.ts's identical pattern) so what the teller sees here is a real
  // preview, not a separately-hand-rolled formula that could silently drift
  // from what the account will actually earn.
  private maturityPreviewRequest$ = new Subject<void>();
  maturityPreview: any = null;
  maturityPreviewLoading = false;

  private runMaturityPreview() {
    const p = this.selectedProduct;
    const amount = Number(this.form.get('openingDeposit')?.value) || 0;
    const maturityDateStr = this.form.get('maturityDate')?.value;
    const openedAtStr = this.form.get('openedAt')?.value;

    if (!p || !this.isFdOrRdProduct(p) || amount <= 0 || !maturityDateStr || !openedAtStr) {
      this.maturityPreview = null;
      this.cdr.detectChanges();
      return;
    }

    // Same whole-months-between-dates derivation AccountsService.create()
    // uses to turn the chosen maturity DATE into the tenureMonths the
    // simulator needs — kept in lockstep so this preview always matches
    // what the real account will be opened with.
    const opened = new Date(openedAtStr);
    const maturity = new Date(maturityDateStr);
    const wholeMonths =
      (maturity.getFullYear() - opened.getFullYear()) * 12 +
      (maturity.getMonth() - opened.getMonth());
    const dayAdjustment = maturity.getDate() >= opened.getDate() ? 0 : -1;
    const tenureMonths = Math.max(1, Math.round(wholeMonths + dayAdjustment));

    this.maturityPreviewLoading = true;
    this.http.post<any>('/account-products/simulate', {
      category: 'DEPOSIT',
      principal: amount,
      annualRatePercent: Number(p.interestRate) || 0,
      compoundingFreq: p.compoundingFreq ?? null,
      payoutFreq: p.interestPayoutFreq ?? null,
      accrualTimingMode: p.accrualTimingMode || 'ROLLING_24H',
      tenureMonths,
    }).pipe(takeUntil(this.destroy$), finalize(() => { this.maturityPreviewLoading = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (res) => { this.maturityPreview = res; this.cdr.detectChanges(); },
        error: () => { this.maturityPreview = null; this.cdr.detectChanges(); },
      });
  }

  // Loan-category products are deliberately excluded here — every loan-type
  // account in this app is created exclusively via the loan application +
  // disbursement workflow (see Manage Loans), never by opening an account
  // directly. Showing them in this picker was dead-end UX: picking one would
  // open a zero-balance account with no interest accrual, no maker-checker
  // approval, and no connection to the actual loan machinery.
  getFilteredProducts(): any[] {
    const openable = this.products().filter((p: any) => p.productCategory !== 'LOAN');
    if (this.filterCat === 'ALL') return openable;
    return openable.filter((p: any) => p.productCategory === this.filterCat);
  }

  openCreateDialog() {
    this.editing        = null;
    this.selectedProduct = null;
    this.filterCat      = 'ALL';
    this.maturityPreview = null;
    // Opening date defaults to today (still freely editable) rather than
    // sitting blank — almost every account is opened the day it's created.
    this.form.reset({ riskCategory: '', openedAt: new Date().toISOString().split('T')[0] });
    this.form.get('accountType')?.enable();
    this.form.get('openingDeposit')?.clearValidators();
    this.form.get('openingDeposit')?.updateValueAndValidity();
    this.saveError = null;
    this.showFormDialog = true;
  }

  openEditDialog(acc: any) {
    this.editing         = acc;
    this.selectedProduct = null;
    this.form.patchValue({ ...acc });
    this.form.get('accountType')?.disable();
    this.saveError = null;
    this.showFormDialog = true;
  }

  openStatusDialog(acc: any) {
    this.selectedAccount = acc;
    this.newStatus    = acc.status;
    this.statusReason = acc.statusReasonCode ?? '';
    this.freezeRef    = acc.freezeReference  ?? '';
    this.showStatusDialog = true;
  }

  /**
   * Opens the account's own full detail page (Overview + Transactions tabs)
   * instead of the old cramped summary modal — carrying customerId along so
   * that page's "Back" link returns here, straight to the Accounts tab,
   * rather than a generic branch-wide accounts list. `from` mirrors
   * openLoanDetail()'s same reasoning below: without it the sidebar jumps to
   * "Accounts" (or "Banks") since neither route is nested under this page,
   * instead of staying on "Customers" where the click actually happened.
   * Forwards whatever `from` this customer-detail page was itself reached
   * with (e.g. '/customers' from the global Customers list) before falling
   * back to the hardcoded default — otherwise a customer opened from that
   * list would have its `from` silently overwritten here, jumping the
   * sidebar to "Banks" instead of staying on "Customers".
   */
  openDetail(acc: any) {
    const isBranchScoped = !!this.authService.getUserProfile()?.branchId;
    const path = isBranchScoped
      ? ['/branch/accounts', acc.id]
      : ['/banks', this.bankId, 'branches', this.branchId, 'accounts', acc.id];
    const from = this.route.snapshot.queryParams['from'] ?? (isBranchScoped ? '/branch/customers' : '/banks');
    this.router.navigate(path, { queryParams: { customerId: this.customerId, from } });
  }

  /** Loan applications route to a single global detail page (/loans/:id) —
   * no branch-scoped variant, since getLoanDetail() enforces row-level
   * tenant isolation server-side. That page shows the full status,
   * including exactly who it's currently pending approval with.
   * `from` mirrors this page's own sidebar highlight (Customers for a
   * branch-scoped viewer, Banks for the admin drill-down route this
   * component is also mounted under) so clicking through doesn't jump
   * the sidebar to "Loans" — matches the reverse link's convention in
   * loan-application-detail.component.ts's customerLinkQueryParams.
   * Forwards the incoming `from` first, same reasoning as openDetail() above. */
  openLoanDetail(app: any) {
    const isBranchScoped = !!this.authService.getUserProfile()?.branchId;
    const from = this.route.snapshot.queryParams['from'] ?? (isBranchScoped ? '/branch/customers' : '/banks');
    this.router.navigate(['/loans', app.id], { queryParams: { from } });
  }

  saveAccount() {
    if (this.form.invalid) { this.form.markAllAsTouched(); this.cdr.detectChanges(); scrollToFirstInvalidField(document.body); return; }
    this.saving.set(true);
    this.saveError = null;
    // productId and openingDeposit are only accepted on CREATE (UpdateAccountDto
    // whitelists neither — the product an account was opened against, and the
    // lump-sum it was funded with, are both immutable after opening, same as
    // accountType) — productId is what lets AccountProductsService refuse to
    // delete a product still in use by at least one open account.
    // forbidNonWhitelisted:true on the API rejects the PATCH outright if
    // either rides along, so both must be stripped before an edit request.
    const { productId, openingDeposit, ...val } = this.form.getRawValue();
    const createVal: any = { ...val, productId, openingDeposit };
    const base = `/banks/${this.bankId}/branches/${this.branchId}/customers/${this.customerId}/accounts`;

    const req = this.editing
      ? this.http.patch(`${base}/${this.editing.id}`, val)
      : this.http.post(base, createVal);

    req.pipe(takeUntil(this.destroy$), finalize(() => { this.saving.set(false); this.cdr.detectChanges(); }))
      .subscribe({
        next: (r: any) => {
          this.msg.add({ severity: 'success', summary: this.editing ? 'Updated' : 'Account Opened',
            detail: this.editing ? 'Account updated.' : `Account ${(r.data ?? r).accountNumber} opened.` });
          this.showFormDialog = false;
          this.loadAccounts();
        },
        error: (err) => {
          const m = Array.isArray(err.error?.message) ? err.error.message[0] : err.error?.message;
          const errorText: string = m || 'Operation failed.';
          this.saveError = errorText;
          this.msg.add({ severity: 'error', summary: 'Error', detail: errorText });
        },
      });
  }

  updateStatus() {
    if (!this.selectedAccount) return;
    this.saving.set(true);
    const payload = { status: this.newStatus, statusReasonCode: this.statusReason || null, freezeReference: this.freezeRef || null };
    this.http.patch(
      `/banks/${this.bankId}/branches/${this.branchId}/customers/${this.customerId}/accounts/${this.selectedAccount.id}/status`,
      payload
    ).pipe(takeUntil(this.destroy$), finalize(() => { this.saving.set(false); this.cdr.detectChanges(); }))
      .subscribe({
        next: () => {
          this.msg.add({ severity: 'success', summary: 'Status Updated', detail: `Account is now ${this.newStatus}.` });
          this.showStatusDialog = false;
          this.loadAccounts();
        },
        error: (err) => this.msg.add({ severity: 'error', summary: 'Error', detail: err?.error?.message || 'Operation failed. Please try again.' }),
      });
  }

  deleteAccount(acc: any) {
    this.deletingAccount = acc;
    this.showDeleteDialog = true;
    this.cdr.detectChanges();
  }

  executeDeleteAccount() {
    if (!this.deletingAccount) return;
    this.isDeleting = true;
    const acc = this.deletingAccount;
    this.http.delete(`/banks/${this.bankId}/branches/${this.branchId}/customers/${this.customerId}/accounts/${acc.id}`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isDeleting = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: () => {
          this.msg.add({ severity: 'success', summary: 'Deleted', detail: `Account ${acc.accountNumber} deleted.` });
          this.showDeleteDialog = false;
          this.deletingAccount = null;
          this.loadAccounts();
        },
        error: (err) => this.msg.add({ severity: 'error', summary: 'Error', detail: err?.error?.message || 'Operation failed. Please try again.' }),
      });
  }

  isInvalid(f: string) { const c = this.form.get(f); return !!(c?.invalid && (c.dirty || c.touched)); }

  getTypeLabel(type: string)  {
    const key = ACCOUNT_TYPES.find(t => t.value === type)?.label;
    return key ? this.translate.instant(key) : type;
  }

  getTypeIcon(type: string): string {
    const map: Record<string, string> = {
      SAVINGS: 'pi-wallet', SAVINGS_BASIC: 'pi-wallet', CURRENT: 'pi-building',
      FIXED_DEPOSIT: 'pi-lock', RECURRING_DEPOSIT: 'pi-calendar',
      NRE_SAVINGS: 'pi-globe', NRO_SAVINGS: 'pi-globe', SHARE: 'pi-percentage',
      CASH_CREDIT: 'pi-credit-card', OVERDRAFT: 'pi-arrows-h',
      HOME_LOAN: 'pi-home', PERSONAL_LOAN: 'pi-user', AUTO_LOAN: 'pi-car',
      GOLD_LOAN: 'pi-star', EDUCATION_LOAN: 'pi-book',
    };
    return map[type] ?? 'pi-wallet';
  }

  getTypeIconBg(type: string): string {
    const isLoan = ['HOME_LOAN','PERSONAL_LOAN','AUTO_LOAN','GOLD_LOAN','EDUCATION_LOAN','CASH_CREDIT','OVERDRAFT'].includes(type);
    const isDeposit = ['FIXED_DEPOSIT','RECURRING_DEPOSIT'].includes(type);
    const isNri  = ['NRE_SAVINGS','NRO_SAVINGS'].includes(type);
    const isShare = type === 'SHARE';
    if (isLoan)    return 'bg-red-50 dark:bg-red-900/30 text-red-600 dark:text-red-400';
    if (isDeposit) return 'bg-purple-50 dark:bg-purple-900/30 text-purple-600 dark:text-purple-400';
    if (isNri)     return 'bg-amber-50 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400';
    if (isShare)   return 'bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400';
    return 'bg-primary-50 dark:bg-primary-900/30 text-primary-600 dark:text-primary-400';
  }

}
