import { BranchPlansOverviewComponent } from '../../shared/components/billing/branch-plans-overview/branch-plans-overview.component';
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
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { TooltipModule } from 'primeng/tooltip';

import { AuthService } from '../auth/auth.service';
import { RealtimeService } from '../../core/services/realtime.service';
import { TxnFlowPoint } from '../../shared/components/charts/txn-flow-chart/txn-flow-chart.component';
import { TrendPoint } from '../../shared/components/charts/trend-area-chart/trend-area-chart.component';
import { DonutChartComponent } from '../../shared/components/charts/donut-chart/donut-chart.component';
import { MultiTrendChartComponent } from '../../shared/components/charts/multi-trend-chart/multi-trend-chart.component';
import { RadialGaugeChartComponent } from '../../shared/components/charts/radial-gauge-chart/radial-gauge-chart.component';
import { ChartExpandModalComponent, ExpandableChartKind } from '../../shared/components/charts/chart-expand-modal/chart-expand-modal.component';
import { BankFilterComponent } from '../../shared/components/ui/bank-filter/bank-filter.component';
import { BranchFilterComponent } from '../../shared/components/ui/branch-filter/branch-filter.component';
import { CountUpDirective } from '../../shared/directives/count-up.directive';
import { formatCurrencyExact } from '../../shared/utils/format.util';
import { bucketDayRange, growthTotal, loanFigureFor, loanFlowPoints, loanTotals, txnTotals } from '../../shared/utils/dashboard-chart.util';
import { NavZoneDirective } from '../../shared/directives/nav-zone.directive';
import { NavConfirmDialogComponent } from '../../shared/components/nav-confirm/nav-confirm-dialog.component';
import { readListFilters, writeListFilters } from '../../core/utils/list-filter-sync.util';
import { ButtonComponent } from '../../shared/components/ui/button/button.component';
import { ModalShellComponent } from '../../shared/components/ui/modal-shell/modal-shell.component';
import { TimeAgoPipe } from '../../shared/pipes/time-ago.pipe';
import { PositionSummaryComponent } from '../../shared/components/dashboard/position-summary/position-summary.component';
import { ProductFlowInput } from '../../shared/components/dashboard/product-flow/product-flow.component';

import { CustomerAnalyticsComponent } from '../../shared/components/dashboard/customer-analytics/customer-analytics.component';
@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [
    CustomerAnalyticsComponent,
    CommonModule, FormsModule, RouterModule, DatePipe, TranslateModule, TooltipModule,
    DonutChartComponent, RadialGaugeChartComponent, ChartExpandModalComponent, MultiTrendChartComponent,
    BankFilterComponent, BranchFilterComponent, CountUpDirective, ButtonComponent, ModalShellComponent, TimeAgoPipe,
    PositionSummaryComponent, NavZoneDirective, NavConfirmDialogComponent,
    BranchPlansOverviewComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './dashboard.component.html',
})
export class DashboardComponent implements OnInit, OnDestroy {
  readonly authService = inject(AuthService);
  private realtimeService = inject(RealtimeService);
  private http         = inject(HttpClient);
  private translate    = inject(TranslateService);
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
  // Real, payment-backed revenue trend (see BankSubscriptionService.
  // getPlatformRevenueTrend()'s doc comment on the backend) — the platform-
  // level replacement for the bank/branch financial charts this dashboard
  // used to show a Platform Owner (see isPlatformScoped()'s chart-gating below).
  platformRevenueTrend = signal<{ date: string; deposits: number; recurring: number }[]>([]);
  revenueTrendLoading  = signal(false);
  // Own lightweight day-count period picker (7D/30D/90D) — deliberately NOT
  // the same period()/PERIODS string-enum the removed bank-financial charts
  // used, since getPlatformRevenueTrend() takes a plain day count, not a
  // calendar-period keyword. Same pattern as BankSubscriptionComponent's
  // usage-trend chips.
  readonly revenueTrendPeriods: { days: number; label: string }[] = [
    { days: 7, label: '7D' },
    { days: 30, label: '30D' },
    { days: 90, label: '90D' },
  ];
  revenueTrendDays = signal(30);
  // "Maximize" — same affordance the removed charts had via
  // app-chart-expand-modal, rebuilt here directly since this chart's data
  // shape (a real payment trend) doesn't fit that modal's dashboard-charts-
  // specific fetch contract. No independent state needed: the modal just
  // renders the SAME signal/data bigger, sharing the one period picker.
  showRevenueExpand = signal(false);
  period         = signal<string>('1M');
  showCustomRange = signal(false);
  /** Scope (bank/branch drilled into) for the figure pages a tile opens. */
  scopeQuery(): Record<string, string> {
    const q: Record<string, string> = {};
    if (this.selectedBankId) q['bankId'] = this.selectedBankId;
    if (this.selectedBranchId) q['branchId'] = this.selectedBranchId;
    return q;
  }

