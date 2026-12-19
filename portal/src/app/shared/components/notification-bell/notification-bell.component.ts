import { Component, ElementRef, HostListener, OnInit, OnDestroy, inject, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { Subject, takeUntil } from 'rxjs';
import { TranslateModule } from '@ngx-translate/core';
import { NotificationsService, AppNotification } from '../../../core/services/notifications.service';
import { TimeAgoPipe } from '../../pipes/time-ago.pipe';

const RECENT_LIMIT = 8;

/**
 * Header bell — recent-notifications preview + unread badge. The full,
 * searchable/clearable history lives at /notifications; this is just the
 * "did I miss anything" glance, same relationship the chat widget bubble has
 * to a full conversation thread.
 */
@Component({
  selector: 'app-notification-bell',
  standalone: true,
  imports: [CommonModule, TranslateModule, TimeAgoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './notification-bell.component.html',
})
export class NotificationBellComponent implements OnInit, OnDestroy {
  private notificationsService = inject(NotificationsService);
  private router = inject(Router);
  private elementRef = inject(ElementRef);
  private cdr = inject(ChangeDetectorRef);
  private destroy$ = new Subject<void>();

  isOpen = false;
  isLoading = false;
  unreadCount = 0;
  recent: AppNotification[] = [];

  ngOnInit() {
    this.notificationsService.refreshUnreadCount();
    this.notificationsService.unreadCount$.pipe(takeUntil(this.destroy$)).subscribe((count) => {
      this.unreadCount = count;
      this.cdr.markForCheck();
    });
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent) {
    if (this.isOpen && !this.elementRef.nativeElement.contains(event.target)) {
      this.isOpen = false;
      this.cdr.markForCheck();
    }
  }

  toggle() {
    this.isOpen = !this.isOpen;
    if (this.isOpen) this.loadRecent();
  }

  private loadRecent() {
    this.isLoading = true;
    this.notificationsService.list(RECENT_LIMIT, 0).subscribe({
      next: (res) => {
        this.recent = res.data;
        this.isLoading = false;
        this.cdr.markForCheck();
      },
      error: () => {
        this.isLoading = false;
        this.cdr.markForCheck();
      },
    });
  }

  openNotification(notification: AppNotification) {
    this.isOpen = false;
    if (!notification.isRead) {
      this.notificationsService.markRead(notification.id).subscribe(() => {
        notification.isRead = true;
      });
    }
    const link = this.notificationsService.linkFor(notification.link);
    if (link) this.router.navigateByUrl(link);
  }

  markAllRead(event: Event) {
    event.stopPropagation();
    this.notificationsService.markAllRead().subscribe(() => {
      this.recent = this.recent.map((n) => ({ ...n, isRead: true }));
      this.cdr.markForCheck();
    });
  }

  viewAll(event: Event) {
    event.stopPropagation();
    this.isOpen = false;
    this.router.navigate(['/notifications']);
  }
}
