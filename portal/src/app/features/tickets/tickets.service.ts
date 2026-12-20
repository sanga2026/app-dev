import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { AuditActor } from '../../shared/models/audit-actor.model';

export type TicketCategory = 'TECHNICAL_ISSUE' | 'ACCOUNT_ACCESS' | 'DATA_CORRECTION' | 'BILLING' | 'COMPLIANCE' | 'FEATURE_REQUEST' | 'OTHER';
export type TicketPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
export type TicketStatus = 'OPEN' | 'IN_PROGRESS' | 'WAITING_ON_REPORTER' | 'RESOLVED' | 'CLOSED';

export interface TicketAttachment {
  url: string;
  filename: string;
  mimeType: string;
  size: number;
  uploadedAt: string;
  uploadedBy: string;
}

export interface Ticket {
  id: string;
  ticketNumber: number;
  bankId: string;
  bank?: { id: string; name: string };
  branchId: string | null;
  branch?: { id: string; name: string } | null;
  title: string;
  description: string;
  category: TicketCategory;
  priority: TicketPriority;
  status: TicketStatus;
  slaDueAt: string;
  resolvedAt: string | null;
  assignedToUserId: string | null;
  assignedTo?: { id: string; firstName: string; lastName: string } | null;
  attachments: TicketAttachment[];
  firstResponseAt?: string | null;
  lastActivityAt?: string | null;
  createdBy: string;
  creator?: AuditActor;
  createdAt: string;
  updatedAt: string;
}

export interface TicketSummary {
  active: number; all: number; overdue: number; waiting: number; resolved: number;
  mine: number; unassigned: number; isAgent?: boolean;
}

export interface TicketComment {
  id: string;
  ticketId: string;
  message: string;
  attachments: TicketAttachment[];
  isInternalNote: boolean;
  /** Which side wrote it — an internal note is seen only by its own side. */
  noteSide?: 'PLATFORM' | 'BANK' | null;
  /** EVENT = a status / priority / assignment change recorded by the system. */
  kind?: 'MESSAGE' | 'EVENT';
  createdBy: string;
  creator?: AuditActor;
  createdAt: string;
}

export interface SupportAgentWorkload {
  id: string;
  firstName: string;
  lastName: string;
  openCount: number;
}

@Injectable({ providedIn: 'root' })
export class TicketsService {
  private http = inject(HttpClient);

  list(filters: { status?: string; priority?: string; bankId?: string; search?: string; view?: string; limit?: number; offset?: number } = {}): Observable<{ data: Ticket[]; total: number }> {
    let params = new HttpParams();
    if (filters.view) params = params.set('view', filters.view);
    if (filters.status) params = params.set('status', filters.status);
    if (filters.priority) params = params.set('priority', filters.priority);
    if (filters.bankId) params = params.set('bankId', filters.bankId);
    if (filters.search) params = params.set('search', filters.search);
    if (filters.limit != null) params = params.set('limit', filters.limit);
    if (filters.offset != null) params = params.set('offset', filters.offset);
    return this.http.get<any>('/tickets', { params }).pipe(map(r => ({ data: r.data ?? r ?? [], total: r.total ?? (r.data ?? r ?? []).length })));
  }

  get(id: string): Observable<Ticket> {
    return this.http.get<any>(`/tickets/${id}`).pipe(map(r => r.data ?? r));
  }

  create(payload: { title: string; description: string; category: TicketCategory; priority: TicketPriority; branchId?: string | null; attachments?: TicketAttachment[] }): Observable<Ticket> {
    return this.http.post<any>('/tickets', payload).pipe(map(r => r.data ?? r));
  }

  update(id: string, payload: Partial<{ title: string; description: string; category: TicketCategory; priority: TicketPriority }>): Observable<Ticket> {
    return this.http.patch<any>(`/tickets/${id}`, payload).pipe(map(r => r.data ?? r));
  }

  summary(): Observable<TicketSummary> {
    return this.http.get<any>('/tickets/summary').pipe(map(r => r.data ?? r));
  }

  setPriority(id: string, priority: TicketPriority): Observable<Ticket> {
    return this.http.patch<any>(`/tickets/${id}/priority`, { priority }).pipe(map(r => r.data ?? r));
  }

  closeByCustomer(id: string): Observable<Ticket> {
    return this.http.post<any>(`/tickets/${id}/close`, {}).pipe(map(r => r.data ?? r));
  }

  reopen(id: string, message: string): Observable<Ticket> {
    return this.http.post<any>(`/tickets/${id}/reopen`, { message }).pipe(map(r => r.data ?? r));
  }

  updateStatus(id: string, payload: { status: TicketStatus; assignedToUserId?: string | null; message?: string }): Observable<Ticket> {
    return this.http.patch<any>(`/tickets/${id}/status`, payload).pipe(map(r => r.data ?? r));
  }

  remove(id: string): Observable<any> {
    return this.http.delete(`/tickets/${id}`);
  }

  /** Dedicated assign/reassign — workload-aware, leaves an in-thread system
   * comment server-side (see TicketsService.assign in the API). */
  assign(id: string, assignedToUserId: string | null): Observable<Ticket> {
    return this.http.patch<any>(`/tickets/${id}/assign`, { assignedToUserId }).pipe(map(r => r.data ?? r));
  }

  /** Active Support agents + their current open-ticket count, for the
   * assignment picker. */
  getWorkload(): Observable<SupportAgentWorkload[]> {
    return this.http.get<any>('/tickets/workload').pipe(map(r => r.data ?? r));
  }

  listComments(id: string): Observable<TicketComment[]> {
    return this.http.get<any>(`/tickets/${id}/comments`).pipe(map(r => r.data ?? r));
  }

  /** One page of the thread: the newest `limit` items, or the ones before
   * `before` when scrolling up. Oldest first within the page. */
  listCommentsPage(id: string, limit: number, before?: string): Observable<{ data: TicketComment[]; total: number; hasMore: boolean }> {
    const params: Record<string, string> = { limit: String(limit) };
    if (before) params['before'] = before;
    return this.http.get<any>(`/tickets/${id}/comments`, { params }).pipe(
      map(r => ({ data: r.data ?? [], total: r.total ?? 0, hasMore: !!r.hasMore })),
    );
  }

  addComment(id: string, payload: { message: string; attachments?: TicketAttachment[]; isInternalNote?: boolean }): Observable<TicketComment> {
    return this.http.post<any>(`/tickets/${id}/comments`, payload).pipe(map(r => r.data ?? r));
  }

  uploadAttachment(file: File): Observable<TicketAttachment> {
    const formData = new FormData();
    formData.append('file', file);
    return this.http.post<any>('/tickets/attachments', formData).pipe(map(r => r.data ?? r));
  }
}
