import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { TranslateService } from '@ngx-translate/core';

/**
 * Which numbers belong to which side of the books.
 *
 * Served by the API from the same constant the seed enforces, never hardcoded
 * here — the whole point is that the screen cannot drift from the chart.
 */
export type GlCodeBands = Record<
  GlCatalogueGroup['type'],
  { from: number; to: number }
>;

/** A heading in the platform's shared chart — Deposits, Loans and Advances. */
export interface GlCatalogueGroup {
  id: string;
  type: 'LIABILITY' | 'ASSET' | 'INCOME' | 'EXPENDITURE';
  code: number;
  /** Language map: { en: 'Deposits', kn: 'ಠೇವಣಿಗಳು', hi: 'जमा' }. */
  names: Record<string, string>;
  displayOrder: number;
  isProtected: boolean;
  isActive: boolean;
}

/** A ledger head in the platform's shared chart. */
export interface GlCatalogueHead {
  id: string;
  groupType: GlCatalogueGroup['type'];
  groupCode: number;
  code: number;
  names: Record<string, string>;
  kind: 'CONTROL' | 'CASH' | 'STANDARD' | 'SUSPENSE';
  controlAccountType: string | null;
  systemKey: string | null;
  displayOrder: number;
  isProtected: boolean;
  isActive: boolean;
  /** How many societies have taken this head. The difference between
   *  "rename this freely" and "this is live in 40 societies". */
  adoptedByBanks?: number;
  /** UI-only, set while a status toggle is in flight. */
  isUpdating?: boolean;
}

/**
 * The chart of accounts every society inherits.
 *
 * A chart is roughly 80% identical across cooperative credit societies — the
 * law and the product set leave no choice about Cash in Hand, Savings Bank
 * A/c or Statutory Reserve Fund — and 20% genuinely theirs, like "Shri
 * Mahalaxmi Deposit". The platform curates the common part once, in every
 * language; a bank adopts it and invents the rest above the reserved code
 * band.
 *
 * Names are a language map rather than fixed En/Kn fields, exactly like
 * reference data, so adding a platform language never needs a migration and
 * a viewer always reads the chart in their own language.
 */
@Injectable({ providedIn: 'root' })
export class GlCatalogueService {
  private http = inject(HttpClient);
  private translate = inject(TranslateService);
  private base = '/gl-catalogue';

  /**
   * The name to show this viewer, in the language they are reading in.
   *
   * Falls back rather than blanking: a society that has not translated its
   * chart into Hindi yet should show a Hindi-speaking teller the English
   * name, not an empty cell that looks like a broken screen.
   */
  resolveName(names: Record<string, string> | null | undefined, fallback = ''): string {
    const lang = this.translate.currentLang || this.translate.defaultLang || 'en';
    const def = this.translate.defaultLang || 'en';
    const m = names ?? {};
    return m[lang] || m[def] || Object.values(m)[0] || fallback;
  }

  groups(includeInactive = false): Observable<GlCatalogueGroup[]> {
    return this.http
      .get<{ data: GlCatalogueGroup[] }>(`${this.base}/groups`, {
        params: includeInactive ? { includeInactive: 'true' } : {},
      })
      .pipe(map((r) => r.data));
  }

  heads(includeInactive = false): Observable<GlCatalogueHead[]> {
    return this.http
      .get<{ data: GlCatalogueHead[] }>(`${this.base}/heads`, {
        params: includeInactive ? { includeInactive: 'true' } : {},
      })
      .pipe(map((r) => r.data));
  }

  /** Where the platform's numbers stop and a bank's own begin. */
  reservedMax(): Observable<number> {
    return this.http
      .get<{ data: { reservedMax: number } }>(`${this.base}/reserved-max`)
      .pipe(map((r) => r.data.reservedMax));
  }

  /** The boundary and the bands in one call (both come from the same route). */
  reservedInfo(): Observable<{ reservedMax: number; bands: GlCodeBands }> {
    return this.http
      .get<{ data: { reservedMax: number; bands: GlCodeBands } }>(`${this.base}/reserved-max`)
      .pipe(map((r) => r.data));
  }

  /** Which numbers belong to which side — served with the boundary, so the
   *  screen explains the gaps instead of hardcoding a guess at them. */
  codeBands(): Observable<GlCodeBands> {
    return this.http
      .get<{ data: { bands: GlCodeBands } }>(`${this.base}/reserved-max`)
      .pipe(map((r) => r.data.bands));
  }

  setReservedMax(reservedMax: number) {
    return this.http.patch<{ data: { reservedMax: number } }>(
      `${this.base}/reserved-max`, { reservedMax },
    );
  }

  createGroup(payload: Partial<GlCatalogueGroup>) {
    return this.http.post<{ data: GlCatalogueGroup }>(`${this.base}/groups`, payload);
  }

  updateGroup(id: string, payload: Partial<GlCatalogueGroup>) {
    return this.http.patch<{ data: GlCatalogueGroup }>(`${this.base}/groups/${id}`, payload);
  }

  toggleGroup(id: string, isActive: boolean) {
    return this.http.patch<{ data: GlCatalogueGroup }>(`${this.base}/groups/${id}/status`, { isActive });
  }

  removeGroup(id: string) {
    return this.http.delete<{ success: boolean; message: string }>(`${this.base}/groups/${id}`);
  }

  createHead(payload: Partial<GlCatalogueHead>) {
    return this.http.post<{ data: GlCatalogueHead }>(`${this.base}/heads`, payload);
  }

  updateHead(id: string, payload: Partial<GlCatalogueHead>) {
    return this.http.patch<{ data: GlCatalogueHead }>(`${this.base}/heads/${id}`, payload);
  }

  toggleHead(id: string, isActive: boolean) {
    return this.http.patch<{ data: GlCatalogueHead }>(`${this.base}/heads/${id}/status`, { isActive });
  }

  removeHead(id: string) {
    return this.http.delete<{ success: boolean; message: string }>(`${this.base}/heads/${id}`);
  }
}
