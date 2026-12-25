import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, tap } from 'rxjs';
import { MessageService } from 'primeng/api';
import { TranslateService } from '@ngx-translate/core';
import { environment } from '../../../environments/environment';

export interface RecordLock {
  id: string;
  resource: string;
  entityId: string;
  entityDisplayName: string | null;
  bankId: string | null;
  branchId: string | null;
  lockedByUserId: string;
  lockedByName: string;
  lockedAt: string;
  lastHeartbeatAt: string;
}

/**
 * Thin wrapper over the generic record-locks API — acquire on entering edit
 * mode, heartbeat on an interval while it stays open, release on
 * cancel/save/navigate-away. A 409 from acquire()/heartbeat() carries the
 * backend's own friendly "locked by X" message in `err.error.message` — the
 * same `MessageService` + `err?.error?.message` toast pattern every other
 * component in this app already uses for a blocked action, no special
 * handling needed here beyond that.
 */
@Injectable({ providedIn: 'root' })
export class RecordLockService {
  private http = inject(HttpClient);
  private toast = inject(MessageService);
  private translate = inject(TranslateService);
  private base = `${environment.apiUrl}/record-locks`;

  /** Locks this tab holds, so closing the tab releases them at once
   *  instead of leaving the record blocked until the lock goes idle. */
  private held = new Set<string>();
  private told = new Set<string>();

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', () => this.releaseAllOnClose());
    }
  }

  private releaseAllOnClose() {
    const token = localStorage.getItem('auth_token');
    if (!token) return;
    for (const k of this.held) {
      const [resource, ...rest] = k.split('|');
      try {
        fetch(`${this.base}/release`, {
          method: 'POST', keepalive: true,
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ resource, entityId: rest.join('|') }),
        });
      } catch { /* the lock still goes idle on its own */ }
    }
    this.held.clear();
  }

  acquire(resource: string, entityId: string, displayName?: string, bankId?: string, branchId?: string): Observable<{ success: boolean; data: RecordLock }> {
    // A caller may pass '' for an unscoped record (e.g. a platform-level role
    // with no bankId) — the backend's AcquireLockDto validates bankId/branchId
    // as @IsOptional() @IsUUID(), which only skips validation when the key is
    // absent, not when it's an empty string. Normalize here once so every
    // caller is protected, instead of relying on each call site to remember.
    return this.http.post<{ success: boolean; data: RecordLock }>(`${this.base}/acquire`, {
      resource, entityId, displayName,
      bankId: bankId || undefined,
      branchId: branchId || undefined,
    }).pipe(tap(() => { this.held.add(`${resource}|${entityId}`); this.told.delete(`${resource}|${entityId}`); }));
  }

  heartbeat(resource: string, entityId: string, displayName?: string): Observable<{ success: boolean; data: RecordLock }> {
    const k = `${resource}|${entityId}`;
    return this.http.post<{ success: boolean; data: RecordLock }>(`${this.base}/heartbeat`, { resource, entityId, displayName }).pipe(tap({
      next: () => this.held.add(k),
      // Someone unlocked it (or took it over): say so once, instead of the
      // page carrying on as if its unsaved changes could still be saved.
      error: (err) => {
        if (err?.status !== 409 || this.told.has(k)) return;
        this.told.add(k);
        this.held.delete(k);
        this.toast.add({ severity: 'warn', sticky: true, summary: this.translate.instant('RECORD_LOCKS.LOST_TITLE'), detail: err?.error?.message });
      },
    }));
  }

  release(resource: string, entityId: string): Observable<{ success: boolean }> {
    this.held.delete(`${resource}|${entityId}`);
    return this.http.post<{ success: boolean }>(`${this.base}/release`, { resource, entityId });
  }
}
