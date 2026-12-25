import { Directive, ElementRef, Input, OnChanges, OnDestroy, inject } from '@angular/core';
import { formatCurrencyExact } from '../utils/format.util';

/**
 * Shows a rupee amount that counts up to its value (Indian grouping, to the
 * paisa) the first time it appears and whenever it changes. The last frame is
 * always the exact figure. People who ask their system for less motion get the
 * figure straight away.
 */
@Directive({ selector: '[appMoneyUp]', standalone: true })
export class MoneyUpDirective implements OnChanges, OnDestroy {
  private el = inject(ElementRef<HTMLElement>);

  @Input() appMoneyUp: number | null | undefined = 0;
  /** Text shown before the amount, e.g. "+" or "−". */
  @Input() moneyUpSign = '';
  @Input() moneyUpDuration = 900;

  private current = 0;
  private raf: number | null = null;

  ngOnChanges(): void {
    const target = Number(this.appMoneyUp ?? 0);
    const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduce || !Number.isFinite(target)) { this.show(target); return; }
    if (this.raf != null) cancelAnimationFrame(this.raf);
    const from = this.current;
    const delta = target - from;
    if (Math.abs(delta) < 0.005) { this.show(target); return; }
    const t0 = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - t0) / this.moneyUpDuration);
      const v = t >= 1 ? target : from + delta * (1 - Math.pow(1 - t, 3));
      this.current = v;
      this.paint(v);
      this.raf = t < 1 ? requestAnimationFrame(step) : null;
    };
    this.raf = requestAnimationFrame(step);
  }

  ngOnDestroy(): void { if (this.raf != null) cancelAnimationFrame(this.raf); }

  private show(v: number) { this.current = v; this.paint(v); }

  private paint(v: number) {
    this.el.nativeElement.textContent = this.moneyUpSign + formatCurrencyExact(v);
  }
}
