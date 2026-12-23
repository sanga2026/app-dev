import { TranslateService } from '@ngx-translate/core';
import { SearchSelectOption } from '../components/ui/search-select/search-select.component';
import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { map, shareReplay } from 'rxjs/operators';
import { Promotion, OfferStats, BankOffer } from '../models/bank.model';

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

  /** Offers dashboard figures (billing team and owner). */
  stats(): Observable<OfferStats> {
    return this.http.get<any>('/promotions/stats').pipe(map((res) => res.data ?? res));
  }

  /** Offers this bank can use now. */
  /** Entries for the offer search box: code first, then what it gives and when it ends. */
  static searchOptions(offers: BankOffer[], t: TranslateService): SearchSelectOption[] {
    return offers.map((o) => {
      const off = o.discountType === 'PERCENTAGE' ? `${o.discountValue}%` : `₹${Number(o.discountValue).toLocaleString('en-IN')}`;
      const ends = o.validUntil ? new Date(o.validUntil).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : '';
      const sub = [t.instant(ends ? 'PROMOTIONS.PICK.SUB' : 'PROMOTIONS.PICK.SUB_NO_END', { off, date: ends })];
      if (o.appliesOnItsOwn) sub.push(t.instant('PROMOTIONS.PICK.AUTO'));
      if (o.forYou) sub.push(t.instant('PROMOTIONS.PICK.FOR_YOU'));
      return { value: o.code, label: `${o.code} — ${o.name}`, sublabel: sub.join(' · '), searchText: `${o.code} ${o.name}` };
    });
  }

  forBank(bankId: string): Observable<BankOffer[]> {
    return this.http.get<any>(`/promotions/for-bank/${bankId}`).pipe(map((res) => res.data ?? []));
  }

  clearCache(): void {
    this.cache.clear();
  }
}
