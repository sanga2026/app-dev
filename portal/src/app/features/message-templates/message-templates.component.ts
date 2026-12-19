import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { forkJoin } from 'rxjs';
import { AuthService } from '../auth/auth.service';
import { extractErrorMessage } from '../../shared/utils/error.util';
import { ButtonComponent } from '../../shared/components/ui/button/button.component';
import { ModalShellComponent } from '../../shared/components/ui/modal-shell/modal-shell.component';
import { ConfirmModalComponent } from '../../shared/components/modals/confirm-modal/confirm-modal.component';
import { LoadingSkeletonComponent } from '../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { SearchSelectComponent, SearchSelectOption } from '../../shared/components/ui/search-select/search-select.component';
import {
  MessageCatalog, MessageChannel, MessageChannelState, MessageEvent, MessageLanguage, MessageLogRow,
  MessageOverviewRow, MessagePreferences, MessagePreview, MessageTemplate, MessageTemplatesService, MessageUsage,
} from '../../shared/services/message-templates.service';
import { MessagePreviewComponent } from './preview/message-preview.component';
import { CHANNEL_ICON, LANGUAGE_NAME, alertPart, eventDescription, eventLabel, isInApp, sectionLabel, templateName } from './message-text';

type Tab = 'messages' | 'alerts' | 'templates' | 'sent' | 'settings';
type Owner = 'ALL' | 'STANDARD' | 'OURS';

/**
 * Messages: every email, SMS and WhatsApp the system sends. The platform
 * delivers a standard template for each message, channel and language; a
 * bank can switch messages off (each SMS costs money), copy a template or
 * write its own, and pick which one goes out.
 */
