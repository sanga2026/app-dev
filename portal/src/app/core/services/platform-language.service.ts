import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map, shareReplay } from 'rxjs';

export interface PlatformLanguage {
  code: string;
  name: string;
  nativeName: string;
  displayOrder: number;
  isActive: boolean;
  isDefault: boolean;
}

/**
 * The platform's supported UI languages (Profile > Language switcher, and
 * which label slots a Reference Data entry offers) — Platform Owner manages
 * these live via Platform Settings > Languages, no code release needed to
 * add a language. Adding one here does NOT by itself translate the app's
 * own static UI strings — that still needs a matching
 * public/assets/i18n/{code}.json shipped in a release — but every
 * reference-data dropdown value and the language switcher pick it up
 * immediately once that file exists.
 */
@Injectable({ providedIn: 'root' })
export class PlatformLanguageService {
  private http = inject(HttpClient);
  private base = '/platform-languages';

  private cache$?: Observable<PlatformLanguage[]>;

  /** GET is public on the backend — safe to call before login (see
   * app.config.ts's APP_INITIALIZER, which needs this to register
   * ngx-translate's available languages before any user session exists).
   * Only the default (active-only) call is cached — the admin screen's
   * includeInactive=true read always goes straight through. */
  getAll(includeInactive = false): Observable<PlatformLanguage[]> {
    if (includeInactive) {
      return this.http
        .get<{ data: PlatformLanguage[] }>(this.base, { params: { includeInactive: 'true' } })
        .pipe(map((r) => r.data));
    }
    if (!this.cache$) {
      this.cache$ = this.http
        .get<{ data: PlatformLanguage[] }>(this.base)
        .pipe(
          map((r) => r.data),
          shareReplay(1),
        );
    }
    return this.cache$;
  }

  clearCache(): void {
    this.cache$ = undefined;
  }

  create(payload: { code: string; name: string; nativeName: string; displayOrder?: number }) {
    this.clearCache();
    return this.http.post<{ data: PlatformLanguage }>(this.base, payload);
  }

  update(code: string, payload: { name?: string; nativeName?: string; displayOrder?: number }) {
    this.clearCache();
    return this.http.patch<{ data: PlatformLanguage }>(`${this.base}/${code}`, payload);
  }

  toggleStatus(code: string, isActive: boolean) {
    this.clearCache();
    return this.http.patch<{ data: PlatformLanguage }>(`${this.base}/${code}/status`, { isActive });
  }

  setDefault(code: string) {
    this.clearCache();
    return this.http.patch<{ data: PlatformLanguage }>(`${this.base}/${code}/set-default`, {});
  }

  remove(code: string) {
    this.clearCache();
    return this.http.delete<{ success: boolean; message: string }>(`${this.base}/${code}`);
  }
}
