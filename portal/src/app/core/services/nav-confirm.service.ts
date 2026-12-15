import { Injectable, NgZone, inject, signal } from '@angular/core';

/** What the confirmation dialog shows for one pending navigation. */
export interface NavConfirmRequest {
  /** What the person clicked, in their words (the tile's or chart's title). */
  label: string;
  /** Destination URL, parsed by the dialog into a page name and its filters. */
  url: string;
  resolve: (ok: boolean) => void;
}

/**
 * "Did you mean to leave the dashboard?"
 *
 * Every figure, chart point and slice on a dashboard opens another page, and
 * a manager scanning numbers clicks things by accident. Rather than wrapping
 * each of dozens of links and handlers, a dashboard marks its content as a
 * nav zone ({@link NavZoneDirective}); a click inside it is remembered, and
 * the dashboard's CanDeactivate guard asks for confirmation when the
 * navigation that follows came from such a click. The sidebar, the top bar
 * and the browser's own back button are outside the zone and never ask.
 */
@Injectable({ providedIn: 'root' })
export class NavConfirmService {
  private zone = inject(NgZone);
  private lastZoneClick = 0;
  private lastOutsideClick = 0;
  private lastLabel = '';

  readonly pending = signal<NavConfirmRequest | null>(null);

  constructor() {
    // Any click outside every zone cancels a remembered zone click, so a
    // sidebar click a moment after touching a chart does not prompt.
    this.zone.runOutsideAngular(() => {
      const outside = (e: Event) => {
        const t = e.target as Element | null;
        if (!t?.closest?.('[data-nav-zone]') && !t?.closest?.('[data-nav-confirm-dialog]')) this.lastOutsideClick = Date.now();
      };
      document.addEventListener('pointerdown', outside, true);
      document.addEventListener('click', outside, true);
    });
  }

  /** Called by the zone directive for every click inside a dashboard. */
  markZoneClick(label: string) {
    this.lastZoneClick = Date.now();
    this.lastLabel = label;
  }

  /** True when the navigation now starting was caused by a click in a zone. */
  shouldConfirm(): boolean {
    return this.lastZoneClick > this.lastOutsideClick && Date.now() - this.lastZoneClick < 2000;
  }

  ask(url: string): Promise<boolean> {
    const label = this.lastLabel;
    // One question per click: a second navigation from the same click (rare,
    // but a handler could fire twice) must not stack dialogs.
    this.lastZoneClick = 0;
    const open = this.pending();
    if (open) open.resolve(false);
    return new Promise<boolean>((resolve) => {
      this.zone.run(() => this.pending.set({
        label, url,
        resolve: (ok) => { this.pending.set(null); resolve(ok); },
      }));
    });
  }
}
