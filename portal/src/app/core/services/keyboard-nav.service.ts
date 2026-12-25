import { Injectable, NgZone, inject } from '@angular/core';
import { Subject } from 'rxjs';

/**
 * Keyboard control for the whole app, in one place so every page gets it
 * without each screen wiring its own keys.
 *
 *  - Sidebar: ↑ / ↓ move between menu items, Home / End jump, → goes to the page.
 *  - Tables: ↓ from the page enters the first list, ↑ / ↓ move row to row,
 *    Enter or Space opens the row, ← goes back to the sidebar.
 *  - Tabs: ← / → move to the next tab and open it.
 *  - Alt+S sidebar, Alt+M page, Alt+B collapse/expand the sidebar,
 *    / search box, Ctrl+K quick search, ? the list of shortcuts. Esc already closes windows.
 *
 * Arrow keys are left alone while typing in a field or inside a dropdown, so
 * forms behave exactly as before.
 */
@Injectable({ providedIn: 'root' })
export class KeyboardNavService {
  private zone = inject(NgZone);
  private started = false;
  private observer: MutationObserver | null = null;
  private pending = false;

  /** The layout listens for these (it owns the sidebar state and the help panel). */
  readonly toggleSidebar$ = new Subject<void>();
  readonly showHelp$ = new Subject<void>();
  /** Ctrl+K: find a customer or account from anywhere. */
  readonly openSearch$ = new Subject<void>();

  start(): void {
    if (this.started || typeof document === 'undefined') return;
    this.started = true;
    this.zone.runOutsideAngular(() => {
      document.addEventListener('keydown', (e) => this.onKey(e));
      this.observer = new MutationObserver(() => this.scheduleRows());
      this.observer.observe(document.body, { childList: true, subtree: true });
      this.scheduleRows();
    });
  }

  // ── Rows that open something become focusable ──────────────────────────
  private scheduleRows(): void {
    if (this.pending) return;
    this.pending = true;
    requestAnimationFrame(() => {
      this.pending = false;
      document.querySelectorAll<HTMLElement>('main tbody tr.cursor-pointer:not([tabindex])').forEach((tr) => {
        tr.tabIndex = 0;
        tr.setAttribute('data-kb-row', '');
      });
    });
  }

  private onKey(e: KeyboardEvent): void {
    if (e.defaultPrevented || e.isComposing) return;
    const t = e.target instanceof Element ? (e.target as HTMLElement) : null;
    const typing = this.isTyping(t);

    // Shortcuts with Alt work everywhere, even in a field.
    if (e.altKey && !e.ctrlKey && !e.metaKey) {
      const k = e.key.toLowerCase();
      if (k === 's') { e.preventDefault(); this.focusSidebar(); return; }
      if (k === 'm') { e.preventDefault(); this.focusPage(); return; }
      if (k === 'b') { e.preventDefault(); this.zone.run(() => this.toggleSidebar$.next()); return; }
      return;
    }
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') {
      e.preventDefault(); this.zone.run(() => this.openSearch$.next()); return;
    }
    if (e.ctrlKey || e.metaKey || typing || this.inOverlay(t)) return;

    if (e.key === '/' ) { if (this.focusSearch()) e.preventDefault(); return; }
    if (e.key === '?') { e.preventDefault(); this.zone.run(() => this.showHelp$.next()); return; }

    const inSidebar = !!t?.closest('aside nav');
    const row = t?.closest<HTMLElement>('[data-kb-row]');
    const tab = t?.closest<HTMLElement>('.tab-strip button, [role="tab"], button.tab');

    if (inSidebar) {
      const links = this.visible<HTMLElement>('aside nav a');
      const i = links.indexOf(t!.closest('a') as HTMLElement);
      if (e.key === 'ArrowDown') { e.preventDefault(); links[Math.min(i + 1, links.length - 1)]?.focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); links[Math.max(i - 1, 0)]?.focus(); }
      else if (e.key === 'Home') { e.preventDefault(); links[0]?.focus(); }
      else if (e.key === 'End') { e.preventDefault(); links[links.length - 1]?.focus(); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); this.focusPage(); }
      return;
    }

    if (row) {
      const rows = this.visible<HTMLElement>('[data-kb-row]').filter((r) => r.closest('tbody') === row.closest('tbody'));
      const i = rows.indexOf(row);
      if (e.key === 'ArrowDown') { e.preventDefault(); this.focusEl(rows[Math.min(i + 1, rows.length - 1)]); }
      else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (i > 0) this.focusEl(rows[i - 1]);
      } else if (e.key === 'Home') { e.preventDefault(); this.focusEl(rows[0]); }
      else if (e.key === 'End') { e.preventDefault(); this.focusEl(rows[rows.length - 1]); }
      else if ((e.key === 'Enter' || e.key === ' ') && t === row) { e.preventDefault(); this.zone.run(() => row.click()); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); this.focusSidebar(); }
      return;
    }

    if (tab && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
      // The row of tabs: a marked strip, else the tab's own parent row.
      const strip = tab.closest('.tab-strip, [role="tablist"]') ?? tab.parentElement!;
      const tabs = Array.from(strip.querySelectorAll<HTMLElement>('.tab-strip button, [role="tab"], button.tab'))
        .filter((b) => b.offsetParent !== null && !(b as HTMLButtonElement).disabled);
      const i = tabs.indexOf(tab);
      const next = tabs[e.key === 'ArrowRight' ? Math.min(i + 1, tabs.length - 1) : Math.max(i - 1, 0)];
      if (next && next !== tab) { e.preventDefault(); next.focus(); this.zone.run(() => next.click()); }
      return;
    }

    // Nothing focused on the page yet: ↓ enters the first list.
    const onPage = !t || t === document.body || !!t.closest('main');
    if (onPage && e.key === 'ArrowDown' && !t?.closest('button, a, [tabindex]')) {
      const first = this.visible<HTMLElement>('main [data-kb-row]')[0];
      if (first) { e.preventDefault(); this.focusEl(first); }
    }
  }

  private isTyping(t: HTMLElement | null): boolean {
    if (!t) return false;
    const tag = t.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable
      || !!t.closest('[contenteditable="true"], .p-dropdown, .p-multiselect, .p-calendar, app-search-select');
  }

  /** Inside an open dropdown list or date picker: their own keys win. */
  private inOverlay(t: HTMLElement | null): boolean {
    return !!t?.closest('.p-dropdown-panel, .p-multiselect-panel, .p-datepicker, [role="listbox"], [role="menu"]');
  }

  private visible<T extends HTMLElement>(sel: string): T[] {
    return Array.from(document.querySelectorAll<T>(sel)).filter((el) => el.offsetParent !== null);
  }

  private focusEl(el?: HTMLElement): void {
    if (!el) return;
    el.focus({ preventScroll: true });
    el.scrollIntoView({ block: 'nearest' });
  }

  focusSidebar(): void {
    const active = document.querySelector<HTMLElement>('aside nav a.active-link');
    this.focusEl(active ?? this.visible<HTMLElement>('aside nav a')[0]);
  }

  focusPage(): void {
    const first = this.visible<HTMLElement>('main [data-kb-row]')[0]
      ?? this.visible<HTMLElement>('main button, main a[href], main input, main [tabindex="0"]')[0];
    this.focusEl(first);
  }

  private focusSearch(): boolean {
    const box = this.visible<HTMLInputElement>(
      'main input[type="search"], main input[placeholder*="earch" i], main input[placeholder*="ಹುಡುಕ"], main input[placeholder*="खोज"]',
    )[0];
    if (!box) return false;
    box.focus();
    box.select?.();
    return true;
  }
}
