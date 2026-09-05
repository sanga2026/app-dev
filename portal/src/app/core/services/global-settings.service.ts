// src/app/core/services/global-settings.service.ts

import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { BehaviorSubject, Observable, tap, map, catchError, throwError } from 'rxjs';
import { environment } from '../../../environments/environment';

@Injectable({
  providedIn: 'root'
})
export class GlobalSettingsService {
  private readonly apiUrl = `${environment.apiUrl}/global-settings`;
  
  // 🧠 The "Source of Truth" cache
  private settingsSubject = new BehaviorSubject<Record<string, any> | null>(null);
  public settings$ = this.settingsSubject.asObservable();

  constructor(private http: HttpClient) {}

  /**
   * 🚀 Load Settings: Called by APP_INITIALIZER on startup.
   * Hacker-Free: Uses tap to update the cache so components don't have to call HTTP.
   */
  loadSettings(): Observable<any> {
    return this.http.get<any>(this.apiUrl).pipe(
      tap(response => {
        if (response.success) {
          this.settingsSubject.next(response.data);
        }
      })
    );
  }

  /**
   * 🎯 Synchronous Helper: Get a value directly if you know the cache is loaded.
   */
  getSetting(key: string): any {
    const current = this.settingsSubject.value;
    return current ? current[key] : null;
  }

  /**
   * The platform-wide default page size for every paginated list/table in
   * the app. Reading this instead of a hardcoded 10/20/25 literal means a
   * Platform Owner can change it once here and have it apply everywhere a list
   * is fetched, without redeploying. Falls back to 20 (the most common prior
   * hardcoded value) if never configured.
   */
  getDefaultPageSize(): number {
    const v = Number(this.getSetting('DEFAULT_PAGE_SIZE'));
    return Number.isFinite(v) && v > 0 ? v : 20;
  }

  /**
   * The platform's MAX_UPLOAD_SIZE_MB, in bytes — the same setting the API
   * enforces in uploads.util.ts's resolveMaxUploadBytes(). Every attach-a-file
   * surface reads this instead of its own literal, so raising or lowering the
   * limit in Platform Settings takes effect on both sides at once. A client
   * that kept its own 10MB literal would either wave through a file the server
   * then rejects after a full upload, or block one the server would accept.
   *
   * Falls back to 10MB — the API's DEFAULT_MAX_UPLOAD_SIZE_MB — and is clamped
   * to the API's own 25MB hard ceiling so the two can never disagree.
   */
  getMaxUploadBytes(): number {
    const v = Number(this.getSetting('MAX_UPLOAD_SIZE_MB'));
    const mb = Number.isFinite(v) && v > 0 ? v : 10;
    return Math.min(mb, 25) * 1024 * 1024;
  }

  /** Human-readable form of the same limit, for hint text ("up to 10MB each"). */
  getMaxUploadLabel(): string {
    const mb = this.getMaxUploadBytes() / (1024 * 1024);
    return (Number.isInteger(mb) ? String(mb) : mb.toFixed(1)) + 'MB';
  }

  /**
   * Per-table override of the platform default above — e.g. a Transactions
   * feed might warrant more rows per scroll than a Roles list. Reads from
   * the TABLE_PAGE_SIZES setting (a Platform-Owner-editable {tableKey: number}
   * map), falling back to getDefaultPageSize() for any table that's never
   * been individually overridden. `tableKey` matches Platform Settings'
   * per-table page-size fields (e.g. 'transactions', 'tickets').
   */
  getPageSize(tableKey: string): number {
    const map = this.getSetting('TABLE_PAGE_SIZES');
    const v = map && typeof map === 'object' ? Number(map[tableKey]) : NaN;
    return Number.isFinite(v) && v > 0 ? v : this.getDefaultPageSize();
  }

  /**
   * How many results a live "type to search" dropdown (customer/bank/branch/
   * user pickers — a suggestion list under a search box, not a full
   * paginated table) shows at once. A separate setting from
   * getDefaultPageSize()/getPageSize() on purpose: these pickers have no
   * "load more" UI, so their limit is really "how many suggestions is
   * useful to show," a different tradeoff than a table's page size. Falls
   * back to 10 — the most common value these searches were hardcoded to
   * before this became configurable.
   */
  getSearchSuggestionsLimit(): number {
    const v = Number(this.getSetting('SEARCH_SUGGESTIONS_LIMIT'));
    return Number.isFinite(v) && v > 0 ? v : 10;
  }

  /**
   * 🛡️ Force Refresh: Call this after a Platform Owner updates a setting.
   */
  refreshSettings(): void {
    this.loadSettings().subscribe();
  }

  /** Create a new key — used for a setting (e.g. CHAT_ENABLED) that has never been saved before. */
  createSetting(key: string, value: string, type: 'text' | 'json' | 'number' | 'boolean', description?: string): Observable<any> {
    return this.http.post<any>(this.apiUrl, { key, value, type, description });
  }

  /** Update an existing key's value. */
  updateSetting(key: string, value: string): Observable<any> {
    return this.http.patch<any>(`${this.apiUrl}/${key}`, { value });
  }

  /**
   * Create-or-update in one call — always tries create first and transparently
   * falls back to update on a 409 Conflict. Deliberately doesn't rely on a
   * caller-tracked "does this key already exist" flag: that flag is only ever
   * as fresh as the last time THIS browser tab loaded settings, so if the key
   * was created by someone/something else (another admin, a test script,
   * another tab) after this tab's initial load, a flag-based create/update
   * branch would wrongly attempt create and 409. This can't get that wrong.
   */
  upsertSetting(key: string, value: string, type: 'text' | 'json' | 'number' | 'boolean', description?: string): Observable<any> {
    return this.createSetting(key, value, type, description).pipe(
      catchError((err) => {
        if (err?.status === 409) {
          return this.updateSetting(key, value);
        }
        return throwError(() => err);
      }),
    );
  }
}