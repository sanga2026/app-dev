import {
  Component, Input, Output, EventEmitter, OnChanges, OnDestroy, AfterViewInit, SimpleChanges,
  ElementRef, ViewChild, inject, ChangeDetectionStrategy,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { Subject, takeUntil } from 'rxjs';
import ApexCharts from 'apexcharts';
import { AuthService } from '../../../../features/auth/auth.service';

export interface TrendSeries {
  name: string;
  color: string;
  data: number[];
  /** Renders as a dashed reference line (e.g. "Principal") instead of a
   * filled, animated area — for a baseline that isn't itself a quantity
   * growing over time. */
  dashed?: boolean;
}

/**
 * Animated multi-series area/line trend — the up-to-2-series sibling of
 * TrendAreaChartComponent (which is deliberately single-series/simple).
 * Built for the interest simulator's "how does this grow over time" views
 * (loan accrual + penalty over days, deposit balance at regular vs senior
 * rate over years) so those went from static HTML bars/tables to a real,
 * interactive chart — hover tooltips, animated draw-in, legend click to
 * toggle a series — same as every other chart in this app.
 */
@Component({
  selector: 'app-multi-trend-chart',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './multi-trend-chart.component.html',
})
export class MultiTrendChartComponent implements AfterViewInit, OnChanges, OnDestroy {
  @ViewChild('chartEl', { static: true }) chartEl!: ElementRef<HTMLElement>;

  @Input() categories: string[] = [];
  @Input() series: TrendSeries[] = [];
  @Input() loading = false;
  @Input() height = 260;
  /** Prefixes tooltip/y-axis values (e.g. '₹') — set '' for a plain count. */
  @Input() valuePrefix = '₹';
  @Input() emptyLabel = 'No data yet';

  /** Emits the clicked category index — bind this to highlight/scroll the
   * matching row in an accompanying table. Purely additive. */
  @Output() pointClick = new EventEmitter<number>();

  private authService = inject(AuthService);
  private destroy$ = new Subject<void>();
  private chart: ApexCharts | null = null;
  private viewReady = false;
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
    if (changes['series'] || changes['categories'] || changes['loading']) this.render();
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
    const chart = this.chart;
    if (this.pendingRender) this.pendingRender.finally(() => chart?.destroy());
    else chart?.destroy();
  }

  get hasData(): boolean {
    return this.categories.length >= 2 && this.series.some(s => s.data.length >= 2);
  }

  private render() {
    if (!this.chartEl?.nativeElement) return;

    if (!this.hasData) {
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
        background: 'transparent',
        toolbar: { show: false },
        animations: { enabled: true, easing: 'easeinout', speed: 500, animateGradually: { enabled: true, delay: 80 }, dynamicAnimation: { enabled: true, speed: 300 } },
        events: {
          markerClick: (_e: any, _ctx: any, cfg: any) => {
            const idx = cfg?.dataPointIndex;
            if (idx == null || idx < 0) return;
            setTimeout(() => this.pointClick.emit(idx), 0);
          },
        },
      },
      series: this.series.map(s => ({ name: s.name, data: s.data })),
      colors: this.series.map(s => s.color),
      xaxis: {
        categories: this.categories,
        labels: { style: { fontSize: '10px' }, rotate: 0, hideOverlappingLabels: true },
        axisBorder: { show: false },
        axisTicks: { show: false },
      },
      yaxis: {
        labels: {
          style: { fontSize: '11px' },
          formatter: (v: number) => this.valuePrefix + Math.round(v).toLocaleString('en-IN'),
        },
      },
      stroke: {
        curve: 'smooth',
        width: this.series.map(s => s.dashed ? 2 : 2.5),
        dashArray: this.series.map(s => s.dashed ? 5 : 0),
      },
      fill: {
        type: this.series.map(s => s.dashed ? 'solid' : 'gradient'),
        gradient: { shadeIntensity: 1, opacityFrom: 0.32, opacityTo: 0.02, stops: [0, 90, 100] },
        opacity: this.series.map(s => s.dashed ? 0 : 1),
      },
      dataLabels: { enabled: false },
      markers: { size: 3, strokeWidth: 2, hover: { size: 6 } },
      legend: { show: this.series.length > 1, fontSize: '11px', labels: { colors: isDark ? '#94a3b8' : '#64748b' }, markers: { size: 6 } },
      grid: { borderColor: isDark ? 'rgba(148,163,184,0.12)' : 'rgba(148,163,184,0.25)', strokeDashArray: 4, padding: { left: 8, right: 8 } },
      tooltip: { y: { formatter: (val: number) => this.valuePrefix + Math.round(val).toLocaleString('en-IN') } },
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
