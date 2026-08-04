import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, shareReplay } from 'rxjs';
import { environment } from '../../../environments/environment';
import { CustomFieldDefinition, CustomFieldEntityType } from '../models/custom-field.model';

@Injectable({ providedIn: 'root' })
export class CustomFieldsService {
  private http = inject(HttpClient);
  private base = `${environment.apiUrl}/custom-fields/definitions`;

  // Field definitions change rarely (admin-configured) but are read by every form
  // that renders that entity type — cache per entityType, invalidated on any write.
  private cache = new Map<CustomFieldEntityType, Observable<CustomFieldDefinition[]>>();

  getAll(entityType: CustomFieldEntityType): Observable<CustomFieldDefinition[]> {
    if (!this.cache.has(entityType)) {
      this.cache.set(entityType, this.http
        .get<CustomFieldDefinition[]>(this.base, { params: { entityType } })
        .pipe(shareReplay(1)));
    }
    return this.cache.get(entityType)!;
  }

  getOne(id: string): Observable<CustomFieldDefinition> {
    return this.http.get<CustomFieldDefinition>(`${this.base}/${id}`);
  }

  create(payload: Partial<CustomFieldDefinition>): Observable<CustomFieldDefinition> {
    this.clearCache();
    return this.http.post<CustomFieldDefinition>(this.base, payload);
  }

  update(id: string, payload: Partial<CustomFieldDefinition>): Observable<CustomFieldDefinition> {
    this.clearCache();
    return this.http.patch<CustomFieldDefinition>(`${this.base}/${id}`, payload);
  }

  toggleStatus(id: string, isActive: boolean): Observable<CustomFieldDefinition> {
    this.clearCache();
    return this.http.patch<CustomFieldDefinition>(`${this.base}/${id}/status`, { isActive });
  }

  remove(id: string): Observable<{ success: boolean; message: string }> {
    this.clearCache();
    return this.http.delete<{ success: boolean; message: string }>(`${this.base}/${id}`);
  }

  clearCache(): void {
    this.cache.clear();
  }
}
