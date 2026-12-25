import {
  Component, Input, Output, EventEmitter, OnChanges, OnDestroy, AfterViewInit, SimpleChanges,
  ElementRef, ViewChild, inject, ChangeDetectionStrategy, ChangeDetectorRef,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { Subject, takeUntil } from 'rxjs';
import ApexCharts from 'apexcharts';
import { AuthService } from '../../../../features/auth/auth.service';
import { formatCurrencyExact, formatCurrencyRounded } from '../../../utils/format.util';

export interface TxnFlowPoint {
  label: string;
  bucketStart: string; // ISO
  bucketEnd: string;   // ISO, exclusive
  credit: number;
  debit: number;
  creditAmt: number;
  debitAmt: number;
}

/** yyyy-mm-dd in the calendar day the app's data is bucketed in (IST) —
 * matches the backend's DATE_TRUNC('day', ...) boundary, which truncates in
 * the DB session's timezone (IST here), not UTC. Slicing the raw UTC ISO
 * string instead would land a day off for anyone converting a UTC-midnight
 * timestamp that actually represents IST midnight — the exact bug fixed
 * earlier in dashboard.service.ts's custom-range handling. */
function istDateOnly(iso: string): string {
  return new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

/**
 * Deposits-vs-Withdrawals over time, "stock chart" style: two smoothed,
 * gradient-filled lines sharing one datetime axis, synced crosshair tooltip,
 * built-in zoom/pan, and a click-through on any point that resolves to the
 * calendar-day range that bucket covers (day/week/month/quarter buckets all
 * collapse to a from/to day pair the transactions table's date filter
 * already understands — see istDateOnly/pointClick below).
 *
 * Built on the vanilla `apexcharts` package directly (imperative API), not
 * an Angular wrapper — avoids a wrapper library's own peer-dependency range
 * potentially lagging behind this project's Angular version.
 */
@Component({
  selector: 'app-txn-flow-chart',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './txn-flow-chart.component.html',
})
export class TxnFlowChartComponent implements AfterViewInit, OnChanges, OnDestroy {
  @ViewChild('chartEl', { static: true }) chartEl!: ElementRef<HTMLElement>;

  @Input() points: TxnFlowPoint[] = [];
  @Input() bucket: string = 'day';
  @Input() loading = false;
  @Input() height = 320;
  /** Names, colours and count words of the two lines — Deposits/Withdrawals
   *  by default; the loans chart passes Given/Recovered. */
  @Input() seriesNames: [string, string] = ['Deposits', 'Withdrawals'];
  @Input() colors: [string, string] = ['#10b981', '#ef4444'];
  @Input() countNouns: [string, string] = ['entries', 'entries'];

  /** Emits the calendar-day range (IST) the clicked bucket covers, and which
   * line was clicked: 0 (first), 1 (second) or null when the day has neither.
   * With both lines shown, the line nearer the click (or the only one with
   * money that day) is the one reported. */
  @Output() pointClick = new EventEmitter<{ dateFrom: string; dateTo: string; index: number; series: 0 | 1 | null }>();

  /** Which lines are shown: both, or only the first / only the second. */
  show: 'BOTH' | 0 | 1 = 'BOTH';
  private cdr = inject(ChangeDetectorRef);

  setShow(v: 'BOTH' | 0 | 1) {
    if (this.show === v) return;
    this.show = v;
    this.cdr.markForCheck();
    if (!this.chart) return;
    const [a, b] = this.seriesNames;
    if (v === 'BOTH') { this.chart.showSeries(a); this.chart.showSeries(b); }
    else if (v === 0) { this.chart.showSeries(a); this.chart.hideSeries(b); }
    else { this.chart.hideSeries(a); this.chart.showSeries(b); }
  }

  private seriesAt(event: any, cfg: any, idx: number): 0 | 1 | null {
    if (this.show !== 'BOTH') return this.show;
    const p = this.points[idx];
    const c = p?.creditAmt ?? 0;
    const d = p?.debitAmt ?? 0;
    if (!c && !d) return null;
    if (!d) return 0;
    if (!c) return 1;
    // Both have money that day: the line nearer the click.
    try {
      const g = cfg?.globals;
      const rect = this.chartEl.nativeElement.getBoundingClientRect();
      const y = (event.clientY - rect.top) - (g?.translateY ?? 0);
      const max = Array.isArray(g?.maxY) ? g.maxY[0] : g?.maxY;
      const min = Array.isArray(g?.minY) ? g.minY[0] : (g?.minY ?? 0);
      if (g?.gridHeight && Number.isFinite(max)) {
        const v = max - (y / g.gridHeight) * (max - min);
        return Math.abs(v - c) <= Math.abs(v - d) ? 0 : 1;
      }
    } catch { /* fall through */ }
    return c >= d ? 0 : 1;
  }

  private authService = inject(AuthService);
  private destroy$ = new Subject<void>();
  private chart: ApexCharts | null = null;
  private viewReady = false;
  /** ApexCharts' render()/updateOptions() do internal async work and return
   * a Promise — destroying the chart while one is still in flight (e.g. this
   * component gets torn down, such as a modal closing, right as a fetch
   * resolves and triggers a render) makes ApexCharts' own continuation throw
   * against a chart that's mid-teardown ("locale.months is not iterable").
   * Track it so ngOnDestroy can wait it out first. */
  private pendingRender: Promise<unknown> | null = null;

  ngAfterViewInit() {
    this.viewReady = true;
    this.render();
    this.authService.isDarkMode$
      .pipe(takeUntil(this.destroy$))
      .subscribe(() => this.chart?.updateOptions({ theme: { mode: this.authService.isDarkMode$.value ? 'dark' : 'light' } }, false, false));
  }

  ngOnChanges(changes: SimpleChanges) {
    if (!this.viewReady) return;
    if (changes['seriesNames'] && !changes['seriesNames'].isFirstChange()) this.show = 'BOTH';
    if (changes['points'] || changes['loading'] || changes['seriesNames'] || changes['colors']) this.render();
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
    const chart = this.chart;
    if (this.pendingRender) this.pendingRender.finally(() => chart?.destroy());
    else chart?.destroy();
  }

  private bucketLabel(): string {
    return { hour: 'Hour', day: 'Day', week: 'Week', month: 'Month', quarter: 'Quarter' }[this.bucket] ?? 'Period';
  }

  private render() {
    if (!this.chartEl?.nativeElement) return;

    if (this.points.length === 0) {
      this.chart?.destroy();
      this.chart = null;
      return;
    }

    const seriesCredit = this.points.map(p => ({ x: new Date(p.bucketStart).getTime(), y: p.creditAmt }));
    const seriesDebit  = this.points.map(p => ({ x: new Date(p.bucketStart).getTime(), y: p.debitAmt }));
    const isDark = this.authService.isDarkMode$.value;

    const options: ApexCharts.ApexOptions = {
      chart: {
        type: 'area',
        height: this.height,
        fontFamily: 'inherit',
        // Transparent, not ApexCharts' opaque-white default — see
        // DonutChartComponent's identical fix for why.
        background: 'transparent',
        // Same clean look as Customer Growth: no zoom toolbar — the period
        // buttons above choose the range, and a click opens the entries.
        toolbar: { show: false },
        zoom: { enabled: false },
        animations: { enabled: true, easing: 'easeinout', speed: 500, animateGradually: { enabled: true, delay: 80 }, dynamicAnimation: { enabled: true, speed: 300 } },
        events: {
          // Not dataPointSelection: ApexCharts disables marker pointer-events
          // entirely on area/line charts whenever tooltip.intersect is false
          // (shared-crosshair mode, which this chart wants so hovering shows
          // both Deposits and Withdrawals together) — dataPointSelection
          // would then never fire no matter where you click. The general
          // chart `click` event is bound to the whole plot area instead and
          // still resolves the nearest data point via the same x-proximity
          // tracking the shared tooltip already uses.
          click: (event: any, _ctx, cfg: any) => {
            // The click event is bound to the whole chart canvas (see why
            // above), which also covers the zoom/pan/reset toolbar — without
            // this guard, clicking any of those icons navigated away instead
            // of just zooming/panning, since capturedDataPointIndex holds
            // whatever point was last hovered/selected regardless of where
            // on the canvas the click actually landed.
            if (event?.target?.closest?.('.apexcharts-toolbar')) return;
            const idx = Number(cfg?.dataPointIndex);
            if (!Number.isInteger(idx) || idx < 0) return;
            const p = this.points[idx];
            if (!p) return;
            const dateFrom = istDateOnly(p.bucketStart);
            const inclusiveEnd = new Date(new Date(p.bucketEnd).getTime() - 1);
            const dateTo = istDateOnly(inclusiveEnd.toISOString());
            this.pointClick.emit({ dateFrom, dateTo, index: idx, series: this.seriesAt(event, cfg, idx) });
          },
        },
      },
      series: [
        { name: this.seriesNames[0], data: seriesCredit },
        { name: this.seriesNames[1], data: seriesDebit },
      ],
      colors: [...this.colors],
      stroke: { curve: 'smooth', width: 2.5 },
      fill: {
        type: 'gradient',
        gradient: { shadeIntensity: 1, opacityFrom: 0.35, opacityTo: 0.02, stops: [0, 90, 100] },
      },
      dataLabels: { enabled: false },
      // A visible-but-small marker at every point (not size:0) — besides the
      // "dot on the line" affordance a stock chart should have, ApexCharts
      // disables pointer-events on size:0 markers entirely (no hit target to
      // click at all until a hover first swaps them to their hover size),
      // which made every point effectively unclickable on the first try.
      markers: { size: 3, strokeWidth: 2, hover: { size: 6 } },
      grid: { borderColor: isDark ? 'rgba(148,163,184,0.12)' : 'rgba(148,163,184,0.25)', strokeDashArray: 4, padding: { left: 8, right: 8 } },
      xaxis: {
        type: 'datetime',
        labels: { datetimeUTC: false, style: { fontSize: '11px' } },
        axisBorder: { show: false },
        axisTicks: { show: false },
      },
      yaxis: {
        // Axis in whole rupees (it is a scale); every exact figure, paise
        // included, is in the tooltip and the totals above the chart.
        labels: { formatter: (v: number) => formatCurrencyRounded(v), style: { fontSize: '11px' } },
        min: 0, forceNiceScale: true,
      },
      legend: { show: false },
      tooltip: {
        shared: true,
        intersect: false,
        x: { formatter: (val: number) => new Date(val).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', ...(this.bucket === 'hour' ? { hour: '2-digit', minute: '2-digit' } : {}) }) },
        y: {
          formatter: (val: number, opts: any) => {
            const p = this.points[opts.dataPointIndex];
            if (!p) return formatCurrencyExact(val);
            const count = opts.seriesIndex === 0 ? p.credit : p.debit;
            return `${formatCurrencyExact(val)} · ${count} ${this.countNouns[opts.seriesIndex === 0 ? 0 : 1]}`;
          },
        },
      },
      theme: { mode: isDark ? 'dark' : 'light' },
    };

    const keep = this.show;
    if (this.chart) {
      this.pendingRender = this.chart.updateOptions(options, true, true);
    } else {
      this.chart = new ApexCharts(this.chartEl.nativeElement, options);
      this.pendingRender = this.chart.render();
    }
    if (keep !== 'BOTH') {
      this.pendingRender.then(() => { this.show = 'BOTH'; this.setShow(keep); });
    }
  }
}
