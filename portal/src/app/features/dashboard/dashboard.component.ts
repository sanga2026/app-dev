import {
  Component, OnInit, OnDestroy, inject, signal, ChangeDetectorRef,
  ChangeDetectionStrategy,
} from '@angular/core';
import { CommonModule, DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule, Router, ActivatedRoute } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { Subject } from 'rxjs';
import { takeUntil, finalize, debounceTime } from 'rxjs/operators';
import { TranslateModule } from '@ngx-translate/core';
import { TooltipModule } from 'primeng/tooltip';

import { AuthService } from '../auth/auth.service';
import { RealtimeService } from '../../core/services/realtime.service';
import { TxnFlowChartComponent } from '../../shared/components/charts/txn-flow-chart/txn-flow-chart.component';
import { TrendAreaChartComponent } from '../../shared/components/charts/trend-area-chart/trend-area-chart.component';
import { DonutChartComponent } from '../../shared/components/charts/donut-chart/donut-chart.component';
import { RadialGaugeChartComponent } from '../../shared/components/charts/radial-gauge-chart/radial-gauge-chart.component';
import { ChartExpandModalComponent, ExpandableChartKind } from '../../shared/components/charts/chart-expand-modal/chart-expand-modal.component';
import { BankFilterComponent } from '../../shared/components/ui/bank-filter/bank-filter.component';
import { BranchFilterComponent } from '../../shared/components/ui/branch-filter/branch-filter.component';
import { CountUpDirective } from '../../shared/directives/count-up.directive';
import { formatCurrencyExact } from '../../shared/utils/format.util';
import { timeAgo } from '../../shared/utils/format.util';
import { readListFilters, writeListFilters } from '../../core/utils/list-filter-sync.util';
import { ButtonComponent } from '../../shared/components/ui/button/button.component';

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [
    CommonModule, FormsModule, RouterModule, DatePipe, TranslateModule, TooltipModule,
    TxnFlowChartComponent, TrendAreaChartComponent, DonutChartComponent, RadialGaugeChartComponent, ChartExpandModalComponent,
    BankFilterComponent, BranchFilterComponent, CountUpDirective, ButtonComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './dashboard.component.html',
})
export class DashboardComponent implements OnInit, OnDestroy {
  readonly authService = inject(AuthService);
  private realtimeService = inject(RealtimeService);
  private http         = inject(HttpClient);
  readonly router      = inject(Router);
  private route        = inject(ActivatedRoute);
  readonly cdr         = inject(ChangeDetectorRef);
  private destroy$     = new Subject<void>();

  loading        = signal(true);
  chartLoading   = signal(false);
  data           = signal<any>(null);
  chartData      = signal<any>(null);

  // ── Platform Pulse — system health / ticket flow / revenue, platform-tier
  // only (see isPlatformScoped()). A separate signal/load so a Bank Admin's
  // dashboard never even issues this request. ──────────────────────────────
  platformPulse  = signal<any>(null);
  pulseLoading   = signal(false);
  period         = signal<string>('1M');
  showCustomRange = signal(false);
  activeFrom: string | null = null;
  activeTo: string | null = null;
  customFrom = '';
  customTo   = '';

  // Drill-down: Super Admin picks a bank (then optionally a branch within
  // it); Bank Admin picks a branch of their own bank. Both persisted to the
  // URL alongside period/range so they survive a refresh or a back-navigation,
  // same as every list page's filters (see list-filter-sync.util.ts).
  selectedBankId: string | null = null;
  selectedBranchId: string | null = null;

  readonly PERIODS = ['1D','1W','1M','3M','6M','1Y','2Y','3Y'];

  userName      = '';
  roleLabel     = '';
  today         = new Date();

  /** Platform scope (hierarchyLevel L1 — Super Admin today, but any future
   * platform-level custom role too) rather than a hardcoded role-name check;
   * mirrors the backend's TenantScope.getScopeLevel()===PLATFORM. */
  isPlatformScoped(): boolean {
    return this.authService.getUserProfile()?.hierarchyLevel === 'L1';
  }

  branchFilterBankId(): string | null {
    return this.isPlatformScoped() ? this.selectedBankId : (this.authService.getUserProfile()?.bankId ?? null);
  }

