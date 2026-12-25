import { CustomFieldsPanelComponent } from '../../../shared/components/custom-fields/custom-fields-panel/custom-fields-panel.component';
import { NeedsInternetDirective } from '../../../shared/directives/needs-internet.directive';
import { DocumentTarget } from '../../../shared/components/ui/report-download-menu/report-download-menu.component';
import { Component, OnInit, OnDestroy, inject, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { WorkingDateService } from '../../../core/services/working-date.service';
import { CommonModule } from '@angular/common';
import { FormsModule, ReactiveFormsModule, FormArray, FormBuilder } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink, Params } from '@angular/router';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Subject } from 'rxjs';
import { takeUntil, finalize, debounceTime } from 'rxjs/operators';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { AuthService } from '../../auth/auth.service';
import { readListFilters, writeListFilters } from '../../../core/utils/list-filter-sync.util';
import { RealtimeService } from '../../../core/services/realtime.service';
import { GlobalSettingsService } from '../../../core/services/global-settings.service';
import { HasPermissionDirective } from '../../../shared/directives/has-permission.directive';
import { InfiniteScrollDirective } from '../../../shared/directives/infinite-scroll.directive';
import { RecordCountComponent } from '../../../shared/components/ui/record-count/record-count.component';
import { LoadingSkeletonComponent } from '../../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { QuickTransactionModalComponent, TxnType } from '../quick-actions/quick-transaction-modal.component';
import { QuickTransferModalComponent } from '../quick-actions/quick-transfer-modal.component';
import { BackButtonComponent } from '../../../shared/components/ui/back-button/back-button.component';
import { LoanSettleModalComponent } from '../../../shared/components/modals/loan-settle-modal/loan-settle-modal.component';
import { InterestApplyModalComponent } from '../../../shared/components/modals/interest-apply-modal/interest-apply-modal.component';
import { CloseDepositModalComponent } from '../../../shared/components/modals/close-deposit-modal/close-deposit-modal.component';
import { frequencyLabel, nomineeRelationshipLabel, formatEnumLabel } from '../../../shared/utils/format.util';
import { TimeUntilPipe } from '../../../shared/pipes/time-until.pipe';
import { TimeAgoPipe } from '../../../shared/pipes/time-ago.pipe';
import { ReportDownloadMenuComponent } from '../../../shared/components/ui/report-download-menu/report-download-menu.component';
import { CopyButtonComponent } from '../../../shared/components/ui/copy-button/copy-button.component';
import { ACCOUNT_STATUS_OPTIONS as ACCOUNT_STATUSES, accountTypeLabel, accountStatusLabel } from '../../../shared/constants/account-type-options.constant';
import { AuditTrailComponent } from '../../../shared/components/ui/audit-trail/audit-trail.component';
import { ButtonComponent } from '../../../shared/components/ui/button/button.component';
import { ModalShellComponent } from '../../../shared/components/ui/modal-shell/modal-shell.component';
import { ChangeHistoryModalComponent } from '../../../shared/components/modals/change-history-modal/change-history-modal.component';
import { SearchSelectComponent, SearchSelectOption } from '../../../shared/components/ui/search-select/search-select.component';
import { LoanGuarantorsInputComponent, mapGuarantorRowsForSubmit, buildGuarantorRow } from '../../../shared/components/ui/loan-guarantors-input/loan-guarantors-input.component';
import { AccountNomineesInputComponent, mapNomineeRowsForSubmit, buildNomineeRow } from '../../../shared/components/ui/account-nominees-input/account-nominees-input.component';
import { AccrualScheduleComponent } from '../../../shared/components/ui/accrual-schedule/accrual-schedule.component';
import { LoanPeriodScheduleComponent } from '../../../shared/components/ui/loan-period-schedule/loan-period-schedule.component';
import { TransliterationService } from '../../../core/services/transliteration.service';
import { FAMILY_LOOK, ProductFamilyKey } from '../../../shared/components/dashboard/position-summary/position-summary.component';
import { MoneyUpDirective } from '../../../shared/directives/money-up.directive';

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
  imports: [
    CustomFieldsPanelComponent,NeedsInternetDirective, CommonModule, FormsModule, ReactiveFormsModule, RouterLink, TranslateModule, HasPermissionDirective, InfiniteScrollDirective, LoadingSkeletonComponent, QuickTransactionModalComponent, QuickTransferModalComponent, BackButtonComponent, LoanSettleModalComponent, InterestApplyModalComponent, CloseDepositModalComponent, RecordCountComponent, ReportDownloadMenuComponent, CopyButtonComponent, AuditTrailComponent, ButtonComponent, ModalShellComponent, SearchSelectComponent, TimeUntilPipe, TimeAgoPipe, LoanGuarantorsInputComponent, AccountNomineesInputComponent, ChangeHistoryModalComponent, AccrualScheduleComponent, LoanPeriodScheduleComponent, MoneyUpDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './account-detail.component.html',
})
export class AccountDetailComponent implements OnInit, OnDestroy {
  /** Supplies the script form of a nominee/guarantor name on submit. */
  private readonly translit = inject(TransliterationService);

  private workingDate = inject(WorkingDateService);

  private route = inject(ActivatedRoute);
  private router = inject(Router);
  readonly authService = inject(AuthService); // public so the template can call hasPermission()
  private http = inject(HttpClient);
  private realtimeService = inject(RealtimeService);
  private globalSettings = inject(GlobalSettingsService);
  private translate = inject(TranslateService);
  private msg = inject(MessageService);
  readonly cdr = inject(ChangeDetectorRef);
  private fb = inject(FormBuilder);
  private destroy$ = new Subject<void>();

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
  /** "Now" for day counts: the working date (at the current time of day)
   * when the user is working on a past date, else the real clock — so the
   * page's day counts agree with the figures the API computed for that day. */
  refNow(): number {
    const wd = this.workingDate.workingDate();
    if (!wd) return Date.now();
    const [y, m, d] = wd.split('-').map(Number);
    const n = new Date();
    return new Date(y, m - 1, d, n.getHours(), n.getMinutes(), n.getSeconds()).getTime();
  }

  dueDateStatus(dueDate: string | Date | null | undefined): { overdue: boolean; days: number } | null {
    if (!dueDate) return null;
    const due = new Date(dueDate); due.setHours(0, 0, 0, 0);
    const today = new Date(this.refNow()); today.setHours(0, 0, 0, 0);
    const days = Math.round((due.getTime() - today.getTime()) / 86400000);
    return { overdue: days < 0, days: Math.abs(days) };
  }

  /** RBI-style overdue severity ladder (SMA-0 -> SMA-1 -> SMA-2 -> NPA
   * Substandard -> NPA Doubtful), auto-classifying a live loan from its
   * dueDate alone — purely an advisory staff prompt, never persisted or
   * enforced server-side. This app has no stored npaStage/DPD column
   * (ReportsService's own NPA report derives the same way, on every read),
   * so recomputing it here
   * can never drift out of sync with the account's real due date. Returns
   * null for a current (not overdue) or already-closed loan — nothing to
   * flag. */
  loanRiskBucket(account: any): { code: string; severity: 'low' | 'medium' | 'high' | 'critical' | 'severe' } | null {
    if (!account?.loanApplicationId || !account?.dueDate || account.status === 'CLOSED') return null;
    const status = this.dueDateStatus(account.dueDate);
    if (!status?.overdue) return null;
    const days = status.days;
    if (days <= 30) return { code: 'SMA_0', severity: 'low' };
    if (days <= 60) return { code: 'SMA_1', severity: 'medium' };
    if (days <= 90) return { code: 'SMA_2', severity: 'high' };
    if (days <= 365) return { code: 'SUBSTANDARD', severity: 'critical' };
    return { code: 'DOUBTFUL', severity: 'severe' };
  }
  riskBannerClass(severity: string): string {
    switch (severity) {
      case 'low': return 'bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-400';
      case 'medium': return 'bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-400';
      case 'high': return 'bg-orange-50 dark:bg-orange-900/20 text-orange-700 dark:text-orange-400';
      case 'critical': return 'bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-400';
      default: return 'bg-purple-50 dark:bg-purple-900/20 text-purple-700 dark:text-purple-400';
    }
  }
  riskIcon(severity: string): string {
    switch (severity) {
      case 'low': return 'pi-bell';
      case 'medium': return 'pi-phone';
      case 'high': return 'pi-exclamation-triangle';
      default: return 'pi-exclamation-circle';
    }
  }

