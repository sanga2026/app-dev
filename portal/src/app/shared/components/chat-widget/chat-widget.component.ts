import { Component, OnInit, OnDestroy, ViewChild, ElementRef, inject, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { Observable, Subject, takeUntil } from 'rxjs';
import { AuthService } from '../../../features/auth/auth.service';
import { GlobalSettingsService } from '../../../core/services/global-settings.service';
import { RealtimeService, ChatReadReceipt, ChatMessageDeletedEvent, ChatConversationEvent } from '../../../core/services/realtime.service';
import { ChatService } from '../../services/chat.service';
import {
  ChatConversation,
  ChatMember,
  ChatMessage,
  ChatPerson,
  ChatPreferences,
  CHAT_BACKGROUND_PRESETS,
  CHAT_SOUND_PRESETS,
} from '../../models/chat.model';
import { UploadedAttachment } from '../../models/attachment.model';
import { AttachmentPickerComponent } from '../attachment-picker/attachment-picker.component';
import { SecureDocOpenDirective, SecureDocSrcDirective } from '../../directives/secure-doc.directive';

const SOUND_FREQUENCIES: Record<string, number[]> = {
  chime: [880, 660],
  pop: [520, 520],
  ding: [1046, 1318],
};

const PAGE_SIZE = 30;
const MESSAGES_PAGE_SIZE = 30;
const LIST_SCROLL_THRESHOLD_PX = 80;
const MESSAGES_SCROLL_TOP_THRESHOLD_PX = 60;
const SEARCH_DEBOUNCE_MS = 300;
const FORWARD_MAX = 10;

type ChatTab = 'CHATS' | 'TEAMS' | 'PEOPLE';
type ChatView = 'list' | 'thread' | 'teamForm' | 'teamInfo' | 'addMembers' | 'forward';

/**
 * Floating chat panel, mounted once in the main layout (docs/chat.md).
 *
 * Tabs: Chats (one-to-one), Teams, People (my bank's staff and platform
 * support). Teams have an organiser who renames, adds and removes people.
 * Inside a chat: reply, forward, edit and delete my own messages.
 *
 * Shown when the platform's CHAT_ENABLED setting is on, the user has the
 * 'chat' permission, and (for bank staff) chat is not switched off for the
 * bank. The API re-checks who may talk to whom on every call.
 */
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
  private readonly translate = inject(TranslateService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly destroy$ = new Subject<void>();

  @ViewChild('messagesContainer') messagesContainer?: ElementRef<HTMLDivElement>;

  readonly backgroundPresets = CHAT_BACKGROUND_PRESETS;
  readonly soundPresets = CHAT_SOUND_PRESETS;
  readonly forwardMax = FORWARD_MAX;

  visible = false;
  open = false;
  view: ChatView = 'list';
  tab: ChatTab = 'CHATS';
  showCustomize = false;
  showAttachmentPicker = false;
  errorText = '';
  private errorTimer: ReturnType<typeof setTimeout> | null = null;

  currentUserId = '';
  isPlatformUser = false;

  // ── lists ──
  searchQuery = '';
  chats: ChatConversation[] = [];
  teams: ChatConversation[] = [];
  people: ChatPerson[] = [];
  listLoading = false;
  listLoadingMore = false;
  listHasMore = false;
  private listOffset = 0;
  private listLoadedFor: ChatTab | null = null;
  private searchDebounceTimer: ReturnType<typeof setTimeout> | null = null;

  // ── thread ──
  activeConv: ChatConversation | null = null;
  messages: ChatMessage[] = [];
  draft = '';
  pendingAttachments: UploadedAttachment[] = [];
  replyTo: ChatMessage | null = null;
  totalUnread = 0;
  isLoadingMessages = false;
  isLoadingOlderMessages = false;
  messagesHasMoreOlder = false;
  isSending = false;
  editingMessageId: string | null = null;
  editDraft = '';

  // ── team form / info / add members ──
  teamName = '';
  teamDescription = '';
  pickSearch = '';
  pickResults: ChatPerson[] = [];
  pickLoading = false;
  picked: ChatPerson[] = [];
  isSaving = false;
  renaming = false;
  renameDraft = '';
  renameDescDraft = '';
  confirmAction: { kind: 'LEAVE' | 'DELETE' | 'REMOVE' | 'OWNER'; member?: ChatMember } | null = null;
  private pickDebounceTimer: ReturnType<typeof setTimeout> | null = null;

  // ── forward ──
  forwardMessage: ChatMessage | null = null;
  forwardTargets: ChatConversation[] = [];
  forwardPeople: ChatPerson[] = [];
  forwardSelected = new Set<string>();
  forwardSearch = '';

  prefs: ChatPreferences = { sound_enabled: true, sound_preset: 'chime', background: 'default' };
  favoriteIds = new Set<string>();
  favoritesExpanded = true;
  chatsExpanded = true;

  /** Platform CHAT_HISTORY_RETENTION_DAYS — null/0 = kept forever. */
  retentionDays: number | null = null;

  /** Unsent drafts per chat, kept in memory and in localStorage. */
  private drafts = new Map<string, string>();
  private draftSaveTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly DRAFTS_STORAGE_KEY = 'chat_drafts_v2';

  private audioCtx: AudioContext | null = null;

  // ─── getters ─────────────────────────────────────────────────────

  get favoriteChats(): ChatConversation[] {
    return this.chats.filter((c) => c.other && this.favoriteIds.has(c.other.id));
  }

  get otherChats(): ChatConversation[] {
    return this.chats.filter((c) => !c.other || !this.favoriteIds.has(c.other.id));
  }

  get bankPeople(): ChatPerson[] {
    return this.people.filter((p) => p.group === 'BANK');
  }

  get platformPeople(): ChatPerson[] {
    return this.people.filter((p) => p.group === 'PLATFORM');
  }

  get activeBackgroundCss(): string {
    return this.backgroundPresets.find((p) => p.key === this.prefs.background)?.css || '';
  }

  get isTeam(): boolean {
    return this.activeConv?.kind === 'TEAM';
  }

  get isOrganiser(): boolean {
    return this.activeConv?.myRole === 'OWNER';
  }

  get pickedIds(): Set<string> {
    return new Set(this.picked.map((p) => p.id));
  }

  get memberIds(): Set<string> {
    return new Set((this.activeConv?.members ?? []).map((m) => m.id));
  }

  // ─── lifecycle ───────────────────────────────────────────────────

  ngOnInit() {
    const user = this.authService.getUserProfile();
    const chatEnabled = this.globalSettings.getSetting('CHAT_ENABLED') === true;
    const hasChatAccess = this.authService.hasPermission('chat', 'read');
    this.isPlatformUser = !user?.bankId;
    // Per-bank switch (Platform Settings > Feature Access) only applies to banks.
    const bankExcluded = !this.isPlatformUser && this.authService.isFeatureExcluded('chat');
    this.visible = chatEnabled && !!user && hasChatAccess && !bankExcluded;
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
    this.realtimeService.onChatRead().pipe(takeUntil(this.destroy$)).subscribe((r) => this.handleReadReceipt(r));
    this.realtimeService.onChatMessageUpdated().pipe(takeUntil(this.destroy$)).subscribe((msg) => this.handleMessageUpdated(msg));
    this.realtimeService.onChatMessageDeleted().pipe(takeUntil(this.destroy$)).subscribe((p) => this.handleMessageDeleted(p));
    this.realtimeService.onChatConversation().pipe(takeUntil(this.destroy$)).subscribe((e) => this.handleConversationEvent(e));
  }

  ngOnDestroy() {
    this.saveDraftForActive();
    for (const t of [this.draftSaveTimer, this.searchDebounceTimer, this.pickDebounceTimer, this.errorTimer]) if (t) clearTimeout(t);
    this.destroy$.next();
    this.destroy$.complete();
  }

  // ─── display helpers ─────────────────────────────────────────────

  personName(p: { firstName?: string | null; lastName?: string | null } | null | undefined): string {
    if (!p) return '';
    return [p.firstName, p.lastName].filter(Boolean).join(' ');
  }

  initialsOf(name: string): string {
    const parts = (name || '').trim().split(/\s+/);
    return ((parts[0]?.charAt(0) ?? '') + (parts.length > 1 ? parts[parts.length - 1].charAt(0) : '')).toUpperCase() || '?';
  }

  personInitials(p: ChatPerson | null | undefined): string {
    return this.initialsOf(this.personName(p));
  }

  convTitle(c: ChatConversation | null): string {
    if (!c) return '';
    return c.kind === 'TEAM' ? c.name ?? '' : this.personName(c.other);
  }

  convInitials(c: ChatConversation): string {
    return this.initialsOf(this.convTitle(c));
  }

  personSubtitle(p: ChatPerson | null | undefined): string {
    if (!p) return '';
    if (p.group === 'PLATFORM') return this.translate.instant('CHAT.PLATFORM_SUPPORT');
    return [p.roleName, p.branchName].filter(Boolean).join(' · ');
  }

  /** Last-message line for a list row. */
  preview(c: ChatConversation): string {
    const draft = this.drafts.get(c.id);
    if (draft) return draft;
    const m = c.lastMessage;
    if (!m) return this.translate.instant(c.kind === 'TEAM' ? 'CHAT.TEAM_NO_MESSAGES' : 'CHAT.SAY_HELLO');
    if (m.eventType) return this.eventText(m);
    if (m.isDeleted) return this.translate.instant('CHAT.MESSAGE_DELETED');
    const text = m.message || this.translate.instant('CHAT.ATTACHMENT');
    if (c.kind === 'TEAM') {
      const who = m.senderId === this.currentUserId ? this.translate.instant('CHAT.YOU') : (m.senderName || '').split(' ')[0];
      return `${who}: ${text}`;
    }
    return m.senderId === this.currentUserId ? `${this.translate.instant('CHAT.YOU')}: ${text}` : text;
  }

  hasDraft(c: ChatConversation): boolean {
    return !!this.drafts.get(c.id);
  }

  /** Team notice text ("Meena added Tara"). */
  eventText(m: ChatMessage): string {
    const d = m.eventData ?? {};
    const actor = m.senderId === this.currentUserId ? this.translate.instant('CHAT.YOU') : m.senderName;
    const names = Array.isArray(d['names']) ? (d['names'] as string[]).join(', ') : '';
    switch (m.eventType) {
      case 'CREATED': return this.translate.instant('CHAT.EVENT.CREATED', { actor, name: d['name'] ?? '' });
      case 'ADDED': return this.translate.instant('CHAT.EVENT.ADDED', { actor, names });
      case 'REMOVED': return this.translate.instant('CHAT.EVENT.REMOVED', { actor, name: d['name'] ?? '' });
      case 'LEFT': return this.translate.instant(d['newOwner'] ? 'CHAT.EVENT.LEFT_NEW_OWNER' : 'CHAT.EVENT.LEFT', { name: d['name'] ?? '', owner: d['newOwner'] ?? '' });
      case 'RENAMED': return this.translate.instant('CHAT.EVENT.RENAMED', { actor, name: d['to'] ?? '' });
      case 'OWNER': return this.translate.instant('CHAT.EVENT.OWNER', { actor, name: d['name'] ?? '' });
      default: return '';
    }
  }

  formatTime(iso: string | null | undefined): string {
    if (!iso) return '';
    const d = new Date(iso);
    const today = new Date();
    if (this.isSameDay(d, today)) return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    return d.toLocaleDateString([], { day: 'numeric', month: 'short' });
  }

  formatClock(iso: string): string {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  trackById(_i: number, x: { id: string }): string {
    return x.id;
  }

  private isSameDay(a: Date, b: Date): boolean {
    return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  }

  isNewDay(index: number): boolean {
    if (index === 0) return true;
    return !this.isSameDay(new Date(this.messages[index - 1].createdAt), new Date(this.messages[index].createdAt));
  }

  dateSeparatorLabel(iso: string): string {
    const d = new Date(iso);
    const today = new Date();
    const yesterday = new Date();
    yesterday.setDate(today.getDate() - 1);
    if (this.isSameDay(d, today)) return 'TODAY';
    if (this.isSameDay(d, yesterday)) return 'YESTERDAY';
    return d.toLocaleDateString([], { month: 'short', day: 'numeric', year: d.getFullYear() !== today.getFullYear() ? 'numeric' : undefined });
  }

  /** Messages from one sender within 5 minutes are grouped (team notices break groups). */
  private grouped(a: ChatMessage | undefined, b: ChatMessage | undefined): boolean {
    if (!a || !b || a.eventType || b.eventType || a.senderId !== b.senderId) return false;
    if (!this.isSameDay(new Date(a.createdAt), new Date(b.createdAt))) return false;
    return Math.abs(new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()) < 5 * 60 * 1000;
  }

  isFirstInGroup(i: number): boolean {
    return !this.grouped(this.messages[i - 1], this.messages[i]);
  }

  isLastInGroup(i: number): boolean {
    return !this.grouped(this.messages[i], this.messages[i + 1]);
  }

  bubbleCornerClass(i: number, isMine: boolean): string {
    const tail = this.isLastInGroup(i);
    if (isMine) return tail ? 'rounded-2xl rounded-br-md' : 'rounded-2xl';
    return tail ? 'rounded-2xl rounded-bl-md' : 'rounded-2xl';
  }

  private showError(err: any) {
    this.errorText = err?.error?.message || this.translate.instant('CHAT.ERROR_GENERIC');
    if (Array.isArray(this.errorText)) this.errorText = (this.errorText as any)[0];
    if (this.errorTimer) clearTimeout(this.errorTimer);
    this.errorTimer = setTimeout(() => { this.errorText = ''; this.cdr.markForCheck(); }, 6000);
    this.cdr.markForCheck();
  }

  clearError() {
    this.errorText = '';
  }

  // ─── panel ───────────────────────────────────────────────────────

  toggleOpen() {
    this.open = !this.open;
    if (this.open && this.view === 'list' && this.listLoadedFor !== this.tab) this.loadList(true);
  }

  closeWidget() {
    this.open = false;
    this.showCustomize = false;
  }

  setTab(tab: ChatTab) {
    if (this.tab === tab) return;
    this.tab = tab;
    this.searchQuery = '';
    this.loadList(true);
  }

  onSearchInput() {
    if (this.searchDebounceTimer) clearTimeout(this.searchDebounceTimer);
    this.searchDebounceTimer = setTimeout(() => this.loadList(true), SEARCH_DEBOUNCE_MS);
  }

  onListScroll(event: Event) {
    const el = event.target as HTMLElement;
    const nearBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - LIST_SCROLL_THRESHOLD_PX;
    if (nearBottom && this.listHasMore && !this.listLoadingMore && !this.listLoading) this.loadList(false);
  }

  private loadList(reset: boolean) {
    const tab = this.tab;
    if (reset) {
      this.listLoading = true;
      this.listOffset = 0;
    } else {
      this.listLoadingMore = true;
    }
    const search = this.searchQuery.trim() || undefined;
    const done = (len: number, hasMore: boolean) => {
      this.listOffset += len;
      this.listHasMore = hasMore;
      this.listLoading = false;
      this.listLoadingMore = false;
      this.listLoadedFor = tab;
      this.cdr.markForCheck();
    };
    const fail = (e: any) => { this.listLoading = false; this.listLoadingMore = false; this.showError(e); };
    if (tab === 'PEOPLE') {
      this.chatService.listContacts({ search, limit: PAGE_SIZE, offset: this.listOffset }).pipe(takeUntil(this.destroy$)).subscribe({
        next: (p) => { if (this.tab !== tab) return; this.people = reset ? p.data : [...this.people, ...p.data]; done(p.data.length, p.meta.hasMore); },
        error: fail,
      });
      return;
    }
    const kind = tab === 'TEAMS' ? 'TEAM' : 'DIRECT';
    this.chatService.listConversations({ kind, search, limit: PAGE_SIZE, offset: this.listOffset }).pipe(takeUntil(this.destroy$)).subscribe({
      next: (p) => {
        if (this.tab !== tab) return;
        if (kind === 'TEAM') this.teams = reset ? p.data : [...this.teams, ...p.data];
        else this.chats = reset ? p.data : [...this.chats, ...p.data];
        done(p.data.length, p.meta.hasMore);
      },
      error: fail,
    });
  }

  private refreshUnreadCount() {
    this.chatService.getUnreadCount().pipe(takeUntil(this.destroy$)).subscribe({
      next: (res) => { this.totalUnread = res.totalUnread; this.cdr.markForCheck(); },
    });
  }

  // ─── opening chats ───────────────────────────────────────────────

  openConversation(c: ChatConversation) {
    this.saveDraftForActive();
    this.cancelEdit();
    this.replyTo = null;
    this.confirmAction = null;
    this.renaming = false;
    this.activeConv = c;
    this.view = 'thread';
    this.showAttachmentPicker = false;
    this.pendingAttachments = [];
    this.draft = this.drafts.get(c.id) ?? '';
    this.isLoadingMessages = true;
    this.messages = [];
    this.messagesHasMoreOlder = false;
    const unreadBefore = c.unreadCount;
    this.chatService.getMessages(c.id, { limit: MESSAGES_PAGE_SIZE }).pipe(takeUntil(this.destroy$)).subscribe({
      next: (page) => {
        if (this.activeConv?.id !== c.id) return;
        this.messages = page.data;
        this.messagesHasMoreOlder = page.meta.hasMore;
        this.isLoadingMessages = false;
        this.totalUnread = Math.max(0, this.totalUnread - unreadBefore);
        c.unreadCount = 0;
        this.cdr.markForCheck();
        this.scrollToBottom();
      },
      error: (e) => { this.isLoadingMessages = false; this.showError(e); this.backToList(); },
    });
    // Team details (members) for the header and info panel.
    if (c.kind === 'TEAM' || !c.members) {
      this.chatService.getConversation(c.id).pipe(takeUntil(this.destroy$)).subscribe({
        next: (full) => { if (this.activeConv?.id === c.id) { this.activeConv = { ...c, ...full, unreadCount: 0, lastMessage: c.lastMessage }; this.cdr.markForCheck(); } },
      });
    }
  }

  openPerson(p: ChatPerson) {
    this.chatService.openDirect(p.id).pipe(takeUntil(this.destroy$)).subscribe({
      next: (conv) => {
        const existing = this.chats.find((c) => c.id === conv.id);
        this.openConversation(existing ?? conv);
      },
      error: (e) => this.showError(e),
    });
  }

  onMessagesScroll(event: Event) {
    const el = event.target as HTMLElement;
    if (el.scrollTop <= MESSAGES_SCROLL_TOP_THRESHOLD_PX && this.messagesHasMoreOlder && !this.isLoadingOlderMessages) this.loadOlderMessages();
  }

  private loadOlderMessages() {
    if (!this.activeConv || !this.messages.length) return;
    this.isLoadingOlderMessages = true;
    const before = this.messages[0].createdAt;
    const el = this.messagesContainer?.nativeElement;
    const prevScrollHeight = el?.scrollHeight ?? 0;
    const prevScrollTop = el?.scrollTop ?? 0;
    const id = this.activeConv.id;
    this.chatService.getMessages(id, { before, limit: MESSAGES_PAGE_SIZE }).pipe(takeUntil(this.destroy$)).subscribe({
      next: (page) => {
        if (this.activeConv?.id !== id) return;
        this.messages = [...page.data, ...this.messages];
        this.messagesHasMoreOlder = page.meta.hasMore;
        this.isLoadingOlderMessages = false;
        this.cdr.markForCheck();
        setTimeout(() => { if (el) el.scrollTop = el.scrollHeight - prevScrollHeight + prevScrollTop; }, 0);
      },
      error: () => { this.isLoadingOlderMessages = false; this.cdr.markForCheck(); },
    });
  }

  backToList() {
    this.saveDraftForActive();
    this.cancelEdit();
    this.replyTo = null;
    this.confirmAction = null;
    this.view = 'list';
    this.activeConv = null;
    this.messages = [];
    this.loadList(true);
  }

  /** Back arrow: sub-views go back to the chat, the chat goes back to the list. */
  goBack() {
    if (this.showCustomize) { this.showCustomize = false; return; }
    if (this.view === 'addMembers') { this.view = 'teamInfo'; return; }
    if ((this.view === 'teamInfo' || this.view === 'forward') && this.activeConv) { this.view = 'thread'; this.forwardMessage = null; return; }
    this.backToList();
  }

  // ─── drafts ──────────────────────────────────────────────────────

  onDraftInput() {
    if (!this.activeConv) return;
    if (this.draft) this.drafts.set(this.activeConv.id, this.draft);
    else this.drafts.delete(this.activeConv.id);
    if (this.draftSaveTimer) clearTimeout(this.draftSaveTimer);
    this.draftSaveTimer = setTimeout(() => this.persistDrafts(), 400);
  }

  private saveDraftForActive() {
    if (!this.activeConv) return;
    if (this.draft) this.drafts.set(this.activeConv.id, this.draft);
    else this.drafts.delete(this.activeConv.id);
    this.persistDrafts();
  }

  private loadDraftsFromStorage() {
    try {
      const raw = localStorage.getItem(this.draftsStorageKey());
      if (raw) this.drafts = new Map(Object.entries(JSON.parse(raw) as Record<string, string>));
    } catch {
      // Storage unavailable — drafts start empty.
    }
  }

  private persistDrafts() {
    try {
      localStorage.setItem(this.draftsStorageKey(), JSON.stringify(Object.fromEntries(this.drafts)));
    } catch {
      // Storage full/unavailable — drafts still work in memory.
    }
  }

  private draftsStorageKey(): string {
    return `${this.DRAFTS_STORAGE_KEY}_${this.currentUserId}`;
  }

  // ─── sending / reply ─────────────────────────────────────────────

  startReply(msg: ChatMessage) {
    if (msg.isDeleted || msg.eventType) return;
    this.replyTo = msg;
    setTimeout(() => (document.querySelector('[data-testid="chat-composer"]') as HTMLTextAreaElement | null)?.focus(), 0);
  }

  cancelReply() {
    this.replyTo = null;
  }

  send() {
    if (!this.activeConv || this.isSending) return;
    const message = this.draft.trim();
    if (!message && !this.pendingAttachments.length) return;
    this.isSending = true;
    const conv = this.activeConv;
    this.chatService.sendMessage({
      conversationId: conv.id,
      message: message || undefined,
      attachments: this.pendingAttachments.length ? this.pendingAttachments : undefined,
      replyToId: this.replyTo?.id,
    }).pipe(takeUntil(this.destroy$)).subscribe({
      next: (saved) => {
        if (!this.messages.some((m) => m.id === saved.id)) this.messages = [...this.messages, saved];
        this.draft = '';
        this.drafts.delete(conv.id);
        this.persistDrafts();
        this.pendingAttachments = [];
        this.showAttachmentPicker = false;
        this.replyTo = null;
        this.isSending = false;
        conv.lastMessage = saved;
        this.cdr.markForCheck();
        this.scrollToBottom();
      },
      error: (e) => { this.isSending = false; this.showError(e); },
    });
  }

  /** Click on a reply quote: scroll to the original if it is loaded. */
  jumpTo(id: string) {
    const el = document.getElementById('chat-msg-' + id);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.add('ring-2', 'ring-amber-400');
    setTimeout(() => el.classList.remove('ring-2', 'ring-amber-400'), 1500);
  }

  // ─── edit / delete ───────────────────────────────────────────────

  isMine(msg: ChatMessage): boolean {
    return msg.senderId === this.currentUserId;
  }

  canModify(msg: ChatMessage): boolean {
    return this.isMine(msg) && !msg.isDeleted && !msg.eventType;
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
    this.chatService.editMessage(this.editingMessageId, text).pipe(takeUntil(this.destroy$)).subscribe({
      next: (updated) => { this.applyMessageUpdate(updated); this.cancelEdit(); this.cdr.markForCheck(); },
      error: (e) => this.showError(e),
    });
  }

  /** Message waiting for "Delete? Yes / No". */
  deletingId: string | null = null;

  askDelete(msg: ChatMessage) {
    if (this.canModify(msg)) this.deletingId = msg.id;
  }

  deleteMessage(msg: ChatMessage) {
    if (!this.canModify(msg)) return;
    this.deletingId = null;
    this.chatService.deleteMessage(msg.id).pipe(takeUntil(this.destroy$)).subscribe({
      next: () => { this.markDeleted(msg.id); this.cdr.markForCheck(); },
      error: (e) => this.showError(e),
    });
  }

  private markDeleted(id: string) {
    this.messages = this.messages.map((m) => (m.id === id ? { ...m, isDeleted: true, message: null, attachments: [] } : m));
    if (this.replyTo?.id === id) this.replyTo = null;
  }

  private applyMessageUpdate(updated: ChatMessage) {
    this.messages = this.messages.map((m) => (m.id === updated.id ? { ...updated, readAt: updated.readAt ?? m.readAt } : m));
    for (const c of [...this.chats, ...this.teams]) if (c.lastMessage?.id === updated.id) c.lastMessage = updated;
  }

  // ─── forward ─────────────────────────────────────────────────────

  startForward(msg: ChatMessage) {
    if (msg.isDeleted || msg.eventType) return;
    this.forwardMessage = msg;
    this.forwardSelected = new Set();
    this.forwardSearch = '';
    this.view = 'forward';
    this.loadForwardTargets();
  }

  onForwardSearch() {
    if (this.searchDebounceTimer) clearTimeout(this.searchDebounceTimer);
    this.searchDebounceTimer = setTimeout(() => this.loadForwardTargets(), SEARCH_DEBOUNCE_MS);
  }

  private loadForwardTargets() {
    const bankId = this.activeConv?.bankId ?? null;
    const search = this.forwardSearch.trim() || undefined;
    this.chatService.listConversations({ search, limit: 50 }).pipe(takeUntil(this.destroy$)).subscribe({
      next: (p) => {
        // A bank's message stays inside that bank's chats.
        this.forwardTargets = p.data.filter((c) => c.bankId === bankId && c.id !== this.activeConv?.id);
        this.cdr.markForCheck();
      },
    });
    this.chatService.listContacts({ search, limit: 30 }).pipe(takeUntil(this.destroy$)).subscribe({
      next: (p) => {
        const inChats = new Set(this.forwardTargets.map((c) => c.other?.id).filter(Boolean));
        // Bank chats: own bank staff and support; platform chats: platform people.
        this.forwardPeople = p.data.filter((x) => !inChats.has(x.id) && (bankId ? true : x.group === 'PLATFORM'));
        this.cdr.markForCheck();
      },
    });
  }

  toggleForward(key: string) {
    if (this.forwardSelected.has(key)) this.forwardSelected.delete(key);
    else if (this.forwardSelected.size < FORWARD_MAX) this.forwardSelected.add(key);
    this.forwardSelected = new Set(this.forwardSelected);
  }

  sendForward() {
    if (!this.forwardMessage || !this.forwardSelected.size || this.isSaving) return;
    const conversationIds = [...this.forwardSelected].filter((k) => k.startsWith('c:')).map((k) => k.slice(2));
    const userIds = [...this.forwardSelected].filter((k) => k.startsWith('u:')).map((k) => k.slice(2));
    this.isSaving = true;
    this.chatService.forwardMessage(this.forwardMessage.id, { conversationIds, userIds }).pipe(takeUntil(this.destroy$)).subscribe({
      next: (r) => {
        this.isSaving = false;
        this.forwardMessage = null;
        this.view = 'thread';
        this.errorText = '';
        this.flash(this.translate.instant('CHAT.FORWARDED_TO', { count: r.forwarded }));
      },
      error: (e) => { this.isSaving = false; this.showError(e); },
    });
  }

  infoText = '';
  private flash(text: string) {
    this.infoText = text;
    setTimeout(() => { this.infoText = ''; this.cdr.markForCheck(); }, 3500);
    this.cdr.markForCheck();
  }

  // ─── teams ───────────────────────────────────────────────────────

  startNewTeam() {
    this.teamName = '';
    this.teamDescription = '';
    this.picked = [];
    this.pickSearch = '';
    this.view = 'teamForm';
    this.loadPick();
  }

  onPickSearch() {
    if (this.pickDebounceTimer) clearTimeout(this.pickDebounceTimer);
    this.pickDebounceTimer = setTimeout(() => this.loadPick(), SEARCH_DEBOUNCE_MS);
  }

  private loadPick() {
    this.pickLoading = true;
    // Bank teams take own bank staff and platform support; platform teams platform people.
    this.chatService.listContacts({ search: this.pickSearch.trim() || undefined, limit: 30, group: this.isPlatformUser ? 'PLATFORM' : undefined })
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (p) => { this.pickResults = p.data; this.pickLoading = false; this.cdr.markForCheck(); },
        error: () => { this.pickLoading = false; this.cdr.markForCheck(); },
      });
  }

  togglePick(p: ChatPerson) {
    this.picked = this.pickedIds.has(p.id) ? this.picked.filter((x) => x.id !== p.id) : [...this.picked, p];
  }

  createTeam() {
    if (this.isSaving || this.teamName.trim().length < 2 || !this.picked.length) return;
    this.isSaving = true;
    this.chatService.createTeam({ name: this.teamName.trim(), description: this.teamDescription.trim() || undefined, memberIds: this.picked.map((p) => p.id) })
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (team) => {
          this.isSaving = false;
          this.tab = 'TEAMS';
          this.teams = [team, ...this.teams.filter((t) => t.id !== team.id)];
          this.openConversation(team);
        },
        error: (e) => { this.isSaving = false; this.showError(e); },
      });
  }

  openTeamInfo() {
    if (!this.activeConv || !this.isTeam) return;
    this.confirmAction = null;
    this.renaming = false;
    this.view = 'teamInfo';
    this.reloadActive();
  }

  private reloadActive() {
    const id = this.activeConv?.id;
    if (!id) return;
    this.chatService.getConversation(id).pipe(takeUntil(this.destroy$)).subscribe({
      next: (full) => { if (this.activeConv?.id === id) { this.activeConv = { ...this.activeConv, ...full }; this.cdr.markForCheck(); } },
      error: (e) => this.showError(e),
    });
  }

  startRename() {
    this.renameDraft = this.activeConv?.name ?? '';
    this.renameDescDraft = this.activeConv?.description ?? '';
    this.renaming = true;
  }

  saveRename() {
    if (!this.activeConv || this.isSaving || this.renameDraft.trim().length < 2) return;
    this.isSaving = true;
    this.chatService.updateTeam(this.activeConv.id, { name: this.renameDraft.trim(), description: this.renameDescDraft.trim() })
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (full) => { this.isSaving = false; this.renaming = false; this.activeConv = { ...this.activeConv!, ...full }; this.cdr.markForCheck(); },
        error: (e) => { this.isSaving = false; this.showError(e); },
      });
  }

  startAddMembers() {
    this.picked = [];
    this.pickSearch = '';
    this.view = 'addMembers';
    this.loadPick();
  }

  saveAddMembers() {
    if (!this.activeConv || this.isSaving || !this.picked.length) return;
    this.isSaving = true;
    this.chatService.addMembers(this.activeConv.id, this.picked.map((p) => p.id)).pipe(takeUntil(this.destroy$)).subscribe({
      next: (full) => { this.isSaving = false; this.activeConv = { ...this.activeConv!, ...full }; this.view = 'teamInfo'; this.cdr.markForCheck(); },
      error: (e) => { this.isSaving = false; this.showError(e); },
    });
  }

  askConfirm(kind: 'LEAVE' | 'DELETE' | 'REMOVE' | 'OWNER', member?: ChatMember) {
    this.confirmAction = { kind, member };
  }

  cancelConfirm() {
    this.confirmAction = null;
  }

  confirmText(): string {
    const a = this.confirmAction;
    if (!a) return '';
    const name = this.personName(a.member);
    switch (a.kind) {
      case 'LEAVE': return this.translate.instant(this.isOrganiser ? 'CHAT.TEAM.LEAVE_CONFIRM_OWNER' : 'CHAT.TEAM.LEAVE_CONFIRM', { team: this.activeConv?.name });
      case 'DELETE': return this.translate.instant('CHAT.TEAM.DELETE_CONFIRM', { team: this.activeConv?.name });
      case 'REMOVE': return this.translate.instant('CHAT.TEAM.REMOVE_CONFIRM', { name });
      case 'OWNER': return this.translate.instant('CHAT.TEAM.OWNER_CONFIRM', { name });
    }
  }

  doConfirm() {
    const a = this.confirmAction;
    const conv = this.activeConv;
    if (!a || !conv || this.isSaving) return;
    this.isSaving = true;
    const end = () => { this.isSaving = false; this.confirmAction = null; this.cdr.markForCheck(); };
    if (a.kind === 'DELETE' || a.kind === 'LEAVE') {
      const call: Observable<unknown> = a.kind === 'DELETE' ? this.chatService.deleteTeam(conv.id) : this.chatService.removeMember(conv.id, this.currentUserId);
      call.pipe(takeUntil(this.destroy$)).subscribe({
        next: () => {
          end();
          this.teams = this.teams.filter((t) => t.id !== conv.id);
          this.drafts.delete(conv.id);
          this.activeConv = null;
          this.tab = 'TEAMS';
          this.backToList();
          this.flash(this.translate.instant(a.kind === 'DELETE' ? 'CHAT.TEAM.DELETED' : 'CHAT.TEAM.LEFT'));
        },
        error: (e) => { end(); this.showError(e); },
      });
      return;
    }
    if (!a.member) return end();
    if (a.kind === 'REMOVE') {
      this.chatService.removeMember(conv.id, a.member.id).pipe(takeUntil(this.destroy$)).subscribe({
        next: () => { end(); this.reloadActive(); },
        error: (e) => { end(); this.showError(e); },
      });
    } else {
      this.chatService.makeOrganiser(conv.id, a.member.id).pipe(takeUntil(this.destroy$)).subscribe({
        next: (full) => { end(); this.activeConv = { ...conv, ...full }; },
        error: (e) => { end(); this.showError(e); },
      });
    }
  }

  // ─── realtime ────────────────────────────────────────────────────

  private handleIncomingMessage(msg: ChatMessage) {
    const isMine = msg.senderId === this.currentUserId;
    const viewing = this.open && !!this.activeConv && this.activeConv.id === msg.conversationId && this.view !== 'list';

    if (viewing) {
      if (!this.messages.some((m) => m.id === msg.id)) {
        this.messages = [...this.messages, msg];
        this.scrollToBottom();
      }
      if (!isMine) this.chatService.markRead(msg.conversationId).pipe(takeUntil(this.destroy$)).subscribe();
      if (msg.eventType && this.isTeam) this.reloadActive();
      this.cdr.markForCheck();
      return;
    }

    const lists = [this.chats, this.teams];
    let found = false;
    for (const list of lists) {
      const c = list.find((x) => x.id === msg.conversationId);
      if (c) {
        found = true;
        c.lastMessage = msg;
        c.lastMessageAt = msg.createdAt;
        if (!isMine && !msg.eventType) c.unreadCount += 1;
      }
    }
    this.chats = this.sortByRecent(this.chats);
    this.teams = this.sortByRecent(this.teams);
    // A chat I had not loaded yet (someone just wrote first): refresh the list.
    if (!found && this.open && this.view === 'list' && this.tab !== 'PEOPLE') this.loadList(true);

    if (!isMine && !msg.eventType) {
      this.totalUnread += 1;
      this.playNotificationSound();
    }
    this.cdr.markForCheck();
  }

  private sortByRecent(list: ChatConversation[]): ChatConversation[] {
    return [...list].sort((a, b) => new Date(b.lastMessageAt ?? 0).getTime() - new Date(a.lastMessageAt ?? 0).getTime());
  }

  private handleReadReceipt(receipt: ChatReadReceipt) {
    if (!this.activeConv || (receipt.conversationId && receipt.conversationId !== this.activeConv.id)) return;
    this.messages = this.messages.map((m) => (receipt.messageIds.includes(m.id) ? { ...m, readAt: receipt.readAt } : m));
    this.cdr.markForCheck();
  }

  private handleMessageUpdated(updated: ChatMessage) {
    this.applyMessageUpdate(updated);
    this.cdr.markForCheck();
  }

  private handleMessageDeleted(p: ChatMessageDeletedEvent) {
    this.markDeleted(p.id);
    for (const c of [...this.chats, ...this.teams]) {
      if (c.lastMessage?.id === p.id) c.lastMessage = { ...c.lastMessage, isDeleted: true, message: null, attachments: [] };
    }
    this.cdr.markForCheck();
  }

  private handleConversationEvent(e: ChatConversationEvent) {
    if (e.action === 'REMOVED') {
      this.teams = this.teams.filter((t) => t.id !== e.id);
      this.chats = this.chats.filter((t) => t.id !== e.id);
      if (this.activeConv?.id === e.id) {
        this.activeConv = null;
        this.view = 'list';
        this.messages = [];
        this.flash(this.translate.instant('CHAT.TEAM.REMOVED_YOU'));
      }
      this.refreshUnreadCount();
    } else if (this.activeConv?.id === e.id) {
      this.reloadActive();
    } else if (this.open && this.view === 'list' && this.tab === 'TEAMS') {
      this.loadList(true);
    }
    this.cdr.markForCheck();
  }

  // ─── favourites, files, scrolling ────────────────────────────────

  onAttachmentsChange(attachments: UploadedAttachment[]) {
    this.pendingAttachments = attachments;
  }

  isFavoritePerson(id: string | undefined): boolean {
    return !!id && this.favoriteIds.has(id);
  }

  toggleFavorite(personId: string | undefined, event: Event) {
    event.stopPropagation();
    if (!personId) return;
    if (this.favoriteIds.has(personId)) this.favoriteIds.delete(personId);
    else this.favoriteIds.add(personId);
    this.favoriteIds = new Set(this.favoriteIds);
    this.savePrefs({ favorite_contact_ids: Array.from(this.favoriteIds) });
  }

  private scrollToBottom() {
    setTimeout(() => {
      const el = this.messagesContainer?.nativeElement;
      if (el) el.scrollTop = el.scrollHeight;
    }, 0);
  }

  // ─── settings ────────────────────────────────────────────────────

  toggleCustomize() {
    this.showCustomize = !this.showCustomize;
  }

  toggleSoundEnabled() {
    this.savePrefs({ sound_enabled: !this.prefs.sound_enabled });
  }

  toggleSendOnEnter() {
    this.savePrefs({ send_on_enter: !this.prefs.send_on_enter });
  }

  onComposerKeydown(event: KeyboardEvent) {
    if (event.key === 'Escape' && this.replyTo) { this.replyTo = null; return; }
    if (event.key !== 'Enter' || event.shiftKey || this.prefs.send_on_enter === false) return;
    event.preventDefault();
    this.send();
  }

  selectSoundPreset(key: string) {
    this.savePrefs({ sound_preset: key });
    this.playTone(key);
  }

  selectBackground(key: string) {
    this.savePrefs({ background: key });
  }

  private savePrefs(partial: ChatPreferences) {
    this.prefs = { ...this.prefs, ...partial };
    this.chatService.updatePreferences(this.prefs).pipe(takeUntil(this.destroy$)).subscribe();
    this.authService.updateCachedPreferences({ chat: this.prefs });
  }

  private playNotificationSound() {
    if (!this.prefs.sound_enabled) return;
    this.playTone(this.prefs.sound_preset || 'chime');
  }

  private playTone(preset: string) {
    try {
      if (!this.audioCtx) {
        const Ctor = window.AudioContext || (window as any).webkitAudioContext;
        this.audioCtx = new Ctor();
      }
      const ctx = this.audioCtx;
      if (ctx.state === 'suspended') ctx.resume();
      const now = ctx.currentTime;
      (SOUND_FREQUENCIES[preset] || SOUND_FREQUENCIES['chime']).forEach((freq, i) => {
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
      // Web Audio unsupported/blocked — sound is optional.
    }
  }
}
