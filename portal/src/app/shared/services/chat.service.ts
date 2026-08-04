import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ChatContactsPage, ChatMessage, ChatMessagesPage, ChatPreferences } from '../models/chat.model';
import { UploadedAttachment } from '../models/attachment.model';

export interface SendChatMessagePayload {
  recipientId: string;
  message?: string;
  attachments?: UploadedAttachment[];
}

@Injectable({ providedIn: 'root' })
export class ChatService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.apiUrl}/chat`;

  listContacts(opts: { search?: string; limit?: number; offset?: number } = {}): Observable<ChatContactsPage> {
    let params = new HttpParams();
    if (opts.search) params = params.set('search', opts.search);
    if (opts.limit) params = params.set('limit', opts.limit);
    if (opts.offset) params = params.set('offset', opts.offset);
    return this.http.get<any>(`${this.baseUrl}/contacts`, { params }).pipe(map((r) => ({ data: r.data, meta: r.meta })));
  }

  getUnreadCount(): Observable<{ totalUnread: number }> {
    return this.http.get<any>(`${this.baseUrl}/unread-count`).pipe(map((r) => r.data ?? r));
  }

  getConversation(userId: string, opts: { before?: string; limit?: number } = {}): Observable<ChatMessagesPage> {
    let params = new HttpParams();
    if (opts.before) params = params.set('before', opts.before);
    if (opts.limit) params = params.set('limit', opts.limit);
    return this.http.get<any>(`${this.baseUrl}/messages/${userId}`, { params }).pipe(map((r) => ({ data: r.data, meta: r.meta })));
  }

  markRead(userId: string): Observable<{ markedCount: number }> {
    return this.http.patch<any>(`${this.baseUrl}/messages/${userId}/read`, {}).pipe(map((r) => r.data ?? r));
  }

  sendMessage(payload: SendChatMessagePayload): Observable<ChatMessage> {
    return this.http.post<any>(`${this.baseUrl}/messages`, payload).pipe(map((r) => r.data ?? r));
  }

  editMessage(id: string, message: string): Observable<ChatMessage> {
    return this.http.patch<any>(`${this.baseUrl}/messages/${id}`, { message }).pipe(map((r) => r.data ?? r));
  }

  deleteMessage(id: string): Observable<{ id: string }> {
    return this.http.delete<any>(`${this.baseUrl}/messages/${id}`).pipe(map((r) => r.data ?? r));
  }

  updatePreferences(prefs: ChatPreferences): Observable<Record<string, any>> {
    return this.http.patch<any>(`${this.baseUrl}/preferences`, prefs).pipe(map((r) => r.data ?? r));
  }
}