  /** Whole days elapsed since a given date (disbursement, here) — a plain
   * "how long ago was that" utility, NOT a stand-in for how many days the
   * currently-shown interestOutstanding figure covers. That distinction
   * used to be blurred: this was previously read as "the fresh interest
   * amount is N days old," which is only true for a loan that has NEVER
   * had a repayment/settlement. The moment one happens,
   * loan.lastInterestAccrualDate resets forward (see the backend's
   * attachDisplayExtras()) and the CURRENT interestOutstanding only covers
   * the days since THAT reset — account.interestAccruingSinceDays is the
   * correct figure for "how many fresh days does this amount represent,"
   * this one is now only used for the total-since-disbursement side of
   * alreadyPaidDays()'s breakdown below. Same round-up convention as the
   * backend: any partial day already elapsed counts. */
  interestAccrualDays(disbursedAt: string | Date | null | undefined): number | null {
    if (!disbursedAt) return null;
    const elapsedMs = this.refNow() - new Date(disbursedAt).getTime();
    if (elapsedMs <= 0) return null;
    return Math.ceil(elapsedMs / 86400000);
  }

  /** Days' worth of interest already paid off and settled BEFORE the
   * current fresh accrual window started — i.e. totalDaysSinceDisbursement
   * minus interestAccruingSinceDays. Null (nothing to explain) for a loan
   * that's never had a repayment/settlement, where the two are equal and
   * the plain "(N day(s))" figure already tells the whole story. Once a
   * loan HAS had at least one interest payment, showing only the fresh
   * day-count next to a much older due date reads as confusing/wrong
   * unless it's clear some days were already settled — this is exactly
   * the "5 days, 1 day" confusion this method exists to resolve. */
  alreadyPaidDays(account: any): number | null {
    if (!account?.disbursedAt || account.freshInterestDays == null) return null;
    const totalDays = this.interestAccrualDays(account.disbursedAt);
    if (totalDays == null) return null;
    const paidDays = totalDays - account.freshInterestDays;
    return paidDays > 0 ? paidDays : null;
  }


  /** Interest actually collected (adjInterestEarnedTotal) plus rounding
   * revenue retained (adjRoundingRevenueTotal) — the two components of the
   * profitability bar. Both are cash the bank has realized from this
   * account; neither includes still-outstanding/accrued figures. */
  /** Colour, icon and look of the account's product type (same as the home page cards). */
  readonly LOOK = FAMILY_LOOK;
  get family(): ProductFamilyKey {
    const a = this.account;
    if (a?.loanApplicationId) return 'LOAN';
    const t = a?.accountType;
    if (t === 'SHARE') return 'SHARE';
    // Pigmy is a daily-collection savings account: grouped with Savings & Current.
    if (t === 'FIXED_DEPOSIT' || t === 'RECURRING_DEPOSIT') return 'TERM_DEPOSIT';
    return 'SAVINGS_CURRENT';
  }

  get totalAccountRevenue(): number {
    return this.adjInterestEarnedTotal + this.adjRoundingRevenueTotal;
  }
  get interestEarnedPercent(): number {
    return this.totalAccountRevenue > 0 ? (this.adjInterestEarnedTotal / this.totalAccountRevenue) * 100 : 0;
  }
  get roundingRevenuePercent(): number {
    return this.totalAccountRevenue > 0 ? (this.adjRoundingRevenueTotal / this.totalAccountRevenue) * 100 : 0;
  }
  /** Which profitability-donut slice is currently hovered (wedge or its
   * legend entry — both set the same state), driving the highlight/dim
   * pair on the SVG circles and legend rows. Null when neither is hovered. */
  hoveredProfitSlice: 'interest' | 'rounding' | null = null;

  /** The donut's center label has a fixed ~40px circle to fit into
   * regardless of the account's actual scale, so it can't just print the
   * full number the way the legend rows below it do (those have a whole
   * card row to grow into). A high-value loan settling ₹1,00,000+ of
   * interest would otherwise overflow the ring — abbreviate to
   * lakh/crore (this app's numbers are always INR) so the center label
   * stays a handful of characters at any scale, while the legend keeps
   * showing the exact ₹X.XX figure. Below ₹1,000 there's no overflow risk
   * at all — "₹999.99" is no wider than "₹25.48" already was — so this
   * keeps the full 2-decimal amount instead of rounding it away to a bare
   * whole rupee (₹19.20 read as just "₹19" was the actual bug reported;
   * the paise matter here since the two legend rows below routinely add
   * up to a figure with real cents, e.g. ₹19.19 interest + ₹0.01
   * rounding). */
  compactInr(value: number): string {
    const abs = Math.abs(value);
    const trimmed = (n: number) => n.toFixed(2).replace(/\.?0+$/, '');
    if (abs >= 10000000) return trimmed(value / 10000000) + 'Cr';
    if (abs >= 100000) return trimmed(value / 100000) + 'L';
    if (abs >= 1000) return trimmed(value / 1000) + 'k';
    return value.toFixed(2);
  }

  /** The deposit-side counterpart of totalAccountRevenue above — "how much
   * of this account's total value is money the customer actually earned"
   * (account.interestEarned, the same always-available, transaction-sourced
   * figure the list/detail API now expose for every interest-bearing
   * account — see AccountsService.attachDisplayExtras()'s own comment).
   * `total` prefers the FD/RD "total maturity amount" (live projection
   * while ACTIVE, the durable frozen figure once CLOSED) and falls back to
   * the live current value / plain balance for a non-renewable
   * interest-bearing type (Savings/Current-adjacent), so this single donut
   * works for every account.interestEarned > 0 case without branching by
   * accountType in the template. */
  get depositTotalValue(): number {
    const a = this.account;
    if (!a) return 0;
    return Number(a.maturityAmount ?? a.currentValue ?? a.currentBalance ?? 0);
  }
  get depositInterestEarned(): number {
    return Number(this.account?.interestEarned ?? 0);
  }
  get depositPrincipalPortion(): number {
    return Math.max(0, this.depositTotalValue - this.depositInterestEarned);
  }
  get depositInterestEarnedPercent(): number {
    return this.depositTotalValue > 0 ? (this.depositInterestEarned / this.depositTotalValue) * 100 : 0;
  }

  bankId = ''; branchId = ''; accountId = '';
  showChangeHistory = false;

  /** Already-translated field-key → label map for the shared change-history
   * modal — see that component's own doc comment on why it stays
   * caller-supplied rather than hardcoded there. Only status/renewal fields
   * are tracked for accounts today — see AccountsService.updateStatus()/
   * renew() for exactly what's logged. */
  get changeHistoryFieldLabels(): Record<string, string> {
    const keys = ['status', 'statusReasonCode', 'freezeReference', 'interestRate', 'tenureMonths', 'minimumBalance', 'dailyWithdrawalLimit', 'atmDailyLimit', 'onlineTxnDailyLimit', 'overdraftLimit', 'nomineeName', 'nomineeRelationship', 'agentUserId'];
    const map: Record<string, string> = {};
    for (const k of keys) {
      const key = 'ACCOUNT_DETAIL.CHANGE_LOG.FIELDS.' + k;
      const translated = this.translate.instant(key);
      if (translated !== key) map[k] = translated;
    }
    return map;
  }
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
  activeTab: 'OVERVIEW' | 'TRANSACTIONS' | 'ADJUSTMENTS' | 'TERMS_LOG' = 'OVERVIEW';

