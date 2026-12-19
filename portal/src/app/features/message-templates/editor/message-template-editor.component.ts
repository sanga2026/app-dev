import { ChangeDetectionStrategy, ChangeDetectorRef, Component, ElementRef, OnDestroy, OnInit, ViewChild, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { Subject, Subscription, debounceTime, switchMap, of, catchError } from 'rxjs';
import { AuthService } from '../../auth/auth.service';
import { extractErrorMessage } from '../../../shared/utils/error.util';
import { ButtonComponent } from '../../../shared/components/ui/button/button.component';
import { ConfirmModalComponent } from '../../../shared/components/modals/confirm-modal/confirm-modal.component';
import { LoadingSkeletonComponent } from '../../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { SearchSelectComponent, SearchSelectOption } from '../../../shared/components/ui/search-select/search-select.component';
import {
  MessageCatalog, MessageChannel, MessageEvent, MessageLanguage, MessagePreview, MessageTemplate, MessageTemplatesService,
} from '../../../shared/services/message-templates.service';
import { MessagePreviewComponent } from '../preview/message-preview.component';
import { CHANNEL_ICON, LANGUAGE_NAME, eventDescription, eventLabel, templateName, valueLabel } from '../message-text';

/**
 * One message template: the wording for one message, channel and language.
 * Values like {{customer.name}} are filled in when it is sent. The preview
 * on the right is built by the server with sample values, exactly as the
 * message would go out.
 */
@Component({
  selector: 'app-message-template-editor',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, TranslateModule, ButtonComponent, ConfirmModalComponent, LoadingSkeletonComponent, SearchSelectComponent, MessagePreviewComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './message-template-editor.component.html',
  styleUrl: './message-template-editor.component.scss',
})
export class MessageTemplateEditorComponent implements OnInit, OnDestroy {
  private svc = inject(MessageTemplatesService);
  private auth = inject(AuthService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private toast = inject(MessageService);
  private translate = inject(TranslateService);
  private cdr = inject(ChangeDetectorRef);

  @ViewChild('bodyBox') bodyBox?: ElementRef<HTMLTextAreaElement>;
  @ViewChild('subjectBox') subjectBox?: ElementRef<HTMLInputElement>;

  readonly channelIcon = CHANNEL_ICON;
  readonly languageName = LANGUAGE_NAME;
  readonly channels: MessageChannel[] = ['EMAIL', 'SMS', 'WHATSAPP', 'IN_APP'];
  /** Channels with a subject line: email subject, in-app title. */
  get hasTitle(): boolean { return this.channel === 'EMAIL' || this.channel === 'IN_APP'; }
  /** Only SMS and WhatsApp have an id at the provider. */
  get hasProviderId(): boolean { return this.channel === 'SMS' || this.channel === 'WHATSAPP'; }
  readonly languages: MessageLanguage[] = ['en', 'kn', 'hi'];
  readonly isPlatform = !this.auth.getUserProfile()?.bankId;
  readonly canCreate = this.auth.hasPermission('message-templates', 'create');
  readonly canUpdate = this.auth.hasPermission('message-templates', 'update');
  readonly canDelete = this.auth.hasPermission('message-templates', 'delete');

  loading = true;
  catalog: MessageCatalog | null = null;
  template: MessageTemplate | null = null;
  isNew = false;

  // Form
  name = '';
  eventKey: string | null = null;
  channel: MessageChannel = 'EMAIL';
  language: MessageLanguage = 'en';
  subject = '';
  body = '';
  providerTemplateId = '';
  isActive = true;
  dirty = false;

  eventOptions: SearchSelectOption[] = [];
  valueSearch = '';
  /** Which box the value chips type into. */
  target: 'body' | 'subject' = 'body';

  preview: MessagePreview | null = null;
  /** Who the message appears to come from in the preview. */
  senderName = '';
  previewing = false;
  private previews = new Subject<void>();
  private subs: Subscription[] = [];

  saving = false;
  testing = false;
  showDelete = false;
  deleting = false;

  ngOnInit() {
    this.subs.push(
      this.previews.pipe(
        debounceTime(350),
        switchMap(() => {
          if (!this.eventKey || !this.body.trim()) return of(null);
          this.previewing = true;
          this.cdr.markForCheck();
          return this.svc.preview({ eventKey: this.eventKey, channel: this.channel, subject: this.hasTitle ? this.subject : null, body: this.body })
            .pipe(catchError(() => of(null)));
        }),
      ).subscribe((p) => {
        this.previewing = false;
        this.preview = p;
        this.cdr.markForCheck();
      }),
      this.translate.onLangChange.subscribe(() => { this.buildOptions(); this.cdr.markForCheck(); }),
    );

    if (this.isPlatform) this.senderName = 'Banking OS';
    else this.svc.preferences().subscribe({ next: (pr) => { this.senderName = pr.senderName || pr.bankName; this.cdr.markForCheck(); }, error: () => undefined });

    const id = this.route.snapshot.paramMap.get('id');
    this.isNew = !id || id === 'new';
    this.svc.catalog().subscribe({
      next: (cat) => {
        this.catalog = cat;
        this.buildOptions();
        if (this.isNew) {
          const q = this.route.snapshot.queryParamMap;
          const ev = q.get('event');
          this.eventKey = ev && cat.events.some((e) => e.key === ev) ? ev : null;
          const ch = q.get('channel') as MessageChannel | null;
          if (ch && this.channels.includes(ch)) this.channel = ch;
          this.fitChannel();
          const lang = q.get('language') as MessageLanguage | null;
          if (lang && this.languages.includes(lang)) this.language = lang;
          this.loading = false;
          this.cdr.markForCheck();
        } else {
          this.svc.get(id!).subscribe({
            next: (t) => {
              this.fill(t);
              this.loading = false;
              this.refresh();
              this.cdr.markForCheck();
            },
            error: (e) => {
              this.loading = false;
              this.fail(e);
              this.back();
            },
          });
        }
      },
      error: (e) => {
        this.loading = false;
        this.fail(e);
      },
    });
  }

  ngOnDestroy() {
    this.subs.forEach((s) => s.unsubscribe());
  }

  private fill(t: MessageTemplate) {
    this.template = t;
    this.name = t.name;
    this.eventKey = t.eventKey;
    this.channel = t.channel;
    this.language = t.language;
    this.subject = t.subject ?? '';
    this.body = t.body;
    this.providerTemplateId = t.providerTemplateId ?? '';
    this.isActive = t.isActive;
    this.dirty = false;
  }

  private buildOptions() {
    this.eventOptions = (this.catalog?.events ?? []).map((e) => ({
      value: e.key, label: eventLabel(this.translate, this.catalog, e.key), sublabel: this.translate.instant('MSG.AUDIENCE.' + e.audience),
    }));
  }

  /** Title: a delivered template's name in the screen language. */
  get title(): string { return this.template ? templateName(this.translate, this.catalog, { ...this.template, name: this.name }) : this.name; }

  get event(): MessageEvent | undefined { return this.catalog?.events.find((e) => e.key === this.eventKey); }
  eventName(key: string | null): string { return key ? eventLabel(this.translate, this.catalog, key) : ''; }
  eventHint(key: string | null): string { return key ? eventDescription(this.translate, this.catalog, key) : ''; }
  valueName(key: string, fallback: string): string { return valueLabel(this.translate, key, fallback); }

  /** The wording can be changed (own templates; the platform's own ones). */
  get wordingEditable(): boolean {
    if (this.isNew) return this.canCreate;
    return !!this.template?.canEdit && this.canUpdate;
  }
  /** The provider id / on-off can be changed (also on delivered templates, by the platform). */
  get settingsEditable(): boolean {
    if (this.isNew) return this.canCreate;
    return !!this.template?.canEditProviderId && this.canUpdate;
  }
  get canSave(): boolean {
    return (this.wordingEditable || this.settingsEditable) && !!this.eventKey && this.name.trim().length >= 3 && !!this.body.trim()
      && (!this.hasTitle || !!this.subject.trim()) && this.lengthOk;
  }

  get maxLength(): number {
    const l = this.catalog?.limits;
    if (!l) return 5000;
    return this.channel === 'EMAIL' ? l.emailBody : this.channel === 'SMS' ? l.smsBody : this.channel === 'IN_APP' ? l.inAppBody : l.whatsappBody;
  }
  get lengthOk(): boolean { return this.body.length <= this.maxLength; }

  /** Value groups, filtered by the search box. */
  get groups() {
    const q = this.valueSearch.trim().toLowerCase();
    return (this.event?.groups ?? [])
      .map((g) => ({
        ...g,
        values: g.values.filter((v) =>
          !(v.key === 'staff.password' && this.channel === 'EMAIL') &&
          (!q || v.key.toLowerCase().includes(q) || this.valueName(v.key, v.label).toLowerCase().includes(q))),
      }))
      .filter((g) => g.values.length);
  }

  groupName(key: string, fallback: string): string {
    const k = 'MSG.GROUP.' + key.toUpperCase();
    const v = this.translate.instant(k);
    return v === k ? fallback : v;
  }

  // ── Editing ──────────────────────────────────────────────────────────
  changed() {
    this.dirty = true;
    this.refresh();
  }

  refresh() {
    this.previews.next();
  }

  setEvent(key: string | null) {
    if (!this.isNew) return;
    this.eventKey = key;
    this.fitChannel();
    this.changed();
  }

  /** The channels the chosen event can use: in-app alerts only IN_APP, the rest email/SMS/WhatsApp. */
  get eventChannels(): MessageChannel[] {
    const e = this.event;
    if (!e) return this.channels.filter((c) => c !== 'IN_APP');
    return e.channels?.length ? e.channels : this.channels.filter((c) => c !== 'IN_APP');
  }

  private fitChannel() {
    const allowed = this.eventChannels;
    if (!allowed.includes(this.channel)) this.channel = allowed[0];
  }

  setChannel(ch: MessageChannel) {
    if (!this.isNew) return;
    this.channel = ch;
    this.changed();
  }

  setLanguage(l: MessageLanguage) {
    if (!this.wordingEditable) return;
    this.language = l;
    this.changed();
  }

  /** Puts a value (or markup) where the cursor is, in the box last used. */
  insert(text: string, wrap?: { before: string; after: string; placeholder: string }) {
    if (!this.wordingEditable) return;
    const intoSubject = this.target === 'subject' && this.hasTitle && !wrap;
    const el = intoSubject ? this.subjectBox?.nativeElement : this.bodyBox?.nativeElement;
    const current = intoSubject ? this.subject : this.body;
    const start = el?.selectionStart ?? current.length;
    const end = el?.selectionEnd ?? current.length;
    let piece = text;
    if (wrap) {
      const chosen = current.slice(start, end) || wrap.placeholder;
      piece = wrap.before + chosen + wrap.after;
    }
    const next = current.slice(0, start) + piece + current.slice(end);
    if (intoSubject) this.subject = next; else this.body = next;
    this.changed();
    setTimeout(() => {
      if (!el) return;
      el.focus();
      const pos = start + piece.length;
      el.setSelectionRange(pos, pos);
    });
  }

  tokenOf(key: string): string { return '{{' + key + '}}'; }

  insertValue(key: string) {
    this.insert(`{{${key}}}`);
  }

  bold() {
    this.insert('', this.channel === 'WHATSAPP'
      ? { before: '*', after: '*', placeholder: this.translate.instant('MSG.EDITOR.BOLD_TEXT') }
      : { before: '**', after: '**', placeholder: this.translate.instant('MSG.EDITOR.BOLD_TEXT') });
  }

  link() {
    this.insert('', { before: '[', after: '](https://)', placeholder: this.translate.instant('MSG.EDITOR.LINK_TEXT') });
  }

  button() {
    this.insert('', { before: '[[', after: ']]({{app.link}})', placeholder: this.translate.instant('MSG.EDITOR.BUTTON_TEXT') });
  }

  copyText(text: string | null | undefined) {
    if (!text) return;
    navigator.clipboard?.writeText(text).then(
      () => this.toast.add({ severity: 'success', summary: this.translate.instant('MSG.EDITOR.COPIED_TEXT') }),
      () => undefined,
    );
  }

  // ── Save / test / delete ─────────────────────────────────────────────
  save() {
    if (!this.canSave || this.saving) return;
    this.saving = true;
    const providerTemplateId = !this.hasProviderId ? null : (this.providerTemplateId.trim() || null);
    const req = this.isNew
      ? this.svc.create({
        name: this.name.trim(), eventKey: this.eventKey!, channel: this.channel, language: this.language,
        subject: this.hasTitle ? this.subject : null, body: this.body, providerTemplateId,
      })
      : this.svc.update(this.template!.id, this.wordingEditable
        ? { name: this.name.trim(), language: this.language, subject: this.hasTitle ? this.subject : null, body: this.body, providerTemplateId, isActive: this.isActive }
        : { providerTemplateId, isActive: this.isActive });
    req.subscribe({
      next: (t) => {
        this.saving = false;
        this.toast.add({ severity: 'success', summary: this.translate.instant('MSG.EDITOR.SAVED') });
        if (this.isNew) {
          this.router.navigate(['/message-templates', t.id], { replaceUrl: true });
          this.isNew = false;
        }
        this.fill(t);
        this.refresh();
        this.cdr.markForCheck();
      },
      error: (e) => {
        this.saving = false;
        this.fail(e);
      },
    });
  }

  test() {
    if (!this.template || this.testing) return;
    this.testing = true;
    this.svc.test(this.template.id).subscribe({
      next: (r) => {
        this.testing = false;
        this.toast.add({ severity: 'success', summary: this.translate.instant('MSG.EDITOR.TEST_SENT', { to: r.to }) });
        this.cdr.markForCheck();
      },
      error: (e) => {
        this.testing = false;
        this.fail(e);
      },
    });
  }

  copyThis() {
    if (!this.template) return;
    const name = this.translate.instant('MSG.LIST.COPY_NAME', { name: this.title }).slice(0, 120);
    this.svc.copy(this.template.id, { name }).subscribe({
      next: (t) => {
        this.toast.add({ severity: 'success', summary: this.translate.instant('MSG.LIST.COPIED') });
        this.router.navigate(['/message-templates', t.id], { replaceUrl: true });
        this.fill(t);
        this.refresh();
        this.cdr.markForCheck();
      },
      error: (e) => this.fail(e),
    });
  }

  get canRemove(): boolean {
    const t = this.template;
    return !!t && this.canDelete && t.canDelete && !t.inUseByBank && !(t.standard && t.isDefault);
  }

  doDelete() {
    if (!this.template) return;
    this.deleting = true;
    this.svc.remove(this.template.id).subscribe({
      next: () => {
        this.deleting = false;
        this.showDelete = false;
        this.toast.add({ severity: 'success', summary: this.translate.instant('MSG.LIST.DELETED') });
        this.back();
      },
      error: (e) => {
        this.deleting = false;
        this.showDelete = false;
        this.fail(e);
      },
    });
  }

  back() {
    this.router.navigate(['/message-templates'], { queryParams: { tab: 'templates' } });
  }

  private fail(e: unknown) {
    this.toast.add({ severity: 'error', summary: this.translate.instant('COMMON.TOAST.ERROR'), detail: extractErrorMessage(e) });
    this.cdr.markForCheck();
  }
}
