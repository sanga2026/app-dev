import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, shareReplay } from 'rxjs';
import { TranslateService } from '@ngx-translate/core';
import { environment } from '../../../environments/environment';
import { Currency } from '../models/currency.model';

@Injectable({ providedIn: 'root' })
export class CurrenciesService {
  private http = inject(HttpClient);
  private translate = inject(TranslateService);
  private base = `${environment.apiUrl}/currencies`;

  private cache$?: Observable<Currency[]>;

  getAll(activeOnly = true): Observable<Currency[]> {
    if (!this.cache$) {
      this.cache$ = this.http
        .get<Currency[]>(this.base, { params: { activeOnly: String(activeOnly) } })
        .pipe(shareReplay(1));
    }
    return this.cache$;
  }

  getOne(code: string): Observable<Currency> {
    return this.http.get<Currency>(`${this.base}/${code}`);
  }

  create(payload: Partial<Currency>): Observable<Currency> {
    this.clearCache();
    return this.http.post<Currency>(this.base, payload);
  }

  update(code: string, payload: Partial<Currency>): Observable<Currency> {
    this.clearCache();
    return this.http.patch<Currency>(`${this.base}/${code}`, payload);
  }

  /** Removes ONE language's name, leaving every other language's name on
   * this currency untouched — the platform's default language can't be
   * removed this way (server-enforced). */
  removeLabel(code: string, langCode: string): Observable<Currency> {
    this.clearCache();
    return this.http.delete<Currency>(`${this.base}/${code}/labels/${langCode}`);
  }

  /** The name shown for a currency, resolved to the viewer's CURRENT
   * language (falls back to the platform default, then to whatever name
   * exists, then to the bare code) — same fallback chain
   * ReferenceListService.resolveLabel() uses for dropdown values. */
  resolveLabel(currency: Currency): string {
    const lang = this.translate.currentLang || this.translate.defaultLang || 'en';
    const defaultLang = this.translate.defaultLang || 'en';
    return (
      currency.labels?.[lang] ||
      currency.labels?.[defaultLang] ||
      Object.values(currency.labels || {})[0] ||
      currency.code
    );
  }

  clearCache(): void {
    this.cache$ = undefined;
  }
}
