import { Component, OnInit, OnDestroy, inject, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Subject } from 'rxjs';
import { takeUntil, finalize, debounceTime } from 'rxjs/operators';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { AuthService } from '../../auth/auth.service';
import { readListFilters, writeListFilters } from '../../../core/utils/list-filter-sync.util';
import { RealtimeService } from '../../../core/services/realtime.service';
import { HasPermissionDirective } from '../../../shared/directives/has-permission.directive';
import { InfiniteScrollDirective } from '../../../shared/directives/infinite-scroll.directive';
import { RecordCountComponent } from '../../../shared/components/ui/record-count/record-count.component';
import { LoadingSkeletonComponent } from '../../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { QuickTransactionModalComponent, TxnType } from '../quick-actions/quick-transaction-modal.component';
import { BackButtonComponent } from '../../../shared/components/ui/back-button/back-button.component';
import { LoanSettleModalComponent } from '../../../shared/components/modals/loan-settle-modal/loan-settle-modal.component';
import { LoanRepaymentModalComponent } from '../../../shared/components/modals/loan-repayment-modal/loan-repayment-modal.component';
import { InterestApplyModalComponent } from '../../../shared/components/modals/interest-apply-modal/interest-apply-modal.component';
import { timeUntil } from '../../../shared/utils/format.util';
import { ReportDownloadMenuComponent } from '../../../shared/components/ui/report-download-menu/report-download-menu.component';

const ACCOUNT_STATUSES = [
  { value: 'ACTIVE',           label: 'Active' },
  { value: 'DORMANT',          label: 'Dormant' },
  { value: 'INOPERATIVE',      label: 'Inoperative' },
  { value: 'FROZEN',           label: 'Frozen' },
  { value: 'BLOCKED',          label: 'Blocked' },
  { value: 'CLOSED',           label: 'Closed' },
  { value: 'NPA',              label: 'NPA' },
  { value: 'UNDER_LITIGATION', label: 'Under Litigation' },
];

// Valid, translatable status-change reason codes — stored verbatim in
// account.statusReasonCode. "OTHER" is a UI-only sentinel: picking it swaps
// in a free-text field so an edge case not covered here still has a home,
// without letting every reason devolve into untyped free text.
const STATUS_REASON_CODES = [
  'CUSTOMER_REQUEST', 'COURT_ORDER', 'AML_FLAG', 'KYC_NON_COMPLIANCE',
  'DORMANCY', 'FRAUD_SUSPECTED', 'DECEASED', 'REGULATORY_HOLD',
  'DUPLICATE_ACCOUNT', 'BRANCH_CLOSURE', 'REACTIVATION',
];

// Mirrors the backend's PASSBOOK_ELIGIBLE_ACCOUNT_TYPES (report.util.ts) —
// a passbook only exists for a running deposit/current-type account in real
// banking, never a Fixed Deposit or a loan (those get a Statement instead).
// UI-only gating for menu tidiness; the backend enforces the real guard.
const PASSBOOK_ELIGIBLE_ACCOUNT_TYPES = [
  'SAVINGS', 'SAVINGS_BASIC', 'NRE_SAVINGS', 'NRO_SAVINGS', 'CURRENT', 'RECURRING_DEPOSIT', 'CASH_CREDIT', 'OVERDRAFT',
];

@Component({
  selector: 'app-account-detail',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, HasPermissionDirective, InfiniteScrollDirective, LoadingSkeletonComponent, QuickTransactionModalComponent, BackButtonComponent, LoanSettleModalComponent, LoanRepaymentModalComponent, InterestApplyModalComponent, RecordCountComponent, ReportDownloadMenuComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './account-detail.component.html',
})
export class AccountDetailComponent implements OnInit, OnDestroy {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private authService = inject(AuthService);
  private http = inject(HttpClient);
  private realtimeService = inject(RealtimeService);
  private translate = inject(TranslateService);
  readonly cdr = inject(ChangeDetectorRef);
  private destroy$ = new Subject<void>();
  readonly timeUntil = timeUntil;

  /** 'ROLLING_24H' / 'CALENDAR_BOUNDARY' -> the same human labels used on
   * the account product form — see accrual-period.util.ts (backend) for
   * the full rationale of what these mean. */
  accrualTimingModeLabel(mode: string | null | undefined): string | null {
    if (mode === 'CALENDAR_BOUNDARY') return 'Calendar Boundary';
    if (mode === 'ROLLING_24H') return 'Full Period (Rolling)';
    return null;
  }

