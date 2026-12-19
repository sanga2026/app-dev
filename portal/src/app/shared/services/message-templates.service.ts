import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';

export type MessageChannel = 'EMAIL' | 'SMS' | 'WHATSAPP' | 'IN_APP';
export type MessageLanguage = 'en' | 'kn' | 'hi';
export type MessageAudience = 'CUSTOMER' | 'STAFF' | 'BANK' | 'PLATFORM';
export type MessageLock = 'REQUIRED' | 'PLATFORM' | 'PLATFORM_OFF' | 'NOT_IN_PLAN' | null;

export interface MessageValue { key: string; label: string; sample: string }
export interface MessageValueGroup { key: string; label: string; values: MessageValue[] }

export interface MessageEvent {
  key: string;
  audience: MessageAudience;
  section: string;
  label: string;
  description: string;
  required?: boolean;
  values: MessageValue[];
  groups: MessageValueGroup[];
  /** Channels this message goes out on (in-app alerts: only IN_APP). */
  channels?: MessageChannel[];
  /** In-app alerts: who sends it, who gets it, which page it opens. */
  inApp?: { type: string; from: string; to: string; opens: string; requires?: { resource: string; action: string } };
}

export interface MessageCatalog {
  isPlatform: boolean;
  channels: MessageChannel[];
  languages: MessageLanguage[];
  limits: { subject: number; emailBody: number; smsBody: number; whatsappBody: number; inAppTitle: number; inAppBody: number };
  sections: { key: string; label: string; audience: MessageAudience }[];
  events: MessageEvent[];
  providers: Record<MessageChannel, boolean>;
}

export interface InUse { id: string; name: string; language: string; standard: boolean; ownChoice: boolean }

export interface MessageChannelState {
  enabled: boolean;
  lock: MessageLock;
  inUse: Record<MessageLanguage, InUse | null>;
  templates: number;
  sentThisMonth: number;
}

export interface MessageOverviewRow { key: string; channels: Record<MessageChannel, MessageChannelState> }

export interface MessageTemplate {
  id: string;
  bankId: string | null;
  code: string | null;
  eventKey: string;
  channel: MessageChannel;
  language: MessageLanguage;
  name: string;
  subject: string | null;
  body: string;
  providerTemplateId: string | null;
  isDefault: boolean;
  isActive: boolean;
  copiedFromId: string | null;
  updatedAt: string;
  standard: boolean;
  delivered: boolean;
  inUseByBank: boolean;
  canEdit: boolean;
  canEditProviderId: boolean;
  canDelete: boolean;
  dltText: string | null;
}

export interface MessagePreview {
  subject?: string;
  text: string;
  html?: string;
  unknown: string[];
  parts?: number;
  unicode?: boolean;
  chars?: number;
  dltText?: string;
  vars?: string[];
}

export interface MessagePreferences { language: string; senderName: string; accentColor: string; emailFooter: string; bankName: string }

export interface MessageLogRow {
  id: string; bankId: string | null; bankName: string | null; eventKey: string; channel: MessageChannel;
  recipient: string | null; language: string | null; status: 'SENT' | 'QUEUED' | 'FAILED' | 'SKIPPED';
  reason: string | null; parts: number; createdAt: string; sentAt: string | null;
}

export interface MessageUsageChannel {
  channel: MessageChannel; sent: number; parts: number; queued: number; notSent: number;
  included: number; unitPrice: number; chargeable: number; estimatedCharge: number;
}
export interface MessageUsage { from: string; channels: MessageUsageChannel[]; total: number; hasPlan: boolean }

export interface SaveTemplate {
  name?: string; eventKey?: string; channel?: MessageChannel; language?: MessageLanguage;
  subject?: string | null; body?: string; providerTemplateId?: string | null; isActive?: boolean; isDefault?: boolean;
}

@Injectable({ providedIn: 'root' })
export class MessageTemplatesService {
  private http = inject(HttpClient);
  private base = `${environment.apiUrl}/message-templates`;

  catalog(): Observable<MessageCatalog> { return this.http.get<MessageCatalog>(`${this.base}/catalog`); }
  overview(): Observable<MessageOverviewRow[]> { return this.http.get<MessageOverviewRow[]>(`${this.base}/overview`); }
  list(q: { eventKey?: string; channel?: string; language?: string } = {}): Observable<MessageTemplate[]> {
    let params = new HttpParams();
    for (const [k, v] of Object.entries(q)) if (v) params = params.set(k, v);
    return this.http.get<MessageTemplate[]>(this.base, { params });
  }
  get(id: string): Observable<MessageTemplate> { return this.http.get<MessageTemplate>(`${this.base}/${id}`); }
  create(body: SaveTemplate): Observable<MessageTemplate> { return this.http.post<MessageTemplate>(this.base, body); }
  update(id: string, body: SaveTemplate): Observable<MessageTemplate> { return this.http.patch<MessageTemplate>(`${this.base}/${id}`, body); }
  copy(id: string, body: { name?: string; language?: string }): Observable<MessageTemplate> {
    return this.http.post<MessageTemplate>(`${this.base}/${id}/copy`, body);
  }
  remove(id: string): Observable<unknown> { return this.http.delete(`${this.base}/${id}`); }
  test(id: string): Observable<{ success: boolean; to: string }> { return this.http.post<{ success: boolean; to: string }>(`${this.base}/${id}/test`, {}); }
  preview(body: { eventKey: string; channel: string; subject?: string | null; body: string }): Observable<MessagePreview> {
    return this.http.post<MessagePreview>(`${this.base}/preview`, body);
  }
  setDefault(body: { eventKey: string; channel: string; language: string; templateId: string | null }): Observable<unknown> {
    return this.http.put(`${this.base}/defaults`, body);
  }
  setEnabled(body: { eventKey: string; channel: string; enabled: boolean }): Observable<unknown> {
    return this.http.put(`${this.base}/settings`, body);
  }
  setManyEnabled(body: { section?: string; channel?: string; enabled: boolean }): Observable<unknown> {
    return this.http.put(`${this.base}/settings/many`, body);
  }
  preferences(): Observable<MessagePreferences> { return this.http.get<MessagePreferences>(`${this.base}/preferences`); }
  savePreferences(body: Partial<MessagePreferences>): Observable<MessagePreferences> {
    return this.http.put<MessagePreferences>(`${this.base}/preferences`, body);
  }
  log(q: { channel?: string; status?: string; eventKey?: string; limit?: number; offset?: number }): Observable<{ total: number; items: MessageLogRow[] }> {
    let params = new HttpParams();
    for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== null && v !== '') params = params.set(k, String(v));
    return this.http.get<{ total: number; items: MessageLogRow[] }>(`${this.base}/log`, { params });
  }
  usage(): Observable<MessageUsage> { return this.http.get<MessageUsage>(`${this.base}/usage`); }
}
