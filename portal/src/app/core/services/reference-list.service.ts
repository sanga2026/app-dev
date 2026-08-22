import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map, shareReplay } from 'rxjs';
import { TranslateService } from '@ngx-translate/core';

export interface ReferenceListEntry {
  id: string;
  listKey: string;
  value: string;
  /** Map of platform-language code -> label, e.g. { en: '...', kn: '...' }.
   * See PlatformLanguageService for the set of codes a label slot can exist
   * for — always carries at least the platform's default language's key. */
  labels: Record<string, string>;
  displayOrder: number;
  isActive: boolean;
  isProtected: boolean;
  /** UI-only, set locally while a status-toggle request is in flight. */
  isUpdating?: boolean;
}

export interface DropdownOption {
  value: string;
  label: string;
}

/**
 * Platform-managed dropdown values (Ticket Category, Bank Category, Customer
 * Category, Gender, Marital Status, Branch Type — see the 2026-08 dropdown
 * audit for which lists qualify) — Platform Owner/Support manage these live via
 * Reference Data, no code release needed to add/rename/deactivate one.
 * Deliberately NOT used for workflow/state dropdowns (ticket status/
 * priority, account status/type, loan type/status, ...) where code branches
 * on the specific value; those stay fixed enums, only their labels are i18n'd.
 */
@Injectable({ providedIn: 'root' })
export class ReferenceListService {
  private http = inject(HttpClient);
  private translate = inject(TranslateService);
  private base = '/reference-data';

  private cache = new Map<string, Observable<ReferenceListEntry[]>>();

  /** Raw entries for a list, active-only by default, cached per listKey. */
  raw(listKey: string, includeInactive = false): Observable<ReferenceListEntry[]> {
    const cacheKey = `${listKey}:${includeInactive}`;
    if (!this.cache.has(cacheKey)) {
      this.cache.set(
        cacheKey,
        this.http
          .get<{ data: ReferenceListEntry[] }>(`${this.base}/${listKey}`, {
            params: includeInactive ? { includeInactive: 'true' } : {},
          })
          .pipe(
            map((r) => r.data),
            shareReplay(1),
          ),
      );
    }
    return this.cache.get(cacheKey)!;
  }

  /** {value, label} pairs ready for a dropdown, label resolved to the
   * viewer's CURRENT language (falls back to English when no Kannada label
   * is set, and again to the value itself if somehow neither exists). */
  options(listKey: string): Observable<DropdownOption[]> {
    return this.raw(listKey).pipe(
      map((entries) =>
        entries.map((e) => ({
          value: e.value,
          label: this.resolveLabel(e),
        })),
      ),
    );
  }

  private resolveLabel(entry: ReferenceListEntry): string {
    const lang = this.translate.currentLang || this.translate.defaultLang || 'en';
    const defaultLang = this.translate.defaultLang || 'en';
    return (
      entry.labels?.[lang] ||
      entry.labels?.[defaultLang] ||
      Object.values(entry.labels || {})[0] ||
      entry.value
    );
  }

  /** Call after any create/update/delete/status-toggle so the next read
   * reflects the change — same manual-invalidation pattern as
   * CurrenciesService/MasterDataService elsewhere in this app. */
  clearCache(listKey?: string): void {
    if (listKey) {
      for (const key of [...this.cache.keys()]) {
        if (key.startsWith(`${listKey}:`)) this.cache.delete(key);
      }
    } else {
      this.cache.clear();
    }
  }

  create(payload: { listKey: string; value: string; labels: Record<string, string>; displayOrder?: number }) {
    this.clearCache(payload.listKey);
    return this.http.post<{ data: ReferenceListEntry }>(this.base, payload);
  }

  update(id: string, listKey: string, payload: { labels?: Record<string, string>; displayOrder?: number }) {
    this.clearCache(listKey);
    return this.http.patch<{ data: ReferenceListEntry }>(`${this.base}/${id}`, payload);
  }

  toggleStatus(id: string, listKey: string, isActive: boolean) {
    this.clearCache(listKey);
    return this.http.patch<{ data: ReferenceListEntry }>(`${this.base}/${id}/status`, { isActive });
  }

  remove(id: string, listKey: string) {
    this.clearCache(listKey);
    return this.http.delete<{ success: boolean; message: string }>(`${this.base}/${id}`);
  }

  /** Removes ONE language's label, leaving every other language's label on
   * this entry untouched — the platform's default language can't be
   * removed this way (server-enforced; every entry must always resolve to
   * something even for a viewer whose own language has no label yet). */
  removeLabel(id: string, listKey: string, code: string) {
    this.clearCache(listKey);
    return this.http.delete<{ data: ReferenceListEntry }>(`${this.base}/${id}/labels/${code}`);
  }
}
