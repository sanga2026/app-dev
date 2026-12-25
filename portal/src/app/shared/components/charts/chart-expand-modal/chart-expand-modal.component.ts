import {
  Component, EventEmitter, Input, Output, OnChanges, OnDestroy, SimpleChanges, inject,
  ChangeDetectionStrategy, signal,
} from '@angular/core';
import { CommonModule, DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { Subject, takeUntil } from 'rxjs';
import { DialogModule } from 'primeng/dialog';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { TrendAreaChartComponent } from '../trend-area-chart/trend-area-chart.component';
import { TxnFlowChartComponent, TxnFlowPoint } from '../txn-flow-chart/txn-flow-chart.component';
import { loanFlowPoints } from '../../../utils/dashboard-chart.util';
import { NavZoneDirective } from '../../../directives/nav-zone.directive';
import { DonutChartComponent, DonutSlice } from '../donut-chart/donut-chart.component';
import { formatCurrencyExact } from '../../../utils/format.util';
import { AuthService } from '../../../../features/auth/auth.service';

export type ExpandableChartKind = 'customerGrowth' | 'loanDisbursed' | 'txnVolume' | 'loanPipeline' | 'ticketBreakdown';

const LOAN_STATUS_CFG: Record<string, { label: string; hex: string }> = {
  PENDING:   { label: 'DASHBOARD.TXT.L_PENDING',   hex: '#fbbf24' },
  APPROVED:  { label: 'DASHBOARD.TXT.L_APPROVED',  hex: '#34d399' },
  REJECTED:  { label: 'DASHBOARD.TXT.L_REJECTED',  hex: '#f87171' },
  DISBURSED: { label: 'DASHBOARD.TXT.L_DISBURSED', hex: '#60a5fa' },
  CLOSED:    { label: 'DASHBOARD.TXT.L_CLOSED',    hex: '#cbd5e1' },
};
const TICKET_STATUS_CFG: Record<string, { label: string; hex: string }> = {
  OPEN:                { label: 'DASHBOARD.TXT.T_OPEN',          hex: '#60a5fa' },
  IN_PROGRESS:         { label: 'DASHBOARD.TXT.T_IN_PROGRESS',    hex: '#fbbf24' },
  WAITING_ON_REPORTER: { label: 'DASHBOARD.TXT.T_WAITING',  hex: '#fb923c' },
  RESOLVED:            { label: 'DASHBOARD.TXT.T_RESOLVED',        hex: '#34d399' },
  CLOSED:              { label: 'DASHBOARD.TXT.T_CLOSED',          hex: '#cbd5e1' },
};

function toSlices(breakdown: Record<string, number> | undefined, cfg: Record<string, { label: string; hex: string }>): DonutSlice[] {
  if (!breakdown || !Object.keys(breakdown).length) return [];
  return Object.entries(breakdown)
    .map(([s, c]) => ({ key: s, label: cfg[s]?.label ?? s, count: c, hex: cfg[s]?.hex ?? '#94a3b8' }))
    .filter(s => s.count > 0)
    .sort((a, b) => b.count - a.count);
}

/**
 * Full-size modal view of a single dashboard chart, with its OWN period
 * selector — deliberately never touches the host page's period/date-range
 * state (a separate HTTP fetch, separate signals). Opening it seeds the
 * modal's period from whatever the host page was showing at that moment (so
 * the first render matches what the user was already looking at); any period
 * change made inside the modal only re-fetches for this modal, and closing
 * it leaves the host page's own filters exactly as they were before opening.
 *
 * `kind` picks which of /dashboard/charts' fields to render — every entry
 * here is backed by a period-scoped backend series (see dashboard.service.ts),
 * which is exactly what makes "give it its own period selector" meaningful.
 * Account Mix / KYC Health are deliberately NOT included: those are current-
 * snapshot breakdowns (no created-within-period backend query behind them),
 * so a period selector on them would silently do nothing.
 */
@Component({
  selector: 'app-chart-expand-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, DatePipe, DialogModule, TranslateModule, TrendAreaChartComponent, TxnFlowChartComponent, DonutChartComponent, NavZoneDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './chart-expand-modal.component.html',
})
export class ChartExpandModalComponent implements OnChanges, OnDestroy {
  @Input() visible = false;
  @Input() title = '';
  @Input() kind: ExpandableChartKind | null = null;
  /** Query-string fragment (e.g. '&bankId=..&branchId=..') identifying the
   * drill-down scope already selected on the host page — a fixed viewing
   * context the modal inherits but never lets the user change; only the
   * time period is independent here. */
  @Input() scopeParams = '';
  /** The host page's current period, used only to seed the modal's own
   * period selector the first time it opens for a given chart. */
  @Input() initialPeriod = '1M';
  /** /loans is blocked for branch-scoped viewers (notBranchScopedGuard) —
   * set true on the branch dashboard so a Loan Pipeline slice click routes
   * to /my-tasks (the one loan queue branch staff actually have) instead. */
  @Input() branchScoped = false;

  @Output() visibleChange = new EventEmitter<boolean>();

  private http = inject(HttpClient);
  private router = inject(Router);
  private auth = inject(AuthService);
  private translate = inject(TranslateService);
  private destroy$ = new Subject<void>();
  /** Cancels the in-flight /dashboard/charts fetch — fires on close, unlike
   * destroy$ which only fires once, when the whole modal component (a
   * single instance the host page mounts once, reused across opens) is
   * itself destroyed. */
  private fetchCancel$ = new Subject<void>();

  loading = signal(false);
  data = signal<any>(null);
  period = signal('1M');
  showCustomRange = signal(false);
  activeFrom: string | null = null;
  activeTo: string | null = null;
  customFrom = '';
  customTo = '';
  today = new Date();

  readonly PERIODS = ['1D', '1W', '1M', '3M', '6M', '1Y', '2Y', '3Y'];
  readonly formatCurrency = formatCurrencyExact;

  ngOnChanges(changes: SimpleChanges) {
    if (changes['visible'] && this.visible) {
      this.period.set(this.initialPeriod);
      this.showCustomRange.set(false);
      this.activeFrom = null;
      this.activeTo = null;
      this.fetch();
    }
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }

  onVisibleChange(v: boolean) {
    this.visible = v;
    this.visibleChange.emit(v);
    // Closing while a fetch is still in flight: without this, a response
    // that lands after close() calls data.set() anyway, which re-renders
    // the *ngSwitchCase chart that's mid-teardown (the whole `*ngIf="visible"`
    // block, chart included, just got destroyed) — ApexCharts throws
    // ("locale.months is not iterable") trying to update a chart instance
    // that's gone. Cancel it instead of letting it land nowhere.
    if (!v) this.fetchCancel$.next();
  }

  setPeriod(p: string) {
    this.period.set(p);
    this.showCustomRange.set(false);
    this.activeFrom = null;
    this.activeTo = null;
    this.fetch();
  }

  toggleCustomRange() { this.showCustomRange.set(!this.showCustomRange()); }

  applyCustomRange() {
    if (!this.customFrom || !this.customTo) return;
    this.activeFrom = this.customFrom;
    this.activeTo = this.customTo;
    this.fetch();
  }

  private fetch() {
    this.loading.set(true);
    const params = (this.activeFrom && this.activeTo)
      ? `from=${this.activeFrom}&to=${this.activeTo}`
      : `period=${this.period()}`;
    this.http.get<any>(`/dashboard/charts?${params}${this.scopeParams}`)
      .pipe(takeUntil(this.destroy$), takeUntil(this.fetchCancel$))
      .subscribe({
        next: (d) => this.data.set(d),
        complete: () => this.loading.set(false),
        error: () => this.loading.set(false),
      });
  }

  loanPoints(): TxnFlowPoint[] { return loanFlowPoints(this.data()?.loanDisbursed); }

  loanSlices(): DonutSlice[] { return toSlices(this.data()?.loanPipeline, LOAN_STATUS_CFG).map((s) => ({ ...s, label: this.translate.instant(s.label) })); }
  ticketSlices(): DonutSlice[] { return toSlices(this.data()?.ticketBreakdown, TICKET_STATUS_CFG).map((s) => ({ ...s, label: this.translate.instant(s.label) })); }

  /** The modal's own period plus the page's scope, for a figure page. */
  private figureQuery(extra: Record<string, string>): Record<string, string> {
    const q: Record<string, string> = this.activeFrom && this.activeTo
      ? { from: this.activeFrom, to: this.activeTo } : { period: this.period() };
    new URLSearchParams(this.scopeParams.replace(/^&/, '')).forEach((v, k) => { if (v) q[k] = v; });
    return { ...q, ...extra };
  }

  private get canOpenFigures(): boolean {
    return this.branchScoped || !!this.auth.getUserProfile()?.bankId || /bankId=/.test(this.scopeParams);
  }

  /** A point on the larger Deposits vs Withdrawals / Loans chart → its list. */
  onFlowPointClick(kind: 'txnVolume' | 'loanDisbursed', e: { dateFrom: string; dateTo: string; series: 0 | 1 | null }) {
    if (e.series === null || !this.canOpenFigures) return;
    this.onVisibleChange(false);
    const key = kind === 'txnVolume'
      ? (e.series === 0 ? 'FLOW_PAID_IN' : 'FLOW_TAKEN_OUT')
      : (e.series === 0 ? 'LOANS_GIVEN' : 'LOANS_RECOVERED');
    const q = this.figureQuery({ from: e.dateFrom, to: e.dateTo });
    delete q['period'];
    this.router.navigate(['/figures', key], { queryParams: q });
  }

  onLoanSliceClick(slice: DonutSlice) {
    // Close first, so the "open this page?" question is not hidden behind this dialog.
    this.onVisibleChange(false);
    if (!slice.key) return;
    if (this.canOpenFigures) {
      this.router.navigate(['/figures', 'LOAN_PIPELINE'], { queryParams: this.figureQuery({ status: slice.key }) });
      return;
    }
    this.router.navigate(['/loans'], { queryParams: { status: slice.key } });
  }

  onTicketSliceClick(slice: DonutSlice) {
    if (!slice.key) return;
    this.onVisibleChange(false);
    if (this.canOpenFigures) {
      this.router.navigate(['/figures', 'TICKETS'], { queryParams: this.figureQuery({ status: slice.key }) });
      return;
    }
    this.router.navigate(['/tickets'], { queryParams: { status: slice.key } });
  }
}
