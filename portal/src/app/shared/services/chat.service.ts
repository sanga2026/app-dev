import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ChatConversation, ChatMessage, ChatMessagesPage, ChatPage, ChatPerson, ChatPreferences } from '../models/chat.model';
import { UploadedAttachment } from '../models/attachment.model';

export interface SendChatMessagePayload {
  conversationId?: string;
  recipientId?: string;
  replyToId?: string;
  message?: string;
  attachments?: UploadedAttachment[];
}

/** Chat API: one-to-one chats, teams, replies and forwards (docs/chat.md). */
@Injectable({ providedIn: 'root' })
export class ChatService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.apiUrl}/chat`;

  private params(o: Record<string, string | number | undefined>): HttpParams {
    let p = new HttpParams();
    for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== '') p = p.set(k, v);
    return p;
  }

  listContacts(opts: { search?: string; group?: 'BANK' | 'PLATFORM'; limit?: number; offset?: number } = {}): Observable<ChatPage<ChatPerson>> {
    return this.http.get<any>(`${this.baseUrl}/contacts`, { params: this.params(opts) }).pipe(map((r) => ({ data: r.data, meta: r.meta })));
  }

  listConversations(opts: { kind?: 'DIRECT' | 'TEAM'; search?: string; limit?: number; offset?: number } = {}): Observable<ChatPage<ChatConversation>> {
    return this.http.get<any>(`${this.baseUrl}/conversations`, { params: this.params(opts) }).pipe(map((r) => ({ data: r.data, meta: r.meta })));
  }

  openDirect(userId: string): Observable<ChatConversation> {
    return this.http.post<any>(`${this.baseUrl}/conversations/direct`, { userId }).pipe(map((r) => r.data));
  }

  getConversation(id: string): Observable<ChatConversation> {
    return this.http.get<any>(`${this.baseUrl}/conversations/${id}`).pipe(map((r) => r.data));
  }

  getMessages(id: string, opts: { before?: string; limit?: number } = {}): Observable<ChatMessagesPage> {
    return this.http.get<any>(`${this.baseUrl}/conversations/${id}/messages`, { params: this.params(opts) }).pipe(map((r) => ({ data: r.data, meta: r.meta })));
  }

  markRead(id: string): Observable<{ markedCount: number }> {
    return this.http.patch<any>(`${this.baseUrl}/conversations/${id}/read`, {}).pipe(map((r) => r.data ?? r));
  }

  getUnreadCount(): Observable<{ totalUnread: number }> {
    return this.http.get<any>(`${this.baseUrl}/unread-count`).pipe(map((r) => r.data ?? r));
  }

  sendMessage(payload: SendChatMessagePayload): Observable<ChatMessage> {
    return this.http.post<any>(`${this.baseUrl}/messages`, payload).pipe(map((r) => r.data ?? r));
  }

  forwardMessage(id: string, targets: { conversationIds?: string[]; userIds?: string[] }): Observable<{ forwarded: number }> {
    return this.http.post<any>(`${this.baseUrl}/messages/${id}/forward`, targets).pipe(map((r) => r.data ?? r));
  }

  editMessage(id: string, message: string): Observable<ChatMessage> {
    return this.http.patch<any>(`${this.baseUrl}/messages/${id}`, { message }).pipe(map((r) => r.data ?? r));
  }

  deleteMessage(id: string): Observable<{ id: string }> {
    return this.http.delete<any>(`${this.baseUrl}/messages/${id}`).pipe(map((r) => r.data ?? r));
  }

  createTeam(body: { name: string; description?: string; memberIds: string[] }): Observable<ChatConversation> {
    return this.http.post<any>(`${this.baseUrl}/teams`, body).pipe(map((r) => r.data));
  }

  updateTeam(id: string, body: { name?: string; description?: string }): Observable<ChatConversation> {
    return this.http.patch<any>(`${this.baseUrl}/teams/${id}`, body).pipe(map((r) => r.data));
  }

  addMembers(id: string, userIds: string[]): Observable<ChatConversation> {
    return this.http.post<any>(`${this.baseUrl}/teams/${id}/members`, { userIds }).pipe(map((r) => r.data));
  }

  removeMember(id: string, userId: string): Observable<{ left: boolean; deleted: boolean }> {
    return this.http.delete<any>(`${this.baseUrl}/teams/${id}/members/${userId}`).pipe(map((r) => r.data));
  }

  makeOrganiser(id: string, userId: string): Observable<ChatConversation> {
    return this.http.post<any>(`${this.baseUrl}/teams/${id}/owner`, { userId }).pipe(map((r) => r.data));
  }

  deleteTeam(id: string): Observable<{ id: string }> {
    return this.http.delete<any>(`${this.baseUrl}/teams/${id}`).pipe(map((r) => r.data));
  }

  updatePreferences(prefs: ChatPreferences): Observable<Record<string, any>> {
    return this.http.patch<any>(`${this.baseUrl}/preferences`, prefs).pipe(map((r) => r.data ?? r));
  }
}
