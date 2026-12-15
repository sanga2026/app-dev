import { Component, OnInit, OnDestroy, ViewChild, ElementRef, inject, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';
import { Subject, takeUntil } from 'rxjs';
import { AuthService } from '../../../features/auth/auth.service';
import { GlobalSettingsService } from '../../../core/services/global-settings.service';
import { RealtimeService, ChatReadReceipt, ChatMessageDeletedEvent } from '../../../core/services/realtime.service';
import { ChatService } from '../../services/chat.service';
import { ChatContact, ChatMessage, ChatPreferences, CHAT_BACKGROUND_PRESETS, CHAT_SOUND_PRESETS } from '../../models/chat.model';
import { UploadedAttachment } from '../../models/attachment.model';
import { AttachmentPickerComponent } from '../attachment-picker/attachment-picker.component';

const SOUND_FREQUENCIES: Record<string, number[]> = {
  chime: [880, 660],
  pop: [520, 520],
  ding: [1046, 1318],
};

const CONTACTS_PAGE_SIZE = 30;
const MESSAGES_PAGE_SIZE = 30;
const CONTACTS_SCROLL_THRESHOLD_PX = 80;
const MESSAGES_SCROLL_TOP_THRESHOLD_PX = 60;
const SEARCH_DEBOUNCE_MS = 300;

/**
 * Floating direct-message widget, mounted once in the main layout. Entirely
 * gated behind the platform-level CHAT_ENABLED global setting plus the
 * caller's own 'chat' permission (bank/branch staff only — platform/Super
 * Admin accounts have no bankId and are excluded by design, same as the
 * backend's tenant check). Contacts are always same-bank colleagues; the
 * backend independently re-verifies this on every request, so this
 * component never has to be the only line of defense for the isolation rule.
 */
import { SecureDocOpenDirective, SecureDocSrcDirective } from '../../directives/secure-doc.directive';

@Component({
  selector: 'app-chat-widget',
  standalone: true,
  imports: [SecureDocOpenDirective, SecureDocSrcDirective, CommonModule, FormsModule, TranslateModule, AttachmentPickerComponent],
  templateUrl: './chat-widget.component.html',
})
export class ChatWidgetComponent implements OnInit, OnDestroy {
  private readonly authService = inject(AuthService);
  private readonly globalSettings = inject(GlobalSettingsService);
  private readonly realtimeService = inject(RealtimeService);
  private readonly chatService = inject(ChatService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly destroy$ = new Subject<void>();

  @ViewChild('messagesContainer') messagesContainer?: ElementRef<HTMLDivElement>;

  readonly backgroundPresets = CHAT_BACKGROUND_PRESETS;
  readonly soundPresets = CHAT_SOUND_PRESETS;

  visible = false;
  open = false;
  view: 'list' | 'thread' = 'list';
  showCustomize = false;
  showAttachmentPicker = false;

  currentUserId = '';
  contacts: ChatContact[] = [];
  activeContact: ChatContact | null = null;
  messages: ChatMessage[] = [];
  searchQuery = '';
  draft = '';
  pendingAttachments: UploadedAttachment[] = [];
  totalUnread = 0;

  isLoadingContacts = false;
  isLoadingMoreContacts = false;
  contactsHasMore = false;
  private contactsOffset = 0;
  private searchDebounceTimer: ReturnType<typeof setTimeout> | null = null;

  isLoadingMessages = false;
  isLoadingOlderMessages = false;
  messagesHasMoreOlder = false;
  isSending = false;

  // Editing state — only ever set for one of MY OWN messages at a time.
  editingMessageId: string | null = null;
  editDraft = '';

  prefs: ChatPreferences = { sound_enabled: true, sound_preset: 'chime', background: 'default' };
  favoriteIds = new Set<string>();
  favoritesExpanded = true;
  chatsExpanded = true;

  /** Read from the platform-wide CHAT_HISTORY_RETENTION_DAYS setting — null/0 = disabled ("kept forever"). */
  retentionDays: number | null = null;

  // Unsent-message drafts, keyed by contact id — kept in memory for instant
  // switch-back-and-forth between threads, and mirrored to localStorage
  // (debounced) so a reload/accidental tab close doesn't lose one either.
  // Deliberately NOT sent to the backend on every keystroke — this is a
  // purely local convenience, not data the recipient or server ever needs.
  private drafts = new Map<string, string>();
  private draftSaveTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly DRAFTS_STORAGE_KEY = 'chat_drafts';

  private audioCtx: AudioContext | null = null;

  get favoriteContacts(): ChatContact[] {
    return this.contacts.filter((c) => this.favoriteIds.has(c.id));
  }

  get otherContacts(): ChatContact[] {
    return this.contacts.filter((c) => !this.favoriteIds.has(c.id));
  }

  get activeBackgroundCss(): string {
    const preset = this.backgroundPresets.find((p) => p.key === this.prefs.background);
    return preset?.css || '';
  }

  ngOnInit() {
    const user = this.authService.getUserProfile();
    const chatEnabled = this.globalSettings.getSetting('CHAT_ENABLED') === true;
    const hasChatAccess = this.authService.hasPermission('chat', 'read');
    // Platform-level per-bank exclusion (Platform Settings > Feature
    // Access) — a separate, narrower gate than the global CHAT_ENABLED
    // toggle above: that one is all-or-nothing for the whole platform,
    // this one lets a Platform Owner switch chat off for one specific tenant
    // (e.g. a budget/legacy-fixed-plan bank) without affecting anyone else.
    const bankExcluded = this.authService.isFeatureExcluded('chat');
    this.visible = chatEnabled && !!user?.bankId && hasChatAccess && !bankExcluded;
    if (!this.visible) return;

    this.currentUserId = user.id;
    this.prefs = {
      sound_enabled: user.preferences?.chat?.sound_enabled ?? true,
      sound_preset: user.preferences?.chat?.sound_preset ?? 'chime',
      background: user.preferences?.chat?.background ?? 'default',
      favorite_contact_ids: user.preferences?.chat?.favorite_contact_ids ?? [],
      send_on_enter: user.preferences?.chat?.send_on_enter ?? true,
    };
    this.favoriteIds = new Set(this.prefs.favorite_contact_ids ?? []);
    this.loadDraftsFromStorage();

    const retentionSetting = Number(this.globalSettings.getSetting('CHAT_HISTORY_RETENTION_DAYS'));
    this.retentionDays = Number.isFinite(retentionSetting) && retentionSetting > 0 ? retentionSetting : null;

    this.refreshUnreadCount();

    this.realtimeService.onChatMessage().pipe(takeUntil(this.destroy$)).subscribe((msg) => this.handleIncomingMessage(msg));
    this.realtimeService.onChatRead().pipe(takeUntil(this.destroy$)).subscribe((receipt) => this.handleReadReceipt(receipt));
    this.realtimeService.onChatMessageUpdated().pipe(takeUntil(this.destroy$)).subscribe((msg) => this.handleMessageUpdated(msg));
    this.realtimeService.onChatMessageDeleted().pipe(takeUntil(this.destroy$)).subscribe((payload) => this.handleMessageDeleted(payload));
  }

  ngOnDestroy() {
    this.saveDraftForActiveContact();
    if (this.draftSaveTimer) clearTimeout(this.draftSaveTimer);
    if (this.searchDebounceTimer) clearTimeout(this.searchDebounceTimer);
    this.destroy$.next();
    this.destroy$.complete();
  }

  contactName(contact: ChatContact | null): string {
    if (!contact) return '';
    return [contact.firstName, contact.lastName].filter(Boolean).join(' ');
  }

  initials(contact: ChatContact | null): string {
    if (!contact) return '';
    const first = contact.firstName?.charAt(0) ?? '';
    const last = contact.lastName?.charAt(0) ?? '';
    return (first + last).toUpperCase() || '?';
  }

  formatTime(iso: string): string {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  trackByMessageId(_index: number, msg: ChatMessage): string {
    return msg.id;
  }

  private isSameDay(a: Date, b: Date): boolean {
    return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  }

  /** True for the first message of the page, or whenever the calendar day changes from the previous message. */
  isNewDay(index: number): boolean {
    if (index === 0) return true;
    return !this.isSameDay(new Date(this.messages[index - 1].createdAt), new Date(this.messages[index].createdAt));
  }

  /** 'TODAY' | 'YESTERDAY' (translated in the template) or a plain localized date for anything older. */
  dateSeparatorLabel(iso: string): string {
    const d = new Date(iso);
    const today = new Date();
    const yesterday = new Date();
    yesterday.setDate(today.getDate() - 1);
    if (this.isSameDay(d, today)) return 'TODAY';
    if (this.isSameDay(d, yesterday)) return 'YESTERDAY';
    return d.toLocaleDateString([], { month: 'short', day: 'numeric', year: d.getFullYear() !== today.getFullYear() ? 'numeric' : undefined });
  }

  // Consecutive messages from the same sender, sent within 5 minutes of each
  // other on the same day, are visually grouped (tighter spacing, avatar/
  // corner only on the last one) — the standard WhatsApp/Telegram/iMessage
  // pattern, instead of every single message looking like its own thread.
  private isGroupedWithPrevious(index: number): boolean {
    if (index === 0) return false;
    const prev = this.messages[index - 1];
    const curr = this.messages[index];
    if (prev.senderId !== curr.senderId) return false;
    if (!this.isSameDay(new Date(prev.createdAt), new Date(curr.createdAt))) return false;
    return new Date(curr.createdAt).getTime() - new Date(prev.createdAt).getTime() < 5 * 60 * 1000;
  }

  private isGroupedWithNext(index: number): boolean {
    if (index === this.messages.length - 1) return false;
    const curr = this.messages[index];
    const next = this.messages[index + 1];
    if (curr.senderId !== next.senderId) return false;
    if (!this.isSameDay(new Date(curr.createdAt), new Date(next.createdAt))) return false;
    return new Date(next.createdAt).getTime() - new Date(curr.createdAt).getTime() < 5 * 60 * 1000;
  }

  isFirstInGroup(index: number): boolean {
    return !this.isGroupedWithPrevious(index);
  }

  isLastInGroup(index: number): boolean {
    return !this.isGroupedWithNext(index);
  }

  /** Rounded on every corner except the "tail" corner, which only the last bubble in a run gets — same idea as every modern chat app. */
  bubbleCornerClass(index: number, isMine: boolean): string {
    const tail = this.isLastInGroup(index);
    if (isMine) return tail ? 'rounded-2xl rounded-br-md' : 'rounded-2xl';
    return tail ? 'rounded-2xl rounded-bl-md' : 'rounded-2xl';
  }

  toggleOpen() {
    this.open = !this.open;
    if (this.open && this.view === 'list' && !this.contacts.length) {
      this.loadContacts(true);
    }
  }

  closeWidget() {
    this.open = false;
    this.showCustomize = false;
  }

  /* ── Contacts: paginated + server-searched ────────────────────────── */

  onSearchInput() {
    if (this.searchDebounceTimer) clearTimeout(this.searchDebounceTimer);
    this.searchDebounceTimer = setTimeout(() => this.loadContacts(true), SEARCH_DEBOUNCE_MS);
  }

  onContactsScroll(event: Event) {
    const el = event.target as HTMLElement;
    const nearBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - CONTACTS_SCROLL_THRESHOLD_PX;
    if (nearBottom && this.contactsHasMore && !this.isLoadingMoreContacts && !this.isLoadingContacts) {
      this.loadContacts(false);
    }
  }

  private loadContacts(reset: boolean) {
    if (reset) {
      this.isLoadingContacts = true;
      this.contactsOffset = 0;
    } else {
      this.isLoadingMoreContacts = true;
    }
    this.chatService.listContacts({ search: this.searchQuery.trim() || undefined, limit: CONTACTS_PAGE_SIZE, offset: this.contactsOffset })
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (page) => {
          this.contacts = reset ? page.data : [...this.contacts, ...page.data];
          this.contactsOffset += page.data.length;
          this.contactsHasMore = page.meta.hasMore;
          this.isLoadingContacts = false;
          this.isLoadingMoreContacts = false;
          this.cdr.markForCheck();
        },
        error: () => { this.isLoadingContacts = false; this.isLoadingMoreContacts = false; this.cdr.markForCheck(); },
      });
  }

  private refreshUnreadCount() {
    this.chatService.getUnreadCount().pipe(takeUntil(this.destroy$)).subscribe({
      next: (res) => { this.totalUnread = res.totalUnread; this.cdr.markForCheck(); },
    });
  }

  /* ── Thread: paginated message history ────────────────────────────── */

  openThread(contact: ChatContact) {
    this.saveDraftForActiveContact();
    this.cancelEdit();
    this.activeContact = contact;
    this.view = 'thread';
    this.showAttachmentPicker = false;
    this.pendingAttachments = [];
    this.draft = this.drafts.get(contact.id) ?? '';
    this.isLoadingMessages = true;
    this.messages = [];
    this.messagesHasMoreOlder = false;
    this.chatService.getConversation(contact.id, { limit: MESSAGES_PAGE_SIZE }).pipe(takeUntil(this.destroy$)).subscribe({
      next: (page) => {
        this.messages = page.data;
        this.messagesHasMoreOlder = page.meta.hasMore;
        this.isLoadingMessages = false;
        this.totalUnread = Math.max(0, this.totalUnread - contact.unreadCount);
        contact.unreadCount = 0;
        this.cdr.markForCheck();
        this.scrollToBottom();
      },
      error: () => { this.isLoadingMessages = false; this.cdr.markForCheck(); },
    });
  }

  onMessagesScroll(event: Event) {
    const el = event.target as HTMLElement;
    if (el.scrollTop <= MESSAGES_SCROLL_TOP_THRESHOLD_PX && this.messagesHasMoreOlder && !this.isLoadingOlderMessages) {
      this.loadOlderMessages();
    }
  }

  private loadOlderMessages() {
    if (!this.activeContact || !this.messages.length) return;
    this.isLoadingOlderMessages = true;
    const before = this.messages[0].createdAt;
    const el = this.messagesContainer?.nativeElement;
    const prevScrollHeight = el?.scrollHeight ?? 0;
    const prevScrollTop = el?.scrollTop ?? 0;

    this.chatService.getConversation(this.activeContact.id, { before, limit: MESSAGES_PAGE_SIZE }).pipe(takeUntil(this.destroy$)).subscribe({
      next: (page) => {
        this.messages = [...page.data, ...this.messages];
        this.messagesHasMoreOlder = page.meta.hasMore;
        this.isLoadingOlderMessages = false;
        this.cdr.markForCheck();
        // Preserve the reader's scroll position — without this, prepending
        // older messages above the viewport visually yanks the thread down.
        setTimeout(() => {
          if (!el) return;
          el.scrollTop = el.scrollHeight - prevScrollHeight + prevScrollTop;
        }, 0);
      },
      error: () => { this.isLoadingOlderMessages = false; this.cdr.markForCheck(); },
    });
  }

  backToList() {
    this.saveDraftForActiveContact();
    this.cancelEdit();
    this.view = 'list';
    this.activeContact = null;
    this.messages = [];
  }

  /* ── Drafts ────────────────────────────────────────────────────────── */

  onDraftInput() {
    if (!this.activeContact) return;
    const id = this.activeContact.id;
    if (this.draft) this.drafts.set(id, this.draft);
    else this.drafts.delete(id);
    this.scheduleDraftPersist();
  }

  /** Preview text for the contact-list row — a draft always wins over the last real message, matching WhatsApp/Teams. */
  getDraftPreview(contact: ChatContact): string | null {
    return this.drafts.get(contact.id) || null;
  }

  private saveDraftForActiveContact() {
    if (!this.activeContact) return;
    const id = this.activeContact.id;
    if (this.draft) this.drafts.set(id, this.draft);
    else this.drafts.delete(id);
    this.persistDrafts();
  }

  private loadDraftsFromStorage() {
    try {
      const raw = localStorage.getItem(this.draftsStorageKey());
      if (!raw) return;
      const obj = JSON.parse(raw) as Record<string, string>;
      this.drafts = new Map(Object.entries(obj));
    } catch {
      // Corrupt/unavailable storage — drafts just start empty, not fatal.
    }
  }

  private scheduleDraftPersist() {
    if (this.draftSaveTimer) clearTimeout(this.draftSaveTimer);
    this.draftSaveTimer = setTimeout(() => this.persistDrafts(), 400);
  }

  private persistDrafts() {
    try {
      localStorage.setItem(this.draftsStorageKey(), JSON.stringify(Object.fromEntries(this.drafts)));
    } catch {
      // Storage full/unavailable (private browsing etc.) — drafts still work in-memory for this session.
    }
  }

  private draftsStorageKey(): string {
    return `${this.DRAFTS_STORAGE_KEY}_${this.currentUserId}`;
  }

  /* ── Sending ───────────────────────────────────────────────────────── */

  send() {
    if (!this.activeContact || this.isSending) return;
    const message = this.draft.trim();
    if (!message && !this.pendingAttachments.length) return;

    this.isSending = true;
    const recipientId = this.activeContact.id;
    this.chatService.sendMessage({
      recipientId,
      message: message || undefined,
      attachments: this.pendingAttachments.length ? this.pendingAttachments : undefined,
    }).pipe(takeUntil(this.destroy$)).subscribe({
      next: (saved) => {
        // The socket echo of this same message (sent to my own `user:` room
        // for multi-tab sync) can win the race and arrive before this HTTP
        // response does — dedupe by id so it's never appended twice.
        if (!this.messages.some((m) => m.id === saved.id)) {
          this.messages = [...this.messages, saved];
        }
        this.draft = '';
        this.drafts.delete(recipientId);
        this.persistDrafts();
        this.pendingAttachments = [];
        this.showAttachmentPicker = false;
        this.isSending = false;
        this.cdr.markForCheck();
        this.scrollToBottom();
      },
      error: () => { this.isSending = false; this.cdr.markForCheck(); },
    });
  }

  /* ── Edit / delete my own messages ────────────────────────────────── */

  canModify(msg: ChatMessage): boolean {
    return msg.senderId === this.currentUserId && !msg.isDeleted;
  }

  startEdit(msg: ChatMessage) {
    if (!this.canModify(msg)) return;
    this.editingMessageId = msg.id;
    this.editDraft = msg.message ?? '';
  }

  cancelEdit() {
    this.editingMessageId = null;
    this.editDraft = '';
  }

  saveEdit() {
    const text = this.editDraft.trim();
    if (!this.editingMessageId || !text) return;
    const id = this.editingMessageId;
    this.chatService.editMessage(id, text).pipe(takeUntil(this.destroy$)).subscribe({
      next: (updated) => {
        this.applyMessageUpdate(updated);
        this.cancelEdit();
        this.cdr.markForCheck();
      },
    });
  }

  deleteMessage(msg: ChatMessage) {
    if (!this.canModify(msg)) return;
    this.chatService.deleteMessage(msg.id).pipe(takeUntil(this.destroy$)).subscribe({
      next: () => {
        this.messages = this.messages.map((m) => (m.id === msg.id ? { ...m, isDeleted: true, message: null, attachments: [] } : m));
        this.cdr.markForCheck();
      },
    });
  }

  private applyMessageUpdate(updated: ChatMessage) {
    this.messages = this.messages.map((m) => (m.id === updated.id ? updated : m));
    const contact = this.contacts.find((c) => c.lastMessage?.id === updated.id);
    if (contact) contact.lastMessage = updated;
  }

  private handleMessageUpdated(updated: ChatMessage) {
    if (this.view === 'thread' && this.messages.some((m) => m.id === updated.id)) {
      this.applyMessageUpdate(updated);
    } else {
      const contact = this.contacts.find((c) => c.lastMessage?.id === updated.id);
      if (contact) contact.lastMessage = updated;
    }
    this.cdr.markForCheck();
  }

  private handleMessageDeleted(payload: ChatMessageDeletedEvent) {
    let touched = false;
    if (this.messages.some((m) => m.id === payload.id)) {
      this.messages = this.messages.map((m) => (m.id === payload.id ? { ...m, isDeleted: true, message: null, attachments: [] } : m));
      touched = true;
    }
    const contact = this.contacts.find((c) => c.lastMessage?.id === payload.id);
    if (contact && contact.lastMessage) {
      contact.lastMessage = { ...contact.lastMessage, isDeleted: true, message: null, attachments: [] };
      touched = true;
    }
    if (touched) this.cdr.markForCheck();
  }

  /* ── Incoming messages / read receipts ────────────────────────────── */

  private handleIncomingMessage(msg: ChatMessage) {
    const isMine = msg.senderId === this.currentUserId;
    const otherPartyId = isMine ? msg.recipientId : msg.senderId;
    const threadOpenWithThem = this.open && this.view === 'thread' && this.activeContact?.id === otherPartyId;

    if (threadOpenWithThem) {
      if (!this.messages.some((m) => m.id === msg.id)) {
        this.messages = [...this.messages, msg];
        this.scrollToBottom();
      }
      // I'm actively viewing this thread — flip it to read without
      // re-fetching (that would reset whatever older-history page the
      // reader has scrolled up to load, see markRead() on the backend).
      if (!isMine) this.chatService.markRead(otherPartyId).pipe(takeUntil(this.destroy$)).subscribe();
      this.cdr.markForCheck();
      return;
    }

    // Update the contact list in place so the bubble/list reflect the new
    // message even if the panel is closed or showing a different thread.
    const contact = this.contacts.find((c) => c.id === otherPartyId);
    if (contact) {
      contact.lastMessage = msg;
      if (!isMine) contact.unreadCount += 1;
      this.contacts = [...this.contacts].sort((a, b) => {
        const at = a.lastMessage ? new Date(a.lastMessage.createdAt).getTime() : 0;
        const bt = b.lastMessage ? new Date(b.lastMessage.createdAt).getTime() : 0;
        return bt - at;
      });
    }

    if (!isMine) {
      this.totalUnread += 1;
      this.playNotificationSound();
    }
    this.cdr.markForCheck();
  }

  private handleReadReceipt(receipt: ChatReadReceipt) {
    if (!this.activeContact || receipt.readerId !== this.activeContact.id) return;
    this.messages = this.messages.map((m) =>
      receipt.messageIds.includes(m.id) ? { ...m, readAt: receipt.readAt } : m,
    );
    this.cdr.markForCheck();
  }

  onAttachmentsChange(attachments: UploadedAttachment[]) {
    this.pendingAttachments = attachments;
  }

  isFavorite(contact: ChatContact): boolean {
    return this.favoriteIds.has(contact.id);
  }

  toggleFavorite(contact: ChatContact, event: Event) {
    event.stopPropagation();
    if (this.favoriteIds.has(contact.id)) {
      this.favoriteIds.delete(contact.id);
    } else {
      this.favoriteIds.add(contact.id);
    }
    this.savePrefs({ favorite_contact_ids: Array.from(this.favoriteIds) });
  }

  toggleFavoritesSection() {
    this.favoritesExpanded = !this.favoritesExpanded;
  }

  toggleChatsSection() {
    this.chatsExpanded = !this.chatsExpanded;
  }

  private scrollToBottom() {
    setTimeout(() => {
      const el = this.messagesContainer?.nativeElement;
      if (el) el.scrollTop = el.scrollHeight;
    }, 0);
  }

  /* ── Sound + background + composer customization ──────────────────── */

  toggleCustomize() {
    this.showCustomize = !this.showCustomize;
  }

  closeCustomize() {
    this.showCustomize = false;
  }

  toggleSoundEnabled() {
    this.savePrefs({ sound_enabled: !this.prefs.sound_enabled });
  }

  toggleSendOnEnter() {
    this.savePrefs({ send_on_enter: !this.prefs.send_on_enter });
  }

  onComposerKeydown(event: KeyboardEvent) {
    if (event.key !== 'Enter') return;
    // Shift+Enter always inserts a newline regardless of the preference —
    // only plain Enter's behavior is user-configurable.
    if (event.shiftKey) return;
    if (this.prefs.send_on_enter === false) return;
    event.preventDefault();
    this.send();
  }

  selectSoundPreset(key: string) {
    this.savePrefs({ sound_preset: key });
    this.previewSound(key);
  }

  selectBackground(key: string) {
    this.savePrefs({ background: key });
  }

  private savePrefs(partial: ChatPreferences) {
    this.prefs = { ...this.prefs, ...partial };
    this.chatService.updatePreferences(this.prefs).pipe(takeUntil(this.destroy$)).subscribe();
    this.authService.updateCachedPreferences({ chat: this.prefs });
  }

  private ensureAudioContext(): AudioContext {
    if (!this.audioCtx) {
      const Ctor = window.AudioContext || (window as any).webkitAudioContext;
      this.audioCtx = new Ctor();
    }
    return this.audioCtx;
  }

  previewSound(preset: string) {
    this.playTone(preset);
  }

  private playNotificationSound() {
    if (!this.prefs.sound_enabled) return;
    this.playTone(this.prefs.sound_preset || 'chime');
  }

  private playTone(preset: string) {
    try {
      const ctx = this.ensureAudioContext();
      if (ctx.state === 'suspended') ctx.resume();
      const now = ctx.currentTime;
      const freqs = SOUND_FREQUENCIES[preset] || SOUND_FREQUENCIES['chime'];
      freqs.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        const start = now + i * 0.12;
        gain.gain.setValueAtTime(0, start);
        gain.gain.linearRampToValueAtTime(0.25, start + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.35);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.4);
      });
    } catch {
      // Web Audio unsupported/blocked — silently skip, sound is a nicety not a requirement.
    }
  }
}
