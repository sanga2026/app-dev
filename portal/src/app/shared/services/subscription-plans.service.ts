import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { map, shareReplay } from 'rxjs/operators';
import { SubscriptionPlan, PlanCatalogue, PlanFeature, PlanSwitchPreview, BillingCycle } from '../models/bank.model';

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

  /** Every feature a plan can include (platform plan editor). */
  getFeatures(): Observable<{ core: PlanFeature[]; optional: PlanFeature[] }> {
    return this.http.get<any>('/subscription-plans/features').pipe(map((res) => res.data));
  }

  /** The plans a bank can choose from, with features and prices. */
  /** Banks on a plan (and joining or leaving it), with their standing. */
  subscribers(planId: string, opts: { status?: string; search?: string; page?: number; limit?: number }): Observable<any> {
    const q = new URLSearchParams();
    if (opts.status) q.set('status', opts.status);
    if (opts.search) q.set('search', opts.search);
    q.set('page', String(opts.page ?? 1));
    q.set('limit', String(opts.limit ?? 25));
    return this.http.get<any>(`/subscription-plans/${planId}/subscribers?${q.toString()}`).pipe(map((res) => res.data));
  }

  forBank(bankId: string): Observable<PlanCatalogue> {
    return this.http.get<any>(`/banks/${bankId}/subscription/plans`).pipe(map((res) => res.data));
  }

  previewSwitch(bankId: string, planId: string, billingCycle: BillingCycle, when: 'NOW' | 'RENEWAL'): Observable<PlanSwitchPreview> {
    return this.http.get<any>(`/banks/${bankId}/subscription/switch-preview`, { params: { planId, billingCycle, when } })
      .pipe(map((res) => res.data));
  }

  switchPlan(bankId: string, body: { planId: string; billingCycle: BillingCycle; when: 'NOW' | 'RENEWAL'; promoCode?: string }): Observable<any> {
    return this.http.patch<any>(`/banks/${bankId}/subscription`, body);
  }

  cancelPlannedSwitch(bankId: string): Observable<any> {
    return this.http.delete<any>(`/banks/${bankId}/subscription/pending`);
  }

  clearCache(): void {
    this.cache.clear();
  }
}
