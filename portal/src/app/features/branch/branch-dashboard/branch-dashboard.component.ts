import { NeedsInternetDirective } from '../../../shared/directives/needs-internet.directive';
import {
  Component, OnInit, OnDestroy, inject, signal, ChangeDetectorRef, ChangeDetectionStrategy, ViewChild,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink, Router } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { Subject } from 'rxjs';
import { takeUntil, finalize, debounceTime } from 'rxjs/operators';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { TooltipModule } from 'primeng/tooltip';
import { AuthService } from '../../auth/auth.service';
import { RealtimeService } from '../../../core/services/realtime.service';
import { HasPermissionDirective } from '../../../shared/directives/has-permission.directive';
import { CustomerSearchModalComponent } from '../quick-actions/customer-search-modal.component';
import { QuickTransactionModalComponent, TxnType } from '../quick-actions/quick-transaction-modal.component';
import { QuickTransferModalComponent } from '../quick-actions/quick-transfer-modal.component';
import { CustomerOnboardModalComponent } from '../../../shared/components/modals/customer-onboard-modal/customer-onboard-modal.component';
import { CustomerAccountsComponent } from '../../admin/banks/branch-detail/customer-detail/tabs/customer-accounts/customer-accounts.component';
import { TxnFlowChartComponent } from '../../../shared/components/charts/txn-flow-chart/txn-flow-chart.component';
import { DonutChartComponent } from '../../../shared/components/charts/donut-chart/donut-chart.component';
import { TrendAreaChartComponent } from '../../../shared/components/charts/trend-area-chart/trend-area-chart.component';
import { PositionSummaryComponent } from '../../../shared/components/dashboard/position-summary/position-summary.component';
import { ProductFlowComponent } from '../../../shared/components/dashboard/product-flow/product-flow.component';
import { FollowUpsComponent } from '../../../shared/components/dashboard/follow-ups/follow-ups.component';
import { PigmyTodayComponent } from '../../../shared/components/dashboard/pigmy-today/pigmy-today.component';
import { ChartExpandModalComponent, ExpandableChartKind } from '../../../shared/components/charts/chart-expand-modal/chart-expand-modal.component';
import { ButtonComponent } from '../../../shared/components/ui/button/button.component';
import { NavZoneDirective } from '../../../shared/directives/nav-zone.directive';
import { NavConfirmDialogComponent } from '../../../shared/components/nav-confirm/nav-confirm-dialog.component';
import { formatCurrencyExact } from '../../../shared/utils/format.util';
import { bucketDayRange, growthTotal, loanFigureFor, loanFlowPoints, loanTotals, txnTotals } from '../../../shared/utils/dashboard-chart.util';
import { TrendPoint } from '../../../shared/components/charts/trend-area-chart/trend-area-chart.component';
import { TxnFlowPoint } from '../../../shared/components/charts/txn-flow-chart/txn-flow-chart.component';

import { CashCountModalComponent } from '../../../shared/components/modals/cash-count-modal/cash-count-modal.component';

