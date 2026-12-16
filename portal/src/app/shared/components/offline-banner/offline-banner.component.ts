import { Component, computed, effect, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { OfflineService } from '../../../core/offline/offline.service';

/**
 * The strip at the top of every page that says what the connection means
 * for the person at the counter (docs/offline-mode.md, "Messages").
 * One message at a time, most urgent first. Also shows a toast every time
 * something is saved on this PC while offline.
 */
@Component({
  selector: 'app-offline-banner',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  templateUrl: './offline-banner.component.html',
})
export class OfflineBannerComponent {
  readonly offline = inject(OfflineService);
  private msg = inject(MessageService);
  private translate = inject(TranslateService);
  private dismissedAt = signal<string | null>(null);

  readonly state = computed(() => {
    const o = this.offline;
    if (!o.online()) return o.canWorkOffline() ? 'offline-work' : 'offline';
    if (o.syncState() === 'sending') return 'sending';
    if (o.syncState() === 'needs-sign-in' && o.waiting().length) return 'sign-in';
    if (o.syncState() === 'paused' && o.waiting().length) return 'paused';
    if (o.refused().length) return 'refused';
    const last = o.lastSync();
    if (last && last.at !== this.dismissedAt()) return last.review ? 'done-review' : 'done';
    if (o.othersWaiting().length) return 'others';
    if (o.pass()?.canReview && o.branchReviewCount() > 0) return 'manager-review';
    return null;
  });

  constructor() {
    let first = true;
    effect(() => {
      const e = this.offline.lastQueued();
      if (first) { first = false; return; }
      if (!e) return;
      this.msg.add({
        severity: 'info',
        life: 8000,
        summary: this.translate.instant('OFFLINE.TOAST.SAVED_TITLE'),
        detail: this.translate.instant('OFFLINE.TOAST.SAVED_' + (e.kind === 'CUSTOMER' ? 'CUSTOMER' : e.kind === 'ACCOUNT_OPEN' ? 'ACCOUNT' : 'MONEY'), {
          receipt: e.provisionalNo,
          what: this.translate.instant('OFFLINE.LABEL.' + e.label),
        }),
      });
    });
    // Tell staff once per sign-in session when this PC is ready to carry on
    // without the internet.
    effect(() => {
      if (!this.offline.ready() || sessionStorage.getItem('offlineReadyShown')) return;
      sessionStorage.setItem('offlineReadyShown', '1');
      this.msg.add({
        severity: 'success',
        life: 6000,
        summary: this.translate.instant('OFFLINE.TOAST.READY_TITLE'),
        detail: this.translate.instant('OFFLINE.TOAST.READY_DETAIL'),
      });
    });
  }

  open(tab: 'entries' | 'review' = 'entries'): void {
    this.offline.panelTab.set(tab);
    this.offline.panelOpen.set(true);
  }

  dismiss(): void {
    this.dismissedAt.set(this.offline.lastSync()?.at ?? null);
  }
}