  transactions: any[] = [];
  txnTotal = 0;
  txnOffset = 0;
  readonly txnLimit = this.globalSettings.getPageSize('transactions');
  txnLoading = false;
  txnSearch = '';
  private txnSearchTimer: any;

  // Loan accounts only — Settle Loan overrides where the entered amount
  // differed from the calculated figure (see LoanSettlementAdjustmentEntity
  // on the backend). Same infinite-scroll pagination pattern as Transactions
  // above, just a much smaller/rarer list.
  adjustments: any[] = [];
  adjTotal = 0;
  adjOffset = 0;
  readonly adjLimit = this.globalSettings.getPageSize('transactions');
  adjLoading = false;

  // Loan accounts only — Edit Terms history (see LoanTermsChangeLogEntity on
  // the backend). Same small/eager-loaded pattern as adjustments above.
  termsLog: any[] = [];
  termsLogTotal = 0;
  termsLogOffset = 0;
  readonly termsLogLimit = this.globalSettings.getPageSize('transactions');
  termsLogLoading = false;
  // Sum of every positive calculated-vs-entered difference ever recorded
  // for this account — the cash actually retained (never refunded, never
  // applied to the loan) from rounding a settlement up. See
  // AccountsService.getSettlementAdjustments()'s own doc comment.
  adjRoundingRevenueTotal = 0;
  // Real cash collected as interest on this account (sum of interestComponent
  // across posted repayment/settlement transactions) — NOT the still-owed
  // interestOutstanding figure. Loaded alongside the rounding-revenue total
  // since both represent money the bank has actually realized from this
  // account and are shown together as one profitability summary.
  adjInterestEarnedTotal = 0;

  // Overdue-loan reminder history for THIS account — backs the risk
  // banner's "last sent on X" line + reminder count, the Send/Resend
  // button, and the full "View Reminder History" modal. One shared array
  // (most recent first) backs all three so there's a single source of
  // truth instead of a separate "just the last one" endpoint drifting out
  // of sync with the full list. Loaded alongside the closure preview/
  // adjustments (see load()'s success handler) so it's ready by the time
  // the banner renders.
  reminderHistory: any[] = [];
  reminderHistoryTotal = 0;
  reminderHistoryOffset = 0;
  readonly reminderHistoryLimit = 10;
  loadingReminderHistory = false;
  showReminderHistoryModal = false;
  sendingReminder = false;

  /** Most recent reminder attempt, or null if none yet — reminderHistory is
   * always ordered newest-first. */
  get lastReminder(): any {
    return this.reminderHistory[0] ?? null;
  }

  showTxnModal = false;
  showTransferModal = false;
  activeTxnType: TxnType = 'CREDIT';

  readonly accountStatuses = ACCOUNT_STATUSES;
  readonly statusReasonCodes = STATUS_REASON_CODES;
  get accountStatusOptions(): SearchSelectOption[] {
    return this.accountStatuses.map((s) => ({ value: s.value, label: this.translate.instant(s.label) }));
  }
  // Translated status name ("Under Litigation", not the raw "UNDER_LITIGATION"
  // business key) for the header badge.
  statusLabel(status: string | null | undefined): string {
    return accountStatusLabel(status, this.translate);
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
  /** Any status other than ACTIVE has to say why — see AccountsService
   *  .updateStatus(), which enforces the same rule server-side. */
  get statusReasonRequired(): boolean {
    return !!this.newStatus && this.newStatus !== 'ACTIVE';
  }
  /** OTHER on its own explains nothing, so it must carry the note. */
  get statusReasonNoteRequired(): boolean {
    return this.reasonOption === 'OTHER';
  }
  get canSubmitStatus(): boolean {
    if (!this.newStatus) return false;
    if (!this.statusReasonRequired) return true;
    if (!this.reasonOption) return false;
    return !this.statusReasonNoteRequired || !!this.statusReason.trim();
  }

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

  // FD/RD get the dedicated Close Deposit modal (maturity-aware, penalty-
  // aware, pays out interest + balance in one action) instead of the plain
  // Close Account flow above — mirrors isMaturedDeposit()'s own type check.
  // Every other account type (Savings/Current/Share) keeps Close Account,
  // since maturity/penalty concepts don't apply to them.
  get isRenewableDepositAccount(): boolean {
    const t = this.account?.accountType;
    return t === 'FIXED_DEPOSIT' || t === 'RECURRING_DEPOSIT';
  }

  showCloseDepositModal = false;

  openCloseDepositModal() {
    this.showCloseDepositModal = true;
  }

  // Deliberately does NOT close the modal — that would cut off its own
  // "closed and paid out" confirmation screen before the user ever sees it.
  // The modal closes itself (visibleChange -> showCloseDepositModal) only
  // when the user clicks its own Done button; this just refreshes the
  // underlying account data in the background so it's already current by
  // the time the modal does close.
  onDepositClosed() {
    this.load();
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
    // The free-text box belongs to OTHER alone — a picked code is already
    // carried by reasonOption, so mirroring it into the note would duplicate it.
    this.statusReason = '';
  }

  showReverseModal = false;
  reverseSaving = false;
  reverseError: string | null = null;
  reverseReason = '';
  reverseTargetTxn: any = null;

  /** Only the account's single most-recent transaction is ever reversible —
   * mirrors AccountsService.reverseTransaction()'s own "most-recent-only"
   * rule exactly, so the button only ever appears where the backend would
   * actually accept the request. Also excludes anything already reversed,
   * any reversal transaction itself, and any loan/deposit-interest-linked
   * transaction (interestComponent/principalComponent set) — see that
   * method's doc comment for why each of those is out of scope. `transactions`
   * is always fetched newest-first (see loadTransactions()), so index 0 is
   * always "the most recent" without needing a separate sort here. */
  canReverse(t: any): boolean {
    return (
      this.transactions.length > 0 &&
      this.transactions[0] === t &&
      !t.reversed &&
      !t.reversalOfTransactionId &&
      t.interestComponent == null &&
      t.principalComponent == null
    );
  }

  openReverseModal(t: any) {
    this.reverseTargetTxn = t;
    this.reverseReason = '';
    this.reverseError = null;
    this.showReverseModal = true;
  }

  confirmReverse() {
    if (this.reverseSaving || !this.reverseTargetTxn || !this.reverseReason.trim()) return;
    this.reverseSaving = true;
    this.reverseError = null;
    this.http.post(
      `/banks/${this.bankId}/branches/${this.branchId}/customers/${this.account.customerId}/accounts/${this.accountId}/transactions/${this.reverseTargetTxn.id}/reverse`,
      { reason: this.reverseReason.trim() },
    ).pipe(takeUntil(this.destroy$), finalize(() => { this.reverseSaving = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: () => {
          this.showReverseModal = false;
          this.reverseTargetTxn = null;
          this.loadTransactions();
          this.load();
        },
        error: (err) => {
          const m = Array.isArray(err.error?.message) ? err.error.message[0] : err.error?.message;
          this.reverseError = m || 'Could not reverse this transaction.';
          this.cdr.detectChanges();
        },
      });
  }

  setTab(tab: 'OVERVIEW' | 'TRANSACTIONS' | 'ADJUSTMENTS' | 'TERMS_LOG') {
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
      this.adjustments = [];
      this.adjTotal = 0;
      this.adjOffset = 0;
      this.adjRoundingRevenueTotal = 0;
      this.adjInterestEarnedTotal = 0;
      this.termsLog = [];
      this.termsLogTotal = 0;
      this.termsLogOffset = 0;
      this.reminderHistory = [];
      this.reminderHistoryTotal = 0;
      this.reminderHistoryOffset = 0;
      this.closurePreview = null;
      this.loadError = null;
    }
    this.accountId = newAccountId;

    // Restores whichever tab was open before navigating away (e.g. into a
    // linked loan/transaction detail page and back via Location.back()) —
    // same URL-query-param persistence pattern list pages use for filters.
    const savedFilters = readListFilters(this.route);
    const savedTab = savedFilters['tab'];
    this.activeTab = savedTab === 'TRANSACTIONS' || savedTab === 'ADJUSTMENTS' || savedTab === 'TERMS_LOG' || savedTab === 'OVERVIEW' ? savedTab : 'OVERVIEW';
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

  // Why this account's interest is behind: never scheduled, paused, or
  // scheduled with a stale last run. Fetched once alongside the account and
  // ONLY when there is actually un-posted interest to explain — a healthy
  // account never pays for this request. Failure is silent: the alert falls
  // back to neutral wording rather than hiding, because the un-posted
  // interest is a fact on the account itself and stays worth showing even if
  // the reason cannot be determined.
  postingHealth: {
    scheduleState: 'ACTIVE' | 'PAUSED' | 'NOT_SCHEDULED';
    frequency: string | null;
    lastRunAt: string | null;
    lastRunTriggeredBy: string | null;
  } | null = null;

  /**
   * Why this account's interest is behind — or null when it simply is not.
   *
   * Un-posted interest on its own is NOT a problem: between two runs of a
   * daily job, every daily-accruing account legitimately carries one
   * completed-but-unposted period. Alerting on that would fire on every
   * healthy account every day, and staff would learn to ignore the warning
   * long before a real failure produced it. So the alert asks the sharper
   * question — is anything actually going to post this? — which has exactly
   * three failure shapes:
   *
   *   NOT_SCHEDULED / PAUSED  nothing will post it, ever, until someone acts.
   *   JOB_STALE               posting is on, but the job has not run in more
   *                           than two of its own cycles: it is failing or
   *                           was never firing.
   *   ACCOUNT_SKIPPED         the job HAS run since this account was last
   *                           posted, and still did not post it — the run is
   *                           healthy but this account fell out of it.
   *
   * The one-hour slack in ACCOUNT_SKIPPED separates "a later run passed this
   * account over" from "the run that posted it stamped its own row a few
   * milliseconds later", which is the same event, not a skip.
   */
  get postingAlert(): 'NOT_SCHEDULED' | 'PAUSED' | 'JOB_STALE' | 'ACCOUNT_SKIPPED' | null {
    if (!(this.account?.unpostedInterest > 0)) return null;
    const h = this.postingHealth;
    if (!h) return null;
    if (h.scheduleState === 'NOT_SCHEDULED') return 'NOT_SCHEDULED';
    if (h.scheduleState === 'PAUSED') return 'PAUSED';

    const cycleMs = this.jobCycleMs(h.frequency);
    const lastRun = h.lastRunAt ? new Date(h.lastRunAt).getTime() : null;
    if (lastRun == null) return 'JOB_STALE';
    if (Date.now() - lastRun > cycleMs * 2) return 'JOB_STALE';

    const lastPosted = this.account?.lastPostedAt
      ? new Date(this.account.lastPostedAt).getTime()
      : null;
    if (lastPosted != null && lastRun > lastPosted + 60 * 60 * 1000) {
      return 'ACCOUNT_SKIPPED';
    }
    return null;
  }

  private jobCycleMs(frequency: string | null): number {
    const days: Record<string, number> = {
      DAILY: 1, WEEKLY: 7, MONTHLY: 30,
      QUARTERLY: 90, HALF_YEARLY: 182, YEARLY: 365,
    };
    return (days[frequency ?? 'DAILY'] ?? 1) * 24 * 60 * 60 * 1000;
  }

  private loadPostingHealth() {
    if (!(this.account?.unpostedInterest > 0) || !this.bankId) return;
    this.http.get<any>(`/accounts/interest-posting-health/bank/${this.bankId}`)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (r) => { this.postingHealth = r?.data ?? null; this.cdr.detectChanges(); },
        error: () => { this.postingHealth = null; this.cdr.detectChanges(); },
      });
  }

