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
   * Super Admin can change it once here and have it apply everywhere a list
   * is fetched, without redeploying. Falls back to 20 (the most common prior
   * hardcoded value) if never configured.
   */
  getDefaultPageSize(): number {
    const v = Number(this.getSetting('DEFAULT_PAGE_SIZE'));
    return Number.isFinite(v) && v > 0 ? v : 20;
  }

  /**
   * 🛡️ Force Refresh: Call this after a Super Admin updates a setting.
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