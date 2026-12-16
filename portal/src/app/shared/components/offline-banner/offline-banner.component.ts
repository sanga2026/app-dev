import { Component, Input, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { OfflineService } from '../../../core/offline/offline.service';

/**
 * The strip at the top of every page that says what the connection means
 * for the person at the counter (docs/offline-mode.md, "Messages").
 * One message at a time, most urgent first.
 */
@Component({
  selector: 'app-offline-banner',
  standalone: true,
  imports: [CommonModule, RouterLink, TranslateModule],
  templateUrl: './offline-banner.component.html',
})
export class OfflineBannerComponent {
  readonly offline = inject(OfflineService);
  /** Hide the "Open the counter" button when already on it. */
  @Input() onCounter = false;
  private dismissedAt = signal<string | null>(null);

  readonly state = computed(() => {
    const o = this.offline;
    if (!o.online()) return o.passValid() ? 'offline-counter' : 'offline';
    if (o.syncState() === 'sending') return 'sending';
    if (o.syncState() === 'needs-sign-in' && o.waiting().length) return 'sign-in';
    if (o.syncState() === 'paused' && o.waiting().length) return 'paused';
    if (o.refused().length) return 'refused';
    const last = o.lastSync();
    if (last && last.at !== this.dismissedAt()) return last.review ? 'done-review' : 'done';
    if (o.othersWaiting().length) return 'others';
    return null;
  });

  readonly othersNames = computed(() => this.offline.othersWaiting().length);

  dismiss(): void {
    this.dismissedAt.set(this.offline.lastSync()?.at ?? null);
  }
}