  load() {
    this.loading = true;
    this.loadError = null;
    this.http.get<any>(`/banks/${this.bankId}/branches/${this.branchId}/accounts/${this.accountId}`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.loading = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => {
          this.account = r.data ?? r;
          this.loadPostingHealth();
          if (this.account?.loanApplicationId) {
            this.loadClosurePreview();
            this.loadAdjustments();
            this.loadReminderHistory();
            this.loadTermsLog();
            this.loadGuarantors();
          } else if (this.account) {
            // Non-loan account — nominees are this side's equivalent of a
            // loan's guarantors (see loadNominees()'s own comment).
            this.loadNominees();
            if (this.account.accountType === 'PIGMY') this.loadAgents();
          }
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

  // ── Pigmy collecting agent ──────────────────────────────────────────────
  // Loaded only for pigmy accounts. The list is the branch's staff who can
  // take collections (the same rule the server applies on save), so it also
  // gives the current agent's name; an agent missing from it has left or
  // lost that permission, and the card says so.
  private agents: { id: string; name: string; roleName?: string }[] = [];
  agentsLoaded = false;
  /** Built once per load: search-select must not get a new array every check. */
  agentOptions: SearchSelectOption[] = [];
  currentAgentName: string | null = null;
  showAgentModal = false;
  agentSaving = false;
  agentError: string | null = null;
  /** The chosen agent; a pigmy account must have one, so it can't be cleared. */
  agentPick = '';
  agentPickStart = '';

  private loadAgents() {
    this.agentsLoaded = false;
    this.http.get<any>(`/banks/${this.bankId}/pigmy/agents?branchId=${this.branchId}`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.agentsLoaded = true; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => {
          this.agents = Array.isArray(r?.data) ? r.data : [];
          this.agentOptions = this.agents.map((u) => ({ value: u.id, label: u.name, sublabel: u.roleName ?? '' }));
          const id = this.account?.agentUserId;
          this.currentAgentName = id ? (this.agents.find((u) => u.id === id)?.name ?? null) : null;
        },
        error: () => { this.agents = []; this.agentOptions = []; this.currentAgentName = null; },
      });
  }

  openAgentModal() {
    const id = this.account?.agentUserId ?? '';
    // An agent who is no longer eligible isn't in the list; start empty so
    // a real choice has to be made.
    this.agentPick = this.agents.some((u) => u.id === id) ? id : '';
    this.agentPickStart = id;
    this.agentError = null;
    this.showAgentModal = true;
  }

  submitAgent() {
    if (this.agentSaving || !this.agentPick || this.agentPick === this.agentPickStart) return;
    this.agentSaving = true;
    this.agentError = null;
    this.http.patch(`/banks/${this.bankId}/branches/${this.branchId}/customers/${this.account.customerId}/accounts/${this.accountId}`,
      { agentUserId: this.agentPick })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.agentSaving = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: () => {
          this.showAgentModal = false;
          this.msg.add({ severity: 'success', summary: this.translate.instant('ACCOUNT_DETAIL.AGENT.SAVED') });
          this.load();
        },
        error: (err) => {
          const m = Array.isArray(err.error?.message) ? err.error.message[0] : err.error?.message;
          this.agentError = m || this.translate.instant('ACCOUNT_DETAIL.AGENT.SAVE_FAILED');
        },
      });
  }

  closurePreview: any = null;
  closurePreviewLoading = false;
  showSettleModal = false;
  showInterestApplyModal = false;

  // Edit Terms — see AccountsService.updateLoanTerms()'s own doc comment.
  // Gated behind loans:editTerms (Bank Admin/Branch Manager only) at both
  // the button (*appHasPermission below) and the backend (real enforcement).
  showEditTermsModal = false;
  editTermsSaving = false;
  editTermsError: string | null = null;
  editTermsForm = {
    dueDate: '' as string,
    interestRate: null as number | null,
    penalInterestRate: null as number | null,
    interestAccrualFrequency: '' as string,
    accrualTimingMode: '' as string,
    reason: '',
  };

