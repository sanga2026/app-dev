import { CustomFieldsInputsComponent } from '../../../../../../../shared/components/custom-fields/custom-fields-inputs/custom-fields-inputs.component';
import { activeDefs, buildCustomFieldsGroup, customFieldsPayload } from '../../../../../../../shared/components/custom-fields/custom-fields.util';
import { CustomFieldsService } from '../../../../../../../shared/services/custom-fields.service';
import { CustomFieldDefinition } from '../../../../../../../shared/models/custom-field.model';
import { Component, Input, OnInit, OnDestroy, inject, signal, ChangeDetectorRef, Output, EventEmitter } from '@angular/core';
import { scrollToFirstInvalidField } from '../../../../../../../core/utils/form-scroll.util';
import { CommonModule, DecimalPipe } from '@angular/common';
import { FormsModule, ReactiveFormsModule, FormBuilder, FormArray, FormGroup, Validators, AbstractControl } from '@angular/forms';
import { Router, ActivatedRoute } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { HttpClient } from '@angular/common/http';
import { Subject, EMPTY } from 'rxjs';
import { takeUntil, finalize, debounceTime, distinctUntilChanged, switchMap, catchError } from 'rxjs/operators';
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
import { TenureOrDateInputComponent } from '../../../../../../../shared/components/ui/tenure-or-date-input/tenure-or-date-input.component';
import { LoanGuarantorsInputComponent, mapGuarantorRowsForSubmit } from '../../../../../../../shared/components/ui/loan-guarantors-input/loan-guarantors-input.component';
import { AccountNomineesInputComponent, mapNomineeRowsForSubmit } from '../../../../../../../shared/components/ui/account-nominees-input/account-nominees-input.component';
import { AccrualScheduleComponent } from '../../../../../../../shared/components/ui/accrual-schedule/accrual-schedule.component';
import { BranchFundsPanelComponent, BranchFunds } from '../../../../../../../shared/components/ui/branch-funds-panel/branch-funds-panel.component';
import { LoanDeductionsInputComponent, collectDeductions, mapDeductionHeadOptions } from '../../../../../../../shared/components/ui/loan-deductions-input/loan-deductions-input.component';
import { enumSelectOptions } from '../../../../../../../shared/utils/select-options.util';
import { TimeAgoPipe } from '../../../../../../../shared/pipes/time-ago.pipe';

// ─── Types ─────────────────────────────────────────────────────────────────

import {
  ACCOUNT_TYPE_OPTIONS as ACCOUNT_TYPES,
  ACCOUNT_STATUS_OPTIONS as ACCOUNT_STATUSES,
  LOAN_TYPE_VALUES,
} from '../../../../../../../shared/constants/account-type-options.constant';
import { TransliterationService } from '../../../../../../../core/services/transliteration.service';
import { LocalizedNamePipe } from '../../../../../../../shared/pipes/localized-name.pipe';

const STATUS_BADGE: Record<string, string> = {
  ACTIVE: 'active', DORMANT: 'pending', INOPERATIVE: 'pending',
  FROZEN: 'rejected', BLOCKED: 'rejected', CLOSED: 'inactive',
  NPA: 'rejected', UNDER_LITIGATION: 'rejected',
};

const LOAN_APP_STATUS_BADGE: Record<string, string> = {
  PENDING: 'pending', APPROVED: 'active', REJECTED: 'rejected', DISBURSED: 'active',
};


/** How a card field's value should be rendered. */
export type CardFieldKind = 'money' | 'percent' | 'date' | 'text' | 'months';
export type CardFieldTone = 'default' | 'positive' | 'warn' | 'danger';
export interface CardField {
  labelKey: string;
  value: any;
  kind: CardFieldKind;
  tone: CardFieldTone;
  tooltipKey?: string;
  suffix?: string;
}

@Component({
  selector: 'app-customer-accounts',
  standalone: true,
  imports: [
    CustomFieldsInputsComponent,LocalizedNamePipe, CommonModule, FormsModule, ReactiveFormsModule, TranslateModule,
    TooltipModule, DecimalPipe,
    HasPermissionDirective, StatusBadgeComponent, EmptyStateComponent, LoadingSkeletonComponent,
    ConfirmModalComponent, ButtonComponent, ModalShellComponent, SearchSelectComponent, TenureOrDateInputComponent,
    LoanGuarantorsInputComponent, AccountNomineesInputComponent,
    LoanDeductionsInputComponent, BranchFundsPanelComponent,
    AccrualScheduleComponent,
    TimeAgoPipe,
  ],
  templateUrl: './customer-accounts.component.html',
})
export class CustomerAccountsComponent implements OnInit, OnDestroy {
  /** Supplies the script form of a nominee/guarantor name on submit, per
   *  this branch's data entry setting. */
  private readonly translit = inject(TransliterationService);

  @Input() bankId!: string;
  @Input() branchId!: string;
  /**
   * Optional in standalone mode — there the customer is picked inside the
   * form itself (see `standalone` below), so the host has no id to pass.
   */
  @Input() customerId = '';
  /**
   * Renders ONLY the create dialog — no header, no account list — and turns
   * the dialog's first step into a customer search.
   *
   * The branch-wide Accounts page used to answer "open an account" by
   * shipping staff off to a customer's profile to find the real form there.
   * This is that same form, hosted where the intent was expressed, so the
   * whole thing finishes in one modal. It reuses this component rather than
   * copying it because the form is not a form — it is product config panels,
   * a maturity simulator, per-period schedules and nominee rows, and a second
   * copy would drift from this one within a release.
   */
  @Input() standalone = false;
  /** Standalone hosts own the list being refreshed, so tell them. */
  /**
   * The account that was just opened.
   *
   * Emitted with the record rather than as a bare signal so a host can offer a
   * link straight to it. The dashboard shortcut needs that: it deliberately
   * does NOT navigate on success — a clerk opening an account for a queue of
   * members should land back where they were, with the new account one click
   * away if they want it.
   */
  @Output() accountCreated = new EventEmitter<any>();
  /** When set, pre-filters the account list and hides the category tabs (e.g. 'LOAN' for Loan Facilities tab) */
  @Input() filterCategory: string | null = null;

  private http = inject(HttpClient);
  private fb   = inject(FormBuilder);
  private customFieldsSvc = inject(CustomFieldsService);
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

  loanForm = this.fb.group({
    loanType:         ['', Validators.required],   // derived from the selected product, not user-editable
    productId:        [null as string | null, Validators.required],
    // Just a structural "must be positive" floor — the REAL minimum (which
    // varies per product, and may not exist at all) is enforced separately
    // by loanAmountRangeError/loanTermRangeError below. A hardcoded
    // Validators.min(1000)/min(6) here used to silently override a
    // product's own (possibly lower, or unconfigured) bounds.
    requestedAmount:  [null as number | null, [Validators.required, Validators.min(1)]],
    // Staff pick the repayment DUE DATE directly (dueDate, below) rather
    // than counting out days/weeks/months by hand — termInMonths is kept as
    // a real control (still what's validated against the product's
    // min/maxTenureMonths bounds and sent to the backend, unchanged) but is
    // now DERIVED from dueDate via syncTermFromDueDate(), never typed
    // directly. See that method's own doc comment for the conversion.
    termInMonths:     [null as number | null, [Validators.required, Validators.min(1)]],
    dueDate:          [null as string | null, Validators.required],
    linkedDepositAccountId: [null as string | null],
    notes:            [''],
    guarantors:       this.fb.array([]),
    // Amounts to hold back into the society's own heads (building fund,
    // welfare fund, ...). Optional — no validator, an empty array is the
    // normal case.
    deductions:       this.fb.array([]),
  });

  get loanGuarantorsArray(): FormArray {
    return this.loanForm.get('guarantors') as FormArray;
  }

  get loanDeductionsArray(): FormArray {
    return this.loanForm.get('deductions') as FormArray;
  }

  /** Today+1 in the yyyy-MM-dd shape a native `<input type="date">` needs for
   * its `min` — a due date has to be at least 1 day/week/month out, matching
   * termInMonths's own Validators.min(1). */
  get minDueDateIso(): string {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return d.toISOString().slice(0, 10);
  }

