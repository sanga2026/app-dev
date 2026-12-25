import { Component, OnInit, OnDestroy, inject, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { TooltipModule } from 'primeng/tooltip';
import { Subject } from 'rxjs';
import { takeUntil, finalize } from 'rxjs/operators';

import { ButtonComponent } from '../../../shared/components/ui/button/button.component';
import { ConfirmModalComponent } from '../../../shared/components/modals/confirm-modal/confirm-modal.component';
import { LoadingSkeletonComponent } from '../../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { EmptyStateComponent } from '../../../shared/components/ui/empty-state/empty-state.component';
import { formatEnumLabel } from '../../../shared/utils/format.util';
import { TimeAgoPipe } from '../../../shared/pipes/time-ago.pipe';

interface RecordLockRow {
  id: string;
  resource: string;
  entityId: string;
  entityDisplayName: string | null;
  lockedByUserId: string;
  lockedByName: string;
  lockedAt: string;
  lastHeartbeatAt: string;
  bankId: string | null;
  branchId: string | null;
  isStale: boolean;
}

// "customers" -> "Customer" — mirrors RecordLockService.RESOURCE_LABELS on
// the backend (kept in sync manually since this is display-only formatting,
// not business logic worth sharing over the wire). Falls back to
// formatEnumLabel() for anything not listed, same as the backend falls back
// to the raw key.
const RESOURCE_LABELS: Record<string, string> = {
  customers: 'Customer',
  accounts: 'Account',
  banks: 'Bank',
  branches: 'Branch',
  users: 'User',
  roles: 'Role',
  'account-products': 'Account Product',
};

/**
 * SELF-SERVICE STUCK-LOCK RECOVERY.
 *
 * Every record edit-lock currently held within the viewer's own scope
 * (bank for a Bank Admin, branch for a Branch Manager, platform-wide for
 * Platform Owner/Support — see RecordLockService.listLocksForScope() on the
 * backend), flagged stale once past the platform-configurable
 * RECORD_LOCK_TIMEOUT_MINUTES setting (Platform Settings page). A stale
 * lock — left behind by a crashed tab, closed browser, or any other
 * system glitch — can be force-unlocked right here instead of the affected
 * user having to wait it out or ask platform support to intervene. An
 * active (non-stale) lock's unlock action stays disabled: this page is a
 * recovery tool for stuck locks, never a way to interrupt someone's
 * genuinely-in-progress edit.
 */
@Component({
  selector: 'app-record-locks',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, ButtonComponent, ConfirmModalComponent, LoadingSkeletonComponent, EmptyStateComponent, TooltipModule, TimeAgoPipe],
  templateUrl: './record-locks.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RecordLocksComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private cdr = inject(ChangeDetectorRef);
  private messageService = inject(MessageService);
  private translate = inject(TranslateService);
  private destroy$ = new Subject<void>();

  public isLoading = false;
  public locks: RecordLockRow[] = [];
  public ttlMinutes = 10;

  public showConfirmModal = false;
  public isUnlocking = false;
  public pendingLock: RecordLockRow | null = null;

  public search = '';
  public unlockingAll = false;
  private refreshTimer: ReturnType<typeof setInterval> | null = null;

  ngOnInit() {
    this.load();
    // Locks come and go every minute: refresh every 30 s while this page is
    // open and visible, quietly (no skeleton).
    this.refreshTimer = setInterval(() => { if (!document.hidden && !this.isLoading && !this.isUnlocking) this.load(true); }, 30000);
  }

  ngOnDestroy() {
    if (this.refreshTimer) clearInterval(this.refreshTimer);
    this.destroy$.next();
    this.destroy$.complete();
  }

  public get activeCount(): number {
    return this.locks.filter((l) => !l.isStale).length;
  }

  /** Locks matching the search (record, its name, or the person). */
  public get shown(): RecordLockRow[] {
    const q = this.search.trim().toLowerCase();
    if (!q) return this.locks;
    return this.locks.filter((l) =>
      [this.resourceLabel(l.resource), l.entityDisplayName ?? '', l.lockedByName].some((v) => v.toLowerCase().includes(q)));
  }

  public initials(name: string): string {
    return (name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  }

  public trackById = (_: number, l: RecordLockRow) => l.id;

  /** Unlocks every idle lock (nobody has been active on it) in one go. */
  unlockAllIdle() {
    const idle = this.locks.filter((l) => l.isStale);
    if (!idle.length || this.unlockingAll) return;
    this.unlockingAll = true;
    let done = 0;
    let left = idle.length;
    for (const l of idle) {
      this.http.delete<any>(`/record-locks-admin/${l.id}`).pipe(takeUntil(this.destroy$)).subscribe({
        next: () => { done++; },
        error: () => finish(),
        complete: () => finish(),
      });
    }
    const finish = () => {
      if (--left > 0) return;
      this.unlockingAll = false;
      this.messageService.add({ severity: 'success', summary: this.translate.instant('RECORD_LOCKS.UNLOCKED_MANY', { count: done }) });
      this.load(true);
    };
  }

  public resourceLabel(resource: string): string {
    return RESOURCE_LABELS[resource] ?? formatEnumLabel(resource);
  }

  public get staleCount(): number {
    return this.locks.filter((l) => l.isStale).length;
  }

  load(quiet = false) {
    if (!quiet) this.isLoading = true;
    this.http.get<any>('/record-locks-admin')
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoading = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (res) => {
          const data = res.data ?? res;
          this.locks = data.locks ?? [];
          this.ttlMinutes = data.ttlMinutes ?? 10;
        },
        error: (err) => {
          this.locks = [];
          this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('RECORD_LOCKS.LOAD_FAILED') });
        },
      });
  }

  openUnlockConfirm(lock: RecordLockRow) {
    this.pendingLock = lock;
    this.showConfirmModal = true;
  }

  cancelUnlock() {
    this.showConfirmModal = false;
    this.pendingLock = null;
  }

  confirmUnlock() {
    if (!this.pendingLock || this.isUnlocking) return;
    const lockId = this.pendingLock.id;
    this.isUnlocking = true;
    this.http.delete<any>(`/record-locks-admin/${lockId}`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isUnlocking = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (res) => {
          this.messageService.add({ severity: 'success', summary: this.translate.instant('COMMON.SUCCESS'), detail: res.message || this.translate.instant('RECORD_LOCKS.UNLOCKED') });
          this.showConfirmModal = false;
          this.pendingLock = null;
          this.load();
        },
        error: (err) => {
          this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('RECORD_LOCKS.UNLOCK_FAILED') });
          this.showConfirmModal = false;
          this.pendingLock = null;
          // The lock may have already cleared itself (holder saved/cancelled,
          // or the TTL boundary shifted between page load and click) —
          // refresh either way so the table never shows stale-in-the-other-
          // sense (out of date) data after a failed attempt.
          this.load();
        },
      });
  }
}