@Component({
  selector: 'app-message-templates',
  standalone: true,
  imports: [
    CommonModule, FormsModule, RouterModule, TranslateModule, ButtonComponent, ModalShellComponent,
    ConfirmModalComponent, LoadingSkeletonComponent, SearchSelectComponent, MessagePreviewComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './message-templates.component.html',
  styleUrl: './message-templates.component.scss',
})
export class MessageTemplatesComponent implements OnInit, OnDestroy {
  private svc = inject(MessageTemplatesService);
  private auth = inject(AuthService);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private toast = inject(MessageService);
  private translate = inject(TranslateService);
  private cdr = inject(ChangeDetectorRef);

  readonly channelIcon = CHANNEL_ICON;
  readonly languageName = LANGUAGE_NAME;
  /** Channels that leave the app (usage cards, the Messages tab). */
  readonly channels: MessageChannel[] = ['EMAIL', 'SMS', 'WHATSAPP'];
  /** Every channel, with the bell (templates, drawer). */
  readonly allChannels: MessageChannel[] = ['EMAIL', 'SMS', 'WHATSAPP', 'IN_APP'];
  readonly languages: MessageLanguage[] = ['en', 'kn', 'hi'];
  readonly isPlatform = !this.auth.getUserProfile()?.bankId;
  readonly canCreate = this.auth.hasPermission('message-templates', 'create');
  readonly canUpdate = this.auth.hasPermission('message-templates', 'update');
  readonly canDelete = this.auth.hasPermission('message-templates', 'delete');

  loading = signal(true);
  tab = signal<Tab>('messages');
  catalog = signal<MessageCatalog | null>(null);
  overview = signal<MessageOverviewRow[]>([]);
  templates = signal<MessageTemplate[]>([]);
  usage = signal<MessageUsage | null>(null);
  busy = signal<string | null>(null);

  // Templates tab filters
  eventFilter = signal<string | null>(null);
  channelFilter = signal<MessageChannel | null>(null);
  languageFilter = signal<MessageLanguage | null>(null);
  owner = signal<Owner>('ALL');
  search = signal('');

  filtered = computed(() => {
    const q = this.search().trim().toLowerCase();
    return this.templates().filter((t) =>
      (!this.eventFilter() || t.eventKey === this.eventFilter()) &&
      (!this.channelFilter() || t.channel === this.channelFilter()) &&
      (!this.languageFilter() || t.language === this.languageFilter()) &&
      (this.owner() === 'ALL' || (this.owner() === 'STANDARD') === t.standard) &&
      (!q || this.tplName(t).toLowerCase().includes(q) || t.body.toLowerCase().includes(q)
        || this.eventName(t.eventKey).toLowerCase().includes(q)),
    );
  });
  ownCount = computed(() => this.templates().filter((t) => !t.standard).length);

  /** Sections with their messages, in catalog order (a bank sees platform messages too, locked). */
  sections = computed(() => {
    const cat = this.catalog();
    if (!cat) return [];
    const rows = new Map(this.overview().map((r) => [r.key, r]));
    return cat.sections
      .map((s) => ({
        ...s,
        events: cat.events.filter((e) => e.section === s.key && !isInApp(e)).map((e) => ({ event: e, row: rows.get(e.key) })),
      }))
      .filter((s) => s.events.length);
  });

  /** In-app alert sections (the In-app alerts tab). */
  alertSections = computed(() => {
    const cat = this.catalog();
    if (!cat) return [];
    const rows = new Map(this.overview().map((r) => [r.key, r]));
    return cat.sections
      .map((s) => ({
        ...s,
        events: cat.events.filter((e) => e.section === s.key && this.alertVisible(e)).map((e) => ({ event: e, row: rows.get(e.key) })),
      }))
      .filter((s) => s.events.length);
  });

  /** In-app alerts switched on (for the tab hint). */
  alertsOn = computed(() => {
    const shown = new Set((this.catalog()?.events ?? []).filter((e) => this.alertVisible(e)).map((e) => e.key));
    return this.overview().filter((r) => shown.has(r.key) && r.channels['IN_APP']?.enabled).length;
  });
  alertsTotal = computed(() => (this.catalog()?.events ?? []).filter((e) => this.alertVisible(e)).length);

  /** Alerts meant for platform staff are not shown to banks. */
  private alertVisible(e: MessageEvent): boolean {
    return isInApp(e) && (this.isPlatform || e.audience !== 'PLATFORM');
  }

  /** Messages switched on, per channel (for the summary cards). */
  onCount = computed(() => {
    const out: Record<string, number> = { EMAIL: 0, SMS: 0, WHATSAPP: 0 };
    for (const r of this.overview()) for (const ch of this.channels) if (r.channels[ch]?.enabled) out[ch]++;
    return out;
  });

  eventOptions: SearchSelectOption[] = [];

  // Event drawer
  drawerEvent: MessageEvent | null = null;
  drawerChannel: MessageChannel = 'EMAIL';
  pickerOptions: Record<string, SearchSelectOption[]> = {};

  // Sent tab
  logRows = signal<MessageLogRow[]>([]);
  logTotal = signal(0);
  logLoading = signal(false);
  logChannel: string | null = null;
  logStatus: string | null = null;
  logEvent: string | null = null;
  logPage = 0;
  readonly logPageSize = 25;
  readonly statuses = ['SENT', 'QUEUED', 'FAILED', 'SKIPPED'];
  statusOptions: SearchSelectOption[] = [];
  channelOptions: SearchSelectOption[] = [];

  // Settings tab (bank)
  prefs: MessagePreferences | null = null;
  prefsSaving = false;
  languageOptions: SearchSelectOption[] = [];

  // Copy / delete
  copyTarget: MessageTemplate | null = null;
  copyName = '';
  copyLanguage: MessageLanguage = 'en';
  copying = false;
  deleteTarget: MessageTemplate | null = null;
  deleting = false;

  // Device preview of one template
  previewTarget: MessageTemplate | null = null;
  previewData: MessagePreview | null = null;
  previewLoading = false;

  // Bulk on/off confirm
  bulk: { section?: string; channel?: MessageChannel; enabled: boolean; label: string } | null = null;

  private langSub?: { unsubscribe(): void };

  ngOnInit() {
    const t = this.route.snapshot.queryParamMap.get('tab') as Tab | null;
    if (t && ['messages', 'alerts', 'templates', 'sent', 'settings'].includes(t) && !(t === 'settings' && this.isPlatform)) this.tab.set(t);
    this.load();
    this.langSub = this.translate.onLangChange.subscribe(() => { this.buildOptions(); this.cdr.markForCheck(); });
  }

  ngOnDestroy() {
    this.langSub?.unsubscribe();
  }

  load() {
    this.loading.set(true);
    forkJoin({ catalog: this.svc.catalog(), overview: this.svc.overview(), templates: this.svc.list(), usage: this.svc.usage() }).subscribe({
      next: ({ catalog, overview, templates, usage }) => {
        this.catalog.set(catalog);
        this.overview.set(overview);
        this.templates.set(templates);
        this.usage.set(usage);
        this.buildOptions();
        this.loading.set(false);
        this.afterTab();
        this.cdr.markForCheck();
      },
      error: (e) => {
        this.loading.set(false);
        this.fail(e);
      },
    });
  }

  private reloadQuietly() {
    forkJoin({ overview: this.svc.overview(), templates: this.svc.list() }).subscribe({
      next: ({ overview, templates }) => {
        this.overview.set(overview);
        this.templates.set(templates);
        this.buildOptions();
        this.cdr.markForCheck();
      },
    });
  }

  private buildOptions() {
    const cat = this.catalog();
    if (!cat) return;
    this.eventOptions = cat.events.map((e) => ({ value: e.key, label: this.eventName(e.key), sublabel: this.sectionName(e.section) }));
    this.statusOptions = this.statuses.map((s) => ({ value: s, label: this.translate.instant('MSG.STATUS.' + s) }));
    this.channelOptions = this.channels.map((c) => ({ value: c, label: this.translate.instant('MSG.CHANNEL.' + c) }));
    this.languageOptions = [
      { value: 'BRANCH', label: this.translate.instant('MSG.SETTINGS.LANG_BRANCH') },
      ...this.languages.map((l) => ({ value: l, label: LANGUAGE_NAME[l] })),
    ];
    this.buildPickers();
  }

  tplName(t: MessageTemplate): string { return templateName(this.translate, this.catalog(), t); }
  eventName(key: string): string { return eventLabel(this.translate, this.catalog(), key); }
  eventHint(key: string): string { return eventDescription(this.translate, this.catalog(), key); }
  sectionName(key: string): string { return sectionLabel(this.translate, this.catalog(), key); }

  setTab(t: Tab) {
    this.tab.set(t);
    this.router.navigate([], { relativeTo: this.route, queryParams: { tab: t === 'messages' ? null : t }, queryParamsHandling: 'merge', replaceUrl: true });
    this.afterTab();
  }

  private afterTab() {
    if (this.tab() === 'sent' && !this.logRows().length) this.loadLog();
    if (this.tab() === 'settings' && !this.prefs) this.loadPrefs();
  }

  // ── On / off ─────────────────────────────────────────────────────────
  /** Who can flip this switch: the platform for its own and banks' messages; the bank unless locked. */
  canToggle(state: MessageChannelState | undefined): boolean {
    if (!state || !this.canUpdate) return false;
    if (state.lock === 'REQUIRED') return false;
    if (this.isPlatform) return true;
    return !state.lock;
  }

  lockHint(state: MessageChannelState | undefined): string {
    if (!state?.lock) return '';
    return this.translate.instant('MSG.LOCK.' + state.lock);
  }

  toggle(e: MessageEvent, ch: MessageChannel, state: MessageChannelState | undefined) {
    if (!this.canToggle(state) || !state) return;
    const key = `${e.key}|${ch}`;
    const enabled = !state.enabled;
    // Show it at once; the list reloads after the save.
    this.overview.update((list) => list.map((r) => r.key !== e.key ? r : { ...r, channels: { ...r.channels, [ch]: { ...r.channels[ch], enabled } } }));
    this.busy.set(key);
    this.svc.setEnabled({ eventKey: e.key, channel: ch, enabled }).subscribe({
      next: () => {
        this.busy.set(null);
        this.toast.add({
          severity: 'success',
          summary: this.translate.instant(enabled ? 'MSG.LIST.TURNED_ON' : 'MSG.LIST.TURNED_OFF', {
            name: this.eventName(e.key), channel: this.translate.instant('MSG.CHANNEL.' + ch),
          }),
        });
        this.reloadQuietly();
      },
      error: (err) => {
        this.busy.set(null);
        this.fail(err);
        this.reloadQuietly();
      },
    });
  }

  /** Can this section be switched on/off in one go (by this user)? */
  sectionToggleable(section: { audience: string }): boolean {
    return this.canUpdate && (this.isPlatform || (section.audience !== 'BANK' && section.audience !== 'PLATFORM'));
  }

  askBulk(section: { key: string }, channel: MessageChannel, enabled: boolean) {
    this.bulk = {
      section: section.key, channel, enabled,
      label: this.translate.instant(enabled ? 'MSG.LIST.BULK_ON_BODY' : 'MSG.LIST.BULK_OFF_BODY', {
        section: this.sectionName(section.key), channel: this.translate.instant('MSG.CHANNEL.' + channel),
      }),
    };
  }

  doBulk() {
    const b = this.bulk;
    if (!b) return;
    this.busy.set('bulk');
    this.svc.setManyEnabled({ section: b.section, channel: b.channel, enabled: b.enabled }).subscribe({
      next: () => {
        this.busy.set(null);
        this.bulk = null;
        this.toast.add({ severity: 'success', summary: this.translate.instant('MSG.LIST.BULK_SAVED') });
        this.reloadQuietly();
      },
      error: (e) => {
        this.busy.set(null);
        this.bulk = null;
        this.fail(e);
      },
    });
  }

  // ── Event drawer: which template goes out ────────────────────────────
  /** The channels one message goes out on. */
  channelsFor(e: MessageEvent | null): MessageChannel[] {
    return e?.channels ?? this.channels;
  }

  alertFrom(key: string): string { return alertPart(this.translate, this.catalog(), key, 'from'); }
  alertTo(key: string): string { return alertPart(this.translate, this.catalog(), key, 'to'); }
  alertOpens(key: string): string { return alertPart(this.translate, this.catalog(), key, 'opens'); }

  openEvent(e: MessageEvent, ch: MessageChannel = e.channels?.[0] ?? 'EMAIL') {
    this.drawerEvent = e;
    this.drawerChannel = ch;
    this.buildPickers();
  }

  rowOf(key: string): MessageOverviewRow | undefined {
    return this.overview().find((r) => r.key === key);
  }

  private buildPickers() {
    const e = this.drawerEvent;
    this.pickerOptions = {};
    if (!e) return;
    const std = this.translate.instant('MSG.LIST.STANDARD');
    const ours = this.translate.instant('MSG.LIST.OURS');
    for (const ch of this.channelsFor(e)) {
      for (const lang of this.languages) {
        this.pickerOptions[`${ch}|${lang}`] = this.templates()
          .filter((t) => t.eventKey === e.key && t.channel === ch && t.language === lang && t.isActive && (!this.isPlatform || t.standard))
          .map((t) => ({ value: t.id, label: this.tplName(t), sublabel: t.standard ? std : ours }));
      }
    }
  }

  drawerTemplates(): MessageTemplate[] {
    const e = this.drawerEvent;
    if (!e) return [];
    return this.templates().filter((t) => t.eventKey === e.key && t.channel === this.drawerChannel);
  }

  changeDefault(lang: MessageLanguage, templateId: string | null) {
    const e = this.drawerEvent;
    if (!e || !templateId) return;
    const current = this.rowOf(e.key)?.channels[this.drawerChannel]?.inUse[lang];
    if (current?.id === templateId) return;
    const key = `default|${this.drawerChannel}|${lang}`;
    this.busy.set(key);
    this.svc.setDefault({ eventKey: e.key, channel: this.drawerChannel, language: lang, templateId }).subscribe({
      next: (overview) => {
        this.busy.set(null);
        this.overview.set(overview as MessageOverviewRow[]);
        this.toast.add({ severity: 'success', summary: this.translate.instant('MSG.LIST.DEFAULT_SAVED') });
        this.reloadQuietly();
      },
      error: (err) => {
        this.busy.set(null);
        this.fail(err);
        this.reloadQuietly();
      },
    });
  }

  newFor(e: MessageEvent, ch: MessageChannel, lang?: MessageLanguage) {
    this.router.navigate(['/message-templates', 'new'], { queryParams: { event: e.key, channel: ch, language: lang ?? null } });
  }

  openNew() {
    this.router.navigate(['/message-templates', 'new'], { queryParams: { event: this.eventFilter() ?? null, channel: this.channelFilter() ?? null, language: this.languageFilter() ?? null } });
  }

  open(t: MessageTemplate) {
    this.router.navigate(['/message-templates', t.id]);
  }

  // ── Preview on a phone / in a browser ────────────────────────────────
  showPreview(t: MessageTemplate) {
    this.previewTarget = t;
    this.previewData = null;
    this.previewLoading = true;
    if (!this.isPlatform && !this.prefs) this.loadPrefs();
    this.svc.preview({ eventKey: t.eventKey, channel: t.channel, subject: t.channel === 'EMAIL' || t.channel === 'IN_APP' ? t.subject : null, body: t.body }).subscribe({
      next: (p) => { this.previewData = p; this.previewLoading = false; this.cdr.markForCheck(); },
      error: (e) => { this.previewLoading = false; this.previewTarget = null; this.fail(e); },
    });
  }

  /** Who the message appears to come from. */
  get senderName(): string {
    return this.isPlatform ? 'Banking OS' : (this.prefs?.senderName || this.prefs?.bankName || '');
  }

  // ── Copy / delete ────────────────────────────────────────────────────
  askCopy(t: MessageTemplate) {
    this.copyTarget = t;
    this.copyLanguage = t.language;
    this.copyName = this.translate.instant('MSG.LIST.COPY_NAME', { name: this.tplName(t) }).slice(0, 120);
  }

  doCopy() {
    const t = this.copyTarget;
    if (!t || this.copyName.trim().length < 3) return;
    this.copying = true;
    this.svc.copy(t.id, { name: this.copyName.trim(), language: this.copyLanguage }).subscribe({
      next: (created) => {
        this.copying = false;
        this.copyTarget = null;
        this.toast.add({ severity: 'success', summary: this.translate.instant('MSG.LIST.COPIED') });
        this.router.navigate(['/message-templates', created.id]);
      },
      error: (e) => {
        this.copying = false;
        this.fail(e);
      },
    });
  }

  canRemove(t: MessageTemplate): boolean {
    return this.canDelete && t.canDelete && !t.inUseByBank && !(t.standard && t.isDefault);
  }

  askDelete(t: MessageTemplate) {
    this.deleteTarget = t;
  }

  doDelete() {
    const t = this.deleteTarget;
    if (!t) return;
    this.deleting = true;
    this.svc.remove(t.id).subscribe({
      next: () => {
        this.deleting = false;
        this.deleteTarget = null;
        this.toast.add({ severity: 'success', summary: this.translate.instant('MSG.LIST.DELETED') });
        this.reloadQuietly();
      },
      error: (e) => {
        this.deleting = false;
        this.deleteTarget = null;
        this.fail(e);
      },
    });
  }

  // ── Sent ─────────────────────────────────────────────────────────────
  loadLog(page = 0) {
    this.logPage = page;
    this.logLoading.set(true);
    this.svc.log({
      channel: this.logChannel ?? undefined, status: this.logStatus ?? undefined, eventKey: this.logEvent ?? undefined,
      limit: this.logPageSize, offset: page * this.logPageSize,
    }).subscribe({
      next: (r) => {
        this.logRows.set(r.items);
        this.logTotal.set(r.total);
        this.logLoading.set(false);
        this.cdr.markForCheck();
      },
      error: (e) => {
        this.logLoading.set(false);
        this.fail(e);
      },
    });
  }

  setLogFilter(kind: 'channel' | 'status' | 'event', v: string | null) {
    if (kind === 'channel') this.logChannel = v;
    if (kind === 'status') this.logStatus = v;
    if (kind === 'event') this.logEvent = v;
    this.loadLog(0);
  }

  get logPages(): number { return Math.max(1, Math.ceil(this.logTotal() / this.logPageSize)); }

  statusTone(s: string): string {
    return s === 'SENT' ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400'
      : s === 'QUEUED' ? 'bg-sky-50 text-sky-700 dark:bg-sky-900/30 dark:text-sky-400'
      : s === 'FAILED' ? 'bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-400'
      : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300';
  }

  // ── Settings ─────────────────────────────────────────────────────────
  loadPrefs() {
    this.svc.preferences().subscribe({
      next: (p) => { this.prefs = { ...p }; this.cdr.markForCheck(); },
      error: (e) => this.fail(e),
    });
  }

  get accent(): string { return this.prefs?.accentColor || '#0f766e'; }
  get sender(): string { return this.prefs?.senderName || this.prefs?.bankName || ''; }

  savePrefs() {
    const p = this.prefs;
    if (!p) return;
    this.prefsSaving = true;
    this.svc.savePreferences({ language: p.language, senderName: p.senderName, accentColor: p.accentColor, emailFooter: p.emailFooter }).subscribe({
      next: (saved) => {
        this.prefsSaving = false;
        this.prefs = { ...saved };
        this.toast.add({ severity: 'success', summary: this.translate.instant('MSG.SETTINGS.SAVED') });
        this.cdr.markForCheck();
      },
      error: (e) => {
        this.prefsSaving = false;
        this.fail(e);
      },
    });
  }

  // ── Usage cards ──────────────────────────────────────────────────────
  usageOf(ch: MessageChannel) {
    return this.usage()?.channels.find((c) => c.channel === ch);
  }

  /** Share of the free allowance used, 0–100. */
  usedShare(ch: MessageChannel): number {
    const u = this.usageOf(ch);
    if (!u || !u.included) return 0;
    const used = ch === 'SMS' ? u.parts : u.sent;
    return Math.min(100, Math.round((used / u.included) * 100));
  }

  money(v: number): string {
    return '₹' + (v ?? 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  private fail(e: unknown) {
    this.toast.add({ severity: 'error', summary: this.translate.instant('COMMON.TOAST.ERROR'), detail: extractErrorMessage(e) });
    this.cdr.markForCheck();
  }
}
