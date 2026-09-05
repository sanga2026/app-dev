import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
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
  private base = `${environment.apiUrl}/record-locks`;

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
    });
  }

  heartbeat(resource: string, entityId: string, displayName?: string): Observable<{ success: boolean; data: RecordLock }> {
    return this.http.post<{ success: boolean; data: RecordLock }>(`${this.base}/heartbeat`, { resource, entityId, displayName });
  }

  release(resource: string, entityId: string): Observable<{ success: boolean }> {
    return this.http.post<{ success: boolean }>(`${this.base}/release`, { resource, entityId });
  }
}
