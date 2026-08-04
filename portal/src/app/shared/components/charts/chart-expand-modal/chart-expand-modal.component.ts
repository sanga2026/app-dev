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
import { TrendAreaChartComponent } from '../trend-area-chart/trend-area-chart.component';
import { TxnFlowChartComponent } from '../txn-flow-chart/txn-flow-chart.component';
import { DonutChartComponent, DonutSlice } from '../donut-chart/donut-chart.component';
import { formatCurrencyExact } from '../../../utils/format.util';

export type ExpandableChartKind = 'customerGrowth' | 'loanDisbursed' | 'txnVolume' | 'loanPipeline' | 'ticketBreakdown';

const LOAN_STATUS_CFG: Record<string, { label: string; hex: string }> = {
  PENDING:   { label: 'Pending',   hex: '#fbbf24' },
  APPROVED:  { label: 'Approved',  hex: '#34d399' },
  REJECTED:  { label: 'Rejected',  hex: '#f87171' },
  DISBURSED: { label: 'Disbursed', hex: '#60a5fa' },
  CLOSED:    { label: 'Closed',    hex: '#cbd5e1' },
};
const TICKET_STATUS_CFG: Record<string, { label: string; hex: string }> = {
  OPEN:                { label: 'Open',          hex: '#60a5fa' },
  IN_PROGRESS:         { label: 'In Progress',    hex: '#fbbf24' },
  WAITING_ON_REPORTER: { label: 'Awaiting Reply',  hex: '#fb923c' },
  RESOLVED:            { label: 'Resolved',        hex: '#34d399' },
  CLOSED:              { label: 'Closed',          hex: '#cbd5e1' },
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
  imports: [CommonModule, FormsModule, DatePipe, DialogModule, TrendAreaChartComponent, TxnFlowChartComponent, DonutChartComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog [visible]="visible" (visibleChange)="onVisibleChange($event)" [modal]="true"
              appendTo="body" position="center"
              [style]="{width: '90vw', maxWidth: '1000px'}" [dismissableMask]="true" [draggable]="false"
              [header]="title">
      <div *ngIf="visible" class="space-y-4">
        <div class="flex items-center gap-1.5 flex-wrap">
          <span class="text-[10px] font-black text-slate-400 uppercase tracking-widest mr-1">Period</span>
          <button *ngFor="let p of PERIODS" type="button" (click)="setPeriod(p)"
                  class="px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all duration-200"
                  [class.bg-primary-600]="period() === p && !showCustomRange()"
                  [class.text-white]="period() === p && !showCustomRange()"
                  [class.bg-slate-100]="!(period() === p && !showCustomRange())"
                  [class.dark:bg-slate-800]="!(period() === p && !showCustomRange())"
                  [class.text-slate-500]="!(period() === p && !showCustomRange())">
            {{ p }}
          </button>
          <button type="button" (click)="toggleCustomRange()"
                  class="px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all duration-200 flex items-center gap-1"
                  [class.bg-primary-600]="showCustomRange()" [class.text-white]="showCustomRange()"
                  [class.bg-slate-100]="!showCustomRange()" [class.dark:bg-slate-800]="!showCustomRange()"
                  [class.text-slate-500]="!showCustomRange()">
            <i class="pi pi-calendar text-[10px]"></i> Custom
          </button>
          <span *ngIf="loading()" class="ml-1 w-3 h-3 rounded-full border-2 border-primary-400 border-t-transparent animate-spin"></span>
          <div *ngIf="showCustomRange()" class="w-full flex items-center gap-2 mt-1">
            <input type="date" [(ngModel)]="customFrom" [max]="today | date:'yyyy-MM-dd'"
                   class="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 outline-none" />
            <span class="text-[10px] text-slate-400 font-bold">to</span>
            <input type="date" [(ngModel)]="customTo" [max]="today | date:'yyyy-MM-dd'"
                   class="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 outline-none" />
            <button type="button" (click)="applyCustomRange()" [disabled]="!customFrom || !customTo"
                    class="px-3 py-1.5 rounded-lg text-[11px] font-bold bg-primary-600 text-white disabled:opacity-40 disabled:cursor-not-allowed">
              Apply
            </button>
          </div>
        </div>

        <ng-container [ngSwitch]="kind">
          <app-trend-area-chart *ngSwitchCase="'customerGrowth'" [points]="data()?.customerGrowth ?? []" color="#10b981"
                                seriesName="New Customers" [loading]="loading()" [height]="360"></app-trend-area-chart>

          <app-txn-flow-chart *ngSwitchCase="'txnVolume'" [points]="data()?.txnVolume ?? []" [bucket]="data()?.period?.bucket ?? 'day'"
                               [loading]="loading()" [height]="420"></app-txn-flow-chart>

          <app-donut-chart *ngSwitchCase="'loanPipeline'" [slices]="loanSlices()" centerLabel="Loans"
                            emptyLabel="No loan applications in this period" [loading]="loading()" [height]="360"
                            (sliceClick)="onLoanSliceClick($event)"></app-donut-chart>

          <app-donut-chart *ngSwitchCase="'ticketBreakdown'" [slices]="ticketSlices()" centerLabel="Tickets"
                            emptyLabel="No tickets in this period" [loading]="loading()" [height]="360"
                            (sliceClick)="onTicketSliceClick($event)"></app-donut-chart>

          <div *ngSwitchCase="'loanDisbursed'">
            <ng-container *ngIf="loanDisbursedData().length > 0; else noModalData">
              <div class="space-y-3">
                <div *ngFor="let item of loanDisbursedData()">
                  <div class="flex items-center justify-between text-xs mb-1">
                    <span class="font-semibold text-slate-600 dark:text-slate-400">{{ item.label }}</span>
                    <div class="flex items-center gap-2">
                      <span class="font-black text-blue-600 dark:text-blue-400">{{ formatCurrency(item.amount) }}</span>
                      <span class="text-slate-400 text-[10px]">{{ item.count }} loans</span>
                    </div>
                  </div>
                  <div class="h-2.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                    <div class="h-full rounded-full bg-blue-400 transition-all duration-700 ease-out" [style.width]="item.barPct + '%'"></div>
                  </div>
                </div>
              </div>
            </ng-container>
            <ng-template #noModalData>
              <div class="flex flex-col items-center justify-center h-40 text-center">
                <i class="pi pi-money-bill text-3xl text-slate-200 dark:text-slate-700 mb-2"></i>
                <p class="text-sm text-slate-400">No disbursements in this period</p>
              </div>
            </ng-template>
          </div>
        </ng-container>
      </div>
    </p-dialog>
  `,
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

  loanDisbursedData(): { label: string; count: number; amount: number; barPct: number }[] {
    const raw: { label: string; count: number; amount: number }[] = this.data()?.loanDisbursed || [];
    if (!raw.length) return [];
    const maxAmt = Math.max(...raw.map(r => r.amount), 1);
    return raw.map(r => ({ ...r, barPct: Math.round((r.amount / maxAmt) * 100) }));
  }

  loanSlices(): DonutSlice[] { return toSlices(this.data()?.loanPipeline, LOAN_STATUS_CFG); }
  ticketSlices(): DonutSlice[] { return toSlices(this.data()?.ticketBreakdown, TICKET_STATUS_CFG); }

  onLoanSliceClick(slice: DonutSlice) {
    if (this.branchScoped) { this.router.navigate(['/my-tasks']); return; }
    if (!slice.key) return;
    this.router.navigate(['/loans'], { queryParams: { status: slice.key } });
  }

  onTicketSliceClick(slice: DonutSlice) {
    if (!slice.key) return;
    this.router.navigate(['/tickets'], { queryParams: { status: slice.key } });
  }
}
