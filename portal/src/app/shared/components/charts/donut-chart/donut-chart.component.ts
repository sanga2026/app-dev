import {
  Component, Input, Output, EventEmitter, OnChanges, OnDestroy, AfterViewInit, SimpleChanges,
  ElementRef, ViewChild, inject, ChangeDetectionStrategy,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { Subject, takeUntil } from 'rxjs';
import ApexCharts from 'apexcharts';
import { AuthService } from '../../../../features/auth/auth.service';

export interface DonutSlice {
  label: string;
  count: number;
  hex: string;
  /** Raw underlying value (e.g. a status enum code) — set this when a slice
   * should drill through somewhere on click; `label` is for display only. */
  key?: string;
}

/**
 * Animated, interactive status/category breakdown — Loan Pipeline, Account
 * Mix, KYC Health/Status, or anything else shaped like "N categories that
 * sum to a whole". Replaces the various hand-rolled CSS conic-gradient
 * donuts and segmented progress bars that were scattered across the
 * dashboards with one real chart: animated draw-in, hover tooltip
 * (label/count/%), and a built-in centered total — all things the CSS
 * version couldn't do.
 */
@Component({
  selector: 'app-donut-chart',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="relative">
      <div *ngIf="loading" class="absolute inset-0 z-10 flex items-center justify-center bg-white/60 dark:bg-slate-900/60 backdrop-blur-[1px] rounded-xl">
        <i class="pi pi-spin pi-spinner text-2xl text-primary-500"></i>
      </div>
      <div *ngIf="!loading && slices.length === 0" class="flex flex-col items-center justify-center text-center gap-2" [style.height.px]="height">
        <i class="pi pi-chart-pie text-3xl text-slate-300 dark:text-slate-700"></i>
        <p class="text-sm text-slate-400">{{ emptyLabel }}</p>
      </div>
      <div #chartEl [class.invisible]="slices.length === 0"></div>
    </div>
  `,
})
export class DonutChartComponent implements AfterViewInit, OnChanges, OnDestroy {
  @ViewChild('chartEl', { static: true }) chartEl!: ElementRef<HTMLElement>;

  @Input() slices: DonutSlice[] = [];
  @Input() loading = false;
  @Input() height = 230;
  @Input() centerLabel = 'Total';
  @Input() emptyLabel = 'No data yet';

  /** Emits the clicked slice — bind this to drill into the filtered list a
   * slice represents (e.g. a status). Purely additive: hosts that don't bind
   * it lose nothing, the chart is unaffected either way. */
  @Output() sliceClick = new EventEmitter<DonutSlice>();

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
    if (changes['slices'] || changes['loading']) this.render();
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

    if (this.slices.length === 0) {
      this.chart?.destroy();
      this.chart = null;
      return;
    }

    const isDark = this.authService.isDarkMode$.value;
    const textColor = isDark ? '#e2e8f0' : '#0f172a';
    const mutedColor = isDark ? '#94a3b8' : '#64748b';

    const options: ApexCharts.ApexOptions = {
      chart: {
        type: 'donut',
        height: this.height,
        fontFamily: 'inherit',
        animations: { enabled: true, easing: 'easeinout', speed: 500 },
        events: {
          dataPointSelection: (_event: any, _ctx: any, cfg: any) => {
            const slice = this.slices[cfg?.dataPointIndex];
            if (!slice) return;
            // Deferred: a (sliceClick) consumer typically navigates away
            // immediately, which destroys this component (and its chart)
            // via ngOnDestroy. Emitting synchronously tears the chart down
            // mid-way through ApexCharts' own internal post-selection
            // rendering (still unwinding its own call stack), which throws
            // ("locale.months is not iterable") — letting this handler's
            // stack frame finish first avoids the race.
            setTimeout(() => this.sliceClick.emit(slice), 0);
          },
        },
      },
      series: this.slices.map(s => s.count),
      labels: this.slices.map(s => s.label),
      colors: this.slices.map(s => s.hex),
      stroke: { width: 2, colors: [isDark ? '#0f172a' : '#ffffff'] },
      dataLabels: { enabled: false },
      legend: {
        position: 'bottom',
        fontSize: '11px',
        labels: { colors: mutedColor },
        markers: { size: 6 },
        itemMargin: { horizontal: 8, vertical: 2 },
      },
      plotOptions: {
        pie: {
          donut: {
            size: '68%',
            labels: {
              show: true,
              name: { show: true, fontSize: '11px', color: mutedColor, offsetY: -4 },
              value: { show: true, fontSize: '20px', fontWeight: 800, color: textColor, offsetY: 4, formatter: (v: string) => v },
              total: {
                show: true,
                label: this.centerLabel,
                fontSize: '10px',
                color: mutedColor,
                formatter: (w: any) => w.globals.seriesTotals.reduce((a: number, b: number) => a + b, 0),
              },
            },
          },
        },
      },
      tooltip: {
        y: {
          formatter: (val: number, opts: any) => {
            const total = opts.globals.seriesTotals.reduce((a: number, b: number) => a + b, 0);
            const pct = total ? Math.round((val / total) * 100) : 0;
            return `${val} (${pct}%)`;
          },
        },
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