  /** Scope + period, for figures that belong to the chosen period. */
  flowQuery(): Record<string, string> {
    return {
      ...this.scopeQuery(),
      ...(this.activeFrom && this.activeTo ? { from: this.activeFrom, to: this.activeTo } : { period: this.period() }),
    };
  }

  activeFrom: string | null = null;
  activeTo: string | null = null;
  customFrom = '';
  customTo   = '';

  // Drill-down: Platform Owner picks a bank (then optionally a branch within
  // it); Bank Admin picks a branch of their own bank. Both persisted to the
  // URL alongside period/range so they survive a refresh or a back-navigation,
  // same as every list page's filters (see list-filter-sync.util.ts).
  selectedBankId: string | null = null;
  selectedBranchId: string | null = null;

  readonly PERIODS = ['1D','1W','1M','3M','6M','1Y','2Y','3Y'];

  userName      = '';
  roleLabel     = '';
  today         = new Date();

  /** Platform scope (hierarchyLevel L1 — Platform Owner today, but any future
   * platform-level custom role too) rather than a hardcoded role-name check;
   * mirrors the backend's TenantScope.getScopeLevel()===PLATFORM. */
  /** Customer analytics (cloud vs office server, licences, reasons): platform team only. */
  canSeeCustomers(): boolean {
    return this.authService.hasPermission('platform-customers', 'read');
  }

  isPlatformScoped(): boolean {
    return this.authService.getUserProfile()?.hierarchyLevel === 'L1';
  }

  /** Head office of a bank (not the platform, not a branch user): its own bank id. */
  headOfficeBankId(): string | null {
    const u: any = this.authService.getUserProfile();
    if (this.isPlatformScoped() || !u?.bankId || u?.branchId) return null;
    return this.authService.hasPermission('billing', 'read') ? u.bankId : null;
  }

  // ── First-time-setup readiness checklist ─────────────────────────────────
  // The single home for "what does a Bank Admin still need to configure
  // before this bank can go live" — previously duplicated as an itemized
  // list on BankDetailComponent's own header (which now shows only a
  // condensed ready/not-ready state + the actual Deploy action, since only
  // Platform Owner can act on that button anyway). Bank Admin sees it here,
  // on the very first screen they land on, with a direct link to wherever
  // each item is actually fixed — never a duplicate copy of that fix logic
  // itself (e.g. Number Ranges links to the Number Ranges page's own
  // already-working "Auto-Generate Defaults" button rather than
  // reimplementing that action a third time).
  bankDeployChecklist = signal<{ key: string; passed: boolean; meta: any }[] | null>(null);
  bankDeploymentStatus = signal<'DRAFT' | 'ACTIVE' | null>(null);
  loadingBankChecklist = signal(false);

  /** Deliberately reordered from the API's own array — branch creation is
   * always last: the bank's own checklist requires an active branch, but a
   * branch that's created before products/ranges/subscription are sorted
   * out just creates a second, branch-level checklist to also chase before
   * either one can go live. Doing the bank-level items first, branch last,
   * is the one-pass order that never doubles back. */
  private readonly checklistDisplayOrder = ['PRODUCTS', 'NUMBER_RANGES', 'SUBSCRIPTION_DEPOSIT', 'BRANCH'];
  orderedBankChecklist(): { key: string; passed: boolean; meta: any }[] {
    const list = this.bankDeployChecklist();
    if (!list) return [];
    return [...list].sort((a, b) => this.checklistDisplayOrder.indexOf(a.key) - this.checklistDisplayOrder.indexOf(b.key));
  }

