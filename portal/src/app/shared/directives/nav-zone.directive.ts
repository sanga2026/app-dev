import { Directive, ElementRef, NgZone, OnDestroy, OnInit, inject } from '@angular/core';
import { NavConfirmService } from '../../core/services/nav-confirm.service';

/**
 * Marks a dashboard's content: any page change a click in here causes is
 * confirmed first (see NavConfirmService). Remembers what was clicked — the
 * link's own text, or the title of the chart card the point belongs to — so
 * the question can name it.
 */
@Directive({
  selector: '[appNavZone]',
  standalone: true,
  host: { 'data-nav-zone': '' },
})
export class NavZoneDirective implements OnInit, OnDestroy {
  private el = inject(ElementRef<HTMLElement>);
  private zone = inject(NgZone);
  private svc = inject(NavConfirmService);
  private handler = (e: Event) => this.svc.markZoneClick(this.labelFor(e.target as Element | null));

  ngOnInit() {
    // Capture phase, so it is recorded before the link or chart handler
    // starts the navigation. pointerdown too: ApexCharts fires its own
    // "click" on mouse-up, before the browser's click event exists.
    this.zone.runOutsideAngular(() => {
      this.el.nativeElement.addEventListener('pointerdown', this.handler, true);
      this.el.nativeElement.addEventListener('click', this.handler, true);
    });
  }

  ngOnDestroy() {
    this.el.nativeElement.removeEventListener('pointerdown', this.handler, true);
    this.el.nativeElement.removeEventListener('click', this.handler, true);
  }

  private labelFor(t: Element | null): string {
    if (!t?.closest) return '';
    const own = t.closest('[data-nav-label]')?.getAttribute('data-nav-label');
    if (own) return own;
    const tidy = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
    const link = t.closest('a, button, [role=button]');
    // A chart point or slice: name the chart rather than an SVG fragment.
    const card = t.closest('.card');
    if (t.closest('svg, .apexcharts-canvas') && card) {
      return tidy(card.querySelector('.font-semibold')?.textContent);
    }
    if (link) {
      // The first line of a tile is its heading; the rest is its figure.
      const lines = ((link as HTMLElement).innerText ?? '').split('\n').map((x) => x.trim()).filter(Boolean);
      return tidy(lines.slice(0, 2).join(' — '));
    }
    const row = t.closest('[data-nav-row], .cursor-pointer') as HTMLElement | null;
    if (row) return tidy(row.innerText.split('\n').filter(Boolean).slice(0, 2).join(' — '));
    return card ? tidy(card.querySelector('.font-semibold')?.textContent) : '';
  }
}
