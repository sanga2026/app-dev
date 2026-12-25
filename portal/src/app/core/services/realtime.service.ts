import { Injectable } from '@angular/core';
import { Subject } from 'rxjs';
import { filter } from 'rxjs/operators';
import { io, Socket } from 'socket.io-client';
import { environment } from '../../../environments/environment';

export interface RealtimeChangeEvent {
  resource: string;
  action: 'created' | 'updated' | 'deleted';
  entityId: string | null;
  bankId: string | null;
  branchId: string | null;
  timestamp: string;
}

/**
 * Live-update push channel — the app-wide replacement for "hit refresh to see
 * new data". List/detail pages subscribe via onResource() and re-fetch when a
 * relevant change lands, instead of only fetching once on load. The socket
 * itself never carries the actual data (only "resource X changed") — every
 * page still re-fetches through the normal, permission-checked REST endpoint,
 * so this cannot leak data the viewer isn't authorized to see.
 */
export interface ChatReadReceipt {
  conversationId?: string;
  readerId: string;
  messageIds: string[];
  readAt: string;
}

export interface ChatMessageDeletedEvent {
  id: string;
  conversationId?: string;
  senderId: string;
}

/** A chat I am in was created, changed, or I was removed from it. */
export interface ChatConversationEvent {
  id: string;
  action: 'ADDED' | 'UPDATED' | 'REMOVED';
}

export interface NewNotificationEvent {
  notification: any;
  unreadCount: number;
}

export interface LoginApprovalRequestEvent {
  pendingId: string;
  device: string;
  ipAddress: string;
  requestedAt: string;
  expiresInSeconds: number;
  /** Set when a manager is asked to approve a staff member's new device. */
  forUser?: { id: string; name: string } | null;
}

@Injectable({ providedIn: 'root' })
export class RealtimeService {
  private socket: Socket | null = null;
  private changes$ = new Subject<RealtimeChangeEvent>();
  private chatMessage$ = new Subject<any>();
  private chatMessageUpdated$ = new Subject<any>();
  private chatMessageDeleted$ = new Subject<ChatMessageDeletedEvent>();
  private chatRead$ = new Subject<ChatReadReceipt>();
  private chatConversation$ = new Subject<ChatConversationEvent>();
  private notification$ = new Subject<NewNotificationEvent>();
  private loginApprovalRequest$ = new Subject<LoginApprovalRequestEvent>();
  // A user in both a bank room and their own branch room gets the same branch-level
  // event delivered twice (once per matching room) — collapse that here so every
  // subscriber only ever sees one emission per real change.
  private lastEventKey = '';

  connect(token: string) {
    if (!token) return;
    this.disconnect();

    const baseUrl = environment.apiUrl.replace(/\/api\/v\d+\/?$/, '');
    this.socket = io(`${baseUrl}/realtime`, {
      auth: { token },
      transports: ['websocket'],
      reconnection: true,
    });

    this.socket.on('change', (event: RealtimeChangeEvent) => {
      const key = `${event.resource}:${event.action}:${event.entityId}:${event.timestamp}`;
      if (key === this.lastEventKey) return;
      this.lastEventKey = key;
      this.changes$.next(event);
    });

    this.socket.on('chat:message', (message: any) => this.chatMessage$.next(message));
    this.socket.on('chat:message-updated', (message: any) => this.chatMessageUpdated$.next(message));
    this.socket.on('chat:message-deleted', (payload: ChatMessageDeletedEvent) => this.chatMessageDeleted$.next(payload));
    this.socket.on('chat:read', (receipt: ChatReadReceipt) => this.chatRead$.next(receipt));
    this.socket.on('chat:conversation', (e: ChatConversationEvent) => this.chatConversation$.next(e));
    this.socket.on('notification:new', (event: NewNotificationEvent) => this.notification$.next(event));
    this.socket.on('login-approval:request', (event: LoginApprovalRequestEvent) => this.loginApprovalRequest$.next(event));
  }

  disconnect() {
    this.socket?.disconnect();
    this.socket = null;
  }

  /** All change events for one or more resource names (e.g. 'customers', ['loans','maker-checker']). */
  onResource(resource: string | string[]) {
    const resources = Array.isArray(resource) ? resource : [resource];
    return this.changes$.pipe(filter(e => resources.includes(e.resource)));
  }

  /** Every change event, unfiltered — for pages that just want a generic "something changed" tick. */
  onAny() {
    return this.changes$.asObservable();
  }

  /** A chat message was just delivered — either sent by me (echo, for multi-tab sync) or received. */
  onChatMessage() {
    return this.chatMessage$.asObservable();
  }

  /** One of my own messages (or the other party's) was just edited — carries the full updated message. */
  onChatMessageUpdated() {
    return this.chatMessageUpdated$.asObservable();
  }

  /** A message in one of my conversations was just deleted. */
  onChatMessageDeleted() {
    return this.chatMessageDeleted$.asObservable();
  }

  /** The other person just opened our thread and their unread messages were marked read. */
  onChatRead() {
    return this.chatRead$.asObservable();
  }

  /** A team or chat I am in was created, changed, or I left / was removed. */
  onChatConversation() {
    return this.chatConversation$.asObservable();
  }

  /** A new notification (ticket reply, loan decision, KYC decision, ...) just landed for me. */
  onNotification() {
    return this.notification$.asObservable();
  }

  /** Someone (hopefully me, on a new device) is trying to sign in as me right now. */
  onLoginApprovalRequest() {
    return this.loginApprovalRequest$.asObservable();
  }
}
