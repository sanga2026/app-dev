import {
  Component, Input, OnChanges, OnDestroy, AfterViewInit, SimpleChanges,
  ElementRef, ViewChild, inject, ChangeDetectionStrategy,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { Subject, takeUntil } from 'rxjs';
import ApexCharts from 'apexcharts';
import { AuthService } from '../../../../features/auth/auth.service';

export interface UsageTrendPoint {
  date: string; // 'YYYY-MM-DD'
  reads: number;
  writes: number;
  workflowActions: number;
}

/**
 * Daily Read/Write/Workflow-Action call-volume trend, 3 smoothed
 * gradient-filled lines sharing one datetime axis with a shared crosshair
 * tooltip — same structural pattern as TxnFlowChartComponent (deposits vs
 * withdrawals), generalized to 3 series instead of 2. Deliberately plain
 * call counts, not currency — see BankSubscriptionService.getUsageTrend()'s
 * doc comment for why a daily $ breakdown would be misleading (overage only
 * means anything once CUMULATIVE monthly usage crosses a cap).
 */
@Component({
  selector: 'app-usage-trend-chart',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="relative">
      <div *ngIf="loading" class="absolute inset-0 z-10 flex items-center justify-center bg-white/60 dark:bg-slate-900/60 backdrop-blur-[1px] rounded-xl">
        <i class="pi pi-spin pi-spinner text-2xl text-primary-500"></i>
      </div>
      <div *ngIf="!loading && points.length === 0" class="h-[260px] flex flex-col items-center justify-center text-center gap-2">
        <i class="pi pi-chart-line text-3xl text-slate-300 dark:text-slate-700"></i>
        <p class="text-sm text-slate-400">No usage activity in this range.</p>
      </div>
      <div #chartEl [class.invisible]="points.length === 0"></div>
    </div>
  `,
})
export class UsageTrendChartComponent implements AfterViewInit, OnChanges, OnDestroy {
  @ViewChild('chartEl', { static: true }) chartEl!: ElementRef<HTMLElement>;

  @Input() points: UsageTrendPoint[] = [];
  @Input() loading = false;
  @Input() height = 260;

  private authService = inject(AuthService);
  private destroy$ = new Subject<void>();
  private chart: ApexCharts | null = null;
  private viewReady = false;
  // See TxnFlowChartComponent for why in-flight render()/updateOptions()
  // promises must be awaited before destroy() on teardown.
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
    if (changes['points'] || changes['loading']) this.render();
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

    if (this.points.length === 0) {
      this.chart?.destroy();
      this.chart = null;
      return;
    }

    const seriesReads = this.points.map(p => ({ x: new Date(p.date).getTime(), y: p.reads }));
    const seriesWrites = this.points.map(p => ({ x: new Date(p.date).getTime(), y: p.writes }));
    const seriesWorkflow = this.points.map(p => ({ x: new Date(p.date).getTime(), y: p.workflowActions }));
    const isDark = this.authService.isDarkMode$.value;

    const options: ApexCharts.ApexOptions = {
      chart: {
        type: 'area',
        height: this.height,
        fontFamily: 'inherit',
        toolbar: { show: false },
        zoom: { enabled: false },
        animations: { enabled: true, easing: 'easeinout', speed: 500, animateGradually: { enabled: true, delay: 80 }, dynamicAnimation: { enabled: true, speed: 300 } },
      },
      series: [
        { name: 'Reads', data: seriesReads },
        { name: 'Writes', data: seriesWrites },
        { name: 'Workflow Actions', data: seriesWorkflow },
      ],
      colors: ['#60a5fa', '#fbbf24', '#34d399'],
      stroke: { curve: 'smooth', width: 2.5 },
      fill: { type: 'gradient', gradient: { shadeIntensity: 1, opacityFrom: 0.3, opacityTo: 0.02, stops: [0, 90, 100] } },
      dataLabels: { enabled: false },
      markers: { size: 3, strokeWidth: 2, hover: { size: 6 } },
      grid: { borderColor: isDark ? 'rgba(148,163,184,0.12)' : 'rgba(148,163,184,0.25)', strokeDashArray: 4, padding: { left: 8, right: 8 } },
      xaxis: {
        type: 'datetime',
        labels: { datetimeUTC: false, style: { fontSize: '11px' } },
        axisBorder: { show: false },
        axisTicks: { show: false },
      },
      yaxis: { labels: { formatter: (v: number) => Math.round(v).toLocaleString('en-IN'), style: { fontSize: '11px' } } },
      legend: { position: 'top', horizontalAlign: 'right', fontSize: '12px', markers: { size: 6 } },
      tooltip: {
        shared: true,
        intersect: false,
        x: { formatter: (val: number) => new Date(val).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' }) },
        y: { formatter: (val: number) => `${Math.round(val).toLocaleString('en-IN')} calls` },
      },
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
