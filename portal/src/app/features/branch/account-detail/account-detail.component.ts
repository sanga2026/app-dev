import { Component, OnInit, OnDestroy, inject, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink, Params } from '@angular/router';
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
import { timeUntil, frequencyLabel, nomineeRelationshipLabel, formatEnumLabel } from '../../../shared/utils/format.util';
import { ReportDownloadMenuComponent } from '../../../shared/components/ui/report-download-menu/report-download-menu.component';
import { CopyButtonComponent } from '../../../shared/components/ui/copy-button/copy-button.component';
import { ACCOUNT_STATUS_OPTIONS as ACCOUNT_STATUSES, accountTypeLabel } from '../../../shared/constants/account-type-options.constant';
import { AuditTrailComponent } from '../../../shared/components/ui/audit-trail/audit-trail.component';
import { ButtonComponent } from '../../../shared/components/ui/button/button.component';
import { ModalShellComponent } from '../../../shared/components/ui/modal-shell/modal-shell.component';
import { SearchSelectComponent, SearchSelectOption } from '../../../shared/components/ui/search-select/search-select.component';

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
  imports: [CommonModule, FormsModule, RouterLink, TranslateModule, HasPermissionDirective, InfiniteScrollDirective, LoadingSkeletonComponent, QuickTransactionModalComponent, BackButtonComponent, LoanSettleModalComponent, InterestApplyModalComponent, RecordCountComponent, ReportDownloadMenuComponent, CopyButtonComponent, AuditTrailComponent, ButtonComponent, ModalShellComponent, SearchSelectComponent],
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
  nomineeRelationshipLabel(value: string | null | undefined): string { return nomineeRelationshipLabel(value, this.translate); }

  /** FIXED/FLOATING -> the same short labels the account-product form uses
   * (ACCOUNT_PRODUCT_FIELDS.RATE_TYPE_SHORT) — falls back to a readable
   * title-case for anything outside that fixed set. */
  interestRateTypeLabel(value: string | null | undefined): string | null {
    if (!value) return null;
    return value === 'FIXED' || value === 'FLOATING'
      ? this.translate.instant('ACCOUNT_PRODUCT_FIELDS.RATE_TYPE_SHORT.' + value)
      : formatEnumLabel(value);
  }

  /** "Due in 12 days" / "Overdue by 3 days" — day-granularity is the right
   * resolution for a due date (unlike [[timeUntil]]'s minute/hour precision,
   * built for a live interest-accrual countdown a few hours out at most).
   * Whole-day-boundary math (not raw ms/86400000) so a due date that's
   * "today" reads as 0 days rather than a stray -0/1 off-by-one from the
   * time-of-day components not lining up. */
  dueDateStatus(dueDate: string | Date | null | undefined): { overdue: boolean; days: number } | null {
    if (!dueDate) return null;
    const due = new Date(dueDate); due.setHours(0, 0, 0, 0);
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const days = Math.round((due.getTime() - today.getTime()) / 86400000);
    return { overdue: days < 0, days: Math.abs(days) };
  }

  bankId = ''; branchId = ''; accountId = '';
  /** Set only when reached from a customer's own Accounts tab — drives the Back link. */
  customerId: string | null = null;
  /** `?from=` this page itself was reached with — forwarded onto the
   * Customer Name link below (see customerLinkQueryParams) so a multi-hop
   * drill-down (e.g. Manage Loans -> loan -> its account -> its customer)
   * keeps the sidebar on the section the reader actually started from,
   * instead of resetting the highlight at every hop. */
  private incomingFrom: string | null = null;
  viewerIsBranchScoped = false;
  /** Drives the persistent header's title size, matching bank-detail/
   * branch-detail/user-detail's own compact/standard responsiveness — see
   * AuthService.dashboardLayout$. */
  currentLayout: string = 'standard';
  account: any = null;
  loading = true;
  activeTab: 'OVERVIEW' | 'TRANSACTIONS' = 'OVERVIEW';

  transactions: any[] = [];
  txnTotal = 0;
  txnOffset = 0;
  readonly txnLimit = this.globalSettings.getPageSize('transactions');
  txnLoading = false;
  txnSearch = '';
  private txnSearchTimer: any;

  showTxnModal = false;
  activeTxnType: TxnType = 'CREDIT';

  readonly accountStatuses = ACCOUNT_STATUSES;
  readonly statusReasonCodes = STATUS_REASON_CODES;
  get accountStatusOptions(): SearchSelectOption[] {
    return this.accountStatuses.map((s) => ({ value: s.value, label: this.translate.instant(s.label) }));
  }
  get statusReasonOptions(): SearchSelectOption[] {
    return [
      { value: '', label: this.translate.instant('ACCOUNT_DETAIL.STATUS_MODAL.REASON_SELECT_PLACEHOLDER') },
      ...this.statusReasonCodes.map((code) => ({ value: code, label: this.translate.instant('ACCOUNT_DETAIL.STATUS_MODAL.REASONS.' + code) })),
      { value: 'OTHER', label: this.translate.instant('ACCOUNT_DETAIL.STATUS_MODAL.REASON_OTHER_OPTION') },
    ];
  }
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
    this.authService.dashboardLayout$?.pipe(takeUntil(this.destroy$)).subscribe((layout) => {
      this.currentLayout = layout || 'standard';
      this.cdr.markForCheck();
    });

    const viewerProfile = this.authService.getUserProfile();
    this.viewerIsBranchScoped = !!viewerProfile?.branchId;

    // Subscribed, not a one-time snapshot read — clicking a link to another
    // account (Customer Detail's Accounts tab, or this same page's own
    // "linked accounts" rows: disbursement/share/collateral) navigates
    // between two URLs that resolve to the SAME route/component, so Angular
    // reuses this component instance instead of destroying and recreating
    // it. ngOnInit() itself never runs again — only the params Observable
    // fires — so reading route.snapshot.params once here used to leave
    // accountId (and everything loaded from it) permanently stuck on
    // whichever account this page happened to mount with first, silently
    // showing stale data under a URL that had already moved on, until a
    // manual full reload forced a fresh ngOnInit(). Every subsequent
    // "reload for a new account" is now this same handler.
    this.route.params
      .pipe(takeUntil(this.destroy$))
      .subscribe((params) => this.initForRoute(params));

    // Live: a transaction posted elsewhere (e.g. this same account, credited
    // from the branch-wide Accounts list in another tab) refreshes both the
    // balance and the transaction list without a manual reload. Matches on
    // accountId ONLY — this used to also treat any event with no entityId as
    // "mine" (a broad "something in accounts/transactions changed somewhere"
    // fallback meant for list pages), which meant unrelated activity
    // elsewhere in the same bank/branch kept resetting this page's
    // already-scrolled transaction list back to page one mid-scroll. Set up
    // once here (not per-account in initForRoute) — it always re-reads
    // this.accountId at event time, so it stays correct across an
    // account-to-account navigation without needing to resubscribe.
    this.realtimeService.onResource(['accounts', 'transactions'])
      .pipe(debounceTime(500), takeUntil(this.destroy$))
      .subscribe((event) => {
        if (event.entityId === this.accountId) {
          this.load();
          this.loadTransactions();
        }
      });
  }

  private initForRoute(params: Params) {
    const viewerProfile = this.authService.getUserProfile();
    const queryParams = this.route.snapshot.queryParams;

    // Same layered resolution CustomerDetailComponent uses: an admin-path
    // route segment wins, then a query param (how we get here from a
    // customer's own Accounts tab), then the viewer's own bank/branch as a
    // safe default for the branch-scoped self-service route (which has
    // neither — /branch/accounts/:accountId — since a branch-scoped viewer
    // only ever has one bank/branch to begin with).
    this.bankId    = params['bankId']    || queryParams['bankId']    || viewerProfile?.bankId   || '';
    this.branchId  = params['branchId']  || queryParams['branchId']  || viewerProfile?.branchId || '';
    const newAccountId = params['accountId'] || '';
    this.customerId = queryParams['customerId'] || null;
    this.incomingFrom = queryParams['from'] || null;

    // Reset every piece of state that belongs to the PREVIOUS account —
    // without this, jumping from a loan account to its linked savings
    // account would briefly (or, for anything the new account never
    // overwrites, permanently) keep showing the old account's transactions/
    // closure-preview/tab selection layered underneath the new data.
    if (newAccountId !== this.accountId) {
      this.account = null;
      this.transactions = [];
      this.txnTotal = 0;
      this.txnOffset = 0;
      this.txnSearch = '';
      this.closurePreview = null;
      this.loadError = null;
    }
    this.accountId = newAccountId;

    // Restores whichever tab was open before navigating away (e.g. into a
    // linked loan/transaction detail page and back via Location.back()) —
    // same URL-query-param persistence pattern list pages use for filters.
    const savedFilters = readListFilters(this.route);
    const savedTab = savedFilters['tab'];
    this.activeTab = savedTab === 'TRANSACTIONS' || savedTab === 'OVERVIEW' ? savedTab : 'OVERVIEW';
    this.txnSearch = savedFilters['search'] || '';

    this.load();
    this.loadTransactions();
  }

  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  /** Distinguishes WHY the account failed to load, so the empty-state card
   * can say something the reader can actually act on instead of one generic
   * "not found" for every failure — a genuinely deleted/wrong-id account, a
   * permission a viewer doesn't have, a backend error, and a dropped network
   * connection are different situations with different next steps. */
  loadError: 'NOT_FOUND' | 'FORBIDDEN' | 'SERVER_ERROR' | 'OFFLINE' | null = null;

  load() {
    this.loading = true;
    this.loadError = null;
    this.http.get<any>(`/banks/${this.bankId}/branches/${this.branchId}/accounts/${this.accountId}`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.loading = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => {
          this.account = r.data ?? r;
          if (this.account?.loanApplicationId) this.loadClosurePreview();
          this.cdr.detectChanges();
        },
        error: (err) => {
          this.account = null;
          if (err.status === 0) this.loadError = 'OFFLINE';
          else if (err.status === 403) this.loadError = 'FORBIDDEN';
          else if (err.status === 404) this.loadError = 'NOT_FOUND';
          else this.loadError = 'SERVER_ERROR';
          this.cdr.detectChanges();
        },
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
  buildExportParams = (): HttpParams => {
    let params = new HttpParams();
    if (this.txnSearch) params = params.set('search', this.txnSearch);
    return params;
  };
  isPassbookEligible(): boolean {
    return PASSBOOK_ELIGIBLE_ACCOUNT_TYPES.includes(this.account?.accountType);
  }

  // Debounced so every keystroke doesn't fire its own request; matches the
  // 300ms convention used by every other list page's search box.
  onTxnSearch(value: string) {
    this.txnSearch = value;
    writeListFilters(this.router, this.route, { search: value || null });
    clearTimeout(this.txnSearchTimer);
    this.txnSearchTimer = setTimeout(() => this.loadTransactions(), 300);
  }

  loadTransactions(loadMore = false) {
    this.txnLoading = true;
    const offset = loadMore ? this.txnOffset : 0;
    let params = new HttpParams().set('limit', this.txnLimit).set('offset', offset);
    if (this.txnSearch) params = params.set('search', this.txnSearch);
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

  /** Customer Name -> the Customer Detail page, same branch-scoped-vs-admin
   * route split every other cross-entity link in this app uses (see
   * loan-application-detail.component.ts's identical customerLink). */
  get customerLink(): string[] | null {
    if (!this.account?.customerId) return null;
    return this.viewerIsBranchScoped
      ? ['/branch/customers', this.account.customerId]
      : ['/banks', this.bankId, 'branches', this.branchId, 'customers', this.account.customerId];
  }

  /** Without this, clicking Customer Name resets the sidebar highlight to
   * "Customers"/"Banks" even when this account page was itself reached from
   * a different section (Manage Loans, My Tasks, a customer's own Accounts
   * tab, etc.) — see LayoutComponent.isItemActive()'s `from` handling.
   * Forwards whatever `from` this page was reached with (multi-hop
   * drill-downs keep the ORIGINAL section highlighted, not just one hop
   * back), falling back to this account's own Accounts section only when
   * reached with no `from` at all (e.g. a direct/bookmarked link). */
  get customerLinkQueryParams(): { from: string } {
    if (this.incomingFrom) return { from: this.incomingFrom };
    return { from: this.viewerIsBranchScoped ? '/branch/accounts' : '/accounting' };
  }

  /** Where a linked account (savings wallet credited by a loan disbursement,
   * share account, or FD/RD posted as loan collateral) navigates to — these
   * are always another account of the SAME customer opened at the SAME
   * branch as this one, so this account's own bankId/branchId apply. */
  accountLinkFor(linkedAccountId: string | null | undefined): string[] | null {
    if (!linkedAccountId) return null;
    return this.viewerIsBranchScoped
      ? ['/branch/accounts', linkedAccountId]
      : ['/banks', this.bankId, 'branches', this.branchId, 'accounts', linkedAccountId];
  }

  /** Same forwarding as customerLinkQueryParams, for the linked-account
   * "View" links (disbursement/share/collateral-deposit account) above —
   * without this, a multi-hop drill-down (e.g. Transactions -> this account
   * -> a linked account) loses the original section and the sidebar resets
   * to "Accounts" partway through instead of staying put. One shared value
   * for every linked-account row on this page, since they all forward the
   * same incoming `from`. */
  get accountLinkQueryParams(): { from: string } {
    if (this.incomingFrom) return { from: this.incomingFrom };
    return { from: this.viewerIsBranchScoped ? '/branch/accounts' : '/accounting' };
  }

  get overviewGroups(): { title: string; icon: string; rows: { label: string; value: any; mono: boolean; color?: 'emerald' | 'amber' | 'red'; link?: string[] | null; hint?: string }[] }[] {
    const a = this.account;
    if (!a) return [];
    const isLoan = !!a.loanApplicationId;
    const dateStr = (d: any) => d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) : null;
    const t = (key: string, params?: any) => this.translate.instant('ACCOUNT_DETAIL.OVERVIEW.' + key, params);

    // Snapshotted onto the account itself at open time (see AccountEntity's
    // doc comments) — reading straight from a.product would silently drift
    // to whatever the product is configured to TODAY if it's edited later,
    // instead of the terms this account actually opened/was locked under.
    // Only fall back to the live product value for an account opened before
    // these snapshot columns existed (product still linked, snapshot null).
    const payoutFreq = a.interestPayoutFreq ?? a.product?.interestPayoutFreq;
    const compoundingFreq = a.compoundingFreq ?? a.product?.compoundingFreq;

    const groups = [
      {
        // Interest Rate deliberately excluded here — it's already the first
        // figure in the prominent Interest Overview / Interest & Due Date
        // card right above (see the template), so repeating it in this
        // detail group would just be the same fact shown twice on one page.
        // Same reasoning for Payout Frequency (deposit) and Maturity Date
        // (folded into that same card, not this group).
        title: t('GROUPS.PRODUCT_TYPE'), icon: 'pi-th-large',
        rows: [
          { label: t('LABELS.ACCOUNT_TYPE'), value: accountTypeLabel(a.accountType, this.translate), mono: false },
          { label: t('LABELS.SUB_TYPE'), value: a.accountSubtype, mono: false },
          { label: t('LABELS.OPENED_UNDER_PRODUCT'), value: a.product?.productName ?? null, mono: false },
          { label: t('LABELS.CURRENCY'), value: a.currency, mono: false },
          { label: t('LABELS.INTEREST_RATE_TYPE'), value: !isLoan ? this.interestRateTypeLabel(a.interestRateType) : null, mono: false },
          { label: t('LABELS.COMPOUNDING_FREQUENCY'), value: !isLoan ? this.frequencyLabel(compoundingFreq) : null, mono: false },
          { label: t('LABELS.TENURE_MONTHS'), value: !isLoan ? a.tenureMonths : null, mono: true },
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
          { label: t('LABELS.LOAN_NUMBER'), value: a.loanNumber, mono: true },
          { label: t('LABELS.SANCTIONED_AMOUNT'), value: a.loanAmount != null ? '₹' + a.loanAmount : null, mono: true },
          {
            label: t('LABELS.DISBURSED_AMOUNT'),
            value: a.disbursedAmount != null ? '₹' + a.disbursedAmount : null,
            mono: true,
            // Right in this row instead of a separate "Linked Accounts" card
            // entry — this IS the account that amount was actually credited
            // into (the savings "wallet"), same reasoning as Share Credit
            // Given below.
            link: a.disbursementAccount ? this.accountLinkFor(a.disbursementAccount.id) : null,
          },
          { label: t('LABELS.DISBURSED_DATE'), value: dateStr(a.disbursedAt), mono: false },
          // "Indicative" — computed once via the standard reducing-balance
          // formula (see computeIndicativeEmi()'s doc comment) purely as a
          // reference figure. This loan is actually serviced by daily
          // interest accrual + ad-hoc repayment (see the Interest & Due
          // Date card above), never a fixed monthly billing schedule, so
          // the hint spells that out rather than let the number sit next
          // to "Interest Accrual Frequency: Daily" looking like it's the
          // real installment this loan bills.
          { label: t('LABELS.EMI_AMOUNT'), value: a.emiAmount != null ? '₹' + a.emiAmount : null, mono: true, hint: t('LABELS.EMI_AMOUNT_HINT') },
          { label: t('LABELS.PRINCIPAL_OUTSTANDING'), value: '₹' + (a.principalOutstanding ?? 0), mono: true },
          { label: t('LABELS.PROCESSING_FEE_CHARGED'), value: '₹' + (a.processingFeeCharged ?? 0), mono: true, color: a.processingFeeCharged ? 'amber' as const : undefined },
          {
            label: t('LABELS.SHARE_CREDIT_GIVEN'),
            value: a.shareCreditAmount != null ? '₹' + a.shareCreditAmount : null,
            mono: true, color: a.shareCreditAmount ? 'emerald' as const : undefined,
            // Right in this row instead of a separate "Linked Accounts" card
            // entry — this IS the account that amount was credited into, so
            // the link belongs exactly where the amount already is.
            link: a.shareAccount ? this.accountLinkFor(a.shareAccount.id) : null,
          },
          // Loan Against Deposit only — the FD/RD put up as collateral.
          // Same inline-link treatment; only ever present for that one
          // product type, so this row is simply absent for every other loan.
          {
            label: t('LABELS.LINKED_DEPOSIT_ACCOUNT'),
            value: a.linkedDepositAccount ? a.linkedDepositAccount.accountNumber : null,
            mono: true,
            link: a.linkedDepositAccount ? this.accountLinkFor(a.linkedDepositAccount.id) : null,
          },
        ],
      } : {
        // Accrued Interest (Live) and Current Value both live in the
        // Interest Overview card above — not repeated here.
        title: t('GROUPS.BALANCES'), icon: 'pi-wallet',
        rows: [
          { label: t('LABELS.CURRENT_BALANCE'), value: '₹' + (a.currentBalance ?? 0), mono: true, color: 'emerald' as const },
          { label: t('LABELS.AVAILABLE_BALANCE'), value: '₹' + (a.availableBalance ?? 0), mono: true, color: 'emerald' as const },
          { label: t('LABELS.LIEN_AMOUNT'), value: a.lienAmount ? '₹' + a.lienAmount : null, mono: true, color: a.lienAmount ? 'amber' as const : undefined },
          { label: t('LABELS.MINIMUM_BALANCE'), value: a.minimumBalance ? '₹' + a.minimumBalance : null, mono: true },
          { label: t('LABELS.MAXIMUM_BALANCE'), value: a.maximumBalance != null ? '₹' + a.maximumBalance : null, mono: true },
          { label: t('LABELS.MINIMUM_OPENING_AMOUNT'), value: a.minimumOpeningAmount != null ? '₹' + a.minimumOpeningAmount : null, mono: true },
          { label: t('LABELS.OVERDRAFT_LIMIT'), value: a.overdraftLimit != null ? '₹' + a.overdraftLimit : null, mono: true },
        ],
      },
      // Due Date, Penal Rate, and Foreclosure Charge all now live in the
      // "Interest & Due Date" card above (with strictly MORE context than
      // this group ever had — a live days-until/overdue-by count and a
      // plain-English consequence note) — this whole group would just be
      // the same three facts shown a second time, so it's dropped rather
      // than kept as a redundant detail section.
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
          { label: t('LABELS.LAST_TRANSACTION_DATE'), value: dateStr(a.lastTransactionDate), mono: false },
          { label: t('LABELS.LAST_INTEREST_APPLIED_DATE'), value: !isLoan ? dateStr(a.lastInterestAppliedDate) : null, mono: false },
        ],
      },
      {
        title: t('GROUPS.RISK_COMPLIANCE'), icon: 'pi-shield',
        rows: [
          { label: t('LABELS.RISK_CATEGORY'), value: a.riskCategory, mono: false },
          { label: t('LABELS.CIBIL_SCORE'), value: a.cibilScore, mono: true },
          { label: t('LABELS.NOMINEE_NAME'), value: a.nomineeName, mono: false },
          // A known nominee name with no relationship on file is a real gap
          // worth a branch's attention, not nothing to show — the resolver
          // returns '' for an unset code, which the row-rendering loop
          // treats as "no value" and hides entirely, so that case needs its
          // own explicit fallback text instead of falling through to null.
          { label: t('LABELS.NOMINEE_RELATIONSHIP'), value: a.nomineeName ? (this.nomineeRelationshipLabel(a.nomineeRelationship) || t('LABELS.RELATIONSHIP_NOT_SET')) : null, mono: false },
          { label: t('LABELS.NOMINEE_REGISTERED'), value: this.translate.instant(a.nomineeRegistered ? 'COMMON.YES' : 'COMMON.NO'), mono: false },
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
      // Free-form, type-specific extras (see AccountEntity.metadata's doc
      // comment) — not backed by a bank-configurable field-definitions table
      // like Customer's custom fields, so keys are humanized generically
      // rather than looked up against a definitions dictionary.
      this.metadataEntries.length ? {
        title: t('GROUPS.ADDITIONAL_DETAILS'), icon: 'pi-list',
        rows: this.metadataEntries,
      } : null,
    ];

    // Drop groups where every row is empty (e.g. Status History on an
    // account that's never been touched) so no dead/blank section shows.
    return groups.filter((g): g is NonNullable<typeof g> => !!g && g.rows.some(r => r.value !== null && r.value !== undefined && r.value !== ''));
  }

  /** Account.metadata's free-form key/values as displayable rows — snake_case
   * keys humanized via formatEnumLabel, booleans as Yes/No, arrays joined,
   * nested objects JSON-stringified as a last resort (none of the current
   * type-specific shapes nest, but a future one might). */
  get metadataEntries(): { label: string; value: any; mono: boolean }[] {
    const meta = this.account?.metadata;
    if (!meta || typeof meta !== 'object') return [];
    return Object.entries(meta)
      .filter(([, v]) => v !== null && v !== undefined && v !== '')
      .map(([key, v]) => ({
        label: formatEnumLabel(key),
        value: typeof v === 'boolean' ? this.translate.instant(v ? 'COMMON.YES' : 'COMMON.NO')
          : Array.isArray(v) ? v.join(', ')
          : typeof v === 'object' ? JSON.stringify(v)
          : String(v),
        mono: false,
      }));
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

  /** Mirrors every *appHasPermission + *ngIf gate inside the single
   * top-right action row (Credit/Debit, Settle Loan, Calculate & Apply
   * Interest, Manage Status/Renew/Close Account) — a viewer who fails all
   * of them (e.g. Branch Staff without accounting:update on a loan
   * account) would otherwise still render that row's empty flex container,
   * which still eats a space-y gap on both sides even with nothing visible
   * inside it. Used to *ngIf the whole row away instead. */
  get hasRowActions(): boolean {
    if (!this.account) return false;
    const isLoan = !!this.account.loanApplicationId;
    const isDepositActive = !isLoan && this.account.status === 'ACTIVE';
    const canCreate = this.authService.hasPermission('accounting', 'create');
    if (canCreate && isDepositActive) return true; // Credit / Debit
    if (canCreate && (isLoan ? this.account.status !== 'CLOSED' : this.account.status === 'ACTIVE')) return true; // Calc & Apply Interest
    if (this.authService.hasPermission('loans', 'repay') && isLoan && this.account.status === 'ACTIVE') return true; // Settle Loan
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