  bankId = ''; branchId = ''; accountId = '';
  /** Set only when reached from a customer's own Accounts tab — drives the Back link. */
  customerId: string | null = null;
  viewerIsBranchScoped = false;
  account: any = null;
  loading = true;
  activeTab: 'OVERVIEW' | 'TRANSACTIONS' = 'OVERVIEW';

  transactions: any[] = [];
  txnTotal = 0;
  txnOffset = 0;
  readonly txnLimit = 20;
  txnLoading = false;

  showTxnModal = false;
  activeTxnType: TxnType = 'CREDIT';

  readonly accountStatuses = ACCOUNT_STATUSES;
  readonly statusReasonCodes = STATUS_REASON_CODES;
  showStatusDialog = false;
  newStatus    = 'ACTIVE';
  /** Drives the dropdown; 'OTHER' reveals the free-text field below it. */
  reasonOption = '';
  statusReason = '';
  freezeRef    = '';
  statusSaving = false;
  statusError: string | null = null;

  showRenewDialog = false;
  renewInterestRate: number | null = null;
  renewTenureMonths: number | null = null;
  /** Optional convenience delta added on top of the account's current rate —
   * lets branch staff either keep the same rate (leave at 0) or bump it,
   * without doing the addition by hand. Purely a UI helper: submitRenew()
   * always sends the final renewInterestRate value, which staff can still
   * edit directly regardless of this field. */
  renewRateIncrease: number | null = null;
  renewSaving = false;
  renewError: string | null = null;

  showCloseAccountModal = false;
  closeAccountSaving = false;
  closeAccountError: string | null = null;

  openCloseAccountModal() {
    this.closeAccountError = null;
    this.showCloseAccountModal = true;
  }

  /** Same endpoint Manage Status uses (status: CLOSED) — the backend is the
   * real authority on the zero-balance rule; this modal's own balance check
   * is just a proactive UI shortcut, not a substitute for it. */
  confirmCloseAccount() {
    if (this.closeAccountSaving || Number(this.account?.availableBalance) > 0) return;
    this.closeAccountSaving = true;
    this.closeAccountError = null;
    this.http.patch(
      `/banks/${this.bankId}/branches/${this.branchId}/customers/${this.account.customerId}/accounts/${this.accountId}/status`,
      { status: 'CLOSED' },
    ).pipe(takeUntil(this.destroy$), finalize(() => { this.closeAccountSaving = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: () => {
          this.showCloseAccountModal = false;
          this.load();
        },
        error: (err) => {
          const m = Array.isArray(err.error?.message) ? err.error.message[0] : err.error?.message;
          this.closeAccountError = m || 'Could not close this account.';
          this.cdr.detectChanges();
        },
      });
  }

  onReasonChange(value: string) {
    this.statusReason = value === 'OTHER' ? '' : value;
  }

  setTab(tab: 'OVERVIEW' | 'TRANSACTIONS') {
    this.activeTab = tab;
    writeListFilters(this.router, this.route, { tab });
  }

  ngOnInit() {
    const viewerProfile = this.authService.getUserProfile();
    this.viewerIsBranchScoped = !!viewerProfile?.branchId;

    // Same layered resolution CustomerDetailComponent uses: an admin-path
    // route segment wins, then a query param (how we get here from a
    // customer's own Accounts tab), then the viewer's own bank/branch as a
    // safe default for the branch-scoped self-service route (which has
    // neither — /branch/accounts/:accountId — since a branch-scoped viewer
    // only ever has one bank/branch to begin with).
    const params = this.route.snapshot.params;
    const queryParams = this.route.snapshot.queryParams;
    this.bankId    = params['bankId']    || queryParams['bankId']    || viewerProfile?.bankId   || '';
    this.branchId  = params['branchId']  || queryParams['branchId']  || viewerProfile?.branchId || '';
    this.accountId = params['accountId'] || '';
    this.customerId = queryParams['customerId'] || null;

    // Restores whichever tab was open before navigating away (e.g. into a
    // linked loan/transaction detail page and back via Location.back()) —
    // same URL-query-param persistence pattern list pages use for filters.
    const savedTab = readListFilters(this.route)['tab'];
    if (savedTab === 'TRANSACTIONS' || savedTab === 'OVERVIEW') this.activeTab = savedTab;

    this.load();
    this.loadTransactions();

    // Live: a transaction posted elsewhere (e.g. this same account, credited
    // from the branch-wide Accounts list in another tab) refreshes both the
    // balance and the transaction list without a manual reload.
    this.realtimeService.onResource(['accounts', 'transactions'])
      .pipe(debounceTime(500), takeUntil(this.destroy$))
      .subscribe((event) => {
        if (event.entityId === this.accountId || !event.entityId) {
          this.load();
          this.loadTransactions();
        }
      });
  }
  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  load() {
    this.loading = true;
    this.http.get<any>(`/banks/${this.bankId}/branches/${this.branchId}/accounts/${this.accountId}`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.loading = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => {
          this.account = r.data ?? r;
          if (this.account?.loanApplicationId) this.loadClosurePreview();
          this.cdr.detectChanges();
        },
        error: () => { this.account = null; this.cdr.detectChanges(); },
      });
  }