@Component({
  selector: 'app-branch-dashboard',
  standalone: true,
  imports: [NeedsInternetDirective, 
    CommonModule, FormsModule, RouterLink, TranslateModule, TooltipModule, HasPermissionDirective,
    CustomerSearchModalComponent, QuickTransactionModalComponent,
    QuickTransferModalComponent,
    CustomerOnboardModalComponent, TxnFlowChartComponent, DonutChartComponent, TrendAreaChartComponent, PositionSummaryComponent, ProductFlowComponent, FollowUpsComponent, PigmyTodayComponent,
    ChartExpandModalComponent, ButtonComponent, CashCountModalComponent, CustomerAccountsComponent, NavZoneDirective, NavConfirmDialogComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './branch-dashboard.component.html',
})
export class BranchDashboardComponent implements OnInit, OnDestroy {
  readonly authService = inject(AuthService);
  private http         = inject(HttpClient);
  private realtimeService = inject(RealtimeService);
  readonly cdr         = inject(ChangeDetectorRef);
  readonly router      = inject(Router);
  private translate    = inject(TranslateService);
  private destroy$     = new Subject<void>();

  bankId   = '';
  branchId = '';
  userName = '';
  today    = new Date();

  loadingStats    = signal(true);
  loadingActivity = signal(false);

  dashData: any        = null;
  recentCustomers: any[] = [];
  recentActivity: any[]  = [];
  pendingCount = 0;

  showSearch      = false;
  showTransfer    = false;
  showTxnModal    = false;
  activeTxnType: TxnType = 'CREDIT';
  showNewCustomer = false;
  showCashCount = false;

  /** Same gating as the platform/bank dashboard: a branch user who can act
   * on approvals gets the full financial-analytics view; a pure data-entry
   * Staff member gets the lighter Quick-Actions-only view instead. */
  /** Money figures and charts (Home page → "Money figures & charts" permission). */
  get canFinance(): boolean { return this.authService.hasPermission('dashboard', 'finance'); }
  /** "Who to call today" card (Home page → "Follow-ups" permission). */
  get canFollowUps(): boolean { return this.authService.hasPermission('dashboard', 'followUps'); }
  /** Each card also needs the data it shows. */
  can(resource: string): boolean { return this.authService.hasPermission(resource, 'read'); }

  get isBranchDecisionMaker(): boolean {
    return this.canFinance;
  }

  readonly PERIODS = ['1D','1W','1M','3M','6M','1Y'];
  period          = signal<string>('1M');
  chartData       = signal<any>(null);
  chartLoading    = signal(false);
  showCustomRange = signal(false);
  /** Period of the analytics, for the figure pages a tile opens. */
  flowQuery(): Record<string, string> {
    return this.activeFrom && this.activeTo
      ? { from: this.activeFrom, to: this.activeTo }
      : { period: this.period() };
  }

  activeFrom: string | null = null;
  activeTo: string | null = null;
  customFrom = '';
  customTo   = '';

  ngOnInit() {
    const p = this.authService.getUserProfile();
    this.bankId   = p?.bankId   || '';
    this.branchId = p?.branchId || '';
    this.userName = p?.firstName || '';
    if (!this.bankId || !this.branchId) return;
    this.loadStats();
    if (this.can('customers')) this.loadRecentCustomers();
    if (this.canFinance) this.loadCharts();

    // Live: pending-approval count, KPI stats, the recent-customers list, and
    // every analytics chart all stay current without a manual refresh.
    this.realtimeService.onResource(['customers', 'loans', 'accounts', 'transactions'])
      .pipe(debounceTime(500), takeUntil(this.destroy$))
      .subscribe((event) => {
        if (event.branchId && event.branchId !== this.branchId) return;
        this.loadStats();
        if (event.resource === 'customers' && this.can('customers')) this.loadRecentCustomers();
        if (this.canFinance) this.loadCharts();
      });
  }

  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  loadCharts() {
    this.chartLoading.set(true);
    const params = (this.activeFrom && this.activeTo)
      ? `from=${this.activeFrom}&to=${this.activeTo}`
      : `period=${this.period()}`;
    this.http.get<any>(`/dashboard/charts?${params}`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.chartLoading.set(false); this.cdr.detectChanges(); }))
      .subscribe({
        next: (d) => { this.chartData.set(d); this.cdr.detectChanges(); },
        error: () => { this.chartLoading.set(false); this.cdr.detectChanges(); },
      });
  }

  setPeriod(p: string) {
    this.period.set(p);
    this.showCustomRange.set(false);
    this.activeFrom = null;
    this.activeTo = null;
    this.loadCharts();
  }

  toggleCustomRange() { this.showCustomRange.set(!this.showCustomRange()); }

  applyCustomRange() {
    if (!this.customFrom || !this.customTo) return;
    this.activeFrom = this.customFrom;
    this.activeTo = this.customTo;
    this.loadCharts();
  }

  // ── "View in modal" — independent period selector, never touches this
  // page's own period/customFrom/customTo (see ChartExpandModalComponent). ──
  expandedChart = signal<ExpandableChartKind | null>(null);
  expandedChartTitle = '';

  expandChart(kind: ExpandableChartKind, titleKey: string) {
    this.expandedChartTitle = this.translate.instant(titleKey);
    this.expandedChart.set(kind);
  }

  onExpandModalVisibleChange(visible: boolean) {
    if (!visible) this.expandedChart.set(null);
  }

  balanceSummary(): any {
    return this.chartData()?.balanceSummary || null;
  }

  /** A chart point click resolves to the calendar-day range that bucket
   * covers — jump straight to this branch's (already date-filterable)
   * transactions table. */
  /** A point on Deposits vs Withdrawals → that day's deposits, or withdrawals. */
  onChartPointClick(e: { dateFrom: string; dateTo: string; series: 0 | 1 | null }) {
    if (e.series === null) return;
    this.router.navigate(['/figures', e.series === 0 ? 'FLOW_PAID_IN' : 'FLOW_TAKEN_OUT'], { queryParams: { from: e.dateFrom, to: e.dateTo } });
  }

  formatCurrency(v: number | null | undefined): string { return formatCurrencyExact(v); }
  /** Every amount on this page, to the paisa. */
  readonly money = formatCurrencyExact;

  // ── Chart totals and click-through ─────────────────────────────────
  // Navigation from here is confirmed by the page's guard (appNavZone).

  growthTotal(): number { return growthTotal(this.chartData()?.customerGrowth); }

  /** A day (or hour) on Customer Growth → the members who joined then. */
  onGrowthPointClick(e: { point: TrendPoint }) {
    const r = bucketDayRange(e.point.bucketStart, e.point.bucketEnd);
    if (r) this.router.navigate(['/figures', 'NEW_CUSTOMERS'], { queryParams: r });
  }

  loanFlowPoints(): TxnFlowPoint[] { return loanFlowPoints(this.chartData()?.loanDisbursed); }
  loanTotals() { return loanTotals(this.chartData()?.loanDisbursed); }
  txnTotals() { return txnTotals(this.chartData()?.txnVolume); }

  onLoanFlowClick(e: { dateFrom: string; dateTo: string; index: number; series: 0 | 1 | null }) {
    const key = e.series === 0 ? 'LOANS_GIVEN' : e.series === 1 ? 'LOANS_RECOVERED' : loanFigureFor(this.loanFlowPoints()[e.index]);
    this.router.navigate(['/figures', key], { queryParams: { from: e.dateFrom, to: e.dateTo } });
  }

  onKycSliceClick(slice: { key?: string }) {
    // Active members only, as the donut counts them.
    if (slice.key) this.router.navigate(['/figures', 'KYC'], { queryParams: { status: slice.key } });
  }

  loadStats() {
    this.loadingStats.set(true);
    this.http.get<any>('/dashboard/stats')
      .pipe(takeUntil(this.destroy$), finalize(() => { this.loadingStats.set(false); this.cdr.detectChanges(); }))
      .subscribe({ next: (d) => { this.dashData = d; this.pendingCount = d.pendingApprovals ?? 0; this.cdr.detectChanges(); } });
  }

  loadRecentCustomers() {
    this.http.get<any>(`/banks/${this.bankId}/branches/${this.branchId}/customers?limit=10`)
      .pipe(takeUntil(this.destroy$))
      .subscribe({ next: (r) => { this.recentCustomers = r.data ?? r ?? []; this.cdr.detectChanges(); } });
  }

  /** Clickable stat pills shown inside the hero banner — Pending Approvals
   * and Loans both route to My Tasks, the one place a branch user actually
   * acts on either (Staff can view/read there even without approve rights). */
  heroStats(): any[] {
    const d = this.dashData;
    const t = (key: string) => this.translate.instant('DASHBOARD.TILE.' + key);
    const p = this.authService.getUserProfile();
    // Only someone who approves sees the approvals tile (for anyone else
    // the server sends 0); everyone else gets the KYC still to finish.
    const approver = !!p?.isLoanApprover; // the count is loan applications only
    const stats: any[] = [
      { label: t('ACTIVE_CUSTOMERS'), value: d?.totalCustomers ?? '—', route: ['/branch', 'customers'], query: { status: 'true' } },
      { label: t('ACTIVE_ACCOUNTS'),  value: d?.totalAccounts  ?? '—', route: ['/branch', 'accounts'],  query: { status: 'ACTIVE' } },
      approver
        ? { label: t('LOANS_TO_APPROVE'), value: d?.pendingApprovals ?? '—', route: ['/my-tasks'], query: null, urgent: (d?.pendingApprovals ?? 0) > 0 }
        : { label: t('KYC_PENDING'), value: d?.kycBreakdown?.['PENDING'] ?? 0, route: ['/branch', 'customers'], query: { status: 'true', kycStatus: 'PENDING' } },
      { label: t('LIVE_LOANS'),       value: d?.totalLoans     ?? '—', route: ['/branch', 'loans'],     query: { status: 'DISBURSED' } },
    ];
    return stats;
  }


  greeting(): string {
    const h = new Date().getHours();
    return this.translate.instant(h < 12 ? 'DASHBOARD.TXT.MORNING' : h < 17 ? 'DASHBOARD.TXT.AFTERNOON' : 'DASHBOARD.TXT.EVENING');
  }

  /** Dynamic gradient based on time of day — mirrors dashboard.component.ts's
   * heroBg() so every dashboard-style page shares the same visual identity. */
  /**
   * The hero band, shaded by time of day.
   *
   * Deliberately a NARROW two-stop ramp inside one hue rather than the old
   * blue-indigo-violet sweep: the point is a surface with some depth to it,
   * not a display of colours. Every stop is within the navy the rest of the
   * app now uses for its darks, so the band belongs to the same palette as
   * the buttons and the headings instead of being its own event.
   */
  heroBg(): string {
    const h = new Date().getHours();
    if (h < 6)  return 'linear-gradient(135deg, #0a1229 0%, #101c3d 100%)'; // night
    if (h < 12) return 'linear-gradient(135deg, #16255a 0%, #1b36a8 100%)'; // morning
    if (h < 17) return 'linear-gradient(135deg, #101c3d 0%, #1e42d6 100%)'; // afternoon
    return 'linear-gradient(135deg, #101c3d 0%, #1c3184 100%)';             // evening
  }

  kycItems(): any[] {
    const kyc = this.dashData?.kycBreakdown;
    if (!kyc) return [];
    const total = Object.values(kyc).reduce((a:any,b:any)=>a+b,0) as number;
    const t = (key: string) => this.translate.instant(key);
    const cfg: Record<string,any> = {
      VERIFIED:    { label: t('COMMON.KYC_STATUS.VERIFIED'), hex:'#10b981' },
      PENDING:     { label: t('COMMON.KYC_STATUS.PENDING'),  hex:'#fbbf24' },
      REJECTED:    { label: t('COMMON.KYC_STATUS.REJECTED'), hex:'#ef4444' },
      NOT_STARTED: { label: t('BRANCH_DASHBOARD.KYC_NOT_STARTED'), hex:'#cbd5e1' },
    };
    return Object.entries(kyc)
      .map(([s,c]:any) => ({ key: s, ...(cfg[s]||{label:s,hex:'#94a3b8'}), count:c, pct:total?(c/total)*100:0 }))
      .filter(i=>i.count>0);
  }

  /** Loan Pipeline — status breakdown for loans created in the SELECTED
   * period, same as bank/platform level. */
  loanChartData(): any[] {
    const loans = this.chartData()?.loanPipeline;
    if (!loans || !Object.keys(loans).length) return [];
    const total = Object.values(loans).reduce((a: any, b: any) => a + b, 0) as number;
    if (!total) return [];
    const cfg: Record<string, any> = {
      PENDING:   { label:this.translate.instant('DASHBOARD.TXT.L_PENDING'),   hex:'#fbbf24' },
      APPROVED:  { label:this.translate.instant('DASHBOARD.TXT.L_APPROVED'),  hex:'#34d399' },
      REJECTED:  { label:this.translate.instant('DASHBOARD.TXT.L_REJECTED'),  hex:'#f87171' },
      DISBURSED: { label:this.translate.instant('DASHBOARD.TXT.L_DISBURSED'), hex:'#60a5fa' },
      CLOSED:    { label:this.translate.instant('DASHBOARD.TXT.L_CLOSED'),    hex:'#cbd5e1' },
    };
    return Object.entries(loans)
      .map(([s, c]: any) => ({ key:s, label:cfg[s]?.label||s, count:c, hex:cfg[s]?.hex||'#94a3b8', pct:Math.round((c/total)*100) }))
      .filter(i => i.count > 0).sort((a,b) => b.count - a.count);
  }

  /** A Loan Pipeline slice → the applications made in this period with that
   *  status, exactly as the slice counts them. (It used to open My Tasks,
   *  which is the approval queue, not this list.) */
  onLoanSliceClick(slice: { key?: string }) {
    this.router.navigate(['/figures', 'LOAN_PIPELINE'],
      { queryParams: { ...this.flowQuery(), ...(slice?.key ? { status: slice.key } : {}) } });
  }

  ticketChartData(): any[] {
    const tickets = this.chartData()?.ticketBreakdown;
    if (!tickets || !Object.keys(tickets).length) return [];
    const total = Object.values(tickets).reduce((a: any, b: any) => a + b, 0) as number;
    if (!total) return [];
    const cfg: Record<string, any> = {
      OPEN:                 { label:this.translate.instant('DASHBOARD.TXT.T_OPEN'),        hex:'#60a5fa' },
      IN_PROGRESS:          { label:this.translate.instant('DASHBOARD.TXT.T_IN_PROGRESS'), hex:'#fbbf24' },
      WAITING_ON_REPORTER:  { label:this.translate.instant('DASHBOARD.TXT.T_WAITING'),     hex:'#fb923c' },
      RESOLVED:             { label:this.translate.instant('DASHBOARD.TXT.T_RESOLVED'),    hex:'#34d399' },
      CLOSED:               { label:this.translate.instant('DASHBOARD.TXT.T_CLOSED'),      hex:'#cbd5e1' },
    };
    return Object.entries(tickets)
      .map(([s, c]: any) => ({ key:s, label:cfg[s]?.label||s, count:c, hex:cfg[s]?.hex||'#94a3b8', pct:Math.round((c/total)*100) }))
      .filter(i => i.count > 0).sort((a,b) => b.count - a.count);
  }

  /** A Support Tickets slice → the tickets raised in this period with that status. */
  onTicketSliceClick(slice: { key?: string }) {
    if (!slice.key) return;
    this.router.navigate(['/figures', 'TICKETS'], { queryParams: { ...this.flowQuery(), status: slice.key } });
  }

  navigateCustomer(c: any) {
    this.router.navigate(['/branch','customers',c.id]);
  }

  @ViewChild('accountForm') accountForm?: CustomerAccountsComponent;

  /** The Open Account form exists only for users who may open accounts. */
  get canOpenAccounts(): boolean { return this.authService.hasPermission('accounting', 'create'); }

  openAccountForm() { this.accountForm?.openCreateDialog(); }

  openTxnModal(type: TxnType) { this.activeTxnType = type; this.showTxnModal = true; }
  /**
   * The account just opened from the shortcut, if any.
   *
   * Held rather than navigated to: the clerk asked to open an account, not to
   * go somewhere. They are most likely opening several in a row, so the
   * dashboard stays put and offers the new account as a link they can take or
   * ignore. Cleared when they dismiss it or open another.
   */
  openedAccount: { id: string; accountNumber: string } | null = null;

  onAccountOpened(account: { id: string; accountNumber: string } | null): void {
    this.openedAccount = account ?? null;
    // The headline counters include this account now.
    this.loadStats();
    this.cdr.detectChanges();
  }

  dismissOpenedAccount(): void {
    this.openedAccount = null;
    this.cdr.detectChanges();
  }
  onTxnPosted() { this.loadStats(); }
  onCustomerCreated() { this.loadStats(); if (this.can('customers')) this.loadRecentCustomers(); }
}
