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
import { GlobalSettingsService } from '../../../core/services/global-settings.service';
import { HasPermissionDirective } from '../../../shared/directives/has-permission.directive';
import { InfiniteScrollDirective } from '../../../shared/directives/infinite-scroll.directive';
import { RecordCountComponent } from '../../../shared/components/ui/record-count/record-count.component';
import { LoadingSkeletonComponent } from '../../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { QuickTransactionModalComponent, TxnType } from '../quick-actions/quick-transaction-modal.component';
import { BackButtonComponent } from '../../../shared/components/ui/back-button/back-button.component';
import { LoanSettleModalComponent } from '../../../shared/components/modals/loan-settle-modal/loan-settle-modal.component';
import { InterestApplyModalComponent } from '../../../shared/components/modals/interest-apply-modal/interest-apply-modal.component';
import { timeUntil, frequencyLabel } from '../../../shared/utils/format.util';
import { ReportDownloadMenuComponent } from '../../../shared/components/ui/report-download-menu/report-download-menu.component';
import { CopyButtonComponent } from '../../../shared/components/ui/copy-button/copy-button.component';
import { ACCOUNT_STATUS_OPTIONS as ACCOUNT_STATUSES, accountTypeLabel } from '../../../shared/constants/account-type-options.constant';
import { AuditTrailComponent } from '../../../shared/components/ui/audit-trail/audit-trail.component';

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
  imports: [CommonModule, FormsModule, TranslateModule, HasPermissionDirective, InfiniteScrollDirective, LoadingSkeletonComponent, QuickTransactionModalComponent, BackButtonComponent, LoanSettleModalComponent, InterestApplyModalComponent, RecordCountComponent, ReportDownloadMenuComponent, CopyButtonComponent, AuditTrailComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './account-detail.component.html',
})
export class AccountDetailComponent implements OnInit, OnDestroy {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  readonly authService = inject(AuthService); // public so the template can call hasPermission()
  private http = inject(HttpClient);
  private realtimeService = inject(RealtimeService);
  private globalSettings = inject(GlobalSettingsService);
  private translate = inject(TranslateService);
  readonly cdr = inject(ChangeDetectorRef);
  private destroy$ = new Subject<void>();
  readonly timeUntil = timeUntil;

  /** 'ROLLING_24H' / 'CALENDAR_BOUNDARY' -> the same human labels used on
   * the account product form — see accrual-period.util.ts (backend) for
   * the full rationale of what these mean. */
  accrualTimingModeLabel(mode: string | null | undefined): string | null {
    if (mode === 'CALENDAR_BOUNDARY') return this.translate.instant('ACCOUNTS.CALENDAR_BOUNDARY');
    if (mode === 'ROLLING_24H') return this.translate.instant('ACCOUNTS.FULL_PERIOD_ROLLING');
    return null;
  }