  private readonly checklistLabelKeys: Record<string, string> = {
    BRANCH: 'BANK_DETAIL.DEPLOY.CHECKLIST.BRANCH_LABEL',
    PRODUCTS: 'BANK_DETAIL.DEPLOY.CHECKLIST.PRODUCTS_LABEL',
    NUMBER_RANGES: 'BANK_DETAIL.DEPLOY.CHECKLIST.RANGES_LABEL',
    SUBSCRIPTION_DEPOSIT: 'BANK_DETAIL.DEPLOY.CHECKLIST.DEPOSIT_LABEL',
  };
  checklistLabel(key: string, item?: { meta?: any }): string {
    if (key === 'SUBSCRIPTION_DEPOSIT' && item?.meta?.branchPlans) return this.translate.instant('BANK_DETAIL.DEPLOY.CHECKLIST.BRANCH_PLANS_LABEL');
    return this.translate.instant(this.checklistLabelKeys[key] ?? key);
  }

  /** Reuses the exact same reference-list-driven label lookup style as
   * BankDetailComponent — same source of truth (Reference Data > Number
   * Range types), just the copy strings, not the full pass/fail detail
   * sentence (that stays on this bank's own checklist; here we only need
   * "what is this" + a link, not the full narrative). */
  private readonly checklistRouteMap: Record<string, string> = {
    PRODUCTS: '/account-products',
    NUMBER_RANGES: '/number-ranges',
    BRANCH: '/branches',
    // SUBSCRIPTION_DEPOSIT deliberately excluded — see isBankAdminActionable().
  };
  checklistRoute(key: string): string {
    return this.checklistRouteMap[key] ?? '/';
  }

  /** SUBSCRIPTION_DEPOSIT is the one checklist item a Bank Admin genuinely
   * cannot act on themselves — recording that a deposit was received is
   * platform-only (see BankSubscriptionComponent's own class doc comment
   * and BanksController.recordPayment()'s isPlatformUser() guard); the
   * "Record Payment"/"Change Plan" buttons on /bank/subscription only ever
   * render for a platform-scoped viewer, so a Bank Admin sent there would
   * land on a page with nothing to click. Every other item genuinely is
   * theirs to fix (see checklistRouteMap). */
  isBankAdminActionable(key: string): boolean {
    return key !== 'SUBSCRIPTION_DEPOSIT';
  }

  private readonly rangeTypeLabelKeys: Record<string, string> = {
    BRANCH: 'BANK_DETAIL.DEPLOY.CHECKLIST.RANGE_TYPE.BRANCH',
    CUSTOMER: 'BANK_DETAIL.DEPLOY.CHECKLIST.RANGE_TYPE.CUSTOMER',
    SAVINGS: 'BANK_DETAIL.DEPLOY.CHECKLIST.RANGE_TYPE.SAVINGS',
    LOAN: 'BANK_DETAIL.DEPLOY.CHECKLIST.RANGE_TYPE.LOAN',
    LOAN_ACCOUNT: 'BANK_DETAIL.DEPLOY.CHECKLIST.RANGE_TYPE.LOAN_ACCOUNT',
  };
  private rangeTypeLabel(type: string): string {
    const key = this.rangeTypeLabelKeys[type];
    return key ? this.translate.instant(key) : type;
  }

  private readonly productCategoryLabelKeys: Record<string, string> = {
    SAVINGS: 'BANK_DETAIL.DEPLOY.CHECKLIST.PRODUCT_CATEGORY.SAVINGS',
    LOAN: 'BANK_DETAIL.DEPLOY.CHECKLIST.PRODUCT_CATEGORY.LOAN',
    SHARE: 'BANK_DETAIL.DEPLOY.CHECKLIST.PRODUCT_CATEGORY.SHARE',
  };
  private productCategoryLabel(category: string): string {
    const key = this.productCategoryLabelKeys[category];
    return key ? this.translate.instant(key) : category;
  }

