import {
  Component, OnInit, OnDestroy, inject, signal, ChangeDetectorRef, ChangeDetectionStrategy,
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
import { ChartExpandModalComponent, ExpandableChartKind } from '../../../shared/components/charts/chart-expand-modal/chart-expand-modal.component';
import { ButtonComponent } from '../../../shared/components/ui/button/button.component';

@Component({
  selector: 'app-branch-dashboard',
  standalone: true,
  imports: [
    CommonModule, FormsModule, RouterLink, TranslateModule, TooltipModule, HasPermissionDirective,
    CustomerSearchModalComponent, QuickTransactionModalComponent,
    QuickTransferModalComponent,
    CustomerOnboardModalComponent, TxnFlowChartComponent, DonutChartComponent, TrendAreaChartComponent,
    ChartExpandModalComponent, ButtonComponent,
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

  /** Same gating as the platform/bank dashboard: a branch user who can act
   * on approvals gets the full financial-analytics view; a pure data-entry
   * Staff member gets the lighter Quick-Actions-only view instead. */
  get isBranchDecisionMaker(): boolean {
    return this.authService.hasPermission('loans', 'approve') || this.authService.hasPermission('customers', 'approve');
  }

  readonly PERIODS = ['1D','1W','1M','3M','6M','1Y'];
  period          = signal<string>('1M');
  chartData       = signal<any>(null);
  chartLoading    = signal(false);
  showCustomRange = signal(false);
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
    this.loadRecentCustomers();
    if (this.isBranchDecisionMaker) this.loadCharts();

    // Live: pending-approval count, KPI stats, the recent-customers list, and
    // every analytics chart all stay current without a manual refresh.
    this.realtimeService.onResource(['customers', 'loans', 'accounts', 'transactions'])
      .pipe(debounceTime(500), takeUntil(this.destroy$))
      .subscribe((event) => {
        if (event.branchId && event.branchId !== this.branchId) return;
        this.loadStats();
        if (event.resource === 'customers') this.loadRecentCustomers();
        if (this.isBranchDecisionMaker) this.loadCharts();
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

  expandChart(kind: ExpandableChartKind, title: string) {
    this.expandedChartTitle = title;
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
  onChartPointClick(range: { dateFrom: string; dateTo: string }) {
    this.router.navigate(['/branch/transactions'], { queryParams: range });
  }

  formatCurrency(v: number | null | undefined): string {
    const n = Number(v ?? 0);
    return '₹' + n.toLocaleString('en-IN', { maximumFractionDigits: 0 });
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
    const t = (key: string) => this.translate.instant(key);
    return [
      { label: t('BRANCH_DASHBOARD.STATS.TOTAL_CUSTOMERS'),   value: d?.totalCustomers    ?? '—', route: ['/branch', 'customers'] },
      { label: t('BRANCH_DASHBOARD.STATS.ACTIVE_ACCOUNTS'),   value: d?.totalAccounts     ?? '—', route: ['/branch', 'accounts']  },
      { label: t('BRANCH_DASHBOARD.STATS.PENDING_APPROVALS'), value: d?.pendingApprovals  ?? '—', route: ['/my-tasks'], urgent: (d?.pendingApprovals ?? 0) > 0 },
      { label: t('BRANCH_DASHBOARD.STATS.LOANS'),             value: d?.totalLoans        ?? '—', route: ['/my-tasks'] },
    ];
  }

  greeting(): string {
    const h = new Date().getHours();
    if (h < 12) return 'Good morning';
    if (h < 17) return 'Good afternoon';
    return 'Good evening';
  }

  /** Dynamic gradient based on time of day — mirrors dashboard.component.ts's
   * heroBg() so every dashboard-style page shares the same visual identity. */
  heroBg(): string {
    const h = new Date().getHours();
    if (h < 6)  return 'linear-gradient(135deg, #1e1b4b 0%, #312e81 50%, #1e40af 100%)';
    if (h < 12) return 'linear-gradient(135deg, #1d4ed8 0%, #4f46e5 50%, #7c3aed 100%)';
    if (h < 17) return 'linear-gradient(135deg, #4338ca 0%, #6d28d9 50%, #7c3aed 100%)';
    return 'linear-gradient(135deg, #1e3a5f 0%, #312e81 50%, #4c1d95 100%)';
  }

  accountTypeChartData(): any[] {
    const raw: {type:string, count:number}[] = this.dashData?.accountTypeBreakdown || [];
    if (!raw.length) return [];
    const hexes = ['#60a5fa','#a78bfa','#34d399','#fbbf24','#fb7185','#22d3ee'];
    return raw.map((r, i) => ({ label: r.type?.replace(/_/g,' ') || 'Unknown', count: r.count, hex: hexes[i % hexes.length] }));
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
      .map(([s,c]:any) => ({ ...(cfg[s]||{label:s,hex:'#94a3b8'}), count:c, pct:total?(c/total)*100:0 }))
      .filter(i=>i.count>0);
  }

  // ── Loans Disbursed bar chart ─────────────────────────────────────
  loanDisbursedData(): { label: string; count: number; amount: number; barPct: number }[] {
    const raw: { label: string; count: number; amount: number }[] = this.chartData()?.loanDisbursed || [];
    if (!raw.length) return [];
    const maxAmt = Math.max(...raw.map(r => r.amount), 1);
    return raw.map(r => ({ ...r, barPct: Math.round((r.amount / maxAmt) * 100) }));
  }

  /** Loan Pipeline — status breakdown for loans created in the SELECTED
   * period, same as bank/platform level. */
  loanChartData(): any[] {
    const loans = this.chartData()?.loanPipeline;
    if (!loans || !Object.keys(loans).length) return [];
    const total = Object.values(loans).reduce((a: any, b: any) => a + b, 0) as number;
    if (!total) return [];
    const cfg: Record<string, any> = {
      PENDING:   { label:'Pending',  hex:'#fbbf24' },
      APPROVED:  { label:'Approved', hex:'#34d399' },
      REJECTED:  { label:'Rejected', hex:'#f87171' },
      DISBURSED: { label:'Disbursed',hex:'#60a5fa' },
      CLOSED:    { label:'Closed',   hex:'#cbd5e1' },
    };
    return Object.entries(loans)
      .map(([s, c]: any) => ({ key:s, label:cfg[s]?.label||s, count:c, hex:cfg[s]?.hex||'#94a3b8', pct:Math.round((c/total)*100) }))
      .filter(i => i.count > 0).sort((a,b) => b.count - a.count);
  }

  /** /loans is blocked for branch-scoped users (notBranchScopedGuard), so —
   * unlike the platform/bank level version — a slice click here can only
   * jump to the one loan queue branch staff actually have: My Tasks. */
  onLoanSliceClick() {
    this.router.navigate(['/my-tasks']);
  }

  ticketChartData(): any[] {
    const tickets = this.chartData()?.ticketBreakdown;
    if (!tickets || !Object.keys(tickets).length) return [];
    const total = Object.values(tickets).reduce((a: any, b: any) => a + b, 0) as number;
    if (!total) return [];
    const cfg: Record<string, any> = {
      OPEN:                 { label:'Open',           hex:'#60a5fa' },
      IN_PROGRESS:          { label:'In Progress',     hex:'#fbbf24' },
      WAITING_ON_REPORTER:  { label:'Awaiting Reply',  hex:'#fb923c' },
      RESOLVED:             { label:'Resolved',        hex:'#34d399' },
      CLOSED:               { label:'Closed',          hex:'#cbd5e1' },
    };
    return Object.entries(tickets)
      .map(([s, c]: any) => ({ key:s, label:cfg[s]?.label||s, count:c, hex:cfg[s]?.hex||'#94a3b8', pct:Math.round((c/total)*100) }))
      .filter(i => i.count > 0).sort((a,b) => b.count - a.count);
  }

  onTicketSliceClick(slice: { key?: string }) {
    if (!slice.key) return;
    this.router.navigate(['/tickets'], { queryParams: { status: slice.key } });
  }

  navigateCustomer(c: any) {
    this.router.navigate(['/branch','customers',c.id]);
  }

  openTxnModal(type: TxnType) { this.activeTxnType = type; this.showTxnModal = true; }
  openAccountSearch() { this.showSearch = true; }
  onTxnPosted() { this.loadStats(); }
  onCustomerCreated() { this.loadStats(); this.loadRecentCustomers(); }
}
