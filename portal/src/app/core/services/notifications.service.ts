import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { BehaviorSubject, Observable, tap } from 'rxjs';
import { RealtimeService } from './realtime.service';
import { AuthService } from '../../features/auth/auth.service';
import { playNotificationTone } from '../../shared/utils/notification-sound.util';

export interface AppNotification {
  id: string;
  type: string;
  title: string;
  message: string;
  link: string | null;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}

/**
 * Frontend counterpart to the backend's generic NotificationsService — one
 * shared inbox, one unread-count badge, plugged in wherever a bell icon or
 * notification list needs it, rather than each feature rolling its own.
 */
@Injectable({ providedIn: 'root' })
export class NotificationsService {
  private http = inject(HttpClient);
  private realtimeService = inject(RealtimeService);
  private authService = inject(AuthService);

  public unreadCount$ = new BehaviorSubject<number>(0);

  /**
   * The link as this user's own screens spell it. Bell messages saved before
   * the server did this pointed branch staff at bank-admin pages
   * (/banks/…/branches/…/accounts/…) they cannot open.
   */
  linkFor(link: string | null | undefined): string | null {
    if (!link) return null;
    const me = this.authService.getUserProfile();
    const branchUser = !!me?.branchId;
    const bankUser = !!me?.bankId && !me?.branchId;
    let m = link.match(/^\/banks\/[^/]+\/branches\/[^/?]+\/(accounts|customers)\/([^/?]+)(\?.*)?$/);
    if (m && branchUser) return `/branch/${m[1]}/${m[2]}${m[3] ?? ''}`;
    if (branchUser && /^\/banks\/[^/]+\/branches\/[^/?]+\?tab=subscription$/.test(link)) return '/branch/subscription';
    if (bankUser && /^\/banks\/[^/?]+\?tab=subscription$/.test(link)) return '/bank/subscription';
    return link;
  }

  constructor() {
    this.realtimeService.onNotification().subscribe((event) => {
      this.unreadCount$.next(event.unreadCount);
      this.playSoundIfEnabled();
    });
  }

  private playSoundIfEnabled() {
    const toggles = this.authService.getUserProfile()?.preferences?.notification_toggles;
    if (toggles?.sound_enabled === false) return;
    playNotificationTone(toggles?.sound_preset || 'chime');
  }

  refreshUnreadCount() {
    this.http.get<{ success: boolean; data: { count: number } }>('/notifications/unread-count')
      .subscribe({ next: (res) => this.unreadCount$.next(res.data.count) });
  }

  list(limit = 20, offset = 0, unreadOnly = false): Observable<{ success: boolean; data: AppNotification[]; meta: any }> {
    const params: Record<string, string> = { limit: String(limit), offset: String(offset) };
    if (unreadOnly) params['unreadOnly'] = 'true';
    return this.http.get<{ success: boolean; data: AppNotification[]; meta: any }>('/notifications', { params });
  }

  markRead(id: string): Observable<any> {
    return this.http.patch(`/notifications/${id}/read`, {}).pipe(
      tap(() => this.unreadCount$.next(Math.max(0, this.unreadCount$.value - 1))),
    );
  }

  markAllRead(): Observable<any> {
    return this.http.patch('/notifications/read-all', {}).pipe(
      tap(() => this.unreadCount$.next(0)),
    );
  }

  remove(id: string): Observable<any> {
    return this.http.delete(`/notifications/${id}`);
  }

  removeMany(ids: string[]): Observable<any> {
    return this.http.delete('/notifications', { body: { ids } });
  }

  removeAll(): Observable<any> {
    return this.http.delete('/notifications/all');
  }
}