  frequencyLabel(value: string | null | undefined): string { return frequencyLabel(value, this.translate); }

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
  readonly txnLimit = this.globalSettings.getPageSize('transactions');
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
    // balance and the transaction list without a manual reload. Matches on
    // accountId ONLY — this used to also treat any event with no entityId as
    // "mine" (a broad "something in accounts/transactions changed somewhere"
    // fallback meant for list pages), which meant unrelated activity
    // elsewhere in the same bank/branch kept resetting this page's
    // already-scrolled transaction list back to page one mid-scroll.
    this.realtimeService.onResource(['accounts', 'transactions'])
      .pipe(debounceTime(500), takeUntil(this.destroy$))
      .subscribe((event) => {
        if (event.entityId === this.accountId) {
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
   * closure-preview) AND the transaction list, live, no page refresh needed.
   * Covers every path the modal can take: a full payoff/close, a plain
   * partial repayment, or an interest-only/principal-only settlement — all
   * of them post a real transaction and all reload the same way. */
  onLoanSettled(_result: any) {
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
    const t = (key: string, params?: any) => this.translate.instant('ACCOUNT_DETAIL.OVERVIEW.' + key, params);

    const groups = [
      {
        title: t('GROUPS.PRODUCT_TYPE'), icon: 'pi-th-large',
        rows: [
          { label: t('LABELS.ACCOUNT_TYPE'), value: accountTypeLabel(a.accountType, this.translate), mono: false },
          { label: t('LABELS.SUB_TYPE'), value: a.accountSubtype, mono: false },
          { label: t('LABELS.OPENED_UNDER_PRODUCT'), value: a.product?.productName ?? null, mono: false },
          { label: t('LABELS.CURRENCY'), value: a.currency, mono: false },
          { label: t('LABELS.INTEREST_RATE'), value: a.interestRate ? a.interestRate + '% p.a.' : null, mono: false },
          { label: t('LABELS.INTEREST_PAYOUT_FREQUENCY'), value: !isLoan ? this.frequencyLabel(a.product?.interestPayoutFreq) : null, mono: false },
          { label: t('LABELS.COMPOUNDING_FREQUENCY'), value: !isLoan ? this.frequencyLabel(a.product?.compoundingFreq) : null, mono: false },
          { label: t('LABELS.INTEREST_ACCRUAL_FREQUENCY'), value: isLoan ? this.frequencyLabel(a.interestAccrualFrequency) : null, mono: false },
          { label: t('LABELS.INTEREST_POSTING_TIMING'), value: this.accrualTimingModeLabel(a.accrualTimingMode), mono: false },
        ],
      },
      // A loan account's "balance" is debt, not spendable money — Current/
      // Available Balance are deposit-account concepts that don't apply.
      // Principal Outstanding (raw ledger, static until a repayment posts)
      // is the real loan number here (the live, interest-inclusive figure
      // is already shown in the header).
      isLoan ? {
        title: t('GROUPS.LOAN_AMOUNTS'), icon: 'pi-wallet',
        rows: [
          { label: t('LABELS.PRINCIPAL_OUTSTANDING'), value: '₹' + (a.principalOutstanding ?? 0), mono: true },
          { label: t('LABELS.PROCESSING_FEE_CHARGED'), value: '₹' + (a.processingFeeCharged ?? 0), mono: true, color: a.processingFeeCharged ? 'amber' as const : undefined },
          { label: t('LABELS.SHARE_CREDIT_GIVEN'), value: a.shareCreditAmount != null ? '₹' + a.shareCreditAmount : null, mono: true, color: a.shareCreditAmount ? 'emerald' as const : undefined },
        ],
      } : {
        title: t('GROUPS.BALANCES'), icon: 'pi-wallet',
        rows: [
          { label: t('LABELS.CURRENT_BALANCE'), value: '₹' + (a.currentBalance ?? 0), mono: true, color: 'emerald' as const },
          { label: t('LABELS.AVAILABLE_BALANCE'), value: '₹' + (a.availableBalance ?? 0), mono: true, color: 'emerald' as const },
          { label: t('LABELS.LIEN_AMOUNT'), value: a.lienAmount ? '₹' + a.lienAmount : null, mono: true, color: a.lienAmount ? 'amber' as const : undefined },
          { label: t('LABELS.MINIMUM_BALANCE'), value: a.minimumBalance ? '₹' + a.minimumBalance : null, mono: true },
          { label: t('LABELS.ACCRUED_INTEREST_LIVE'), value: a.accruedInterest ? '₹' + a.accruedInterest : null, mono: true, color: a.accruedInterest ? 'emerald' as const : undefined },
          { label: t('LABELS.CURRENT_VALUE_INCL_INTEREST'), value: a.currentValue ? '₹' + a.currentValue : null, mono: true },
        ],
      },
      // Penalty only ever applies once the due date passes — shown as a
      // configured rate regardless of frequency (a Daily-accrual loan is
      // just as capable of going overdue as any other frequency).
      isLoan ? {
        title: t('GROUPS.DUE_DATE_PENALTY'), icon: 'pi-calendar',
        rows: [
          { label: t('LABELS.DUE_DATE'), value: a.dueDate ? dateStr(a.dueDate) + (a.isOverdue ? t('LABELS.OVERDUE_SUFFIX_UPPER') : '') : null, mono: false, color: a.isOverdue ? 'red' as const : undefined },
          { label: t('LABELS.PENAL_INTEREST_RATE'), value: (a.penalInterestRate ? '+' + a.penalInterestRate : '0') + '% p.a.', mono: false, color: a.penalInterestRate ? 'red' as const : undefined },
          { label: t('LABELS.FORECLOSURE_CHARGE'), value: t('LABELS.FORECLOSURE_CHARGE_VALUE', { pct: a.foreclosureChargePercent ?? 0 }), mono: false },
        ],
      } : null,
      !isLoan ? {
        title: t('GROUPS.MATURITY'), icon: 'pi-calendar',
        rows: [
          { label: t('LABELS.MATURITY_DATE'), value: dateStr(a.maturityDate), mono: false },
        ],
      } : null,
      !isLoan ? {
        title: t('GROUPS.TXN_LIMITS'), icon: 'pi-sliders-h',
        rows: [
          { label: t('LABELS.DAILY_WITHDRAWAL_LIMIT'), value: a.dailyWithdrawalLimit ? '₹' + a.dailyWithdrawalLimit : null, mono: true },
          { label: t('LABELS.ATM_DAILY_LIMIT'), value: a.atmDailyLimit ? '₹' + a.atmDailyLimit : null, mono: true },
          { label: t('LABELS.ONLINE_TXN_LIMIT'), value: a.onlineTxnDailyLimit ? '₹' + a.onlineTxnDailyLimit : null, mono: true },
        ],
      } : null,
      {
        title: t('GROUPS.ACCOUNT_IDENTITY'), icon: 'pi-id-card',
        rows: [
          { label: t('LABELS.IFSC_CODE'), value: a.ifscCode, mono: true },
          { label: t('LABELS.MICR_CODE'), value: a.micrCode, mono: true },
          { label: t('LABELS.OPENED_ON'), value: dateStr(a.openedAt), mono: false },
        ],
      },
      {
        title: t('GROUPS.RISK_COMPLIANCE'), icon: 'pi-shield',
        rows: [
          { label: t('LABELS.RISK_CATEGORY'), value: a.riskCategory, mono: false },
          { label: t('LABELS.CIBIL_SCORE'), value: a.cibilScore, mono: true },
          { label: t('LABELS.NOMINEE'), value: a.nomineeName ? `${a.nomineeName} (${a.nomineeRelationship || t('LABELS.RELATIONSHIP_NOT_SET')})` : '—', mono: false },
        ],
      },
      {
        title: t('GROUPS.STATUS_HISTORY'), icon: 'pi-history',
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

  /** Mirrors every *appHasPermission + *ngIf gate inside the Credit/Debit/
   * Manage Status/Renew/Close Account button row — a viewer who fails all
   * of them (e.g. Branch Staff without accounting:update on a loan
   * account) would otherwise still render that row's empty flex container,
   * which still eats a space-y gap on both sides even with nothing visible
   * inside it. Used to *ngIf the whole row away instead. */
  get hasRowActions(): boolean {
    if (!this.account) return false;
    const isDepositActive = !this.account.loanApplicationId && this.account.status === 'ACTIVE';
    if (this.authService.hasPermission('accounting', 'create') && isDepositActive) return true;
    const canUpdate = this.authService.hasPermission('accounting', 'update');
    if (canUpdate && this.account.status !== 'CLOSED') return true;
    if (canUpdate && this.isMaturedDeposit()) return true;
    if (canUpdate && isDepositActive) return true;
    return false;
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
