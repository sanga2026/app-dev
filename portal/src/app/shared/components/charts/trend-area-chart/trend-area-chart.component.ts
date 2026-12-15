import {
  Component, Input, Output, EventEmitter, OnChanges, OnDestroy, AfterViewInit, SimpleChanges,
  ElementRef, ViewChild, inject, ChangeDetectionStrategy,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { Subject, takeUntil } from 'rxjs';
import ApexCharts from 'apexcharts';
import { AuthService } from '../../../../features/auth/auth.service';

export interface TrendPoint {
  label: string;
  count: number;
  /** The bucket's span, when the series carries it — needed for click-through. */
  bucketStart?: string;
  bucketEnd?: string;
}

/**
 * Single-series animated trend line — Customer Growth and anything else
 * shaped like "a count per period bucket". Category x-axis (just the
 * backend's formatted bucket labels), not datetime: unlike txn-flow-chart's
 * data this series has no raw bucketStart timestamp to plot against, and
 * nothing here needs click-through navigation, so a category axis is the
 * simpler, correct choice rather than fabricating fake timestamps.
 */
@Component({
  selector: 'app-trend-area-chart',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './trend-area-chart.component.html',
})
export class TrendAreaChartComponent implements AfterViewInit, OnChanges, OnDestroy {
  @ViewChild('chartEl', { static: true }) chartEl!: ElementRef<HTMLElement>;

  @Input() points: TrendPoint[] = [];
  @Input() color = '#10b981';
  @Input() seriesName = 'Count';
  @Input() loading = false;
  @Input() height = 200;
  /** Word after the number in the tooltip ("3 new customers"). */
  @Input() countNoun = '';

  /** The clicked point's index; the parent decides where it leads. */
  @Output() pointClick = new EventEmitter<{ index: number; point: TrendPoint }>();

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
    if (changes['points'] || changes['loading'] || changes['color']) this.render();
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
    const chart = this.chart;
    if (this.pendingRender) this.pendingRender.finally(() => chart?.destroy());
    else chart?.destroy();
  }

  private render() {
    if (!this.chartEl?.nativeElement) return;

    if (this.points.length < 2) {
      this.chart?.destroy();
      this.chart = null;
      return;
    }

    const isDark = this.authService.isDarkMode$.value;
    const options: ApexCharts.ApexOptions = {
      chart: {
        type: 'area',
        height: this.height,
        fontFamily: 'inherit',
        // Transparent, not ApexCharts' opaque-white default — see
        // DonutChartComponent's identical fix for why.
        background: 'transparent',
        toolbar: { show: false },
        sparkline: { enabled: false },
        animations: { enabled: true, easing: 'easeinout', speed: 500, animateGradually: { enabled: true, delay: 60 }, dynamicAnimation: { enabled: true, speed: 300 } },
        // Whole-plot click resolved to the nearest point — see TxnFlowChart
        // for why markers alone are not a reliable hit target.
        events: {
          click: (_e: any, _ctx: any, cfg: any) => {
            const idx = Number(cfg?.dataPointIndex);
            const p = Number.isInteger(idx) && idx >= 0 ? this.points[idx] : null;
            if (p) this.pointClick.emit({ index: idx, point: p });
          },
        },
      },
      series: [{ name: this.seriesName, data: this.points.map(p => p.count) }],
      xaxis: {
        categories: this.points.map(p => p.label),
        labels: { style: { fontSize: '10px' }, rotate: 0, hideOverlappingLabels: true },
        tickAmount: Math.min(8, this.points.length - 1),
        axisBorder: { show: false },
        axisTicks: { show: false },
      },
      yaxis: { labels: { style: { fontSize: '11px' }, formatter: (v: number) => String(Math.round(v)) }, forceNiceScale: true, min: 0 },
      colors: [this.color],
      stroke: { curve: 'smooth', width: 2.5 },
      fill: { type: 'gradient', gradient: { shadeIntensity: 1, opacityFrom: 0.35, opacityTo: 0.02, stops: [0, 90, 100] } },
      dataLabels: { enabled: false },
      markers: { size: 3, strokeWidth: 2, hover: { size: 6 } },
      grid: { borderColor: isDark ? 'rgba(148,163,184,0.12)' : 'rgba(148,163,184,0.25)', strokeDashArray: 4, padding: { left: 8, right: 8 } },
      tooltip: { intersect: false, shared: true, y: { formatter: (val: number) => `${val}${this.countNoun ? ' ' + this.countNoun : ''}` } },
      theme: { mode: isDark ? 'dark' : 'light' },
    };

    if (this.chart) {
      this.pendingRender = this.chart.updateOptions(options, true, true);
    } else {
      this.chart = new ApexCharts(this.chartEl.nativeElement, options);
      this.pendingRender = this.chart.render();
    }
  }
}