  /** Whether this VIEWER is allowed to drill down at all — a role attribute,
   * not the scope of whatever's currently loaded. Using `data()?.scope` here
   * was a bug: a Bank Admin's own scope becomes 'BRANCH' the moment they
   * pick a branch, which made the whole filter bar (Reset included) vanish
   * and left them stuck with no way back to the whole-bank view. This
   * component only ever loads for Super Admin or Bank Admin (branch-scoped
   * users are redirected to /branch/dashboard before this route's guard
   * even runs — see branchDashboardRedirectGuard) — hierarchyLevel is set
   * for every staff tier and null for CUSTOMER, so this also can't
   * accidentally show for a CUSTOMER-scoped response. */
  canDrillDown(): boolean {
    return this.isPlatformScoped() || this.authService.getUserProfile()?.hierarchyLevel != null;
  }

  ngOnInit() {
    const user = this.authService.getUserProfile();
    if (user) {
      this.userName  = user.firstName ?? '';
      this.roleLabel = user.roleType  ?? '';
    }

    // Restore filters from the URL — survives a hard refresh and a
    // detail-page-and-back trip, same as every list page in the app.
    const qp = readListFilters(this.route);
    if (qp['period']) this.period.set(qp['period']);
    if (qp['from'] && qp['to']) {
      this.activeFrom = qp['from']; this.activeTo = qp['to'];
      this.customFrom = qp['from']; this.customTo = qp['to'];
      this.showCustomRange.set(true);
    }
    if (qp['bankId'])   this.selectedBankId = qp['bankId'];
    if (qp['branchId']) this.selectedBranchId = qp['branchId'];

    this.loadStats();
    this.loadCharts();
    if (this.isPlatformScoped()) this.loadPlatformPulse();

    // Live: pending-approval counts, KPI chips, and every analytics chart
    // stay current without a manual refresh. Debounced so a burst of events
    // (several transactions posted back-to-back, a bulk import, etc.)
    // collapses into one reload instead of one per event.
    this.realtimeService.onResource(['customers', 'loans', 'accounts', 'transactions'])
      .pipe(debounceTime(500), takeUntil(this.destroy$))
      .subscribe(() => { this.loadStats(); this.loadCharts(); });

    // Ticket/system-log activity only ever moves the Platform Pulse widgets
    // (no other part of this page reads it) — its own debounced subscription
    // so a burst of ticket updates doesn't also re-trigger the stats/charts
    // reload above.
    if (this.isPlatformScoped()) {
      this.realtimeService.onResource(['tickets', 'system-logs'])
        .pipe(debounceTime(500), takeUntil(this.destroy$))
        .subscribe(() => this.loadPlatformPulse());
    }
  }

  private persistFilters() {
    writeListFilters(this.router, this.route, {
      period: this.showCustomRange() ? null : this.period(),
      from: this.activeFrom,
      to: this.activeTo,
      bankId: this.selectedBankId,
      branchId: this.selectedBranchId,
    });
  }

  onBankFilterChange(bankId: string | null) {
    this.selectedBankId = bankId;
    this.selectedBranchId = null; // a branch pick only ever applies to the currently-selected bank
    this.persistFilters();
    this.loadStats();
    this.loadCharts();
  }

  onBranchFilterChange(branchId: string | null) {
    this.selectedBranchId = branchId;
    this.persistFilters();
    this.loadStats();
    this.loadCharts();
  }

  clearDrillDown() {
    this.selectedBankId = null;
    this.selectedBranchId = null;
    this.persistFilters();
    this.loadStats();
    this.loadCharts();
  }

  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  greeting(): string {
    const h = new Date().getHours();
    if (h < 12) return 'Good morning';
    if (h < 17) return 'Good afternoon';
    return 'Good evening';
  }

  /** Dynamic gradient based on time of day */
  heroBg(): string {
    const h = new Date().getHours();
    if (h < 6)  return 'linear-gradient(135deg, #1e1b4b 0%, #312e81 50%, #1e40af 100%)'; // night
    if (h < 12) return 'linear-gradient(135deg, #1d4ed8 0%, #4f46e5 50%, #7c3aed 100%)'; // morning
    if (h < 17) return 'linear-gradient(135deg, #4338ca 0%, #6d28d9 50%, #7c3aed 100%)'; // afternoon
    return 'linear-gradient(135deg, #1e3a5f 0%, #312e81 50%, #4c1d95 100%)'; // evening
  }

