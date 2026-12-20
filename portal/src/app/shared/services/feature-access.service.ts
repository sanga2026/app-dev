import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';

export interface ExcludedBank {
  bankId: string;
  bankName: string;
}

export interface ControllableFeatureRow {
  key: string;
  labelKey: string;
  descriptionKey: string;
  excludedBanks: ExcludedBank[];
  /** Banks whose plan leaves this feature out. */
  offByPlanBanks?: ExcludedBank[];
}

/**
 * Thin wrapper around FeatureAccessController (api/src/modules/feature-access/)
 * — Platform-Owner-only, used by the Feature Access admin page. Mirrors
 * PromotionsService/SubscriptionPlansService's exact shape.
 */
@Injectable({ providedIn: 'root' })
export class FeatureAccessService {
  private http = inject(HttpClient);

  listAll(): Observable<ControllableFeatureRow[]> {
    return this.http.get<any>('/feature-access').pipe(map((res) => res.data ?? res));
  }

  exclude(featureKey: string, bankId: string): Observable<any> {
    return this.http.post<any>(`/feature-access/${featureKey}/exclude`, { bankId });
  }

  include(featureKey: string, bankId: string): Observable<any> {
    return this.http.delete<any>(`/feature-access/${featureKey}/exclude/${bankId}`);
  }
}
