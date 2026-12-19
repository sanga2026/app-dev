import { Component, OnInit, OnDestroy, inject, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { Subject, takeUntil } from 'rxjs';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { NotificationsService, AppNotification } from '../../core/services/notifications.service';
import { InfiniteScrollDirective } from '../../shared/directives/infinite-scroll.directive';
import { ConfirmModalComponent } from '../../shared/components/modals/confirm-modal/confirm-modal.component';
import { RecordCountComponent } from '../../shared/components/ui/record-count/record-count.component';
import { GlobalSettingsService } from '../../core/services/global-settings.service';
import { TimeAgoPipe } from '../../shared/pipes/time-ago.pipe';

@Component({
  selector: 'app-notifications',
  standalone: true,
  imports: [CommonModule, TranslateModule, InfiniteScrollDirective, ConfirmModalComponent, RecordCountComponent, TimeAgoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './notifications.component.html',
  host: { class: 'block h-full' },
})
export class NotificationsComponent implements OnInit, OnDestroy {
  private notificationsService = inject(NotificationsService);
  private router = inject(Router);
  private msg = inject(MessageService);
  private translate = inject(TranslateService);
  private cdr = inject(ChangeDetectorRef);
  private globalSettings = inject(GlobalSettingsService);
  private destroy$ = new Subject<void>();

  private readonly pageSize = this.globalSettings.getDefaultPageSize();

  items: AppNotification[] = [];
  selected = new Set<string>();
  unreadOnly = false;

  isLoading = false;
  isLoadingMore = false;
  hasMore = true;
  offset = 0;
  total = 0;

  isBulkDeleting = false;
  showClearAllModal = false;
  showClearSelectedModal = false;

  ngOnInit() {
    this.load(true);
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }

  load(reset: boolean) {
    if (reset) {
      this.isLoading = true;
      this.offset = 0;
      this.items = [];
      this.selected.clear();
    } else {
      this.isLoadingMore = true;
    }

    this.notificationsService.list(this.pageSize, this.offset, this.unreadOnly)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (res) => {
          this.items = reset ? res.data : [...this.items, ...res.data];
          this.total = res.meta.total;
          this.hasMore = res.meta.hasMore;
          this.offset += res.data.length;
          this.isLoading = false;
          this.isLoadingMore = false;
          this.cdr.markForCheck();
        },
        error: () => {
          this.isLoading = false;
          this.isLoadingMore = false;
          this.cdr.markForCheck();
        },
      });
  }

  onScrolled() {
    if (!this.hasMore || this.isLoadingMore || this.isLoading) return;
    this.load(false);
  }

  toggleUnreadOnly() {
    this.unreadOnly = !this.unreadOnly;
    this.load(true);
  }

  openNotification(notification: AppNotification) {
    if (!notification.isRead) {
      this.notificationsService.markRead(notification.id).subscribe(() => {
        notification.isRead = true;
        this.cdr.markForCheck();
      });
    }
    const link = this.notificationsService.linkFor(notification.link);
    if (link) this.router.navigateByUrl(link);
  }

  toggleSelect(id: string, event: Event) {
    event.stopPropagation();
    if (this.selected.has(id)) this.selected.delete(id);
    else this.selected.add(id);
  }

  isAllSelected(): boolean {
    return this.items.length > 0 && this.items.every((n) => this.selected.has(n.id));
  }

  toggleSelectAll() {
    if (this.isAllSelected()) {
      this.selected.clear();
    } else {
      this.items.forEach((n) => this.selected.add(n.id));
    }
  }

  requestClearSelected() {
    if (this.selected.size === 0) return;
    this.showClearSelectedModal = true;
  }

  confirmClearSelected() {
    this.isBulkDeleting = true;
    const ids = Array.from(this.selected);
    this.notificationsService.removeMany(ids).subscribe({
      next: () => {
        this.items = this.items.filter((n) => !this.selected.has(n.id));
        this.selected.clear();
        this.total -= ids.length;
        this.isBulkDeleting = false;
        this.showClearSelectedModal = false;
        this.notificationsService.refreshUnreadCount();
        this.msg.add({ severity: 'success', summary: this.translate.instant('MESSAGES.SUCCESS_TITLE'), detail: this.translate.instant('NOTIFICATIONS.TOASTS.SELECTED_CLEARED', { count: ids.length }) });
        this.cdr.markForCheck();
      },
      error: () => {
        this.isBulkDeleting = false;
        this.showClearSelectedModal = false;
        this.cdr.markForCheck();
      },
    });
  }

  requestClearAll() {
    if (this.items.length === 0) return;
    this.showClearAllModal = true;
  }

  confirmClearAll() {
    this.isBulkDeleting = true;
    this.notificationsService.removeAll().subscribe({
      next: () => {
        this.items = [];
        this.selected.clear();
        this.total = 0;
        this.hasMore = false;
        this.isBulkDeleting = false;
        this.showClearAllModal = false;
        this.notificationsService.refreshUnreadCount();
        this.msg.add({ severity: 'success', summary: this.translate.instant('MESSAGES.SUCCESS_TITLE'), detail: this.translate.instant('NOTIFICATIONS.TOASTS.ALL_CLEARED') });
        this.cdr.markForCheck();
      },
      error: () => {
        this.isBulkDeleting = false;
        this.showClearAllModal = false;
        this.cdr.markForCheck();
      },
    });
  }

  removeOne(id: string, event: Event) {
    event.stopPropagation();
    this.notificationsService.remove(id).subscribe(() => {
      this.items = this.items.filter((n) => n.id !== id);
      this.selected.delete(id);
      this.total = Math.max(0, this.total - 1);
      this.notificationsService.refreshUnreadCount();
      this.cdr.markForCheck();
    });
  }

  trackById(_index: number, n: AppNotification): string {
    return n.id;
  }

  private static readonly TYPE_ICON: Record<string, string> = {
    TICKET_REPLY: 'pi-comments',
    LOAN_PENDING_APPROVAL: 'pi-clock',
    LOAN_APPROVED: 'pi-check-circle',
    LOAN_REJECTED: 'pi-times-circle',
    LOAN_DISBURSED: 'pi-send',
    KYC_PENDING: 'pi-clock',
    KYC_VERIFIED: 'pi-verified',
    KYC_REJECTED: 'pi-times-circle',
    KYC_RESUBMITTED: 'pi-replay',
  };

  private static readonly TYPE_COLOR: Record<string, string> = {
    TICKET_REPLY: 'from-blue-500 to-indigo-500',
    LOAN_PENDING_APPROVAL: 'from-amber-500 to-orange-500',
    LOAN_APPROVED: 'from-emerald-500 to-green-500',
    LOAN_REJECTED: 'from-red-500 to-rose-500',
    LOAN_DISBURSED: 'from-violet-500 to-purple-500',
    KYC_PENDING: 'from-amber-500 to-orange-500',
    KYC_VERIFIED: 'from-emerald-500 to-teal-500',
    KYC_REJECTED: 'from-red-500 to-rose-500',
    // Amber, matching KYC_PENDING — a resubmission is another item waiting in
    // the queue, not a decision that has already gone one way or the other.
    KYC_RESUBMITTED: 'from-amber-500 to-orange-500',
  };

  iconFor(type: string): string {
    return NotificationsComponent.TYPE_ICON[type] || 'pi-bell';
  }

  colorFor(type: string): string {
    return NotificationsComponent.TYPE_COLOR[type] || 'from-slate-500 to-slate-600';
  }
}
