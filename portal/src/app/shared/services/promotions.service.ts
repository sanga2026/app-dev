import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { map, shareReplay } from 'rxjs/operators';
import { Promotion } from '../models/bank.model';

/**
 * Thin wrapper around the platform's promotions catalog endpoints
 * (PromotionsController, api/src/modules/banks/) — Platform-Owner-only on the
 * backend, used by the Promotions admin page and the Change Plan modal
 * (to show which auto-apply promotion, if any, would apply to a chosen
 * billing cycle). Mirrors SubscriptionPlansService's exact shape, including
 * the cache: this list is read-only/display-only client-side — the actual
 * "which promotion applies" decision is always re-resolved server-side at
 * the point of subscribing/changing plan (PromotionsService.resolveForSubscribe()
 * on the backend), so a session-lifetime cache here never affects billing
 * correctness even if a promo's validity window lapses mid-session.
 */
@Injectable({ providedIn: 'root' })
export class PromotionsService {
  private http = inject(HttpClient);

  private cache = new Map<boolean, Observable<Promotion[]>>();

  getAll(activeOnly = false): Observable<Promotion[]> {
    if (!this.cache.has(activeOnly)) {
      this.cache.set(activeOnly, this.http
        .get<any>('/promotions', { params: { activeOnly: String(activeOnly) } })
        .pipe(map((res) => res.data ?? res), shareReplay(1)));
    }
    return this.cache.get(activeOnly)!;
  }

  getOne(id: string): Observable<Promotion> {
    return this.http.get<any>(`/promotions/${id}`).pipe(map((res) => res.data ?? res));
  }

  create(payload: Partial<Promotion>): Observable<any> {
    this.clearCache();
    return this.http.post<any>('/promotions', payload);
  }

  update(id: string, payload: Partial<Promotion>): Observable<any> {
    this.clearCache();
    return this.http.patch<any>(`/promotions/${id}`, payload);
  }

  setActive(id: string, isActive: boolean): Observable<any> {
    this.clearCache();
    return this.http.patch<any>(`/promotions/${id}/status`, { isActive });
  }

  clearCache(): void {
    this.cache.clear();
  }
}
