import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { BehaviorSubject, Observable, tap, catchError, of } from 'rxjs';
import { AuthService } from '../../features/auth/auth.service';

export interface ActiveSupportGrantSummary {
  id: string;
  bankId: string;
  branchId?: string | null;
  resources: string[];
  expiresAt: string;
  bank?: { id: string; name: string };
  branch?: { id: string; name: string } | null;
}

/**
 * Single source of truth for "does the current platform-scoped user hold an
 * active support-access grant covering resource X for bank Y" — three
 * separate places used to each answer this with their own ad-hoc HTTP call
 * (the operating-under-a-grant banner in main-layout, BankDetailComponent's
 * per-tab visibility check, and now permissionGuard's own fallback below),
 * which is how the route guard ended up missing entirely: nobody had wired
 * a grant-aware check into it at all, so a platform viewer with a genuinely
 * active grant for e.g. 'branches' still hit "Access Denied" the moment
 * they navigated to a specific bank's branch (banks/:bankId/branches/
 * :branchId) — PermissionsGuard on the backend would have allowed the call,
 * but the frontend guard never got the chance to ask.
 */
@Injectable({ providedIn: 'root' })
export class SupportGrantsService {
  private http = inject(HttpClient);
  private auth = inject(AuthService);

  private grantsSubject = new BehaviorSubject<ActiveSupportGrantSummary[]>([]);
  public grants$ = this.grantsSubject.asObservable();

  refresh(): Observable<ActiveSupportGrantSummary[]> {
    // A role that cannot read support access has no grants to fetch.
    if (!this.auth.hasPermission('support-access', 'read')) return of([]);
    return this.http.get<any>('/support-access/mine').pipe(
      tap((res) => this.grantsSubject.next(res?.data ?? res ?? [])),
      catchError(() => {
        // Never block navigation on this failing — worst case a grant-
        // covered resource stays denied until the next successful refresh,
        // same as if the grant didn't exist yet.
        return of(this.grantsSubject.value);
      }),
    );
  }

  /** Synchronous check against whatever was last fetched — callers that
   * need a guaranteed-fresh answer (the route guard, on its fallback path)
   * should call refresh() first and check this once it resolves. */
  covers(bankId: string, resource: string): boolean {
    const now = Date.now();
    return this.grantsSubject.value.some(
      (g) => g.bankId === bankId && g.resources?.includes(resource) && new Date(g.expiresAt).getTime() > now,
    );
  }

  get current(): ActiveSupportGrantSummary[] {
    return this.grantsSubject.value;
  }
}
