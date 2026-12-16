import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, shareReplay, catchError, throwError } from 'rxjs';
import { environment } from '../../../environments/environment';
import { Country, State, Town, Village } from '../models/geography.model';

@Injectable({ providedIn: 'root' })
export class GeographyService {
  private http = inject(HttpClient);
  private base = `${environment.apiUrl}/geography`;

  private countriesCache$?: Observable<Country[]>;
  // Geography rarely changes — cache states/towns/villages per parent id,
  // invalidated only for the specific parent a write was made under.
  private statesCache = new Map<string, Observable<State[]>>();
  private townsCache = new Map<string, Observable<Town[]>>();
  private villagesCache = new Map<string, Observable<Village[]>>();

  getCountries(activeOnly = true): Observable<Country[]> {
    if (!this.countriesCache$) {
      const params = new HttpParams().set('activeOnly', String(activeOnly));
      this.countriesCache$ = this.http
        .get<Country[]>(`${this.base}/countries`, { params })
        .pipe(catchError((e) => { this.countriesCache$ = undefined as any; return throwError(() => e); }), shareReplay(1));
    }
    return this.countriesCache$;
  }

  getStates(countryCode: string, activeOnly = true): Observable<State[]> {
    const key = `${countryCode}:${activeOnly}`;
    if (!this.statesCache.has(key)) {
      const params = new HttpParams().set('activeOnly', String(activeOnly));
      this.statesCache.set(key, this.http
        .get<State[]>(`${this.base}/countries/${countryCode}/states`, { params })
        .pipe(catchError((e) => { this.statesCache.delete(key); return throwError(() => e); }), shareReplay(1)));
    }
    return this.statesCache.get(key)!;
  }

  getTowns(stateId: string, activeOnly = true): Observable<Town[]> {
    const key = `${stateId}:${activeOnly}`;
    if (!this.townsCache.has(key)) {
      const params = new HttpParams().set('activeOnly', String(activeOnly));
      this.townsCache.set(key, this.http
        .get<Town[]>(`${this.base}/states/${stateId}/towns`, { params })
        .pipe(catchError((e) => { this.townsCache.delete(key); return throwError(() => e); }), shareReplay(1)));
    }
    return this.townsCache.get(key)!;
  }

  getVillages(townId: string, activeOnly = true): Observable<Village[]> {
    const key = `${townId}:${activeOnly}`;
    if (!this.villagesCache.has(key)) {
      const params = new HttpParams().set('activeOnly', String(activeOnly));
      this.villagesCache.set(key, this.http
        .get<Village[]>(`${this.base}/towns/${townId}/villages`, { params })
        .pipe(catchError((e) => { this.villagesCache.delete(key); return throwError(() => e); }), shareReplay(1)));
    }
    return this.villagesCache.get(key)!;
  }

  createCountry(payload: Partial<Country>): Observable<Country> {
    this.clearCountriesCache();
    return this.http.post<Country>(`${this.base}/countries`, payload);
  }

  updateCountry(code: string, payload: Partial<Country>): Observable<Country> {
    this.clearCountriesCache();
    return this.http.patch<Country>(`${this.base}/countries/${code}`, payload);
  }

  createState(countryCode: string, payload: Partial<State>): Observable<State> {
    this.statesCache.clear();
    return this.http.post<State>(`${this.base}/countries/${countryCode}/states`, payload);
  }

  updateState(id: string, payload: Partial<State>): Observable<State> {
    this.statesCache.clear();
    return this.http.patch<State>(`${this.base}/states/${id}`, payload);
  }

  createTown(stateId: string, payload: Partial<Town>): Observable<Town> {
    this.townsCache.clear();
    return this.http.post<Town>(`${this.base}/states/${stateId}/towns`, payload);
  }

  updateTown(id: string, payload: Partial<Town>): Observable<Town> {
    this.townsCache.clear();
    return this.http.patch<Town>(`${this.base}/towns/${id}`, payload);
  }

  createVillage(townId: string, payload: Partial<Village>): Observable<Village> {
    this.villagesCache.clear();
    return this.http.post<Village>(`${this.base}/towns/${townId}/villages`, payload);
  }

  updateVillage(id: string, payload: Partial<Village>): Observable<Village> {
    this.villagesCache.clear();
    return this.http.patch<Village>(`${this.base}/villages/${id}`, payload);
  }

  clearCountriesCache(): void {
    this.countriesCache$ = undefined;
  }
}
