import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { Promotion } from '../models/bank.model';

/**
 * Thin wrapper around the platform's promotions catalog endpoints
 * (PromotionsController, api/src/modules/banks/) — Super-Admin-only on the
 * backend, used by the Promotions admin page and the Change Plan modal
 * (to show which auto-apply promotion, if any, would apply to a chosen
 * billing cycle). Mirrors SubscriptionPlansService's exact shape.
 */
@Injectable({ providedIn: 'root' })
export class PromotionsService {
  private http = inject(HttpClient);

  getAll(activeOnly = false): Observable<Promotion[]> {
    return this.http
      .get<any>('/promotions', { params: { activeOnly: String(activeOnly) } })
      .pipe(map((res) => res.data ?? res));
  }

  getOne(id: string): Observable<Promotion> {
    return this.http.get<any>(`/promotions/${id}`).pipe(map((res) => res.data ?? res));
  }

  create(payload: Partial<Promotion>): Observable<any> {
    return this.http.post<any>('/promotions', payload);
  }

  update(id: string, payload: Partial<Promotion>): Observable<any> {
    return this.http.patch<any>(`/promotions/${id}`, payload);
  }

  setActive(id: string, isActive: boolean): Observable<any> {
    return this.http.patch<any>(`/promotions/${id}/status`, { isActive });
  }
}