  closurePreview: any = null;
  closurePreviewLoading = false;
  showSettleModal = false;
  showRepaymentModal = false;
  showInterestApplyModal = false;

  /** Always today's figures — the backend defaults `days` to 0 when omitted. */
  loadClosurePreview() {
    this.closurePreviewLoading = true;
    this.http.get<any>(`/maker-checker/${this.account.loanApplicationId}/closure-preview`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.closurePreviewLoading = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => { this.closurePreview = r.data ?? r; },
        error: () => { this.closurePreview = null; },
      });
  }

  /** Loan settled via the modal — reload the account (status/balance/
   * closure-preview) AND the transaction list, live, no page refresh needed —
   * a settlement (full payoff, interest-only, or principal-only) always
   * posts a real repayment transaction. */
  onLoanSettled(_result: any) {
    this.load();
    this.loadTransactions();
  }

  /** Repayment recorded — reload the account (balance/principal outstanding)
   * and the transaction list so the new entry shows up immediately. */
  onLoanRepaid() {
    this.load();
    this.loadTransactions();
  }

  /** Manual interest apply — reload the account (new balance/interest
   * outstanding) and, for a deposit, the transaction list (the new CREDIT
   * entry). Loan accrual posts no transaction, same as the scheduled job. */
  onInterestApplied() {
    this.load();
    if (!this.account?.loanApplicationId) this.loadTransactions();
  }

  get txnExportUrl(): string {
    return `/banks/${this.bankId}/branches/${this.branchId}/accounts/${this.accountId}/transactions/export`;
  }
  get statementUrl(): string {
    return `/banks/${this.bankId}/branches/${this.branchId}/accounts/${this.accountId}/statement`;
  }
  buildExportParams = (): HttpParams => new HttpParams();
  isPassbookEligible(): boolean {
    return PASSBOOK_ELIGIBLE_ACCOUNT_TYPES.includes(this.account?.accountType);
  }

  loadTransactions(loadMore = false) {
    this.txnLoading = true;
    const offset = loadMore ? this.txnOffset : 0;
    const params = new HttpParams().set('limit', this.txnLimit).set('offset', offset);
    this.http.get<any>(`/banks/${this.bankId}/branches/${this.branchId}/accounts/${this.accountId}/transactions`, { params })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.txnLoading = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => {
          const data = r.data ?? r ?? [];
          this.transactions = loadMore ? [...this.transactions, ...data] : data;
          this.txnTotal  = r.total ?? this.transactions.length;
          this.txnOffset = this.transactions.length;
          this.cdr.detectChanges();
        },
      });
  }

  /** Reached from a customer's own Accounts tab? Go back to THAT customer,
   *  landing directly on their Accounts tab — not the generic branch list. */
  get backLink(): string[] {
    if (this.customerId) {
      return this.viewerIsBranchScoped
        ? ['/branch/customers', this.customerId]
        : ['/banks', this.bankId, 'branches', this.branchId, 'customers', this.customerId];
    }
    return this.viewerIsBranchScoped
      ? ['/branch/accounts']
      : ['/banks', this.bankId, 'branches', this.branchId];
  }
  get backQueryParams() { return this.customerId ? { tab: 'accounts' } : {}; }

  get overviewGroups(): { title: string; icon: string; rows: { label: string; value: any; mono: boolean; color?: 'emerald' | 'amber' | 'red' }[] }[] {
    const a = this.account;
    if (!a) return [];
    const isLoan = !!a.loanApplicationId;
    const dateStr = (d: any) => d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) : null;

    const groups = [
      {
        title: 'Product & Type', icon: 'pi-th-large',
        rows: [
          { label: 'Account Type', value: a.accountType, mono: false },
          { label: 'Sub-type', value: a.accountSubtype, mono: false },
          { label: 'Opened Under Product', value: a.product?.productName ?? null, mono: false },
          { label: 'Currency', value: a.currency, mono: false },
          { label: 'Interest Rate', value: a.interestRate ? a.interestRate + '% p.a.' : null, mono: false },
          { label: 'Interest Payout Frequency', value: !isLoan ? (a.product?.interestPayoutFreq ?? null) : null, mono: false },
          { label: 'Compounding Frequency', value: !isLoan ? (a.product?.compoundingFreq ?? null) : null, mono: false },
          { label: 'Interest Accrual Frequency', value: isLoan ? (a.interestAccrualFrequency ?? null) : null, mono: false },
          { label: 'Interest Posting Timing', value: this.accrualTimingModeLabel(a.accrualTimingMode), mono: false },
        ],
      },
      // A loan account's "balance" is debt, not spendable money — Current/
      // Available Balance are deposit-account concepts that don't apply.
      // Principal Outstanding (raw ledger, static until a repayment posts)
      // is the real loan number here (the live, interest-inclusive figure
      // is already shown in the header).
      isLoan ? {
        title: 'Loan Amounts', icon: 'pi-wallet',
        rows: [
          { label: 'Principal Outstanding', value: '₹' + (a.principalOutstanding ?? 0), mono: true },
          { label: 'Processing Fee Charged', value: a.processingFeeCharged ? '₹' + a.processingFeeCharged : '₹0 (none configured)', mono: true, color: a.processingFeeCharged ? 'amber' as const : undefined },
          { label: 'Share Account Credit Given', value: a.shareCreditAmount ? '₹' + a.shareCreditAmount : (a.shareCreditAmount != null ? '₹0 (none configured)' : null), mono: true, color: a.shareCreditAmount ? 'emerald' as const : undefined },
        ],
      } : {
        title: 'Balances', icon: 'pi-wallet',
        rows: [
          { label: 'Current Balance', value: '₹' + (a.currentBalance ?? 0), mono: true, color: 'emerald' as const },
          { label: 'Available Balance', value: '₹' + (a.availableBalance ?? 0), mono: true, color: 'emerald' as const },
          { label: 'Lien Amount', value: a.lienAmount ? '₹' + a.lienAmount : null, mono: true, color: a.lienAmount ? 'amber' as const : undefined },
          { label: 'Minimum Balance', value: a.minimumBalance ? '₹' + a.minimumBalance : null, mono: true },
          { label: 'Accrued Interest (live, not yet credited)', value: a.accruedInterest ? '₹' + a.accruedInterest : null, mono: true, color: a.accruedInterest ? 'emerald' as const : undefined },
          { label: 'Current Value (incl. accrued interest)', value: a.currentValue ? '₹' + a.currentValue : null, mono: true },
        ],
      },
      // Penalty only ever applies once the due date passes — shown as a
      // configured rate regardless of frequency (a Daily-accrual loan is
      // just as capable of going overdue as any other frequency).
      isLoan ? {
        title: 'Due Date & Penalty', icon: 'pi-calendar',
        rows: [
          { label: 'Due Date', value: a.dueDate ? dateStr(a.dueDate) + (a.isOverdue ? ' — OVERDUE' : '') : null, mono: false, color: a.isOverdue ? 'red' as const : undefined },
          { label: 'Penal Interest Rate (if overdue)', value: a.penalInterestRate ? '+' + a.penalInterestRate + '% p.a.' : 'None configured', mono: false, color: a.penalInterestRate ? 'red' as const : undefined },
          { label: 'Foreclosure Charge', value: a.foreclosureChargePercent ? a.foreclosureChargePercent + '% of principal' : 'None configured', mono: false },
        ],
      } : null,
      !isLoan ? {
        title: 'Maturity', icon: 'pi-calendar',
        rows: [
          { label: 'Maturity Date', value: dateStr(a.maturityDate), mono: false },
        ],
      } : null,
      !isLoan ? {
        title: 'Transaction Limits', icon: 'pi-sliders-h',
        rows: [
          { label: 'Daily Withdrawal Limit', value: a.dailyWithdrawalLimit ? '₹' + a.dailyWithdrawalLimit : null, mono: true },
          { label: 'ATM Daily Limit', value: a.atmDailyLimit ? '₹' + a.atmDailyLimit : null, mono: true },
          { label: 'Online Txn Limit', value: a.onlineTxnDailyLimit ? '₹' + a.onlineTxnDailyLimit : null, mono: true },
        ],
      } : null,
      {
        title: 'Account Identity', icon: 'pi-id-card',
        rows: [
          { label: 'IFSC Code', value: a.ifscCode, mono: true },
          { label: 'MICR Code', value: a.micrCode, mono: true },
          { label: 'Opened On', value: dateStr(a.openedAt), mono: false },
        ],
      },
      {
        title: 'Risk & Compliance', icon: 'pi-shield',
        rows: [
          { label: 'Risk Category', value: a.riskCategory, mono: false },
          { label: 'Nominee', value: a.nomineeName ? `${a.nomineeName} (${a.nomineeRelationship || 'Relationship not set'})` : 'Not registered', mono: false },
        ],
      },
      {
        title: 'Status History', icon: 'pi-history',
        rows: [
          { label: this.translate.instant('ACCOUNT_DETAIL.OVERVIEW.STATUS_REASON'), value: this.reasonLabel(a.statusReasonCode), mono: false },
          { label: this.translate.instant('ACCOUNT_DETAIL.OVERVIEW.AUTHORITY_REFERENCE'), value: a.freezeReference, mono: false },
          { label: this.translate.instant('ACCOUNT_DETAIL.OVERVIEW.CLOSED_ON'), value: dateStr(a.closedAt), mono: false },
        ],
      },
    ];

    // Drop groups where every row is empty (e.g. Status History on an
    // account that's never been touched) so no dead/blank section shows.
    return groups.filter((g): g is NonNullable<typeof g> => !!g && g.rows.some(r => r.value !== null && r.value !== undefined && r.value !== ''));
  }

  /** Known codes get their translated label; anything else (a free-text
   *  "Other" reason someone typed in) is shown exactly as stored. */
  reasonLabel(code: string | null | undefined): string | null {
    if (!code) return null;
    if (!STATUS_REASON_CODES.includes(code)) return code;
    return this.translate.instant('ACCOUNT_DETAIL.STATUS_MODAL.REASONS.' + code);
  }

  quickTxn(type: TxnType) {
    this.activeTxnType = type;
    this.showTxnModal  = true;
  }

  onTransactionPosted() {
    this.load();
    this.loadTransactions();
  }

  openStatusDialog() {
    this.newStatus    = this.account?.status ?? 'ACTIVE';
    this.reasonOption = '';
    this.statusReason = '';
    this.freezeRef    = '';
    this.statusError  = null;
    this.showStatusDialog = true;
  }

  submitStatus() {
    this.statusSaving = true;
    this.statusError  = null;
    const payload = {
      status: this.newStatus,
      statusReasonCode: this.statusReason || null,
      freezeReference:  this.freezeRef    || null,
    };
    this.http.patch(
      `/banks/${this.bankId}/branches/${this.branchId}/customers/${this.account.customerId}/accounts/${this.accountId}/status`,
      payload,
    ).pipe(takeUntil(this.destroy$), finalize(() => { this.statusSaving = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: () => {
          this.showStatusDialog = false;
          this.load();
        },
        error: (err) => {
          const m = Array.isArray(err.error?.message) ? err.error.message[0] : err.error?.message;
          this.statusError = m || 'Could not update status.';
          this.cdr.detectChanges();
        },
      });
  }

  isMaturedDeposit(): boolean {
    const a = this.account;
    if (!a || (a.accountType !== 'FIXED_DEPOSIT' && a.accountType !== 'RECURRING_DEPOSIT')) return false;
    if (a.status !== 'ACTIVE' || !a.maturityDate) return false;
    return new Date(a.maturityDate).getTime() <= Date.now();
  }

  openRenewDialog() {
    this.renewInterestRate = this.account?.interestRate ?? null;
    this.renewTenureMonths = this.account?.tenureMonths ?? null;
    this.renewRateIncrease = null;
    this.renewError = null;
    this.showRenewDialog = true;
  }

  /** Recomputes renewInterestRate from the account's current rate + the
   * entered delta — keeping the same rate is just leaving this at 0/blank. */
  applyRenewRateIncrease() {
    const current = Number(this.account?.interestRate ?? 0);
    const delta = Number(this.renewRateIncrease ?? 0);
    this.renewInterestRate = Number((current + delta).toFixed(4));
  }

  submitRenew() {
    this.renewSaving = true;
    this.renewError  = null;
    const payload = { newInterestRate: this.renewInterestRate, newTenureMonths: this.renewTenureMonths };
    this.http.patch(
      `/banks/${this.bankId}/branches/${this.branchId}/customers/${this.account.customerId}/accounts/${this.accountId}/renew`,
      payload,
    ).pipe(takeUntil(this.destroy$), finalize(() => { this.renewSaving = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: () => {
          this.showRenewDialog = false;
          this.load();
        },
        error: (err) => {
          const m = Array.isArray(err.error?.message) ? err.error.message[0] : err.error?.message;
          this.renewError = m || 'Could not renew this account.';
          this.cdr.detectChanges();
        },
      });
  }
}