  get accrualFrequencyOptions(): SearchSelectOption[] {
    return ['DAILY', 'WEEKLY', 'MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'YEARLY']
      .map((v) => ({ value: v, label: this.frequencyLabel(v) }));
  }

  get accrualTimingOptions(): SearchSelectOption[] {
    return ['ROLLING_24H', 'CALENDAR_BOUNDARY']
      .map((v) => ({ value: v, label: this.accrualTimingModeLabel(v) ?? v }));
  }

  /** What the terms were when the modal opened, so `editTermsChanged` can
   * tell an actual edit from a re-submission of the same values. */
  private editTermsOriginal: Record<string, unknown> = {};

  /**
   * Is there anything here worth sending?
   *
   * Every field is prefilled from the loan's current terms, so a form that
   * has been opened and not touched is identical to what is already stored.
   * The backend refuses that (NO_TERMS_CHANGES_PROVIDED), but a button that
   * can only produce an error should not be offered in the first place.
   *
   * The reason is excluded on purpose — it explains a change, it is not one.
   */
  get editTermsChanged(): boolean {
    const norm = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim());
    return Object.keys(this.editTermsOriginal)
      .some((k) => norm((this.editTermsForm as any)[k]) !== norm(this.editTermsOriginal[k]));
  }

  /** Prefills every field from the loan's CURRENT terms, and snapshots them
   * so Save stays disabled until one of them actually differs. */
  openEditTermsModal() {
    const a = this.account;
    this.editTermsForm = {
      dueDate: a.dueDate ? new Date(a.dueDate).toISOString().slice(0, 10) : '',
      interestRate: a.interestRate ?? null,
      penalInterestRate: a.penalInterestRate ?? null,
      interestAccrualFrequency: a.interestAccrualFrequency ?? '',
      accrualTimingMode: a.accrualTimingMode ?? '',
      reason: '',
    };
    const { reason, ...terms } = this.editTermsForm;
    this.editTermsOriginal = { ...terms };
    this.editTermsError = null;
    this.showEditTermsModal = true;
  }