  scopeLabel(): string {
    const s = this.data()?.scope;
    if (s === 'SUPER_ADMIN') return 'across the platform';
    if (s === 'BRANCH') return 'for this branch';
    return 'across your bank';
  }

  /** The current drill-down selection as router queryParams — merge this
   * into any "view the underlying records" navigation (a chart click-through
   * to /loans, /tickets, /accounting, /customers) so the list you land on is
   * scoped to the same bank/branch you were just looking at, not silently
   * reset to your own default (all-banks for Super Admin, whole-bank for
   * Bank Admin). */
  private drillDownQueryParams(): Record<string, string> {
    const qp: Record<string, string> = {};
    if (this.selectedBankId) qp['bankId'] = this.selectedBankId;
    if (this.selectedBranchId) qp['branchId'] = this.selectedBranchId;
    return qp;
  }

  /** Appends the current drill-down selection, if any, to a query string. */
  drillDownParams(): string {
    let p = '';
    if (this.selectedBankId) p += `&bankId=${this.selectedBankId}`;
    if (this.selectedBranchId) p += `&branchId=${this.selectedBranchId}`;
    return p;
  }

  loadStats() {
    this.loading.set(true);
    this.http.get<any>(`/dashboard/stats?${this.drillDownParams().slice(1)}`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.loading.set(false); this.cdr.detectChanges(); }))
      .subscribe({
        next: (d) => { this.data.set(d); this.cdr.detectChanges(); },
        error: () => { this.loading.set(false); this.cdr.detectChanges(); },
      });
  }

  loadCharts() {
    this.chartLoading.set(true);
    const params = (this.activeFrom && this.activeTo)
      ? `from=${this.activeFrom}&to=${this.activeTo}`
      : `period=${this.period()}`;
    this.http.get<any>(`/dashboard/charts?${params}${this.drillDownParams()}`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.chartLoading.set(false); this.cdr.detectChanges(); }))
      .subscribe({
        next: (d) => { this.chartData.set(d); this.cdr.detectChanges(); },
        error: () => { this.chartLoading.set(false); this.cdr.detectChanges(); },
      });
  }

  loadPlatformPulse() {
    this.pulseLoading.set(true);
    this.http.get<any>(`/dashboard/platform-pulse`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.pulseLoading.set(false); this.cdr.detectChanges(); }))
      .subscribe({
        next: (d) => { this.platformPulse.set(d); this.cdr.detectChanges(); },
        error: () => { this.pulseLoading.set(false); this.cdr.detectChanges(); },
      });
  }

  readonly timeAgo = timeAgo;

  // ── System Health ──────────────────────────────────────────────────────
  /** A single 0-100 score distilled from 4 independent signals — heartbeat
   * alive, no unresolved critical/error logs, and the two nightly jobs'
   * error counts — so the card has one number worth animating as its
   * headline instead of forcing the reader to mentally combine 4 signals
   * themselves. The gauge's color band (see healthScoreColor) carries the
   * "is this actually fine" read at a glance; the number is the detail. */
  platformHealthScore(): number {
    const h = this.platformPulse()?.systemHealth;
    if (!h) return 0;
    let score = 0;
    score += h.heartbeatHealthy ? 40 : 0;
    score += h.unresolvedCriticalCount === 0 ? 20 : Math.max(0, 20 - h.unresolvedCriticalCount);
    score += !h.lastInterestRun || h.lastInterestRun.errorCount === 0 ? 20 : 5;
    score += !h.lastDepositRenewalRun || h.lastDepositRenewalRun.errorCount === 0 ? 20 : 5;
    return Math.round(score);
  }
  healthScoreColor(): string {
    const s = this.platformHealthScore();
    if (s >= 80) return '#10b981';
    if (s >= 50) return '#f59e0b';
    return '#ef4444';
  }
  healthScoreLabel(): string {
    const s = this.platformHealthScore();
    if (s >= 80) return 'Healthy';
    if (s >= 50) return 'Needs Attention';
    return 'Critical';
  }

  logSeverityBars(): { label: string; count: number; hex: string; pct: number }[] {
    const counts = this.platformPulse()?.systemHealth?.logCounts24h || {};
    const cfg = [
      { key: 'CRITICAL', label: 'Critical', hex: '#ef4444' },
      { key: 'ERROR',    label: 'Error',    hex: '#f97316' },
      { key: 'WARNING',  label: 'Warning',  hex: '#f59e0b' },
      { key: 'INFO',     label: 'Info',     hex: '#60a5fa' },
    ];
    const max = Math.max(1, ...cfg.map(c => counts[c.key] || 0));
    return cfg.map(c => ({ label: c.label, count: counts[c.key] || 0, hex: c.hex, pct: Math.round(((counts[c.key] || 0) / max) * 100) }));
  }

  // ── Ticket Flow ─────────────────────────────────────────────────────────
  platformTicketChartData(): any[] {
    const tickets = this.platformPulse()?.ticketFlow?.statusBreakdown;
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

  onPlatformTicketSliceClick(slice: { key?: string }) {
    if (!slice.key) return;
    this.router.navigate(['/tickets'], { queryParams: { status: slice.key } });
  }

  // ── Revenue ─────────────────────────────────────────────────────────────
  revenueConversionPct(): number {
    const r = this.platformPulse()?.revenue;
    if (!r || !r.totalBanks) return 0;
    return Math.round((r.banksWithSubscription / r.totalBanks) * 100);
  }

  setPeriod(p: string) {
    this.period.set(p);
    this.showCustomRange.set(false);
    this.activeFrom = null;
    this.activeTo = null;
    this.persistFilters();
    this.loadCharts();
  }

  toggleCustomRange() {
    this.showCustomRange.set(!this.showCustomRange());
  }

  applyCustomRange() {
    if (!this.customFrom || !this.customTo) return;
    this.activeFrom = this.customFrom;
    this.activeTo = this.customTo;
    this.persistFilters();
    this.loadCharts();
  }

  // ── "View in modal" — a chart opened this way gets its own independent
  // period selector; it never reads or writes this page's own period/
  // customFrom/customTo/URL state (see ChartExpandModalComponent). ──────
  expandedChart = signal<ExpandableChartKind | null>(null);
  expandedChartTitle = '';

  expandChart(kind: ExpandableChartKind, title: string) {
    this.expandedChartTitle = title;
    this.expandedChart.set(kind);
  }

  onExpandModalVisibleChange(visible: boolean) {
    if (!visible) this.expandedChart.set(null);
  }

  // ── Stat cards for the hero banner ──────────────────────────────────
  statCards(): any[] {
    const d = this.data();
    if (!d) return [];
    const cards: any[] = [];
    const can = (r: string) => this.authService.hasPermission(r, 'read');
    if (d.scope === 'SUPER_ADMIN') {
      if (can('banks'))     cards.push({ label:'Tenants',  value:d.totalBanks,       icon:'pi-building-columns', iconBg:'bg-blue-50 dark:bg-blue-900/20',     iconColor:'text-blue-600 dark:text-blue-400',    route:'/banks',     permResource:'banks'     });
      if (can('branches'))  cards.push({ label:'Branches', value:d.totalBranches,    icon:'pi-sitemap',      iconBg:'bg-indigo-50 dark:bg-indigo-900/20', iconColor:'text-indigo-600 dark:text-indigo-400', route:'/banks',     permResource:'branches'  });
      if (can('customers')) cards.push({ label:'Customers',value:d.totalCustomers,   icon:'pi-id-card',      iconBg:'bg-violet-50 dark:bg-violet-900/20', iconColor:'text-violet-600 dark:text-violet-400', route:'/customers', permResource:'customers' });
      if (can('users'))     cards.push({ label:'Users',    value:d.totalActiveUsers, icon:'pi-users',        iconBg:'bg-emerald-50 dark:bg-emerald-900/20',iconColor:'text-emerald-600 dark:text-emerald-400',route:'/users',     permResource:'users'     });
    } else if (d.scope === 'BANK_ADMIN') {
      if (can('branches'))  cards.push({ label:'Branches',  value:d.totalBranches, icon:'pi-sitemap', iconBg:'bg-blue-50 dark:bg-blue-900/20',     iconColor:'text-blue-600',    route:'/branches',     permResource:'branches'  });
      if (can('customers')) cards.push({ label:'Customers', value:d.totalCustomers,icon:'pi-id-card', iconBg:'bg-violet-50 dark:bg-violet-900/20',  iconColor:'text-violet-600',  route:'/customers',    permResource:'customers' });
      if (can('accounting'))cards.push({ label:'Accounts',  value:d.totalAccounts, icon:'pi-wallet',  iconBg:'bg-emerald-50 dark:bg-emerald-900/20',iconColor:'text-emerald-600', route:'/accounting',   permResource:'accounting' });
      if (can('users'))     cards.push({ label:'Staff',     value:d.totalStaff,    icon:'pi-users',   iconBg:'bg-amber-50 dark:bg-amber-900/20',    iconColor:'text-amber-600',   route:'/manage-users', permResource:'users'     });
    } else if (d.scope === 'BRANCH') {
      // Reached only via a Super Admin / Bank Admin drill-down into a
      // specific branch — no route links (the target lists aren't
      // branch-filterable from here), just the branch's own headline figures.
      // getBranchStats() doesn't return a staff count, so no Staff card here.
      if (can('customers')) cards.push({ label:'Customers', value:d.totalCustomers,icon:'pi-id-card', iconBg:'bg-violet-50 dark:bg-violet-900/20',  iconColor:'text-violet-600',  permResource:'customers' });
      if (can('accounting'))cards.push({ label:'Accounts',  value:d.totalAccounts, icon:'pi-wallet',  iconBg:'bg-emerald-50 dark:bg-emerald-900/20',iconColor:'text-emerald-600', permResource:'accounting' });
      if (can('loans'))     cards.push({ label:'Loans',     value:d.totalLoans,    icon:'pi-money-bill',iconBg:'bg-blue-50 dark:bg-blue-900/20',    iconColor:'text-blue-600',    permResource:'loans'     });
    }
    return cards;
  }

  /** Loan Pipeline — status breakdown for loans created in the SELECTED
   * period (from chartData(), not the all-time data() stats), so this chart
   * actually reacts to the period/custom-range filter like the rest of the
   * charts on this page. */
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

  /** Loan Pipeline slice clicked — jump to the loans list pre-filtered to
   * that status. /loans is blocked for branch-scoped users, but this
   * component never loads for them (see branchDashboardRedirectGuard). */
  onLoanSliceClick(slice: { key?: string }) {
    if (!slice.key) return;
    this.router.navigate(['/loans'], { queryParams: { status: slice.key, ...this.drillDownQueryParams() } });
  }

  /** Support Tickets — status breakdown for tickets raised in the selected
   * period. Reuses the same donut chart + click-through pattern as Loan
   * Pipeline. */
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
    // tickets-list only supports a bank filter, not a branch one.
    const qp: Record<string, string> = { status: slice.key };
    if (this.selectedBankId) qp['bankId'] = this.selectedBankId;
    this.router.navigate(['/tickets'], { queryParams: qp });
  }

  sparklineTrend(): number {
    const raw: {label:string, count:number}[] = this.chartData()?.customerGrowth || this.data()?.monthlyGrowth?.map((r: any) => ({ label: r.month, count: r.count })) || [];
    if (raw.length < 2) return 0;
    const prev = raw[raw.length - 2].count, curr = raw[raw.length - 1].count;
    if (!prev) return curr > 0 ? 100 : 0;
    return Math.round(((curr - prev) / prev) * 100);
  }

  // ── Loans Disbursed bar chart ─────────────────────────────────────
  loanDisbursedData(): { label: string; count: number; amount: number; barPct: number }[] {
    const raw: {label:string, count:number, amount:number}[] = this.chartData()?.loanDisbursed || [];
    if (!raw.length) return [];
    const maxAmt = Math.max(...raw.map(r => r.amount), 1);
    return raw.map(r => ({ ...r, barPct: Math.round((r.amount / maxAmt) * 100) }));
  }

  /** A chart point click resolves to the calendar-day range that bucket
   * covers — jump straight to the (already date-filterable) transactions
   * table. No bankId/branchId needed here: /accounting resolves its own
   * scope server-side from the caller's identity (Super Admin sees every
   * bank, Bank Admin is auto-scoped to their own). */
  onChartPointClick(range: { dateFrom: string; dateTo: string }) {
    this.router.navigate(['/accounting'], { queryParams: { tab: 'TRANSACTIONS', ...range } });
  }

  // ── Opening / Closing balance ────────────────────────────────────
  balanceSummary(): { openingBalance: number; closingBalance: number; creditInPeriod: number; debitInPeriod: number; netChange: number } | null {
    return this.chartData()?.balanceSummary || null;
  }

  readonly formatCurrency = formatCurrencyExact;

  // ── Account Type Distribution ───────────────────────────────────────
  accountTypeChartData(): any[] {
    const raw: {type:string, count:number}[] = this.data()?.accountTypeBreakdown || [];
    if (!raw.length) return [];
    const hexes = ['#60a5fa','#a78bfa','#34d399','#fbbf24','#fb7185','#22d3ee'];
    return raw.map((r, i) => ({ key: r.type, label: r.type?.replace(/_/g,' ') || 'Unknown', count: r.count, hex: hexes[i % hexes.length] }));
  }

  onAccountTypeSliceClick(slice: { key?: string }) {
    if (!slice.key) return;
    this.router.navigate(['/accounting'], { queryParams: { tab: 'ACCOUNTS', accountType: slice.key } });
  }

  getBreakdownPct(row: any, _i: number): number {
    const rows = this.breakdownRows();
    if (!rows.length) return 0;
    const max = Math.max(...rows.map((r: any) => r.customers || 0));
    return max ? Math.round((row.customers / max) * 100) : 0;
  }

  kycChartData(): any[] {
    const kyc = this.data()?.kycBreakdown;
    if (!kyc || !Object.keys(kyc).length) return [];
    const cfg: Record<string, any> = {
      VERIFIED:    { label:'Verified',    dot:'bg-emerald-500', hex:'#10b981' },
      PENDING:     { label:'Pending',     dot:'bg-amber-400',   hex:'#f59e0b' },
      REJECTED:    { label:'Rejected',    dot:'bg-red-500',     hex:'#ef4444' },
      NOT_STARTED: { label:'Not Started', dot:'bg-slate-300',   hex:'#cbd5e1' },
    };
    const total = Object.values(kyc).reduce((a:any,b:any)=>a+b,0) as number;
    return Object.entries(kyc)
      .map(([s,c]:any) => ({ key:s, ...(cfg[s]||{label:s,dot:'bg-slate-400',hex:'#94a3b8'}), count:c, pct:total?(c/total)*100:0 }))
      .filter(i => i.count > 0);
  }

  onKycSliceClick(slice: { key?: string }) {
    if (!slice.key) return;
    this.router.navigate(['/customers'], { queryParams: { kycStatus: slice.key } });
  }

  breakdownRows(): any[] { const d=this.data(); if(!d)return[]; return d.bankBreakdown||d.branchBreakdown||[]; }
  getRowColor(i: number): string { return ['#3b82f6','#8b5cf6','#10b981','#f59e0b','#ef4444','#06b6d4'][i%6]; }

  navigateBreakdown(row: any) {
    const d = this.data();
    if (!d) return;
    if (d.scope === 'SUPER_ADMIN') this.router.navigate(['/banks', row.id]);
    else this.router.navigate(['/banks', this.authService.getUserProfile()?.bankId, 'branches', row.id]);
  }

  quickLinks(): any[] {
    const defs = [
      { resource:'banks',       label:'Banks',       icon:'pi-building-columns', route:'/banks',       iconBg:'bg-blue-50 dark:bg-blue-900/20',     iconColor:'text-blue-600'   },
      { resource:'customers',   label:'Customers',   icon:'pi-id-card',          route:'/customers',   iconBg:'bg-violet-50 dark:bg-violet-900/20',  iconColor:'text-violet-600' },
      { resource:'roles',       label:'Roles',       icon:'pi-shield',           route:'/roles',       iconBg:'bg-indigo-50 dark:bg-indigo-900/20',  iconColor:'text-indigo-600' },
      { resource:'geography',   label:'Geography',   icon:'pi-map',              route:'/geography',   iconBg:'bg-teal-50 dark:bg-teal-900/20',      iconColor:'text-teal-600'   },
      { resource:'currencies',  label:'Currencies',  icon:'pi-dollar',           route:'/currencies',  iconBg:'bg-emerald-50 dark:bg-emerald-900/20', iconColor:'text-emerald-600' },
      { resource:'master-data', label:'Master Data', icon:'pi-server',           route:'/master-data', iconBg:'bg-amber-50 dark:bg-amber-900/20',    iconColor:'text-amber-600'  },
    ];
    return defs.filter(d => this.authService.hasPermission(d.resource, 'read'));
  }
}
