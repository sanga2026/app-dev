import { Component, computed, effect, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { TranslateModule } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { OfflineService } from '../../../core/offline/offline.service';
import { OfflineEntry } from '../../../core/offline/offline.models';
import { ModalShellComponent } from '../ui/modal-shell/modal-shell.component';

type Tab = 'entries' | 'review';

interface ReviewItem {
  id: string;
  kind: 'DEPOSIT' | 'LOAN_REPAYMENT' | 'CUSTOMER' | 'ACCOUNT_OPEN';
  accountNumber: string | null;
  customerName: string | null;
  amount: number | null;
  note: string | null;
  takenAt: string;
  provisionalNo: string;
  takenBy: string | null;
  problem: string | null;
  form: Record<string, any> | null;
}

/**
 * "Offline entries" — what was taken on this PC without internet (with
 * receipts and export), and for managers, the branch's entries that need a
 * decision. Opened from the connection banner. See docs/offline-mode.md.
 */
@Component({
  selector: 'app-offline-entries-panel',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, ModalShellComponent],
  templateUrl: './offline-entries-panel.component.html',
})
export class OfflineEntriesPanelComponent {
  readonly offline = inject(OfflineService);
  private http = inject(HttpClient);

  readonly tab = this.offline.panelTab;
  readonly reviewItems = signal<ReviewItem[]>([]);
  readonly reviewLoading = signal(false);
  readonly reviewError = signal<string | null>(null);
  readonly rejecting = signal<string | null>(null);
  rejectReason = '';
  readonly acting = signal<string | null>(null);

  readonly canReview = computed(() => !!this.offline.pass()?.canReview && this.offline.online());
  readonly myEntries = computed(() => this.offline.mine());

  constructor() {
    effect(() => {
      if (this.offline.panelOpen() && this.tab() === 'review' && this.offline.online()) void this.loadReview();
    });
  }

  close(): void {
    this.offline.panelOpen.set(false);
  }

  setTab(t: Tab): void {
    this.tab.set(t);
  }

  createdNumber(e: OfflineEntry): string | null {
    return e.result?.['customerNumber'] ?? (e.kind === 'ACCOUNT_OPEN' ? e.result?.['accountNumber'] ?? null : null);
  }

  statusClass(s: OfflineEntry['status']): string {
    return {
      WAITING: 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300',
      POSTED: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300',
      REVIEW: 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300',
      REJECTED: 'bg-ink-100 text-ink-700 dark:bg-slate-800 dark:text-slate-300',
      REFUSED: 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300',
    }[s];
  }

  private base(): string {
    const p = this.offline.pass()!;
    return `/banks/${p.bankId}/branches/${p.branchId}/offline/entries`;
  }

  async loadReview(): Promise<void> {
    if (!this.canReview() || this.reviewLoading()) return;
    this.reviewLoading.set(true);
    this.reviewError.set(null);
    try {
      const res = await firstValueFrom(
        this.http.get<{ items: ReviewItem[]; needsReview: number }>(this.base(), { params: { status: 'NEEDS_REVIEW', limit: 100 } }),
      );
      this.reviewItems.set(res.items);
      this.offline.branchReviewCount.set(res.needsReview ?? res.items.length);
    } catch (e: any) {
      this.reviewError.set(e?.error?.message || 'OFFLINE.REVIEW.LOAD_FAILED');
    } finally {
      this.reviewLoading.set(false);
    }
  }

  async postToday(item: ReviewItem): Promise<void> {
    this.acting.set(item.id);
    this.reviewError.set(null);
    try {
      const r = await firstValueFrom(this.http.post<{ status: string; problem: string | null }>(`${this.base()}/${item.id}/post-today`, {}));
      if (r.status !== 'POSTED') this.reviewError.set(r.problem || 'OFFLINE.REVIEW.STILL_NOT_POSTED');
      await this.loadReview();
    } catch (e: any) {
      this.reviewError.set(e?.error?.message || 'OFFLINE.REVIEW.ACTION_FAILED');
    } finally {
      this.acting.set(null);
    }
  }

  openReject(item: ReviewItem): void {
    this.rejecting.set(item.id);
    this.rejectReason = '';
  }

  async confirmReject(item: ReviewItem): Promise<void> {
    const reason = this.rejectReason.trim();
    if (!reason) return;
    this.acting.set(item.id);
    try {
      await firstValueFrom(this.http.post(`${this.base()}/${item.id}/reject`, { reason: reason.slice(0, 255) }));
      this.rejecting.set(null);
      await this.loadReview();
    } catch (e: any) {
      this.reviewError.set(e?.error?.message || 'OFFLINE.REVIEW.ACTION_FAILED');
    } finally {
      this.acting.set(null);
    }
  }
}
