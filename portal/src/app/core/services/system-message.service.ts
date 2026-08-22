import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';

export interface SystemMessage {
  id: string;
  code: string;
  category: string;
  /** SAP-message-class-style sequential number within its category (e.g.
   * category 'AUTH', messageNumber 3 → shown as "AUTH-003") — display-only,
   * never used programmatically (see SystemMessageEntity.messageNumber). */
  messageNumber: number;
  /** Map of platform-language code -> text, e.g. { en: '...', kn: '...' }.
   * `{token}` markers are substituted server-side before the text is ever
   * used in a real API response — see SystemMessageService.translate() on
   * the API side. */
  texts: Record<string, string>;
  description: string | null;
  isActive: boolean;
  isSystem: boolean;
  createdAt: string;
  updatedAt: string;
  /** UI-only, set locally while a status-toggle request is in flight. */
  isUpdating?: boolean;
}

/**
 * Platform-managed, multi-language catalog of every string the API
 * GENERATES itself (validation errors, business-rule exceptions) — the
 * backend counterpart to ngx-translate's static UI-string catalog. Managed
 * from the Messages admin page; the API resolves a message's text
 * server-side (by the caller's own language) whenever it throws, so this
 * service is admin-CRUD only — nothing here is used to translate anything
 * client-side.
 */
@Injectable({ providedIn: 'root' })
export class SystemMessageService {
  private http = inject(HttpClient);
  private base = '/system-messages';

  findAll(filters: { category?: string; search?: string; includeInactive?: boolean }): Observable<{ data: SystemMessage[] }> {
    let params = new HttpParams();
    if (filters.category) params = params.set('category', filters.category);
    if (filters.search) params = params.set('search', filters.search);
    if (filters.includeInactive) params = params.set('includeInactive', 'true');
    return this.http.get<{ data: SystemMessage[] }>(this.base, { params });
  }

  categories(): Observable<{ data: string[] }> {
    return this.http.get<{ data: string[] }>(`${this.base}/categories`);
  }

  create(payload: { code: string; category: string; texts: Record<string, string>; description?: string }) {
    return this.http.post<{ data: SystemMessage }>(this.base, payload);
  }

  update(id: string, payload: { category?: string; texts?: Record<string, string>; description?: string }) {
    return this.http.patch<{ data: SystemMessage }>(`${this.base}/${id}`, payload);
  }

  toggleStatus(id: string, isActive: boolean) {
    return this.http.patch<{ data: SystemMessage }>(`${this.base}/${id}/status`, { isActive });
  }

  removeText(id: string, code: string) {
    return this.http.delete<{ data: SystemMessage }>(`${this.base}/${id}/texts/${code}`);
  }

  remove(id: string) {
    return this.http.delete<{ success: boolean; message: string }>(`${this.base}/${id}`);
  }
}
