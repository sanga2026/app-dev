import {
  Component, Input, OnChanges, OnDestroy, AfterViewInit, SimpleChanges,
  ElementRef, ViewChild, inject, ChangeDetectionStrategy,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { Subject, takeUntil } from 'rxjs';
import ApexCharts from 'apexcharts';
import { AuthService } from '../../../../features/auth/auth.service';

/**
 * A single animated "percent of whole" ring — a health score, a
 * subscription-conversion ratio, anything that boils down to one 0-100
 * number worth making the hero of a card rather than burying in a table row.
 * Same vanilla-apexcharts/dark-mode-sync scaffolding as DonutChartComponent,
 * just the radialBar plot type instead of donut, and no legend/slices — one
 * ring, one number, one color band.
 */
@Component({
  selector: 'app-radial-gauge-chart',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './radial-gauge-chart.component.html',
})
export class RadialGaugeChartComponent implements AfterViewInit, OnChanges, OnDestroy {
  @ViewChild('chartEl', { static: true }) chartEl!: ElementRef<HTMLElement>;

  /** 0-100 */
  @Input() value = 0;
  @Input() hex = '#3b82f6';
  @Input() label = '';
  @Input() height = 180;
  @Input() loading = false;
  /** Value already formatted for the ring's center (e.g. "92%" or "7/12") —
   * falls back to `value + '%'` when omitted. */
  @Input() centerText: string | null = null;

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
    if (changes['value'] || changes['hex'] || changes['loading'] || changes['centerText']) this.render();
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

    const isDark = this.authService.isDarkMode$.value;
    const textColor = isDark ? '#e2e8f0' : '#0f172a';
    const trackColor = isDark ? '#1e293b' : '#f1f5f9';
    const center = this.centerText ?? `${Math.round(this.value)}%`;

    const options: ApexCharts.ApexOptions = {
      chart: {
        type: 'radialBar',
        height: this.height,
        fontFamily: 'inherit',
        // Transparent, not ApexCharts' opaque-white default — see
        // DonutChartComponent's identical fix for why.
        background: 'transparent',
        animations: { enabled: true, easing: 'easeinout', speed: 700, animateGradually: { enabled: true, delay: 80 } },
        sparkline: { enabled: true },
      },
      series: [Math.max(0, Math.min(100, this.value))],
      colors: [this.hex],
      plotOptions: {
        radialBar: {
          startAngle: -130,
          endAngle: 130,
          hollow: { size: '62%' },
          track: { background: trackColor, strokeWidth: '100%' },
          dataLabels: {
            name: { show: false },
            value: {
              show: true,
              fontSize: '20px',
              fontWeight: 800,
              color: textColor,
              offsetY: 8,
              formatter: () => center,
            },
          },
        },
      },
      stroke: { lineCap: 'round' },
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