  /** Inverse of the old computedDueDate() math — converts the due date the
   * staff picked back into the product's actual tenure unit (days/weeks/
   * months, see getLoanTenureUnit()), which is what termInMonths has always
   * stored and what the backend validates/persists. DAYS/WEEKS convert
   * exactly; MONTHS rounds to the nearest whole calendar month (a due date
   * doesn't have to land on today's exact day-of-month) since the backend
   * only ever stores an integer term — this is purely staff-facing
   * convenience, the loan's real due date is still fixed authoritatively at
   * disbursement (see MakerCheckerService.disburseRequest()), exactly as
   * before this change. */
  private termFromDueDate(dueDateStr: string): number | null {
    const target = new Date(dueDateStr + 'T00:00:00');
    if (isNaN(target.getTime())) return null;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const diffDays = Math.round((target.getTime() - today.getTime()) / 86400000);
    if (diffDays <= 0) return null;
    if (this.loanTenureUnit === 'DAYS') return diffDays;
    if (this.loanTenureUnit === 'WEEKS') return Math.max(1, Math.round(diffDays / 7));
    let months = (target.getFullYear() - today.getFullYear()) * 12 + (target.getMonth() - today.getMonth());
    const dayDiff = target.getDate() - today.getDate();
    if (dayDiff > 15) months += 1;
    else if (dayDiff < -15) months -= 1;
    return Math.max(months, 1);
  }

  /** Wired to dueDate's valueChanges (ngOnInit) AND called again from
   * onLoanProductChange() — the unit (days/weeks/months) depends on the
   * selected product, so picking a product after already picking a date
   * must re-derive the term in the new unit, not leave a stale value from
   * whatever unit was active before. */
  private syncTermFromDueDate() {
    const dueDateStr = this.loanForm.get('dueDate')?.value;
    const term = dueDateStr ? this.termFromDueDate(dueDateStr) : null;
    this.loanForm.get('termInMonths')?.setValue(term, { emitEvent: false });
    // The term is what the projection is computed over, and it is derived
    // rather than typed — so the refresh hangs off here rather than off a
    // valueChanges subscription that would never fire (emitEvent: false).
    this.loanPreviewRequest$.next();
  }

  /** Staff-facing "≈ N days/weeks/months" caption under the due-date field —
   * the same figure now silently stored in termInMonths, just shown back so
   * they can sanity-check the date they picked against the product's
   * configured term range (loanTermRangeError shows the actual violation
   * message if it's out of bounds). */
  get approxTermLabel(): string | null {
    const term = this.loanForm.get('termInMonths')?.value;
    if (!term) return null;
    const unit = this.translate.instant(
      this.loanTenureUnit === 'DAYS' ? 'LOAN_APPLICATION.UNIT_DAYS'
        : this.loanTenureUnit === 'WEEKS' ? 'LOAN_APPLICATION.UNIT_WEEKS'
        : 'LOAN_APPLICATION.UNIT_MONTHS',
    );
    return this.translate.instant('LOAN_APPLICATION.APPROX_TERM_LABEL', { term, unit });
  }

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

  // What the branch has to lend with, and which heads a deduction may credit.
  // One call, opened with the Apply for Loan dialog.
  loanFunds: BranchFunds | null = null;
  loanFundsLoading = false;
  loanDeductionHeadOptions: SearchSelectOption[] = [];