  /** Same mapping BankDetailComponent's own checklistDetail() uses — kept
   * as its own copy (not a shared util) since the two components' checklist
   * arrays already come from independent fetches; duplicating this small,
   * static translation switch is cheaper and safer than introducing a
   * cross-feature shared service just to avoid ~15 lines appearing twice. */
  checklistDetail(item: { key: string; passed: boolean; meta: any }): string {
    const m = item.meta || {};
    switch (item.key) {
      case 'BRANCH':
        return item.passed
          ? this.translate.instant('BANK_DETAIL.DEPLOY.CHECKLIST.BRANCH_PASS', { count: m.activeBranchCount })
          : this.translate.instant('BANK_DETAIL.DEPLOY.CHECKLIST.BRANCH_FAIL');
      case 'PRODUCTS':
        return item.passed
          ? this.translate.instant('BANK_DETAIL.DEPLOY.CHECKLIST.PRODUCTS_PASS')
          : this.translate.instant('BANK_DETAIL.DEPLOY.CHECKLIST.PRODUCTS_FAIL', { categories: (m.missingCategories || []).map((c: string) => this.productCategoryLabel(c)).join(', ') });
      case 'NUMBER_RANGES':
        return item.passed
          ? this.translate.instant('BANK_DETAIL.DEPLOY.CHECKLIST.RANGES_PASS')
          : this.translate.instant('BANK_DETAIL.DEPLOY.CHECKLIST.RANGES_FAIL', { types: (m.missingTypes || []).map((t: string) => this.rangeTypeLabel(t)).join(', ') });
      case 'SUBSCRIPTION_DEPOSIT':
        // Plans per branch: the bank itself has no plan to pay for.
        if (m.branchPlans) return this.translate.instant('BANK_DETAIL.DEPLOY.CHECKLIST.BRANCH_PLANS_DETAIL');
        if (!m.hasSubscription) return this.translate.instant('BANK_DETAIL.DEPLOY.CHECKLIST.DEPOSIT_NO_PLAN');
        return item.passed
          ? this.translate.instant('BANK_DETAIL.DEPLOY.CHECKLIST.DEPOSIT_PASS')
          : this.translate.instant('BANK_DETAIL.DEPLOY.CHECKLIST.DEPOSIT_FAIL');
      default:
        return '';
    }
  }

  // ── Platform-level counterpart — "which banks need MY action right now",
  // the same first-screen signal the Bank Admin checklist above gives a
  // tenant, just for the one thing a Platform Owner actually does mid-setup:
  // recording a received deposit (see isBankAdminActionable()'s doc comment
  // for why that specific item is theirs, not the Bank Admin's). The bank
  // list query already joins the subscription row 1:1 (BanksService.findAll()),
  // so this is a single request, not one per draft bank. ──────────────────
  draftBanks = signal<any[]>([]);
  loadingDraftBanks = signal(false);

