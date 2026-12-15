import { Injectable, computed, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map, tap } from 'rxjs';

/** Mirrors the API's WorkingDateState (modules/working-date). */
export interface WorkingDateState {
  /** 'YYYY-MM-DD' when this sign-in works on a past day; null = today. */
  workingDate: string | null;
  today: string;
  canSwitch: boolean;
  minDate: string;
  maxDate: string;
  minReason: 'PREVIOUS_YEAR' | 'BOOKS_CLOSED' | 'BOOKS_OPENED';
  lockedUpTo: string | null;
}

/**
 * The back-dated working day, portal side.
 *
 * The date itself lives on the server session (so it ends with the sign-in
 * and every request is dated by the API, not by anything the browser sends);
 * this only mirrors it for the header switch and the banner, and asks the
 * API to change it. All the limits — never a future date, never inside
 * closed books — are enforced by the API; the date picker just shows them.
 */
@Injectable({ providedIn: 'root' })
export class WorkingDateService {
  private http = inject(HttpClient);

  readonly state = signal<WorkingDateState | null>(null);
  /** The past date in force, or null when working on today. */
  readonly workingDate = computed(() => this.state()?.workingDate ?? null);
  readonly isBackdated = computed(() => !!this.workingDate());
  readonly canSwitch = computed(() => !!this.state()?.canSwitch);

  load(): Observable<WorkingDateState> {
    return this.http.get<any>('/working-date').pipe(
      map((r) => r?.data as WorkingDateState),
      tap((s) => this.state.set(s)),
    );
  }

  /** Switch to a past date ('YYYY-MM-DD'), or back to today with null. */
  set(date: string | null): Observable<WorkingDateState> {
    return this.http.put<any>('/working-date', { date }).pipe(
      map((r) => r?.data as WorkingDateState),
      tap((s) => this.state.set(s)),
    );
  }

  clear(): void {
    this.state.set(null);
  }
}