  /**
   * The branch's position and the postable heads.
   *
   * Failure is deliberately silent: this is context around the application,
   * and losing it must never stop staff raising one. Both rules are enforced
   * at the API regardless of what this returned — and at application time the
   * funds figure is only a heads-up anyway, since the amount that finally
   * matters is the one approved.
   */
  private loadLoanFundingContext() {
    if (!this.bankId || !this.branchId) return;
    this.loanFundsLoading = true;
    this.http.get<any>(`/banks/${this.bankId}/branches/${this.branchId}/loans/funding-context`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.loanFundsLoading = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => {
          const data = r.data ?? r;
          this.loanFunds = data.funds ?? null;
          this.loanDeductionHeadOptions = mapDeductionHeadOptions(
            data.deductionHeads,
            this.translate.currentLang,
          );
        },
        error: () => { this.loanFunds = null; this.loanDeductionHeadOptions = []; },
      });
  }

  /** Product selected — this is the sole source of loanType/interestRate; the
   * bank's configured products are the only loan types offered, and their
   * amount/tenure bounds are enforced authoritatively by the backend too. */
  /** Wired to the `productId` control's own valueChanges (ngOnInit) — the
   * search-select already writes productId itself via its ControlValueAccessor,
   * so this only ever derives the REST of the form from whichever product
   * that resolved to; patching productId again here would re-fire this same
   * subscription; { emitEvent: false } on the other fields prevents that. */
  onLoanProductChange(productId: string | null) {
    const product = productId ? this.loanProducts.find((p) => p.id === productId) : null;
    this.selectedLoanProduct = product ?? null;
    if (!product) return;
    // accountType (PERSONAL_LOAN/HOME_LOAN/LOAN_AGAINST_DEPOSIT/etc.) is what
    // the backend actually persists as loanType — matches productCode for a
    // product with no subtype, but productCode can carry a "_2" suffix for a
    // second product under the same base type, which wouldn't translate.
    this.loanForm.patchValue({ loanType: product.accountType, linkedDepositAccountId: null }, { emitEvent: false });
    // The tenure unit (days/weeks/months) depends on THIS product's own
    // accrual frequency — re-derive termInMonths from whatever due date is
    // already picked, in the new unit, rather than leaving a stale value.
    this.syncTermFromDueDate();
    this.cdr.detectChanges();
  }

  /** Loan Product as a search-with-suggestions field (see SearchSelectComponent)
   * instead of a scrolling list of cards — that list had its own nested
   * `max-h-52 overflow-y-auto` scroll region distinct from the rest of the
   * modal's, the exact "two scrollbars" complaint this replaces. Packs the
   * same at-a-glance info the old card showed (type badge, rate, amount
   * range) into the suggestion row's sublabel. */
  get loanProductOptions(): SearchSelectOption[] {
    return this.loanProducts.map((p) => ({
      value: p.id,
      label: p.productName,
      sublabel: `${this.translate.instant('DROPDOWN_VALUES.LOAN_TYPES.' + p.accountType)} · ${p.interestRate}% p.a. · ${this.formatAmountRange(p.minLoanAmount, p.maxLoanAmount)}`,
    }));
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

  /** What the branch chose to hold back into its own heads, on top of the
   *  product's own processing fee and share credit. */
  computedDeductionTotal(): number {
    return Number(
      this.loanDeductionsArray.controls
        .reduce((sum, c) => sum + (Number(c.get('amount')?.value) || 0), 0)
        .toFixed(2),
    );
  }

  computedNetToWallet(): number {
    const amount = Number(this.loanForm.get('requestedAmount')?.value) || 0;
    return Number(
      (amount - this.computedProcessingFee() - this.computedShareCredit() - this.computedDeductionTotal()).toFixed(2),
    );
  }

  /** Everything the product itself holds back — what the deductions editor
   *  has to add to its own rows to show the true net. */
  get loanOtherHeldBack(): number {
    return this.computedProcessingFee() + this.computedShareCredit();
  }

  onLoanDeductionsChanged() {
    this.cdr.detectChanges();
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
    if (max != null) return this.translate.instant('COMMON.LIMITS.UP_TO', { max: fmt(max) });
    return this.translate.instant('COMMON.LIMITS.NONE');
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
    // PIGMY only — the agent who calls on this depositor. Whitelisted on the
    // API's UPDATE DTO as well as create, because getRawValue() carries every
    // control into the edit PATCH and forbidNonWhitelisted would reject a
    // field the update DTO had never heard of.
    // Required only for a pigmy account (see setAgentRequired).
    agentUserId:         [null, (c: AbstractControl) => (this.agentRequired && !c.value ? { required: true } : null)],
    minimumBalance:      [0],
    dailyWithdrawalLimit:  [25000],
    atmDailyLimit:         [10000],
    onlineTxnDailyLimit:   [200000],
    overdraftLimit:        [null],
    openedAt:              [''],
    // One row per nominee (First/Middle/Last name + optional phone +
    // mandatory relationship) — see app-account-nominees-input, which owns
    // the row shape and its validators. Replaced the old single
    // nomineeName/nomineeRelationship pair when accounts moved to the
    // multi-nominee AccountNomineeEntity model.
    nominees:              this.fb.array([]),
  });

  get accountNomineesArray(): FormArray {
    return this.form.get('nominees') as FormArray;
  }

  // -- Standalone customer picker -----------------------------------------
  // Mirrors the New Loan Application modal's step 1 exactly, so the two
  // "create something for a customer" flows behave identically.
  pickedCustomer: any = null;
  customerQuery = '';
  customerResults: any[] = [];
  searchingCustomers = false;
  private customerSearch$ = new Subject<string>();

  /** The bound @Input when hosted on a customer's profile; the picked one
   *  when standalone. Every request that needs a customer reads this. */
  get activeCustomerId(): string {
    return this.customerId || this.pickedCustomer?.id || '';
  }

  onCustomerSearch(q: string) { this.customerSearch$.next(q); }

  // -- Open Account checks ------------------------------------------------
  // Asked as the customer and the product are picked, so a refusal shows
  // under the right box instead of at Save. If the check can't be made
  // (no internet, a server hiccup) nothing is shown and Save decides.
  openBlocks: { field: string; message: string }[] = [];
  openNotes: { field: string; message: string }[] = [];
  checkingOpen = false;
  private openCheckSeq = 0;

  openBlocksFor(field: string) { return this.openBlocks.filter((b) => b.field === field); }
  openNotesFor(field: string) { return this.openNotes.filter((b) => b.field === field); }

  runOpenCheck() {
    const customerId = this.activeCustomerId;
    if (this.editing || !customerId || !this.bankId || !this.branchId) return;
    const productId = this.form.get('productId')?.value || undefined;
    const seq = ++this.openCheckSeq;
    this.checkingOpen = true;
    this.http.post<any>(`/banks/${this.bankId}/branches/${this.branchId}/accounts/open-check`,
      productId ? { customerId, productId } : { customerId })
      .pipe(takeUntil(this.destroy$), finalize(() => { if (seq === this.openCheckSeq) { this.checkingOpen = false; this.cdr.detectChanges(); } }))
      .subscribe({
        next: (r) => {
          if (seq !== this.openCheckSeq) return;
          this.openBlocks = r?.data?.conflicts ?? [];
          this.openNotes = r?.data?.notes ?? [];
        },
        error: () => { if (seq === this.openCheckSeq) { this.openBlocks = []; this.openNotes = []; } },
      });
  }

  private clearOpenChecks() { this.openCheckSeq++; this.openBlocks = []; this.openNotes = []; this.checkingOpen = false; }

  selectCustomer(c: any) {
    this.pickedCustomer = c;
    this.customerResults = [];
    this.customerQuery = '';
    this.clearOpenChecks();
    this.runOpenCheck();
    // Products are branch-scoped, not customer-scoped, so they are already
    // loaded - nothing to re-fetch when the customer changes.
    this.cdr.detectChanges();
  }

  clearCustomer() {
    this.pickedCustomer = null;
    this.clearOpenChecks();
    this.selectedProduct = null;
    this.maturityPreview = null;
    this.form.reset({ openedAt: new Date().toISOString().split('T')[0] });
    this.accountNomineesArray.clear();
    this.saveError = null;
    this.cdr.detectChanges();
  }

  ngOnInit() {
    // Every name typed in this tab (nominees, guarantors) belongs to this branch.
    this.translit.useBranch(this.branchId);
    // Standalone renders no list, so loading one would be pure waste. Products
    // are still needed - they drive the form itself.
    if (!this.standalone) {
      this.loadAccounts();
      if (this.filterCategory === 'LOAN') this.loadLoanApplications();
    }
    this.loadProducts();

    if (this.standalone) {
      this.customerSearch$.pipe(
        debounceTime(300),
        distinctUntilChanged(),
        takeUntil(this.destroy$),
        switchMap((q) => {
          if (!q || q.trim().length < 2) {
            this.customerResults = [];
            this.searchingCustomers = false;
            this.cdr.detectChanges();
            return EMPTY;
          }
          this.searchingCustomers = true;
          this.cdr.detectChanges();
          return this.http.get<any>(
            `/banks/${this.bankId}/branches/${this.branchId}/customers`,
            { params: { search: q.trim(), limit: 10 } },
          ).pipe(catchError(() => EMPTY));
        }),
      ).subscribe({
        next: (r: any) => {
          this.customerResults = r?.data ?? r ?? [];
          this.searchingCustomers = false;
          this.cdr.detectChanges();
        },
      });
    }

    // Re-run the maturity preview as the teller edits the amount or either
    // date — debounced so it doesn't fire on every keystroke while typing
    // the deposit amount.
    this.maturityPreviewRequest$.pipe(debounceTime(400), takeUntil(this.destroy$))
      .subscribe(() => this.runMaturityPreview());
    // Same debounce for the loan side, so typing an amount doesn't fire a
    // request per keystroke.
    this.loanPreviewRequest$.pipe(debounceTime(400), takeUntil(this.destroy$))
      .subscribe(() => this.runLoanPreview());
    ['openingDeposit', 'maturityDate', 'openedAt'].forEach((f) => {
      this.form.get(f)?.valueChanges.pipe(takeUntil(this.destroy$))
        .subscribe(() => this.maturityPreviewRequest$.next());
    });

    // Staff pick a due date, not a raw term — see syncTermFromDueDate()'s
    // own doc comment for why termInMonths is derived rather than typed.
    this.loanForm.get('dueDate')?.valueChanges.pipe(takeUntil(this.destroy$))
      .subscribe(() => { this.syncTermFromDueDate(); this.cdr.detectChanges(); });
    // Loan Product is now a search-select (formControlName="productId"),
    // which writes the control directly — this is what actually drives
    // onLoanProductChange()'s side effects (loanType, term re-derivation)
    // now that there's no per-card (click) handler to call it from.
    this.loanForm.get('productId')?.valueChanges.pipe(takeUntil(this.destroy$))
      .subscribe((id) => { this.onLoanProductChange(id); this.loanPreviewRequest$.next(); });
    this.loanForm.get('requestedAmount')?.valueChanges.pipe(takeUntil(this.destroy$))
      .subscribe(() => this.loanPreviewRequest$.next());
    // Account Product (deposit-open form) is now a search-select too — same
    // reasoning, drives onProductSelect()'s side effects (auto-filling every
    // product-derived field) now that there's no per-card (click) handler.
    this.form.get('productId')?.valueChanges.pipe(takeUntil(this.destroy$))
      .subscribe((id) => this.onProductSelect(id));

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
    this.http.get<any>(`/banks/${this.bankId}/branches/${this.branchId}/customers/${this.activeCustomerId}/accounts`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.loading.set(false); this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => {
          // Card fields are derived once here, not from a template method call:
          // *ngFor over a method would rebuild every card's array on every
          // change-detection pass and hand Angular a new object identity each
          // time, defeating trackBy and re-rendering rows that never changed.
          const rows = (r.data ?? r ?? []).map((a: any) => ({ ...a, _cardFields: this.buildCardFields(a) }));
          this.accounts.set(rows);
          this.cdr.detectChanges();
        },
      });
  }


  /**
   * One row of the card's key-details grid. Kept as data rather than a wall of
   * *ngIf'd <div>s in the template because the interesting part of this screen
   * IS the per-type choice of what to show — that decision is legible here and
   * was not legible spread across a dozen template conditions.
   */
  private field(
    labelKey: string,
    value: any,
    kind: CardFieldKind,
    opts: { tone?: CardFieldTone; tooltipKey?: string; suffix?: string } = {},
  ): CardField | null {
    if (value === null || value === undefined || value === '') return null;
    // A zero rate, zero fee or zero balance carries no information on a summary
    // card — omit the row rather than printing a misleading "₹0.00" / "0% p.a."
    // that reads as a real, configured figure.
    if ((kind === 'money' || kind === 'percent') && !(Number(value) > 0)) return null;
    return { labelKey, value, kind, tone: opts.tone ?? 'default', tooltipKey: opts.tooltipKey, suffix: opts.suffix };
  }

  /**
   * The key details shown on one account card, chosen by account type.
   *
   * Every account type answers a different question, so a single shared field
   * list served none of them well: a Fixed Deposit is about when it matures and
   * for how much, a Savings account about what rate it earns and when interest
   * lands, a Current account about its overdraft headroom, a loan about EMI,
   * due date and how much is left to pay. Anything with no value to show is
   * dropped rather than rendered as a dash, and the lifecycle row in the
   * template (opened / last activity / nominee) always renders underneath, so a
   * card is never empty even for a type with nothing type-specific to say.
   */
  buildCardFields(acc: any): CardField[] {
    const f = (k: string, v: any, kind: CardFieldKind, o?: any) => this.field(k, v, kind, o);
    const out: (CardField | null)[] = [];
    const open = acc.status !== 'CLOSED';
    const payout = frequencyLabel(acc.product?.interestPayoutFreq || acc.interestPayoutFreq, this.translate);
    const compounding = frequencyLabel(acc.product?.compoundingFreq || acc.compoundingFreq, this.translate);

    if (this.isLoanAccountType(acc.accountType)) {
      // Deliberately the four figures that answer "what does this loan cost and
      // where is it up to", and nothing else. EMI, processing fee, penal rate
      // and lender revenue all live on the account detail page — on a summary
      // tile they pushed the numbers that matter below a fold of noise.
      out.push(
        f('ACCOUNTS.INTEREST_RATE', acc.interestRate, 'percent'),
        f('ACCOUNTS.DUE_DATE', acc.dueDate, 'date', {
          tone: acc.isOverdue ? 'danger' : 'default',
          suffix: acc.isOverdue ? this.translate.instant('ACCOUNTS.OVERDUE_SUFFIX') : '',
        }),
        f('ACCOUNTS.CARD.PRINCIPAL_OUTSTANDING', acc.principalOutstanding, 'money'),
        // Sits directly beside Principal Left so the headline Outstanding
        // figure explains itself: principal + this = what is actually owed.
        // Without it the total silently exceeds the principal and reads like
        // an error to anyone checking the arithmetic.
        f('ACCOUNTS.CARD.INTEREST_ACCRUED', acc.interestOutstanding, 'money',
          { tone: 'warn', tooltipKey: 'ACCOUNTS.CARD.INTEREST_ACCRUED_TOOLTIP' }),
        f('GLOBAL_ACCOUNTING.TABLE.REPAID_SHORT', acc.totalRepaid, 'money'),
      );
      return out.filter(Boolean) as CardField[];
    }

    switch (acc.accountType) {
      case 'FIXED_DEPOSIT':
      case 'RECURRING_DEPOSIT':
        out.push(
          f('ACCOUNTS.INTEREST_RATE', acc.interestRate, 'percent'),
          f('ACCOUNTS.MATURITY', acc.maturityDate, 'date'),
          f('ACCOUNTS.CARD.TENURE', acc.tenureMonths, 'months'),
          f(acc.status === 'CLOSED'
              ? 'ACCOUNT_DETAIL.DEPOSIT_EARNINGS.FINAL_PAYOUT_LABEL'
              : 'ACCOUNT_DETAIL.DEPOSIT_EARNINGS.MATURITY_AMOUNT_LABEL',
            acc.maturityAmount, 'money'),
          f('ACCOUNTS.CARD.INTEREST_CREDITED', acc.interestEarned, 'money',
            { tone: 'positive', tooltipKey: 'ACCOUNTS.CARD.INTEREST_CREDITED_TOOLTIP' }),
          open ? f('ACCOUNTS.CARD.ACCRUED', acc.accruedInterest, 'money',
            { tone: 'warn', tooltipKey: 'ACCOUNTS.CARD.ACCRUED_TOOLTIP' }) : null,
          f('ACCOUNTS.CARD.PAYOUT_FREQ', payout, 'text'),
          f('ACCOUNTS.CARD.COMPOUNDING', compounding, 'text'),
          f('ACCOUNTS.CARD.LAST_INTEREST', acc.lastInterestAppliedDate, 'date'),
          f('ACCOUNTS.MIN_OPENING', acc.minimumOpeningAmount, 'money'),
        );
        break;

      case 'CURRENT':
        // A current account earns nothing, so its whole story is headroom and
        // operating limits — which is exactly what was missing from the tile.
        out.push(
          f('ACCOUNTS.CARD.OVERDRAFT_LIMIT', acc.overdraftLimit, 'money'),
          f('ACCOUNTS.MIN_BALANCE', acc.minimumBalance, 'money'),
          f('ACCOUNTS.CARD.MAX_BALANCE', acc.maximumBalance, 'money'),
          f('ACCOUNTS.CARD.DAILY_WITHDRAWAL', acc.dailyWithdrawalLimit, 'money'),
          f('ACCOUNTS.CARD.ATM_LIMIT', acc.atmDailyLimit, 'money'),
          f('ACCOUNTS.CARD.ONLINE_LIMIT', acc.onlineTxnDailyLimit, 'money'),
        );
        break;

      case 'SHARE':
        // A share account has no rate, maturity or accrual — its value IS the
        // balance. Deliberately NOT showing interest payout frequency here:
        // the column carries a non-null default (QUARTERLY) that this account
        // type never acts on, so rendering it would state something untrue.
        // What is real is the holding's own operating configuration.
        out.push(
          f('ACCOUNTS.CARD.PLEDGED', acc.lienAmount, 'money', { tone: 'warn', tooltipKey: 'ACCOUNTS.CARD.PLEDGED_TOOLTIP' }),
          f('ACCOUNTS.MIN_OPENING', acc.minimumOpeningAmount, 'money'),
          f('ACCOUNTS.MIN_BALANCE', acc.minimumBalance, 'money'),
          f('ACCOUNTS.CARD.MAX_BALANCE', acc.maximumBalance, 'money'),
          f('ACCOUNTS.CARD.DAILY_WITHDRAWAL', acc.dailyWithdrawalLimit, 'money'),
        );
        break;

      default:
        // Savings and its variants (basic / NRE / NRO).
        out.push(
          f('ACCOUNTS.INTEREST_RATE', acc.interestRate, 'percent'),
          f('ACCOUNTS.CARD.INTEREST_CREDITED', acc.interestEarned, 'money',
            { tone: 'positive', tooltipKey: 'ACCOUNTS.CARD.INTEREST_CREDITED_TOOLTIP' }),
          open ? f('ACCOUNTS.CARD.ACCRUED', acc.accruedInterest, 'money',
            { tone: 'warn', tooltipKey: 'ACCOUNTS.CARD.ACCRUED_TOOLTIP' }) : null,
          open ? f('ACCOUNTS.CARD.NEXT_INTEREST', acc.nextAccrualAt, 'date') : null,
          f('ACCOUNTS.CARD.LAST_INTEREST', acc.lastInterestAppliedDate, 'date'),
          f('ACCOUNTS.CARD.PAYOUT_FREQ', payout, 'text'),
          f('ACCOUNTS.MIN_BALANCE', acc.minimumBalance, 'money'),
          f('ACCOUNTS.CARD.OVERDRAFT_LIMIT', acc.overdraftLimit, 'money'),
          f('ACCOUNTS.CARD.DAILY_WITHDRAWAL', acc.dailyWithdrawalLimit, 'money'),
          f('ACCOUNTS.CARD.ATM_LIMIT', acc.atmDailyLimit, 'money'),
        );
        break;
    }
    return out.filter(Boolean) as CardField[];
  }

  /** Tailwind classes for a field's tone — kept out of the template so the
   *  value cell stays one expression instead of four class bindings. */
  fieldToneClass(tone: CardFieldTone | undefined): string {
    switch (tone) {
      case 'positive': return 'text-emerald-600 dark:text-emerald-400 font-bold';
      case 'warn':     return 'text-amber-600 dark:text-amber-400 font-bold';
      case 'danger':   return 'text-red-500 dark:text-red-400 font-bold';
      default:         return 'text-slate-800 dark:text-slate-200';
    }
  }

  /** Delegates to the single shared LOAN_TYPE_VALUES list (account-type-
   * options.constant.ts) instead of a hand-duplicated copy — this file used
   * to carry its own, and a SECOND, incomplete copy in getTypeIconBg()
   * below (missing 9 of the 16 loan types), so a loan account of one of
   * those types silently got the deposit background color there. */
  isLoanAccountType(type: string): boolean {
    return LOAN_TYPE_VALUES.includes(type);
  }

  /**
   * Ordering rank for the account lists: live accounts first, then anything
   * needing attention, then finished ones.
   *
   *   0  ACTIVE      — the accounts someone actually came here to work with
   *   1  everything else (FROZEN, BLOCKED, DORMANT, INOPERATIVE, NPA,
   *      UNDER_LITIGATION) — still open, but not transactable; they matter,
   *      so they sit above closed rather than being buried with them
   *   2  CLOSED      — historical record only
   *
   * This used to sink only CLOSED, which left a BLOCKED account sorting above
   * two perfectly good ACTIVE ones purely because it was opened most recently.
   */
  private statusRank(status: string): number {
    if (status === 'ACTIVE') return 0;
    if (status === 'CLOSED') return 2;
    return 1;
  }

  /** Returns accounts filtered by filterCategory (if set as Input), ordered
   * active -> other open -> closed. Shared by both the Accounts (deposit) and
   * Loan Facilities tabs, so this one sort covers loan and non-loan alike.
   * Within a rank the backend's own order is preserved (Array#sort is stable),
   * so newest-first still holds among equally-relevant accounts. */
  get displayAccounts(): any[] {
    const all = this.accounts();
    let filtered = all;
    if (this.filterCategory) {
      const cat = this.filterCategory.toUpperCase();
      if (cat === 'LOAN') filtered = all.filter((a: any) => this.isLoanAccountType(a.accountType));
      else if (cat === 'DEPOSIT') filtered = all.filter((a: any) => !this.isLoanAccountType(a.accountType));
    }
    return [...filtered].sort(
      (a: any, b: any) => this.statusRank(a.status) - this.statusRank(b.status),
    );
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
              severity: 'warn', summary: this.translate.instant('CUSTOMER_ACCOUNTS.TOAST.PRODUCT_GONE_TITLE'),
              detail: this.translate.instant('CUSTOMER_ACCOUNTS.TOAST.PRODUCT_GONE'),
            });
          }
          this.cdr.detectChanges();
        },
      });
  }

  loadLoanApplications() {
    this.http.get<any>(`/loans/onboarding/search`, {
      params: { customerId: this.activeCustomerId, branchId: this.branchId },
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
          // WITHDRAWN joins DISBURSED/CLOSED as "no longer in flight". It is
          // still reachable from the loans list, where it can be resubmitted;
          // leaving it on the customer's live panel would read as an
          // application still going through, which is the opposite of what
          // withdrawing it meant.
          this.loanApplications.set(apps.filter(
            (a: any) => a.status !== 'DISBURSED' && a.status !== 'CLOSED' && a.status !== 'WITHDRAWN'));
          this.cdr.detectChanges();
        },
      });
  }

  /**
   * Is the branch short for the amount currently typed?
   *
   * Drives the banner pinned at the top of the application form. The same
   * figures already appear in the funds panel further down, but that panel is
   * below the guarantor and deduction sections on a long scrolling form — far
   * enough that a clerk can fill the whole thing in without ever seeing it.
   */
  get loanFundsShort(): boolean {
    const requested = Number(this.loanForm?.get('requestedAmount')?.value ?? 0);
    // What is free to lend: loan money still waiting in savings is spoken for.
    const available = Number(this.loanFunds?.free ?? this.loanFunds?.total ?? 0);
    return !!this.loanFunds && requested > 0 && requested > available + 0.005;
  }

  // ── The bank's own custom fields (new accounts and loan applications) ──
  accountCustomDefs: CustomFieldDefinition[] = [];
  accountCustomGroup: FormGroup | null = null;
  loanCustomDefs: CustomFieldDefinition[] = [];
  loanCustomGroup: FormGroup | null = null;

  private loadCustomFieldsFor(kind: 'ACCOUNT' | 'LOAN') {
    this.customFieldsSvc.getAll(kind).pipe(takeUntil(this.destroy$)).subscribe({
      next: (defs) => {
        const list = activeDefs((defs ?? []).filter((d) => d.bankId === null || d.bankId === this.bankId));
        const group = list.length ? buildCustomFieldsGroup(this.fb, list) : null;
        if (kind === 'ACCOUNT') { this.accountCustomDefs = list; this.accountCustomGroup = group; }
        else { this.loanCustomDefs = list; this.loanCustomGroup = group; }
        this.cdr.detectChanges();
      },
      error: () => {
        if (kind === 'ACCOUNT') { this.accountCustomDefs = []; this.accountCustomGroup = null; }
        else { this.loanCustomDefs = []; this.loanCustomGroup = null; }
      },
    });
  }

  /** False (and shows the errors) when a custom field is not right yet. */
  private customFieldsReady(group: FormGroup | null, setError: (m: string) => void): boolean {
    if (!group || group.valid) return true;
    group.markAllAsTouched();
    setError(this.translate.instant('CUSTOM_FIELD_INPUTS.FIX_ERRORS'));
    this.cdr.detectChanges();
    return false;
  }

  openApplyLoanDialog() {
    this.loadCustomFieldsFor('LOAN');
    this.loanForm.reset({ loanType: '', productId: null, requestedAmount: null, termInMonths: null, dueDate: null, linkedDepositAccountId: null, notes: '' });
    this.loanGuarantorsArray.clear();
    this.loanDeductionsArray.clear();
    this.selectedLoanProduct = null;
    this.loanSaveError = null;
    this.loadLoanProducts();
    this.loadLoanFundingContext();
    this.showApplyLoanDialog = true;
  }

  /** Whether this product needs a collecting agent at all. */
  get isPigmyProduct(): boolean {
    return this.selectedProduct?.accountType === 'PIGMY'
      || this.form.get('accountType')?.value === 'PIGMY';
  }

  agents = signal<any[]>([]);

  /**
   * Who can collect: active staff at this branch.
   *
   * Loaded only when a pigmy product is chosen — every other account opening
   * would be paying for a user lookup it never shows.
   */
  private loadAgents() {
    if (this.agents().length || !this.branchId) return;
    // Only staff who can be an agent: active, in this branch, and their role
    // can take collections. The server checks the same rule on save.
    this.http.get<any>(`/banks/${this.bankId}/pigmy/agents?branchId=${this.branchId}`)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (r) => {
          const rows = r?.data ?? [];
          this.agents.set(Array.isArray(rows) ? rows : []);
          this.cdr.detectChanges();
        },
        error: () => this.agents.set([]),
      });
  }

  /** A pigmy account must have a collecting agent; the server checks too. */
  private agentRequired = false;
  private setAgentRequired(on: boolean) {
    this.agentRequired = on;
    this.form.get('agentUserId')?.updateValueAndValidity({ emitEvent: false });
  }

  get agentOptions(): SearchSelectOption[] {
    return this.agents().map((u: any) => ({
      value: u.id,
      label: u.name,
      sublabel: u.roleName ?? u.username ?? '',
    }));
  }

  /** Nominees are optional for every account type since 2026-12-23. */
  get isNomineeRequired(): boolean {
    return false;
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
    // Surety/guarantors — mandatory unless the loan is secured by a linked
    // deposit (its own lien already covers the exposure). Mirrors the
    // server-side validateGuarantors() check in LoanOnboardingController —
    // this is only a client-side pre-check so staff catch it before the
    // round-trip, never the actual gate.
    if (this.loanGuarantorsArray.invalid) {
      this.loanGuarantorsArray.markAllAsTouched();
      this.loanSaveError = 'Complete every guarantor field before submitting.';
      this.cdr.detectChanges();
      return;
    }
    if (!this.isLoanAgainstDeposit && this.loanGuarantorsArray.length === 0) {
      this.loanSaveError = 'At least one guarantor is required for this loan.';
      this.cdr.detectChanges();
      return;
    }
    const guarantorTotal = this.loanGuarantorsArray.controls
      .reduce((sum, c) => sum + (Number(c.get('guaranteedAmount')?.value) || 0), 0);
    if (
      !this.isLoanAgainstDeposit &&
      this.loanGuarantorsArray.length > 0 &&
      Math.abs(guarantorTotal - Number(this.loanForm.get('requestedAmount')?.value)) > 0.01
    ) {
      this.loanSaveError = 'Guarantor amounts must add up to the requested amount.';
      this.cdr.detectChanges();
      return;
    }

    // Deductions — a pre-check only, mirroring resolveLoanDeductions() on the
    // server so staff catch it before the round-trip, never the actual gate.
    if (this.loanDeductionsArray.invalid) {
      this.loanDeductionsArray.markAllAsTouched();
      this.loanSaveError = this.translate.instant('LOAN_APPLICATION.DEDUCTIONS.INCOMPLETE_ROW');
      this.cdr.detectChanges();
      return;
    }
    if (this.computedNetToWallet() < 0) {
      this.loanSaveError = this.translate.instant('LOAN_APPLICATION.DEDUCTIONS.OVERDRAWN');
      this.cdr.detectChanges();
      return;
    }

    if (!this.customFieldsReady(this.loanCustomGroup, (m) => (this.loanSaveError = m))) return;
    this.isApplyingLoan = true;
    this.loanSaveError = null;
    const vals = this.loanForm.getRawValue();
    const loanCustom = this.loanCustomGroup ? customFieldsPayload(this.loanCustomDefs, this.loanCustomGroup.getRawValue()) : {};
    const payload = {
      ...(Object.keys(loanCustom).length ? { customFields: loanCustom } : {}),
      loanType:        vals.loanType,
      productId:       vals.productId,
      requestedAmount: vals.requestedAmount,
      interestRate:    this.selectedLoanProduct?.interestRate,
      termInMonths:    vals.termInMonths,
      linkedDepositAccountId: vals.linkedDepositAccountId || undefined,
      notes:           vals.notes || undefined,
      customerId:      this.activeCustomerId,
      branchId:        this.branchId,
      guarantors:      vals.guarantors?.length ? mapGuarantorRowsForSubmit(vals.guarantors, this.translit) : undefined,
      // Omitted rather than sent empty: at application time an empty list
      // carries no instruction, and the DTO treats the field as optional.
      deductions:      collectDeductions(this.loanDeductionsArray).length
        ? collectDeductions(this.loanDeductionsArray)
        : undefined,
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

  /** Product selected — auto-fill ALL account fields from the product config.
   * Wired to the `productId` control's own valueChanges (ngOnInit) — the
   * search-select already writes productId itself via its
   * ControlValueAccessor, so this only ever derives the REST of the form;
   * patching productId again here would re-fire this same subscription. */
  onProductSelect(productId: string | null) {
    const product = productId ? this.products().find((p: any) => p.id === productId) : null;
    this.selectedProduct = product ?? null;
    // Product rules (duplicate, senior/NRI only, minimum) depend on the pick.
    this.runOpenCheck();
    if (!product) return;

    // Auto-fill form with product values
    this.form.patchValue({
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

    // A pigmy needs somebody to collect it; nothing else does.
    this.setAgentRequired(product.accountType === 'PIGMY');
    if (product.accountType === 'PIGMY') {
      this.loadAgents();
    } else if (this.form.get('agentUserId')?.value) {
      // Switching away from pigmy must not smuggle a stale agent onto a
      // savings account.
      this.form.patchValue({ agentUserId: null }, { emitEvent: false });
    }

    // Maturity date's own default-tenure seed is handled by
    // app-tenure-or-date-input itself now (via [initialDurationValue] bound
    // to selectedProduct.defaultTenureMonths in the template) — it lands in
    // DURATION mode showing "12 Months" rather than a pre-computed absolute
    // date, matching the "Default Tenure: 12 Months" hint shown right above it.
    // That seed is a UX convenience only, though — a product with no
    // defaultTenureMonths configured leaves the field genuinely blank, and
    // nothing was ever enforcing it couldn't be submitted that way: an
    // FD/RD account has no meaningful "no maturity" state (the whole
    // renewal/maturity-tracking system depends on it), yet unlike
    // openingDeposit right below, maturityDate never got the same
    // mandatory-for-FD/RD validator. Mirrors that exact pattern now.
    const maturityCtrl = this.form.get('maturityDate');
    maturityCtrl?.setValidators(this.isFdOrRdProduct(product) ? [Validators.required] : []);
    maturityCtrl?.updateValueAndValidity();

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

    // Nominee — mandatory for personal deposit/share holdings (see
    // NOMINEE_REQUIRED_TYPES's own doc comment). "At least one nominee row"
    // is enforced server-side (AccountsService.create()) and mirrored in the
    // UI by app-account-nominees-input's own [mandatory] messaging plus
    // saveAccount()'s pre-submit check — there's no single control to hang a
    // Validators.required on any more, since the rule is about the ARRAY's
    // length, not one field's value. Seeds one blank row the moment a
    // nominee-requiring product is picked, so staff always have somewhere to
    // type rather than having to find "Add Nominee" first.

    this.runMaturityPreview();
    this.cdr.detectChanges();
  }

  /**
   * The unit the schedule actually steps in. For a deposit that is the
   * COMPOUNDING frequency — the walk accrues on compounding boundaries, not on
   * payout ones — falling back to payout only when no compounding frequency is
   * configured, which is exactly the fallback the backend applies.
   */
  scheduleUnitLabel(p: any): string {
    // SIMPLE interest never compounds, so the walk steps on the PAYOUT
    // frequency — using compoundingFreq there labelled the column with a unit
    // the rows were not actually stepping in.
    const freq = (p?.interestCalculationMethod === 'SIMPLE'
      ? (p?.interestPayoutFreq || p?.compoundingFreq)
      : (p?.compoundingFreq || p?.interestPayoutFreq)) || null;
    if (!freq) return '';
    const map: Record<string, string> = {
      DAILY: 'DAY', WEEKLY: 'WEEK', MONTHLY: 'MONTH',
      QUARTERLY: 'QUARTER', HALF_YEARLY: 'HALF-YEAR', YEARLY: 'YEAR',
    };
    const unit = map[freq];
    return unit ? this.translate.instant('ACCRUAL_SCHEDULE.UNITS.' + unit) : '';
  }

  /** "6 – 60 months", or one-sided when only one bound is configured. */
  tenureRangeLabel(p: any): string | null {
    const min = Number(p?.minTenureMonths) || 0;
    const max = Number(p?.maxTenureMonths) || 0;
    const unit = this.translate.instant('COMMON.MISC.MONTHS_UNIT');
    if (min && max) return `${min} – ${max} ${unit}`;
    if (min) return `${this.translate.instant('ACCOUNTS.MIN_PREFIX')} ${min} ${unit}`;
    if (max) return `${this.translate.instant('ACCOUNTS.MAX_PREFIX')} ${max} ${unit}`;
    return null;
  }

  /** The non-maintenance penalty in the form it will actually be charged. */
  penaltyLabel(p: any): string | null {
    const type = p?.penaltyChargeType;
    const value = Number(p?.penaltyChargeValue) || 0;
    if (!type || type === 'NONE' || value <= 0) return null;
    return type === 'PERCENTAGE' ? `${value}% ${this.translate.instant('ACCOUNTS.OF_SHORTFALL')}` : `₹${value}`;
  }

  // ── Loan projection ─────────────────────────────────────────────────────
  // The lending mirror of runMaturityPreview(): the same
  // /account-products/simulate endpoint, category LOAN, so what a maker sees
  // before submitting is produced by the very accrual engine that will run on
  // the disbursed loan. Read-only — every input is the product's own
  // configuration plus the amount and due date already on the form.
  loanPreview: any = null;
  loanPreviewLoading = false;
  /** Term the projection was computed over, stated rather than inferred. */
  loanSimTenureMonths: number | null = null;

  private runLoanPreview() {
    const p = this.selectedLoanProduct;
    const amount = Number(this.loanForm.get('requestedAmount')?.value) || 0;
    const months = Number(this.loanForm.get('termInMonths')?.value) || 0;

    if (!p || amount <= 0 || months <= 0) {
      this.loanPreview = null;
      this.loanSimTenureMonths = null;
      this.cdr.detectChanges();
      return;
    }

    this.loanSimTenureMonths = months;
    this.loanPreviewLoading = true;
    this.http.post<any>('/account-products/simulate', {
      category: 'LOAN',
      principal: amount,
      annualRatePercent: Number(p.interestRate) || 0,
      accrualFrequency: p.compoundingFreq ?? 'MONTHLY',
      accrualTimingMode: p.accrualTimingMode || 'ROLLING_24H',
      penalInterestRate: p.penalInterestRate ?? null,
      tenureMonths: months,
      foreclosureChargePercent: p.foreclosureChargePercent ?? null,
      processingFeeType: p.processingFeeType ?? null,
      processingFeeValue: p.processingFeeValue ?? null,
      shareCreditType: p.shareCreditType ?? null,
      shareCreditValue: p.shareCreditValue ?? null,
      // Same omission the deposit preview had: without this a SIMPLE-interest
      // loan product would be quoted on the simulator's COMPOUND default.
      interestCalculationMethod: p.interestCalculationMethod ?? undefined,
    }).pipe(takeUntil(this.destroy$), finalize(() => { this.loanPreviewLoading = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (res) => { this.loanPreview = res; this.cdr.detectChanges(); },
        error: () => { this.loanPreview = null; this.cdr.detectChanges(); },
      });
  }

  /** The unit the loan's TERM is expressed in for this product (days, weeks
   *  or months) — the same derivation approxTermLabel() uses. Hardcoding
   *  "months" mislabelled a 6-DAY term on a days-based product as 6 months. */
  get loanTermUnitLabel(): string {
    return this.translate.instant(
      this.loanTenureUnit === 'DAYS' ? 'LOAN_APPLICATION.UNIT_DAYS'
        : this.loanTenureUnit === 'WEEKS' ? 'LOAN_APPLICATION.UNIT_WEEKS'
        : 'LOAN_APPLICATION.UNIT_MONTHS',
    );
  }

  /**
   * What the borrower owes if they repay ON TIME.
   *
   * The API's `totalPayableToClose` is NOT this figure — it is the position at
   * `closureDays` (30 by default), i.e. a month PAST the due date, penalty
   * included. Showing it under a "total to repay by <due date>" heading
   * overstated the cost of repaying on time by the whole penalty run, which is
   * exactly the wrong way for a quote to be wrong.
   *
   * The honest on-time figure is the walk's own Due Date milestone — the last
   * row that is not past due.
   */
  get loanOnTime(): { interest: number; total: number; date: any } | null {
    const rows = this.loanPreview?.accrualOverTime as any[] | undefined;
    if (!rows?.length) return null;
    const dueRow =
      rows.find((r) => /due date/i.test(r.label || '')) ??
      [...rows].reverse().find((r) => !r.pastDue);
    if (!dueRow) return null;
    return {
      interest: Number(dueRow.interest) || 0,
      total: Number(dueRow.total) || 0,
      date: dueRow.date ?? this.loanPreview?.dueDate,
    };
  }

  /** The cost of running late, stated separately from the on-time figure
   *  instead of silently replacing it. Null when the product has no penal
   *  rate, since then there is no different outcome to warn about. */
  get loanIfLate(): { days: number; penalty: number; total: number } | null {
    const lp = this.loanPreview;
    const onTime = this.loanOnTime;
    if (!lp || !onTime) return null;
    const penalty = Number(lp.closurePenalty) || 0;
    const total = Number(lp.totalPayableToClose) || 0;
    if (penalty <= 0 || total <= onTime.total) return null;
    return { days: Number(lp.closureDays) || 0, penalty, total };
  }

  /** The unit a LOAN schedule steps in — its accrual frequency. */
  loanScheduleUnitLabel(p: any): string {
    const freq = p?.compoundingFreq || null;
    if (!freq) return '';
    const map: Record<string, string> = {
      DAILY: 'DAY', WEEKLY: 'WEEK', MONTHLY: 'MONTH',
      QUARTERLY: 'QUARTER', HALF_YEARLY: 'HALF-YEAR', YEARLY: 'YEAR',
    };
    const unit = map[freq];
    return unit ? this.translate.instant('ACCRUAL_SCHEDULE.UNITS.' + unit) : '';
  }

  // ── Maturity preview (FD/RD only) ───────────────────────────────────────
  // Calls the exact same /account-products/simulate endpoint (backed by the
  // real computeDepositAccrual() the scheduled interest job and manual
  // "Calculate & Apply Interest" both use — see account-product-detail.
  // component.ts's identical pattern) so what the teller sees here is a real
  // preview, not a separately-hand-rolled formula that could silently drift
  // from what the account will actually earn.
  private loanPreviewRequest$ = new Subject<void>();
  private maturityPreviewRequest$ = new Subject<void>();
  maturityPreview: any = null;
  maturityPreviewLoading = false;

  /** Tenure the projection was actually computed over, so the panel can state
   *  it rather than leaving the teller to infer it from two dates. Set by
   *  runMaturityPreview() from the same whole-months derivation the backend
   *  uses when it opens the account. */
  simTenureMonths: number | null = null;

  private runMaturityPreview() {
    const p = this.selectedProduct;
    const amount = Number(this.form.get('openingDeposit')?.value) || 0;
    const maturityDateStr = this.form.get('maturityDate')?.value;
    const openedAtStr = this.form.get('openedAt')?.value;

    if (!p || !this.isFdOrRdProduct(p) || amount <= 0 || !maturityDateStr || !openedAtStr) {
      this.maturityPreview = null;
      this.simTenureMonths = null;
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

    this.simTenureMonths = tenureMonths;
    this.maturityPreviewLoading = true;
    this.http.post<any>('/account-products/simulate', {
      category: 'DEPOSIT',
      principal: amount,
      annualRatePercent: Number(p.interestRate) || 0,
      compoundingFreq: p.compoundingFreq ?? null,
      payoutFreq: p.interestPayoutFreq ?? null,
      accrualTimingMode: p.accrualTimingMode || 'ROLLING_24H',
      // Was omitted, so the simulator fell back to its COMPOUND default and a
      // SIMPLE-interest product previewed a maturity figure the account would
      // never actually reach. The whole point of this panel is that it matches
      // what gets opened, so the product's own method has to be sent.
      interestCalculationMethod: p.interestCalculationMethod ?? undefined,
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
  /**
   * The products this form can actually open.
   *
   * Loans are excluded deliberately: a loan is not opened by filling in a
   * form. It goes through a loan application — approval, guarantors,
   * disbursement — and listing one here would let a clerk create loan money
   * without any of it. See switchToLoanApplication() for where they are sent
   * instead.
   */
  getFilteredProducts(): any[] {
    return this.products().filter((p: any) => p.productCategory !== 'LOAN');
  }

  /** Does this bank offer loans at all? Drives the hint, so a society with no
   *  loan products is not told about a flow it does not use. */
  get hasLoanProducts(): boolean {
    return this.products().some((p: any) => p.productCategory === 'LOAN');
  }

  /**
   * Swap the account form for the loan application, keeping the customer.
   *
   * The clerk has already said who this is for; making them pick again would
   * be the sort of small re-work that makes a counter queue longer.
   */
  switchToLoanApplication(): void {
    if (!this.activeCustomerId) return;
    this.showFormDialog = false;
    this.openApplyLoanDialog();
    this.cdr.detectChanges();
  }

  /** Account Product as a search-with-suggestions field — see
   * customer-accounts.component.ts's loanProductOptions getter (same file,
   * loan-application form) for why this replaced a scrolling card list. */
  get productOptions(): SearchSelectOption[] {
    return this.getFilteredProducts().map((p) => ({
      value: p.id,
      label: p.productName,
      sublabel: [
        this.getTypeLabel(p.accountType),
        p.interestRate ? `${p.interestRate}% p.a.` : null,
        p.minimumBalance > 0 ? `MAB ₹${Number(p.minimumBalance).toLocaleString('en-IN')}` : null,
      ].filter(Boolean).join(' · '),
    }));
  }

  openCreateDialog() {
    this.loadCustomFieldsFor('ACCOUNT');
    this.editing        = null;
    this.selectedProduct = null;
    this.maturityPreview = null;
    // Opening date defaults to today (still freely editable) rather than
    // sitting blank — almost every account is opened the day it's created.
    this.form.reset({ openedAt: new Date().toISOString().split('T')[0] });
    this.setAgentRequired(false);
    this.form.get('accountType')?.enable();
    this.form.get('openingDeposit')?.clearValidators();
    this.form.get('openingDeposit')?.updateValueAndValidity();
    this.form.get('maturityDate')?.clearValidators();
    this.form.get('maturityDate')?.updateValueAndValidity();
    // form.reset() leaves a FormArray's existing rows in place (it only
    // resets their VALUES) — clear it outright so a second "Open Account"
    // never opens carrying the previous account's nominee rows.
    this.accountNomineesArray.clear();
    this.saveError = null;
    // Standalone reopens at step 1 - a stale customer from the previous
    // open would silently target the wrong person.
    if (this.standalone) {
      this.pickedCustomer = null;
      this.customerQuery = '';
      this.customerResults = [];
    }
    // Nominee names follow this branch's data entry setting.
    this.translit.useBranch(this.branchId);
    this.showFormDialog = true;
    this.clearOpenChecks();
    // On a customer's page the customer is known: check them straight away.
    if (!this.standalone) this.runOpenCheck();
  }

  openEditDialog(acc: any) {
    this.editing         = acc;
    this.selectedProduct = null;
    this.form.patchValue({ ...acc });
    this.form.get('accountType')?.disable();
    // A pigmy account's collecting agent can be changed here (not removed).
    this.setAgentRequired(acc.accountType === 'PIGMY');
    if (acc.accountType === 'PIGMY') this.loadAgents();
    this.saveError = null;
    this.translit.useBranch(this.branchId);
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
    this.router.navigate(path, { queryParams: { customerId: this.activeCustomerId, from } });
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
    // Mirrors AccountsService.create()'s own server-side gate so staff see
    // the problem before submitting — the array's LENGTH is the rule here,
    // which no per-control Validators.required can express (see
    // onProductSelect()'s own comment).
    if (!this.editing && this.isNomineeRequired && this.accountNomineesArray.length === 0) {
      this.saveError = this.translate.instant('ACCOUNTS.NOMINEES.MANDATORY_ERROR');
      this.cdr.detectChanges();
      return;
    }
    // Shares must total exactly 100% — mirrors
    // AccountsService.assertNomineeSharesTotal100(), same as the loan form
    // pre-checks guarantor amounts against the requested amount.
    if (!this.editing && this.accountNomineesArray.length > 0) {
      const total = this.accountNomineesArray.getRawValue()
        .reduce((sum: number, n: any) => sum + (Number(n.sharePercentage) || 0), 0);
      if (Math.abs(total - 100) > 0.01) {
        this.saveError = this.translate.instant(
          total < 100 ? 'ACCOUNTS.NOMINEES.SHARE_SHORTFALL' : 'ACCOUNTS.NOMINEES.SHARE_EXCESS',
          { amount: Math.abs(100 - total).toFixed(2) },
        );
        this.cdr.detectChanges();
        return;
      }
    }
    if (!this.editing && !this.customFieldsReady(this.accountCustomGroup, (m) => (this.saveError = m))) return;
    this.saving.set(true);
    this.saveError = null;
    // productId and openingDeposit are only accepted on CREATE (UpdateAccountDto
    // whitelists neither — the product an account was opened against, and the
    // lump-sum it was funded with, are both immutable after opening, same as
    // accountType) — productId is what lets AccountProductsService refuse to
    // delete a product still in use by at least one open account.
    // forbidNonWhitelisted:true on the API rejects the PATCH outright if
    // either rides along, so both must be stripped before an edit request.
    // `nominees` is create-only too — editing an existing account's nominee
    // list goes through its own dedicated PATCH .../nominees endpoint (same
    // separation guarantors have from loan-terms edits), and UpdateAccountDto
    // doesn't whitelist it, so it must be stripped from an edit request.
    const { productId, openingDeposit, nominees, ...val } = this.form.getRawValue();
    const createVal: any = { ...val, productId, openingDeposit };
    if (Array.isArray(nominees) && nominees.length) {
      createVal.nominees = mapNomineeRowsForSubmit(nominees, this.translit);
    }
    if (this.accountCustomGroup) {
      const cf = customFieldsPayload(this.accountCustomDefs, this.accountCustomGroup.getRawValue());
      if (Object.keys(cf).length) createVal.customFields = cf;
    }
    const base = `/banks/${this.bankId}/branches/${this.branchId}/customers/${this.activeCustomerId}/accounts`;

    // The type, currency and opening date are fixed once an account is
    // open; UpdateAccountDto does not accept them and forbidNonWhitelisted
    // refused the whole edit while they rode along (every edit failed).
    const { accountType, currency, openedAt, ...editVal } = val;
    const req = this.editing
      ? this.http.patch(`${base}/${this.editing.id}`, editVal)
      : this.http.post(base, createVal);

    req.pipe(takeUntil(this.destroy$), finalize(() => { this.saving.set(false); this.cdr.detectChanges(); }))
      .subscribe({
        next: (r: any) => {
          const openedAccount = r.data ?? r;
          // Saved on this PC (no internet): the offline banner already showed
          // the temporary receipt; the account is opened when the line returns.
          if (!r?.offline) this.msg.add({
            severity: 'success',
            summary: this.translate.instant(
              this.editing ? 'ACCOUNTS.TOASTS.UPDATED_TITLE' : 'ACCOUNTS.TOASTS.OPENED_TITLE'),
            detail: this.editing
              ? this.translate.instant('ACCOUNTS.TOASTS.UPDATED_DETAIL')
              : this.translate.instant('ACCOUNTS.TOASTS.OPENED_DETAIL',
                  { number: openedAccount.accountNumber }),
          });
          this.showFormDialog = false;
          if (this.standalone) {
            this.pickedCustomer = null;
            this.accountCreated.emit(r.data ?? r);
          } else {
            this.loadAccounts();
          }
        },
        error: (err) => {
          const m = Array.isArray(err.error?.message) ? err.error.message[0] : err.error?.message;
          const errorText: string = m || this.translate.instant('COMMON.ERRORS.GENERIC');
          this.saveError = errorText;
          this.msg.add({
            severity: 'error',
            summary: this.translate.instant('COMMON.ERROR'),
            detail: errorText,
          });
        },
      });
  }

  updateStatus() {
    if (!this.selectedAccount) return;
    this.saving.set(true);
    const payload = { status: this.newStatus, statusReasonCode: this.statusReason || null, freezeReference: this.freezeRef || null };
    this.http.patch(
      `/banks/${this.bankId}/branches/${this.branchId}/customers/${this.activeCustomerId}/accounts/${this.selectedAccount.id}/status`,
      payload
    ).pipe(takeUntil(this.destroy$), finalize(() => { this.saving.set(false); this.cdr.detectChanges(); }))
      .subscribe({
        next: () => {
          this.msg.add({ severity: 'success', summary: this.translate.instant('CUSTOMER_ACCOUNTS.TOAST.STATUS_TITLE'), detail: this.translate.instant('CUSTOMER_ACCOUNTS.TOAST.STATUS', { status: this.translate.instant('DROPDOWN_VALUES.ACCOUNT_STATUSES.' + this.newStatus) }) });
          this.showStatusDialog = false;
          this.loadAccounts();
        },
        error: (err) => this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.TOAST.ERROR'), detail: err?.error?.message || this.translate.instant('COMMON.TOAST.TRY_AGAIN') }),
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
    this.http.delete(`/banks/${this.bankId}/branches/${this.branchId}/customers/${this.activeCustomerId}/accounts/${acc.id}`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isDeleting = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: () => {
          this.msg.add({ severity: 'success', summary: this.translate.instant('COMMON.TOAST.DELETED'), detail: this.translate.instant('CUSTOMER_ACCOUNTS.TOAST.DELETED', { number: acc.accountNumber }) });
          this.showDeleteDialog = false;
          this.deletingAccount = null;
          this.loadAccounts();
        },
        error: (err) => this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.TOAST.ERROR'), detail: err?.error?.message || this.translate.instant('COMMON.TOAST.TRY_AGAIN') }),
      });
  }

  isInvalid(f: string) { const c = this.form.get(f); return !!(c?.invalid && (c.dirty || c.touched)); }

  /** Every loan reads simply "Loan": the stand-in enum a loan product
   *  resolves to says nothing true about the society's own product, whose
   *  name is shown above this. Deposits keep their distinct names. */
  getTypeLabel(type: string)  {
    if (LOAN_TYPE_VALUES.includes(type)) {
      return this.translate.instant('BANK_ACCOUNT_PRODUCTS.WIZARD.CATEGORIES.LOAN');
    }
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
    const isLoan = this.isLoanAccountType(type);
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