  loadDraftBanks() {
    this.loadingDraftBanks.set(true);
    this.http.get<any>(`/banks?deploymentStatus=DRAFT&hostingModel=CLOUD&limit=50`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.loadingDraftBanks.set(false); this.cdr.detectChanges(); }))
      .subscribe({
        next: (res) => { this.draftBanks.set(res.data ?? []); this.cdr.detectChanges(); },
        error: () => { this.draftBanks.set([]); this.cdr.detectChanges(); },
      });
  }

  /** Deposit not yet recorded — the one item on a Draft bank's checklist
   * that's actually the Platform Owner's own job to clear. */
  /** Awaiting-deposit card: how many banks show before "Show all". */
  readonly depositPreview = 6;
  showAllDeposit = signal(false);

  banksAwaitingDeposit(): any[] {
    return this.draftBanks().filter(b => b.subscription && !b.subscription.initialDepositCollectedAt);
  }

  /** Deposit's in — whatever's left (products/ranges/branch) is the Bank
   * Admin's own setup work; surfaced separately so Platform Owner isn't
   * left wondering why a bank with its deposit collected still isn't live,
   * without implying it's something for them to chase. */
  banksAwaitingBankAdminSetup(): any[] {
    return this.draftBanks().filter(b => b.subscription?.initialDepositCollectedAt);
  }

  loadBankChecklist() {
    const bankId = this.authService.getUserProfile()?.bankId;
    if (!bankId) return;
    this.loadingBankChecklist.set(true);
    this.http.get<any>(`/banks/${bankId}/deploy-checklist`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.loadingBankChecklist.set(false); this.cdr.detectChanges(); }))
      .subscribe({
        next: (res) => {
          const data = res.data ?? res;
          this.bankDeployChecklist.set(data.checklist ?? []);
          this.bankDeploymentStatus.set(data.deploymentStatus === 'DRAFT' ? 'DRAFT' : 'ACTIVE');
        },
        error: () => { this.bankDeployChecklist.set(null); this.bankDeploymentStatus.set(null); },
      });
  }

  branchFilterBankId(): string | null {
    return this.isPlatformScoped() ? this.selectedBankId : (this.authService.getUserProfile()?.bankId ?? null);
  }

  /** Whether this VIEWER is allowed to drill down at all — a role attribute,
   * not the scope of whatever's currently loaded. Using `data()?.scope` here
   * was a bug: a Bank Admin's own scope becomes 'BRANCH' the moment they
   * pick a branch, which made the whole filter bar (Reset included) vanish
   * and left them stuck with no way back to the whole-bank view. This
   * component only ever loads for Platform Owner or Bank Admin (branch-scoped
   * users are redirected to /branch/dashboard before this route's guard
   * even runs — see branchDashboardRedirectGuard) — hierarchyLevel is set
   * for every staff tier and null for CUSTOMER, so this also can't
   * accidentally show for a CUSTOMER-scoped response.
   *
   * Platform-scoped viewers are explicitly EXCLUDED here (unlike the
   * original version of this check) — drilling into one specific bank's
   * full financial charts is exactly the cross-tenant data exposure this
   * dashboard no longer allows a Platform Owner/Support viewer; they see
   * platform-level aggregates and real subscription-revenue figures
   * instead (see isPlatformScoped()'s chart-gating in the template). A
   * Bank Admin still drills into their own branches as before. */
  canDrillDown(): boolean {
    return !this.isPlatformScoped() && this.authService.getUserProfile()?.hierarchyLevel != null;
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
    if (this.isPlatformScoped()) { this.loadPlatformPulse(); this.loadPlatformRevenueTrend(); this.loadDraftBanks(); }
    else { this.loadBankChecklist(); }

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
    return this.translate.instant(h < 12 ? 'DASHBOARD.TXT.MORNING' : h < 17 ? 'DASHBOARD.TXT.AFTERNOON' : 'DASHBOARD.TXT.EVENING');
  }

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

  scopeLabel(): string {
    const s = this.data()?.scope;
    if (s === 'PLATFORM_OWNER') return this.translate.instant('DASHBOARD.TXT.SCOPE_PLATFORM');
    if (s === 'BRANCH') return this.translate.instant('DASHBOARD.TXT.SCOPE_BRANCH');
    return this.translate.instant('DASHBOARD.TXT.SCOPE_BANK');
  }

  /** The current drill-down selection as router queryParams — merge this
   * into any "view the underlying records" navigation (a chart click-through
   * to /loans, /tickets, /accounting, /customers) so the list you land on is
   * scoped to the same bank/branch you were just looking at, not silently
   * reset to your own default (all-banks for Platform Owner, whole-bank for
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

  /** Money figures and charts need Home page → "Money figures & charts". */
  canFinance(): boolean { return this.authService.hasPermission('dashboard', 'finance'); }

  loadCharts() {
    if (!this.canFinance()) return;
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

  /** Revenue and bills are for the platform billing team and the owner. */
  canSeeMoney(): boolean {
    return this.authService.hasPermission('platform-billing', 'read');
  }

  loadPlatformRevenueTrend() {
    if (!this.canSeeMoney()) return;
    this.revenueTrendLoading.set(true);
    this.http.get<any>(`/banks/platform-revenue-trend`, { params: { days: this.revenueTrendDays() } })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.revenueTrendLoading.set(false); this.cdr.detectChanges(); }))
      .subscribe({
        next: (res) => { this.platformRevenueTrend.set(res.data ?? []); this.cdr.detectChanges(); },
        error: () => { this.platformRevenueTrend.set([]); this.cdr.detectChanges(); },
      });
  }

  setRevenueTrendDays(days: number) {
    if (this.revenueTrendDays() === days) return;
    this.revenueTrendDays.set(days);
    this.loadPlatformRevenueTrend();
  }

  toggleRevenueExpand(show: boolean) { this.showRevenueExpand.set(show); }

  /** apexcharts-friendly {categories, series} shape for
   * MultiTrendChartComponent, derived from platformRevenueTrend(). Short
   * 'D MMM' labels (not the full ISO date) to keep 30 x-axis ticks readable. */
  get revenueTrendCategories(): string[] {
    return this.platformRevenueTrend().map((p) =>
      new Date(p.date + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }));
  }
  get revenueTrendSeries() {
    const points = this.platformRevenueTrend();
    return [
      { name: this.translate.instant('DASHBOARD.TXT.SERIES_RECURRING'), color: '#10b981', data: points.map((p) => p.recurring) },
      { name: this.translate.instant('DASHBOARD.TXT.SERIES_DEPOSITS'), color: '#3b82f6', data: points.map((p) => p.deposits) },
    ];
  }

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
    const key = s >= 80 ? 'SCORE_HEALTHY' : s >= 50 ? 'SCORE_NEEDS_ATTENTION' : 'SCORE_CRITICAL';
    return this.translate.instant(`DASHBOARD.SYSTEM_HEALTH.${key}`);
  }

  logSeverityBars(): { label: string; count: number; hex: string; pct: number }[] {
    const counts = this.platformPulse()?.systemHealth?.logCounts24h || {};
    const cfg = [
      { key: 'CRITICAL', label: this.translate.instant('DASHBOARD.TXT.SEV_CRITICAL'), hex: '#ef4444' },
      { key: 'ERROR',    label: this.translate.instant('DASHBOARD.TXT.SEV_ERROR'),    hex: '#f97316' },
      { key: 'WARNING',  label: this.translate.instant('DASHBOARD.TXT.SEV_WARNING'),  hex: '#f59e0b' },
      { key: 'INFO',     label: this.translate.instant('DASHBOARD.TXT.SEV_INFO'),     hex: '#60a5fa' },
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

  expandChart(kind: ExpandableChartKind, titleKey: string) {
    this.expandedChartTitle = this.translate.instant(titleKey);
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
    // Every tile opens the list its number came from, with the same filter,
    // so the list's own count matches the tile.
    const t = (k: string) => this.translate.instant('DASHBOARD.TILE.' + k);
    if (d.scope === 'PLATFORM_OWNER') {
      if (can('bank-management') || can('banks'))
        cards.push({ label: t('LIVE_BANKS'), value: d.activeBanks, route: '/banks', query: { status: 'true' } });
      if (can('branches'))  cards.push({ label: t('ACTIVE_BRANCHES'), value: d.totalBranches, route: '/branches', query: { status: 'true' } });
      if (can('tickets'))   cards.push({ label: t('OPEN_TICKETS'), value: d.openTickets ?? 0, route: '/tickets', query: { status: 'OPEN' } });
      if (can('customers')) cards.push({ label: t('ACTIVE_CUSTOMERS'), value: d.totalCustomers, route: '/customers', query: { status: 'true' } });
      if (can('users'))     cards.push({ label: t('PLATFORM_STAFF'), value: d.platformStaff ?? 0, route: '/users', query: { status: 'active' } });
    } else if (d.scope === 'BANK_ADMIN') {
      if (can('branches'))  cards.push({ label: t('ACTIVE_BRANCHES'), value: d.totalBranches, route: '/branches', query: { status: 'true' } });
      if (can('customers')) cards.push({ label: t('ACTIVE_CUSTOMERS'), value: d.totalCustomers, route: '/customers', query: { status: 'true' } });
      if (can('accounting'))cards.push({ label: t('ACTIVE_ACCOUNTS'), value: d.totalAccounts, route: '/accounting', query: { tab: 'ACCOUNTS', accountStatus: 'ACTIVE' } });
      if (can('loans'))     cards.push({ label: t('LIVE_LOANS'), value: d.loansByStatus?.['DISBURSED'] ?? 0, route: '/loans', query: { status: 'DISBURSED' } });
      if (can('users'))     cards.push({ label: t('ACTIVE_STAFF'), value: d.totalStaff, route: '/users', query: { status: 'active' } });
    } else if (d.scope === 'BRANCH') {
      // Reached only via a Platform Owner / Bank Admin drill-down into a
      // specific branch — no route links (the target lists aren't
      // branch-filterable from here), just the branch's own headline figures.
      // getBranchStats() doesn't return a staff count, so no Staff card here.
      if (can('customers')) cards.push({ label:this.translate.instant('DASHBOARD.TXT.CUSTOMERS'), value:d.totalCustomers,icon:'pi-id-card', iconBg:'bg-violet-50 dark:bg-violet-900/20',  iconColor:'text-violet-600',  permResource:'customers' });
      if (can('accounting'))cards.push({ label:this.translate.instant('DASHBOARD.TXT.ACCOUNTS'),  value:d.totalAccounts, icon:'pi-wallet',  iconBg:'bg-emerald-50 dark:bg-emerald-900/20',iconColor:'text-emerald-600', permResource:'accounting' });
      if (can('loans'))     cards.push({ label:this.translate.instant('DASHBOARD.TXT.LOANS'),     value:d.totalLoans,    icon:'pi-money-bill',iconBg:'bg-blue-50 dark:bg-blue-900/20',    iconColor:'text-blue-600',    permResource:'loans'     });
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

  /** Loan Pipeline slice clicked — jump to the loans list pre-filtered to
   * that status. /loans is blocked for branch-scoped users, but this
   * component never loads for them (see branchDashboardRedirectGuard). */
  onLoanSliceClick(slice: { key?: string }) {
    if (!slice.key) return;
    // The slice counts applications made IN THE PERIOD with that status; the
    // loans list has no period filter, so only the figure page matches it.
    if (this.figuresAvailable()) {
      this.router.navigate(['/figures', 'LOAN_PIPELINE'], { queryParams: { ...this.flowQuery(), status: slice.key } });
      return;
    }
    this.router.navigate(['/loans'], { queryParams: { status: slice.key, ...this.drillDownQueryParams() } });
  }

  /** Figure pages need one bank in view; a Platform Owner across every bank has none. */
  figuresAvailable(): boolean {
    return !this.isPlatformScoped() || !!this.selectedBankId;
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

  onTicketSliceClick(slice: { key?: string }) {
    if (!slice.key) return;
    if (this.figuresAvailable()) {
      this.router.navigate(['/figures', 'TICKETS'], { queryParams: { ...this.flowQuery(), status: slice.key } });
      return;
    }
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

  // ── Chart totals and click-through (confirmed by the page guard) ──
  growthTotal(): number { return growthTotal(this.chartData()?.customerGrowth); }
  loanFlowPoints(): TxnFlowPoint[] { return loanFlowPoints(this.chartData()?.loanDisbursed); }
  loanTotals() { return loanTotals(this.chartData()?.loanDisbursed); }
  txnTotals() { return txnTotals(this.chartData()?.txnVolume); }

  /** A day on Customer Growth → the members who joined then. */
  onGrowthPointClick(e: { point: TrendPoint }) {
    const r = bucketDayRange(e.point.bucketStart, e.point.bucketEnd);
    if (r) this.router.navigate(['/figures', 'NEW_CUSTOMERS'], { queryParams: { ...this.scopeQuery(), ...r } });
  }

  onLoanFlowClick(e: { dateFrom: string; dateTo: string; index: number }) {
    const key = loanFigureFor(this.loanFlowPoints()[e.index]);
    this.router.navigate(['/figures', key], { queryParams: { ...this.scopeQuery(), from: e.dateFrom, to: e.dateTo } });
  }

  /** A chart point click resolves to the calendar-day range that bucket
   * covers — jump straight to the (already date-filterable) transactions
   * table. No bankId/branchId needed here: /accounting resolves its own
   * scope server-side from the caller's identity (Platform Owner sees every
   * bank, Bank Admin is auto-scoped to their own). */
  onChartPointClick(range: { dateFrom: string; dateTo: string }) {
    this.router.navigate(['/accounting'], { queryParams: { tab: 'TRANSACTIONS', ...range } });
  }

  // ── Opening / Closing balance ────────────────────────────────────
  balanceSummary(): ProductFlowInput | null {
    return this.chartData()?.balanceSummary || null;
  }

  readonly formatCurrency = formatCurrencyExact;

  // ── Account Type Distribution ───────────────────────────────────────
  accountTypeChartData(): any[] {
    const raw: {type:string, count:number}[] = this.data()?.accountTypeBreakdown || [];
    if (!raw.length) return [];
    const hexes = ['#60a5fa','#a78bfa','#34d399','#fbbf24','#fb7185','#22d3ee'];
    return raw.map((r, i) => ({ key: r.type, label: r.type ? this.translate.instant('DROPDOWN_VALUES.ACCOUNT_TYPES.' + r.type) : 'Unknown', count: r.count, hex: hexes[i % hexes.length] }));
  }

  onAccountTypeSliceClick(slice: { key?: string }) {
    if (!slice.key) return;
    if (this.figuresAvailable()) {
      this.router.navigate(['/figures', 'ACCOUNT_MIX'], { queryParams: { ...this.scopeQuery(), type: slice.key } });
      return;
    }
    this.router.navigate(['/accounting'], { queryParams: { tab: 'ACCOUNTS', accountType: slice.key } });
  }

  getBreakdownPct(row: any, _i: number): number {
    const rows = this.breakdownRows();
    if (!rows.length) return 0;
    // Bars compare what each branch holds for its members.
    const max = Math.max(...rows.map((r: any) => r.deposits || 0));
    return max ? Math.round(((row.deposits || 0) / max) * 100) : 0;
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
    if (this.figuresAvailable()) {
      this.router.navigate(['/figures', 'KYC'], { queryParams: { ...this.scopeQuery(), status: slice.key } });
      return;
    }
    this.router.navigate(['/customers'], { queryParams: { kycStatus: slice.key } });
  }

  breakdownRows(): any[] { const d=this.data(); if(!d)return[]; return d.bankBreakdown||d.branchBreakdown||[]; }
  getRowColor(i: number): string { return ['#3b82f6','#8b5cf6','#10b981','#f59e0b','#ef4444','#06b6d4'][i%6]; }

  navigateBreakdown(row: any) {
    const d = this.data();
    if (!d) return;
    if (d.scope === 'PLATFORM_OWNER') this.router.navigate(['/banks', row.id]);
    else this.router.navigate(['/banks', this.authService.getUserProfile()?.bankId, 'branches', row.id]);
  }

  quickLinks(): any[] {
    // A bank's admin works on branches, members, loans and the books — the
    // platform's master data (geography, currencies, document types) is not
    // theirs to open from here, so each tier gets its own shortcuts.
    const t = (k: string) => this.translate.instant(k);
    const defs = this.isPlatformScoped()
      ? [
          { resource:'banks',       label:'Banks',       icon:'pi-building-columns', route:'/banks',       iconBg:'bg-blue-50 dark:bg-blue-900/20',     iconColor:'text-blue-600'   },
          { resource:'roles',       label:'Roles',       icon:'pi-shield',           route:'/roles',       iconBg:'bg-indigo-50 dark:bg-indigo-900/20',  iconColor:'text-indigo-600' },
          { resource:'geography',   label:'Geography',   icon:'pi-map',              route:'/geography',   iconBg:'bg-teal-50 dark:bg-teal-900/20',      iconColor:'text-teal-600'   },
          { resource:'currencies',  label:'Currencies',  icon:'pi-dollar',           route:'/currencies',  iconBg:'bg-emerald-50 dark:bg-emerald-900/20', iconColor:'text-emerald-600' },
          { resource:'master-data', label:'Document Types', icon:'pi-server',        route:'/master-data', iconBg:'bg-amber-50 dark:bg-amber-900/20',    iconColor:'text-amber-600'  },
        ]
      : [
          { resource:'branches',       label:t('NAV.BRANCHES'),     icon:'pi-map-marker',  route:'/branches',   iconBg:'bg-blue-50 dark:bg-blue-900/20',     iconColor:'text-blue-600'   },
          { resource:'customers',      label:t('NAV.CUSTOMERS'),    icon:'pi-id-card',     route:'/customers',  iconBg:'bg-violet-50 dark:bg-violet-900/20',  iconColor:'text-violet-600' },
          { resource:'loans',          label:t('NAV.LOANS'),        icon:'pi-file',        route:'/loans',   iconBg:'bg-amber-50 dark:bg-amber-900/20',    iconColor:'text-amber-600'  },
          { resource:'accounting',     label:t('NAV.ACCOUNTING'),   icon:'pi-chart-line',  route:'/accounting', iconBg:'bg-emerald-50 dark:bg-emerald-900/20', iconColor:'text-emerald-600' },
          { resource:'general-ledger', label:t('NAV.LEDGER'),       icon:'pi-book',        route:'/ledger',     iconBg:'bg-teal-50 dark:bg-teal-900/20',      iconColor:'text-teal-600'   },
          { resource:'users',          label:t('NAV.MANAGE_USERS'), icon:'pi-users',       route:'/users',      iconBg:'bg-indigo-50 dark:bg-indigo-900/20',  iconColor:'text-indigo-600' },
        ];
    return defs.filter(d => this.authService.hasPermission(d.resource, 'read'));
  }
}
