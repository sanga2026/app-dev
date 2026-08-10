import { Directive, ElementRef, Input, OnChanges, SimpleChanges, inject } from '@angular/core';

/**
 * Animates an element's text content counting up from its previous value to
 * a new numeric target whenever [appCountUp] changes — a KPI tile refreshing
 * with live data reads as "the number is growing" rather than just jump-
 * cutting to a new figure. Formats with the same locale grouping `| number`
 * would apply; pass `appCountUpDecimals` for currency-style values.
 *
 * Deliberately host-DOM text content, not a signal/pipe — the animated value
 * only ever needs to be displayed, never read back by other template
 * bindings, so driving it straight off rAF avoids a change-detection tick
 * per animation frame.
 */
@Directive({
  selector: '[appCountUp]',
  standalone: true,
})
export class CountUpDirective implements OnChanges {
  private el = inject(ElementRef<HTMLElement>);

  @Input() appCountUp: number | null | undefined = 0;
  @Input() appCountUpDecimals = 0;
  @Input() appCountUpPrefix = '';
  @Input() appCountUpDuration = 900;

  private current = 0;
  private rafId: number | null = null;

  ngOnChanges(changes: SimpleChanges) {
    const target = this.appCountUp ?? 0;
    if (!changes['appCountUp'] || changes['appCountUp'].isFirstChange()) {
      this.current = target;
      this.render(target);
      return;
    }
    this.animateTo(target);
  }

  private animateTo(target: number) {
    if (this.rafId != null) cancelAnimationFrame(this.rafId);
    const start = this.current;
    const delta = target - start;
    if (!delta) { this.render(target); return; }
    const startTime = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - startTime) / this.appCountUpDuration);
      // ease-out-cubic — fast start, gentle settle, matches this app's other
      // transition easings rather than a linear tick.
      const eased = 1 - Math.pow(1 - t, 3);
      const value = start + delta * eased;
      this.current = value;
      this.render(value);
      if (t < 1) this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private render(value: number) {
    const rounded = this.appCountUpDecimals > 0
      ? value.toFixed(this.appCountUpDecimals)
      : Math.round(value).toString();
    const [intPart, decPart] = rounded.split('.');
    const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    this.el.nativeElement.textContent = this.appCountUpPrefix + grouped + (decPart ? '.' + decPart : '');
  }
}