  submitEditTerms() {
    if (this.editTermsSaving || !this.editTermsForm.reason.trim() || !this.editTermsChanged) return;
    this.editTermsSaving = true;
    this.editTermsError = null;
    const f = this.editTermsForm;
    const payload: any = { reason: f.reason.trim() };
    if (f.dueDate) payload.dueDate = f.dueDate;
    if (f.interestRate != null) payload.interestRate = f.interestRate;
    if (f.penalInterestRate != null) payload.penalInterestRate = f.penalInterestRate;
    if (f.interestAccrualFrequency) payload.interestAccrualFrequency = f.interestAccrualFrequency;
    if (f.accrualTimingMode) payload.accrualTimingMode = f.accrualTimingMode;

    this.http.patch(`/banks/${this.bankId}/branches/${this.branchId}/accounts/${this.accountId}/loan-terms`, payload)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.editTermsSaving = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: () => {
          this.showEditTermsModal = false;
          this.load();
          this.loadTermsLog();
        },
        error: (err) => {
          const m = Array.isArray(err.error?.message) ? err.error.message[0] : err.error?.message;
          this.editTermsError = m || 'Could not update this loan\'s terms.';
          this.cdr.detectChanges();
        },
      });
  }

  // Edit Configuration — the deposit-side counterpart to Edit Terms above:
  // AccountsService.update() already existed on the backend (minimumBalance,
  // interestRate, transaction limits, nominee info) but had no frontend
  // caller until now — see that method's own doc comment. One shared form
  // for every non-loan account type (Savings/Current/FD/RD/Share) rather
  // than a per-type variant, same as Edit Terms is one shared form for every
  // loan type. Gated on accounting:update (not loans:editTerms — this isn't
  // a loan) and ACTIVE status (mirrors the backend's own CLOSED guard).
  showEditConfigModal = false;
  editConfigSaving = false;
  editConfigError: string | null = null;
  editConfigForm = {
    minimumBalance: null as number | null,
    interestRate: null as number | null,
    dailyWithdrawalLimit: null as number | null,
    atmDailyLimit: null as number | null,
    onlineTxnDailyLimit: null as number | null,
    overdraftLimit: null as number | null,
  };

  openEditConfigModal() {
    const a = this.account;
    this.editConfigForm = {
      minimumBalance: a.minimumBalance ?? null,
      interestRate: a.interestRate ?? null,
      dailyWithdrawalLimit: a.dailyWithdrawalLimit ?? null,
      atmDailyLimit: a.atmDailyLimit ?? null,
      onlineTxnDailyLimit: a.onlineTxnDailyLimit ?? null,
      overdraftLimit: a.overdraftLimit ?? null,
    };
    this.editConfigError = null;
    this.showEditConfigModal = true;
  }

  submitEditConfig() {
    if (this.editConfigSaving) return;
    this.editConfigSaving = true;
    this.editConfigError = null;
    const f = this.editConfigForm;
    const payload: any = {
      minimumBalance: f.minimumBalance,
      interestRate: f.interestRate,
      dailyWithdrawalLimit: f.dailyWithdrawalLimit,
      atmDailyLimit: f.atmDailyLimit,
      onlineTxnDailyLimit: f.onlineTxnDailyLimit,
      overdraftLimit: f.overdraftLimit,
    };
    Object.keys(payload).forEach((k) => payload[k] == null && delete payload[k]);

    this.http.patch(`/banks/${this.bankId}/branches/${this.branchId}/customers/${this.account.customerId}/accounts/${this.accountId}`, payload)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.editConfigSaving = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: () => {
          this.showEditConfigModal = false;
          this.load();
        },
        error: (err) => {
          const m = Array.isArray(err.error?.message) ? err.error.message[0] : err.error?.message;
          this.editConfigError = m || 'Could not update this account\'s configuration.';
          this.cdr.detectChanges();
        },
      });
  }

  // Surety/guarantors — see LoanGuarantorEntity's own doc comment. Loaded
  // via getLoanDetail() (the same "maker-checker" loan-detail endpoint the
  // apply/approve/disburse flow already uses) since guarantors live on the
  // LOAN APPLICATION, not the account itself — this account row only ever
  // carries loanApplicationId as the join key. Editable here the same way
  // Edit Terms is: loans:editTerms only, since every account reachable on
  // this page is by definition ACTIVE/DISBURSED (a PENDING/APPROVED loan has
  // no account yet to view).
  guarantors: any[] = [];
  guarantorsLoading = false;
  /** The loan's custom field values (they live on the loan application). */
  loanCustomFields: Record<string, any> | null = null;
  loanCustomLoaded = false;
  /** The loan's own principal (LoanApplicationEntity.loanAmount) — not a
   * field on AccountEntity itself, so it's captured off the same
   * getLoanDetail() response loadGuarantors() already fetches, purely to
   * drive the edit modal's running-total-vs-required display. */
  guarantorsLoanAmount: number | null = null;

  get isLoanAgainstDeposit(): boolean {
    return this.account?.accountType === 'LOAN_AGAINST_DEPOSIT';
  }
  showEditGuarantorsModal = false;
  editGuarantorsSaving = false;
  editGuarantorsError: string | null = null;
  editGuarantorsForm: FormArray = this.fb.array([]);

  loadGuarantors() {
    this.guarantorsLoading = true;
    this.http.get<any>(`/maker-checker/${this.account.loanApplicationId}`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.guarantorsLoading = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => {
          const detail = r.data ?? r;
          this.guarantors = detail?.guarantors ?? [];
          this.loanCustomFields = detail?.customFields ?? null;
          this.loanCustomLoaded = true;
          this.guarantorsLoanAmount = detail?.loanAmount != null ? Number(detail.loanAmount) : null;
        },
        error: () => { this.guarantors = []; },
      });
  }

  openEditGuarantorsModal() {
    // Names typed here follow the branch's data entry setting.
    this.translit.useBranch(this.account?.branchId ?? this.branchId);
    this.editGuarantorsForm = this.fb.array(
      (this.guarantors.length ? this.guarantors : [{}]).map((g: any) => buildGuarantorRow(this.fb, g)),
    );
    this.editGuarantorsError = null;
    this.showEditGuarantorsModal = true;
  }

  submitEditGuarantors() {
    if (this.editGuarantorsSaving || this.editGuarantorsForm.invalid) {
      this.editGuarantorsForm.markAllAsTouched();
      this.cdr.detectChanges();
      return;
    }
    this.editGuarantorsSaving = true;
    this.editGuarantorsError = null;
    this.http.patch(`/maker-checker/guarantors/${this.account.loanApplicationId}`, { guarantors: mapGuarantorRowsForSubmit(this.editGuarantorsForm.getRawValue(), this.translit) })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.editGuarantorsSaving = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: () => {
          this.showEditGuarantorsModal = false;
          this.loadGuarantors();
        },
        error: (err) => {
          const m = Array.isArray(err.error?.message) ? err.error.message[0] : err.error?.message;
          this.editGuarantorsError = m || 'Could not update guarantors.';
          this.cdr.detectChanges();
        },
      });
  }

  // Nominees — the deposit/share-account counterpart of guarantors above,
  // deliberately built the same way (own fetch, own full-replace PATCH, own
  // edit modal) rather than folded into Edit Configuration. See
  // AccountNomineeEntity's own doc comment; a `legacy: true` row is the
  // synthetic one the API returns for an account whose nominee was captured
  // under the old single-name model — read-only until it's replaced by
  // saving a real row over it.
  nominees: any[] = [];
  nomineesLoading = false;
  showEditNomineesModal = false;
  editNomineesSaving = false;
  editNomineesError: string | null = null;
  editNomineesForm: FormArray = this.fb.array([]);

  /** What a CLOSED account leads with instead of a bare ₹0.00.
   *
   * ₹0 is genuinely correct once an account closes — a settled loan owes
   * nothing and a closed deposit holds nothing, exactly as a real bank would
   * report it. It's just not INFORMATIVE: it's the one figure that's
   * identical for every closed account ever, so on its own it says nothing
   * about the account actually being looked at. Each type keeps a different
   * record of what it came to, so each shows its own:
   *
   *   · Loan      -> everything repaid over the loan's life (the sum of its
   *                  repayment/settlement DEBITs — see attachDisplayExtras).
   *   · FD / RD   -> the exact payout handed over at closure, frozen in
   *                  AccountEntity.finalPayoutAmount the moment
   *                  closeDeposit() zeroed the balance.
   *   · Savings / Current / Share -> these can only close at ₹0 (the balance
   *                  must be withdrawn first — see updateStatus()'s own
   *                  guard), so there's no separate "final amount" to show;
   *                  the nil balance stays, just labelled as a closing one
   *                  rather than a live one.
   *
   * The ₹0 itself is never hidden — it moves to the line underneath. */
  get closedHeadline(): { labelKey: string; amount: number } {
    const a = this.account;
    if (a?.loanApplicationId) {
      return { labelKey: 'ACCOUNT_DETAIL.TOTAL_REPAID', amount: Number(a.totalRepaid ?? 0) };
    }
    if (a?.finalPayoutAmount != null) {
      return { labelKey: 'ACCOUNT_DETAIL.FINAL_PAYOUT', amount: Number(a.finalPayoutAmount) };
    }
    return { labelKey: 'ACCOUNT_DETAIL.BALANCE_AT_CLOSURE', amount: Number(a?.availableBalance ?? 0) };
  }

  /** Nominees only exist for non-loan accounts (a loan has guarantors
   * instead) — mirrors NOMINEE_REQUIRED_ACCOUNT_TYPES on the backend. */
  get showsNominees(): boolean {
    return !!this.account && !this.account.loanApplicationId;
  }

  private nomineesUrl(): string {
    return `/banks/${this.account.bankId}/branches/${this.account.branchId}/customers/${this.account.customerId}/accounts/${this.account.id}/nominees`;
  }

  loadNominees() {
    this.nomineesLoading = true;
    this.http.get<any>(this.nomineesUrl())
      .pipe(takeUntil(this.destroy$), finalize(() => { this.nomineesLoading = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => { this.nominees = r.data ?? r ?? []; },
        error: () => { this.nominees = []; },
      });
  }

  openEditNomineesModal() {
    // Names typed here follow the branch's data entry setting.
    this.translit.useBranch(this.account?.branchId ?? this.branchId);
    this.editNomineesForm = this.fb.array(
      (this.nominees.length ? this.nominees : [{}]).map((n: any) => buildNomineeRow(this.fb, n)),
    );
    this.editNomineesError = null;
    this.showEditNomineesModal = true;
  }

  submitEditNominees() {
    if (this.editNomineesSaving || this.editNomineesForm.invalid) {
      this.editNomineesForm.markAllAsTouched();
      this.cdr.detectChanges();
      return;
    }
    // Same sum-to-100 pre-check the create form runs — the editor itself
    // already shows the running total live; this stops a submit that would
    // only bounce off AccountsService.assertNomineeSharesTotal100() anyway.
    const total = this.editNomineesForm.getRawValue()
      .reduce((sum: number, n: any) => sum + (Number(n.sharePercentage) || 0), 0);
    if (this.editNomineesForm.length > 0 && Math.abs(total - 100) > 0.01) {
      this.editNomineesError = this.translate.instant(
        total < 100 ? 'ACCOUNTS.NOMINEES.SHARE_SHORTFALL' : 'ACCOUNTS.NOMINEES.SHARE_EXCESS',
        { amount: Math.abs(100 - total).toFixed(2) },
      );
      this.cdr.detectChanges();
      return;
    }
    this.editNomineesSaving = true;
    this.editNomineesError = null;
    this.http.patch(this.nomineesUrl(), { nominees: mapNomineeRowsForSubmit(this.editNomineesForm.getRawValue(), this.translit) })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.editNomineesSaving = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: () => {
          this.showEditNomineesModal = false;
          this.loadNominees();
        },
        error: (err) => {
          const m = Array.isArray(err.error?.message) ? err.error.message[0] : err.error?.message;
          this.editNomineesError = m || this.translate.instant('ACCOUNTS.NOMINEES.UPDATE_FAILED');
          this.cdr.detectChanges();
        },
      });
  }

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

  /** Paginated Settle Loan override history — see `adjustments`' own
   * comment. Mirrors loadTransactions()'s exact infinite-scroll shape. */
  loadAdjustments(loadMore = false) {
    this.adjLoading = true;
    const offset = loadMore ? this.adjOffset : 0;
    const params = new HttpParams().set('limit', this.adjLimit).set('offset', offset);
    this.http.get<any>(`/banks/${this.bankId}/branches/${this.branchId}/accounts/${this.accountId}/settlement-adjustments`, { params })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.adjLoading = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => {
          const data = r.data ?? r ?? [];
          this.adjustments = loadMore ? [...this.adjustments, ...data] : data;
          this.adjTotal  = r.total ?? this.adjustments.length;
          this.adjOffset = this.adjustments.length;
          this.adjRoundingRevenueTotal = r.roundingRevenueTotal ?? 0;
          this.adjInterestEarnedTotal = r.interestEarnedTotal ?? 0;
          this.cdr.detectChanges();
        },
      });
  }

  /** Paginated Edit Terms history — mirrors loadAdjustments()'s exact shape. */
  loadTermsLog(loadMore = false) {
    this.termsLogLoading = true;
    const offset = loadMore ? this.termsLogOffset : 0;
    const params = new HttpParams().set('limit', this.termsLogLimit).set('offset', offset);
    this.http.get<any>(`/banks/${this.bankId}/branches/${this.branchId}/accounts/${this.accountId}/loan-terms-log`, { params })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.termsLogLoading = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => {
          const data = r.data ?? r ?? [];
          this.termsLog = loadMore ? [...this.termsLog, ...data] : data;
          this.termsLogTotal  = r.total ?? this.termsLog.length;
          this.termsLogOffset = this.termsLog.length;
          this.cdr.detectChanges();
        },
      });
  }

  /** Human-readable field labels for the change-log table — keys match
   * UpdateLoanTermsDto's own field names exactly (backend). */
  private readonly termFieldLabels: Record<string, string> = {
    dueDate: 'Due Date',
    interestRate: 'Interest Rate',
    penalInterestRate: 'Penal Rate',
    interestAccrualFrequency: 'Accrual Frequency',
    accrualTimingMode: 'Interest Posting Timing',
  };

  /** [{field, old, new}] rows for one change-log entry's `changes` JSON —
   * dates rendered as plain dd MMM yyyy (no time), rates suffixed with %,
   * everything else shown as-is. */
  termChangeRows(changes: Record<string, { old: any; new: any }>): { label: string; old: string; new: string }[] {
    const fmt = (field: string, v: any) => {
      if (v == null || v === '') return '—';
      if (field === 'dueDate') return new Date(v).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
      if (field === 'interestRate' || field === 'penalInterestRate') return `${v}%`;
      return String(v);
    };
    return Object.entries(changes || {}).map(([field, { old: o, new: n }]) => ({
      label: this.termFieldLabels[field] ?? field,
      old: fmt(field, o),
      new: fmt(field, n),
    }));
  }

  /** Every reminder ever sent/attempted for this account, newest first —
   * backs lastReminder (see its getter), the count shown in the banner,
   * and the "View Reminder History" modal's infinite-scroll list. Same
   * loadMore pagination shape as loadAdjustments()/loadTransactions(). */
  loadReminderHistory(loadMore = false) {
    this.loadingReminderHistory = true;
    const offset = loadMore ? this.reminderHistoryOffset : 0;
    const params = new HttpParams().set('limit', this.reminderHistoryLimit).set('offset', offset);
    this.http.get<any>(`/banks/${this.bankId}/branches/${this.branchId}/accounts/${this.accountId}/loan-reminders`, { params })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.loadingReminderHistory = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => {
          const data = r.data ?? r ?? [];
          this.reminderHistory = loadMore ? [...this.reminderHistory, ...data] : data;
          this.reminderHistoryTotal = r.total ?? this.reminderHistory.length;
          this.reminderHistoryOffset = this.reminderHistory.length;
          this.cdr.detectChanges();
        },
      });
  }

  openReminderHistory() {
    this.showReminderHistoryModal = true;
  }

  /** The risk banner's "Send Reminder"/"Resend" button — fires the same
   * email+staff-notify logic the scheduled sweep uses, for just this one
   * loan, right now. Refreshes reminderHistory on success so the banner
   * (and an open history modal) immediately reflect the new attempt
   * without a full page reload. */
  sendReminder() {
    if (this.sendingReminder) return;
    this.sendingReminder = true;
    this.http.post<any>(`/banks/${this.bankId}/branches/${this.branchId}/accounts/${this.accountId}/loan-reminders/send`, {})
      .pipe(takeUntil(this.destroy$), finalize(() => { this.sendingReminder = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => {
          const d = r.data ?? r;
          if (d.emailQueued) {
            this.msg.add({ severity: 'success', summary: this.translate.instant('ACCOUNT_DETAIL.REMINDER_TOAST.SENT_TITLE'), detail: this.translate.instant('ACCOUNT_DETAIL.REMINDER_TOAST.QUEUED', { n: d.staffNotifiedCount }) });
            // The customer's message finishes after the save; show its result.
            setTimeout(() => this.loadReminderHistory(), 8000);
          } else if (d.emailSent) {
            this.msg.add({ severity: 'success', summary: this.translate.instant('ACCOUNT_DETAIL.REMINDER_TOAST.SENT_TITLE'), detail: this.translate.instant('ACCOUNT_DETAIL.REMINDER_TOAST.SENT', { n: d.staffNotifiedCount }) });
          } else {
            this.msg.add({ severity: 'warn', summary: this.translate.instant('ACCOUNT_DETAIL.REMINDER_TOAST.PARTIAL_TITLE'), detail: d.errorMessage || this.translate.instant('ACCOUNT_DETAIL.REMINDER_TOAST.PARTIAL', { n: d.staffNotifiedCount }) });
          }
          this.loadReminderHistory();
        },
        error: (err) => {
          this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.TOAST.ERROR'), detail: err?.error?.message || this.translate.instant('ACCOUNT_DETAIL.REMINDER_TOAST.FAILED') });
        },
      });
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
  private _docTarget: DocumentTarget | null = null;
  /** Printed forms for this account (same object until the account changes). */
  get docTarget(): DocumentTarget | null {
    if (!this.account || !this.bankId) return null;
    const t = this._docTarget;
    if (!t || t.accountId !== this.accountId || t.accountType !== this.account.accountType || t.bankId !== this.bankId) {
      this._docTarget = { bankId: this.bankId, accountId: this.accountId, accountType: this.account.accountType };
    }
    return this._docTarget;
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

  // trackBy for every loop on this page. The page is OnPush, so each click
  // re-runs change detection; getters such as overviewGroups build new arrays
  // each time, and without trackBy Angular redrew those blocks, replaying
  // their fade-in animation (the "blink" on every click).
  trackByTitle = (_: number, g: { title: string }) => g.title;
  trackByLabel = (_: number, r: { label: string }) => r.label;
  trackByKind = (i: number, q: any) => q?.kind ?? i;
  trackById = (i: number, x: any) => x?.id ?? i;
  trackByIndex = (i: number) => i;

  get overviewGroups(): { title: string; icon: string; rows: { label: string; value: any; mono: boolean; color?: 'emerald' | 'amber' | 'red'; link?: string[] | null; hint?: string }[] }[] {
    const a = this.account;
    if (!a) return [];
    const isLoan = !!a.loanApplicationId;
    const dateStr = (d: any) => d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) : null;
    const t = (key: string, params?: any) => this.translate.instant('ACCOUNT_DETAIL.OVERVIEW.' + key, params);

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
          // Removed entirely for a deposit (not just SIMPLE) — whichever of
          // Payout/Compounding Frequency is actually the relevant, real one
          // for this account's method is now always shown in the Interest
          // Overview card above (same reasoning as Payout Frequency's own
          // long-standing exclusion here, generalized once Compounding
          // Frequency stopped being universally COMPOUND's fixed answer).
          // Still shown for a LOAN via the row below (Interest Accrual
          // Frequency, a different concept — always relevant either way).
          { label: t('LABELS.TENURE_MONTHS'), value: !isLoan ? a.tenureMonths : null, mono: true },
          { label: t('LABELS.INTEREST_CALCULATION_METHOD'), value: (isLoan && a.interestCalculationMethod) ? this.translate.instant('ACCOUNT_PRODUCT_FIELDS.INTEREST_METHOD_OPTIONS.' + a.interestCalculationMethod) : null, mono: false },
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
          // Loan number is in the page header already.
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
          // Nominee details are NOT flat rows here any more — an account can
          // now have several nominees, each with their own name/phone/
          // relationship, so they get their own card below this grid (the
          // exact shape a loan account's Guarantors card already uses)
          // instead of three single-value rows that could only ever describe
          // one person. A loan account shows Guarantors there instead; see
          // NOMINEE_REQUIRED_ACCOUNT_TYPES's own doc comment on why a loan
          // has no nominee concept at all.
        ],
      },
      {
        // Closed On lives in the Created/Updated/Closed By audit-trail card
        // below instead (as part of the Closed By entry's own [date]) — it
        // used to be duplicated here too, showing the same closure moment in
        // two separate sections for no reason. Status History now only
        // covers FROZEN/BLOCKED-style reasons, which is why it disappears
        // entirely (see the empty-group filter below) for a plain closure
        // with no reason/authority reference on file.
        title: t('GROUPS.STATUS_HISTORY'), icon: 'pi-history',
        rows: [
          { label: this.translate.instant('ACCOUNT_DETAIL.OVERVIEW.STATUS_REASON'), value: this.statusReasonText(a), mono: false },
          { label: this.translate.instant('ACCOUNT_DETAIL.OVERVIEW.AUTHORITY_REFERENCE'), value: a.freezeReference, mono: false },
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

  /**
   * The full human-readable reason an account is in its current state —
   * translated code, the typed note, or both joined. This is what gets shown
   * wherever a non-ACTIVE account appears, so nobody has to go digging through
   * change history to find out why an account was frozen.
   */
  statusReasonText(a: any): string | null {
    if (!a) return null;
    const code = this.reasonLabel(a.statusReasonCode);
    const note = (a.statusReasonNote || '').trim();
    // 'Other' contributes nothing on its own — the note IS the reason there.
    if (a.statusReasonCode === 'OTHER') return note || null;
    if (code && note) return `${code} — ${note}`;
    return code || note || null;
  }

  /** Known codes get their translated label; anything else (a free-text
   *  "Other" reason someone typed in) is shown exactly as stored. */
  reasonLabel(code: string | null | undefined): string | null {
    if (!code) return null;
    if (!STATUS_REASON_CODES.includes(code)) return code;
    return this.translate.instant('ACCOUNT_DETAIL.STATUS_MODAL.REASONS.' + code);
  }

  // ── Forward projection ──────────────────────────────────────────────────
  // The same /account-products/simulate engine the Open-Account and
  // Apply-for-Loan screens use, but anchored to THIS account: every input is
  // read off the account itself (its own snapshotted rate, frequency, method
  // and timing), the principal is what it holds right now, and the horizon is
  // the time REMAINING to maturity or the due date — not the original tenure.
  // So it answers "what will this account do from here", which is the question
  // someone looking at a live account is actually asking. Read-only by
  // construction: there is nothing to type.
  /**
   * The loan's real position, from closure-preview. The projection panel used
   * the PRODUCT simulator for loans, which knows nothing about what has been
   * repaid or already accrued — see the template's own comment.
   */
  get loanPosition(): any | null {
    return this.closurePreview?.position ?? null;
  }

  get loanQuotes(): any[] {
    return this.closurePreview?.quotes ?? [];
  }

  /** Period-by-period, straight off the loan's own accrual. */
  get loanSchedule(): any[] {
    return this.closurePreview?.schedule ?? [];
  }

  projection: any = null;
  projectionLoading = false;
  projectionOpen = false;
  projectionMonths: number | null = null;

  /** Only meaningful where there is a horizon to project toward. */
  get canProject(): boolean {
    const a = this.account;
    if (!a || a.status === 'CLOSED') return false;
    if (a.loanApplicationId) return !!a.dueDate && Number(a.principalOutstanding) > 0;
    return !!a.maturityDate && Number(a.currentBalance) > 0;
  }

  /**
   * The remaining term, expressed in the unit the simulator actually reads it
   * in. `tenureMonths` is a misnomer on the LOAN side: the engine interprets it
   * in the product's own tenure unit, so a WEEKLY-accruing loan reads it as
   * weeks. Passing a calendar-month count there projected 4 WEEKS ahead on a
   * loan with 4 months to run, and labelled the result "4 Months".
   *
   * Deposits have no such ambiguity — they are always months.
   */
  private termRemaining(target: string | Date, unit: 'DAYS' | 'WEEKS' | 'MONTHS'): number {
    const now = new Date();
    const end = new Date(target);
    const days = Math.ceil((end.getTime() - now.getTime()) / (24 * 60 * 60 * 1000));
    if (unit === 'DAYS') return Math.max(1, days);
    if (unit === 'WEEKS') return Math.max(1, Math.round(days / 7));
    const whole = (end.getFullYear() - now.getFullYear()) * 12 + (end.getMonth() - now.getMonth());
    return Math.max(1, Math.round(whole + (end.getDate() >= now.getDate() ? 0 : -1)));
  }

  /** A loan's term unit follows its accrual frequency, matching how the
   *  Apply-for-Loan form derives it. Deposits are always months. */
  private get projectionTermUnit(): 'DAYS' | 'WEEKS' | 'MONTHS' {
    const a = this.account;
    if (!a?.loanApplicationId) return 'MONTHS';
    const freq = a.interestAccrualFrequency || a.compoundingFreq;
    if (freq === 'DAILY') return 'DAYS';
    if (freq === 'WEEKLY') return 'WEEKS';
    return 'MONTHS';
  }

  /** Label for the remaining-term figure, in that same unit. */
  get projectionTermUnitLabel(): string {
    const unit = this.projectionTermUnit;
    return this.translate.instant(
      unit === 'DAYS' ? 'LOAN_APPLICATION.UNIT_DAYS'
        : unit === 'WEEKS' ? 'LOAN_APPLICATION.UNIT_WEEKS'
        : 'LOAN_APPLICATION.UNIT_MONTHS',
    );
  }

  toggleProjection() {
    this.projectionOpen = !this.projectionOpen;
    if (!this.projectionOpen) return;
    // A loan reads its own position; only a deposit needs the simulator.
    if (this.account?.loanApplicationId) {
      if (!this.closurePreview) this.loadClosurePreview();
      return;
    }
    if (!this.projection) this.runProjection();
  }

  runProjection() {
    const a = this.account;
    if (!a || !this.canProject) return;
    const isLoan = !!a.loanApplicationId;
    const months = this.termRemaining(isLoan ? a.dueDate : a.maturityDate, this.projectionTermUnit);
    this.projectionMonths = months;
    this.projectionLoading = true;
    this.cdr.detectChanges();

    const body = isLoan
      ? {
          category: 'LOAN',
          principal: Number(a.principalOutstanding) || 0,
          annualRatePercent: Number(a.interestRate) || 0,
          accrualFrequency: a.interestAccrualFrequency || a.compoundingFreq || 'MONTHLY',
          accrualTimingMode: a.accrualTimingMode || 'ROLLING_24H',
          penalInterestRate: a.penalInterestRate ?? null,
          tenureMonths: months,
          interestCalculationMethod: a.interestCalculationMethod ?? undefined,
        }
      : {
          category: 'DEPOSIT',
          principal: Number(a.currentBalance) || 0,
          annualRatePercent: Number(a.interestRate) || 0,
          compoundingFreq: a.compoundingFreq ?? null,
          payoutFreq: a.interestPayoutFreq ?? null,
          accrualTimingMode: a.accrualTimingMode || 'ROLLING_24H',
          tenureMonths: months,
          interestCalculationMethod: a.interestCalculationMethod ?? undefined,
        };

    this.http.post<any>('/account-products/simulate', body)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.projectionLoading = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (res) => { this.projection = res; this.cdr.detectChanges(); },
        error: () => { this.projection = null; this.cdr.detectChanges(); },
      });
  }

  /** The unit this account's schedule steps in, for the per-period heading. */
  get projectionUnitLabel(): string {
    const a = this.account;
    // A SIMPLE-interest deposit never compounds, so its schedule steps on the
    // PAYOUT frequency — reading compoundingFreq there produced a "per
    // quarter" heading over rows the engine had stepped yearly.
    const freq = a?.loanApplicationId
      ? (a?.interestAccrualFrequency || a?.compoundingFreq)
      : (a?.interestCalculationMethod === 'SIMPLE'
          ? (a?.interestPayoutFreq || a?.compoundingFreq)
          : (a?.compoundingFreq || a?.interestPayoutFreq));
    const map: Record<string, string> = {
      DAILY: 'DAY', WEEKLY: 'WEEK', MONTHLY: 'MONTH',
      QUARTERLY: 'QUARTER', HALF_YEARLY: 'HALF-YEAR', YEARLY: 'YEAR',
    };
    const unit = freq ? map[freq] : null;
    return unit ? this.translate.instant('ACCRUAL_SCHEDULE.UNITS.' + unit) : '';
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
      // The coded value and the typed explanation are separate fields now —
      // the code stays a small enumerable set for reporting, the note carries
      // whatever the teller actually wrote.
      statusReasonCode: this.reasonOption || null,
      statusReasonNote: this.statusReason || null,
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
