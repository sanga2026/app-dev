import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { map, shareReplay } from 'rxjs/operators';
import { SubscriptionPlan } from '../models/bank.model';

/**
 * Thin wrapper around the platform's subscription plan catalog endpoints
 * (SubscriptionPlansController, api/src/modules/banks/) — Platform-Owner-only
 * on the backend, used by the onboarding wizard's Plan step, the
 * Subscription tab's Change Plan modal, and the standalone Subscription
 * Plans admin page.
 */
@Injectable({ providedIn: 'root' })
export class SubscriptionPlansService {
  private http = inject(HttpClient);

  // The plan catalog changes rarely (a deliberate Platform Owner action) but is
  // read by every one of the 5+ call sites above, and this platform bills
  // tenants per API call — cache per activeOnly flag, invalidated on any write.
  private cache = new Map<boolean, Observable<SubscriptionPlan[]>>();

  getAll(activeOnly = false): Observable<SubscriptionPlan[]> {
    if (!this.cache.has(activeOnly)) {
      this.cache.set(activeOnly, this.http
        .get<any>('/subscription-plans', { params: { activeOnly: String(activeOnly) } })
        .pipe(map((res) => res.data ?? res), shareReplay(1)));
    }
    return this.cache.get(activeOnly)!;
  }

  getOne(id: string): Observable<SubscriptionPlan> {
    return this.http.get<any>(`/subscription-plans/${id}`).pipe(map((res) => res.data ?? res));
  }

  create(payload: Partial<SubscriptionPlan>): Observable<any> {
    this.clearCache();
    return this.http.post<any>('/subscription-plans', payload);
  }

  update(id: string, payload: Partial<SubscriptionPlan>): Observable<any> {
    this.clearCache();
    return this.http.patch<any>(`/subscription-plans/${id}`, payload);
  }

  setActive(id: string, isActive: boolean): Observable<any> {
    this.clearCache();
    return this.http.patch<any>(`/subscription-plans/${id}/status`, { isActive });
  }

  clearCache(): void {
    this.cache.clear();
  }
}
