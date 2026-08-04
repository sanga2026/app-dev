import { Component, Input, inject, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule, Location } from '@angular/common';
import { Router } from '@angular/router';

/**
 * Goes back to wherever the user actually came from — using browser/router
 * history (`Location.back()`) — instead of a hardcoded destination route.
 * A fixed "Back to Customers" style link is wrong as soon as a page can be
 * reached from more than one place (e.g. a customer profile reached from
 * My Tasks, a search result, or a bank's own customer list all want to
 * return to a different place) — this always lands you back where you
 * actually started.
 *
 * `fallback` is only used the rare time there's no real history to go back
 * to (e.g. the page was opened directly via a bookmarked/shared URL).
 */
@Component({
  selector: 'app-back-button',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button type="button" (click)="goBack()"
            class="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-400 hover:text-primary-600 dark:hover:text-primary-400 transition-colors bg-transparent border-none cursor-pointer p-0">
      <i class="pi pi-arrow-left text-[10px]"></i> {{ label }}
    </button>
  `,
})
export class BackButtonComponent {
  @Input() label = 'Back';
  @Input() fallback: string | any[] = '/dashboard';
  @Input() fallbackQueryParams?: Record<string, any>;

  private location = inject(Location);
  private router = inject(Router);

  goBack() {
    // history.length is 1 on a fresh tab/direct load — nothing real to pop
    // back to, so fall back to a sensible default instead of leaving the
    // app stuck or navigating outside it.
    if (window.history.length > 1) {
      this.location.back();
    } else {
      const commands = Array.isArray(this.fallback) ? this.fallback : [this.fallback];
      this.router.navigate(commands, this.fallbackQueryParams ? { queryParams: this.fallbackQueryParams } : undefined);
    }
  }
}
