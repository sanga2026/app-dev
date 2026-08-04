import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { SubscriptionPlan } from '../models/bank.model';

/**
 * Thin wrapper around the platform's subscription plan catalog endpoints
 * (SubscriptionPlansController, api/src/modules/banks/) — Super-Admin-only
 * on the backend, used by the onboarding wizard's Plan step, the
 * Subscription tab's Change Plan modal, and the standalone Subscription
 * Plans admin page.
 */
@Injectable({ providedIn: 'root' })
export class SubscriptionPlansService {
  private http = inject(HttpClient);

  getAll(activeOnly = false): Observable<SubscriptionPlan[]> {
    return this.http
      .get<any>('/subscription-plans', { params: { activeOnly: String(activeOnly) } })
      .pipe(map((res) => res.data ?? res));
  }

  getOne(id: string): Observable<SubscriptionPlan> {
    return this.http.get<any>(`/subscription-plans/${id}`).pipe(map((res) => res.data ?? res));
  }

  create(payload: Partial<SubscriptionPlan>): Observable<any> {
    return this.http.post<any>('/subscription-plans', payload);
  }

  update(id: string, payload: Partial<SubscriptionPlan>): Observable<any> {
    return this.http.patch<any>(`/subscription-plans/${id}`, payload);
  }

  setActive(id: string, isActive: boolean): Observable<any> {
    return this.http.patch<any>(`/subscription-plans/${id}/status`, { isActive });
  }
}
