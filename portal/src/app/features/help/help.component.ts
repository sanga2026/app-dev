import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { Subject, Subscription, debounceTime, distinctUntilChanged } from 'rxjs';
import { AuthService } from '../auth/auth.service';
import { extractErrorMessage } from '../../shared/utils/error.util';
import { ButtonComponent } from '../../shared/components/ui/button/button.component';
import { ModalShellComponent } from '../../shared/components/ui/modal-shell/modal-shell.component';
import { ConfirmModalComponent } from '../../shared/components/modals/confirm-modal/confirm-modal.component';
import { LoadingSkeletonComponent } from '../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import {
  HELP_CATEGORIES, HelpArticle, HelpArticlesService, HelpAudience, HelpCategory, HelpLang, HelpText, SaveHelpArticle,
} from '../../shared/services/help-articles.service';
import { renderHelpMarkdown } from './help-markdown';

const CATEGORY_ICON: Record<HelpCategory, string> = {
  GETTING_STARTED: 'pi-compass', CUSTOMERS: 'pi-users', ACCOUNTS: 'pi-wallet', LOANS: 'pi-money-bill',
  LEDGER: 'pi-book', REPORTS: 'pi-file-pdf', COMMUNICATION: 'pi-comments', OFFLINE: 'pi-wifi',
  ADMIN: 'pi-cog', PLATFORM: 'pi-server', SECURITY: 'pi-shield', BANK: 'pi-building',
};

interface Draft {
  id: string | null; slug: string; category: HelpCategory; audience: HelpAudience;
  title: Record<HelpLang, string>; summary: Record<HelpLang, string>; body: Record<HelpLang, string>;
  tags: string; sortOrder: number; isPublished: boolean;
}

@Component({
  selector: 'app-help',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, ButtonComponent, ModalShellComponent, ConfirmModalComponent, LoadingSkeletonComponent],
  templateUrl: './help.component.html',
  styleUrl: './help.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HelpComponent implements OnInit, OnDestroy {
  private api = inject(HelpArticlesService);
  private auth = inject(AuthService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private translate = inject(TranslateService);
  private toast = inject(MessageService);
  private cdr = inject(ChangeDetectorRef);

  readonly categories = HELP_CATEGORIES;
  readonly categoryIcon = CATEGORY_ICON;
  readonly langs: HelpLang[] = ['en', 'kn', 'hi'];
  readonly langName: Record<HelpLang, string> = { en: 'English', kn: 'ಕನ್ನಡ', hi: 'हिन्दी' };
  readonly audiences: HelpAudience[] = ['ALL', 'BANK', 'BRANCH', 'PLATFORM'];

  canCreate = false;
  canUpdate = false;
  canDelete = false;
  isPlatform = false;

  loading = true;
  articles: HelpArticle[] = [];
  query = '';
  category: HelpCategory | '' = '';
  counts: Partial<Record<HelpCategory, number>> = {};
  total = 0;

  open: HelpArticle | null = null;
  openHtml = '';
  openLoading = false;

  editorVisible = false;
  editorLang: HelpLang = 'en';
  editorPreview = false;
  saving = false;
  draft: Draft | null = null;
  confirmDelete = false;
  deleting = false;

  private loadedKey: string | null = null;
  private search$ = new Subject<string>();
  private subs: Subscription[] = [];

  ngOnInit(): void {
    this.canCreate = this.auth.hasPermission('help-articles', 'create');
    this.canUpdate = this.auth.hasPermission('help-articles', 'update');
    this.canDelete = this.auth.hasPermission('help-articles', 'delete');
    const u = this.auth.getUserProfile();
    this.isPlatform = !!u && !u.bankId;
    this.subs.push(this.search$.pipe(debounceTime(300), distinctUntilChanged()).subscribe((q) => {
      this.setParams({ q: q || null });
    }));
    this.subs.push(this.route.queryParamMap.subscribe((m) => {
      const q = m.get('q') ?? '';
      const c = (m.get('c') ?? '') as HelpCategory | '';
      this.query = q;
      this.category = (HELP_CATEGORIES as readonly string[]).includes(c) ? c : '';
      const key = `${q}|${this.category}`;
      if (key !== this.loadedKey) { this.loadedKey = key; this.load(); }
      const a = m.get('a');
      if (a) this.openArticle(a); else { this.open = null; this.openHtml = ''; this.refreshRecent(); }
      this.cdr.markForCheck();
    }));
    this.subs.push(this.translate.onLangChange.subscribe(() => {
      if (this.open) this.openHtml = renderHelpMarkdown(this.pick(this.open.body));
      this.cdr.markForCheck();
    }));
  }

  ngOnDestroy(): void { this.subs.forEach((s) => s.unsubscribe()); }

  /** Text in the screen language, English when that language has none. */
  pick(t: HelpText | undefined | null): string {
    if (!t) return '';
    const l = (this.translate.currentLang || 'en') as HelpLang;
    return t[l] || t.en || '';
  }

  private setParams(p: Record<string, string | null>) {
    this.router.navigate([], { relativeTo: this.route, queryParams: p, queryParamsHandling: 'merge' });
  }

  onSearch(v: string) { this.search$.next(v.trim()); }
  clearSearch() { this.search$.next(''); this.setParams({ q: null }); }
  pickCategory(c: HelpCategory | '') { this.setParams({ c: c || null, a: null }); }
  show(a: HelpArticle) { this.setParams({ a: a.slug }); }
  back() { this.setParams({ a: null }); }

  load() {
    this.loading = true;
    this.cdr.markForCheck();
    this.api.list({ q: this.query || undefined, drafts: this.canUpdate }).subscribe({
      next: (rows) => {
        // A bank's own article replaces the standard one with the same web name.
        const own = new Set(rows.filter((r) => r.own).map((r) => r.slug));
        const all = rows.filter((r) => r.own || !own.has(r.slug));
        this.counts = {};
        for (const r of all) this.counts[r.category] = (this.counts[r.category] ?? 0) + 1;
        this.total = all.length;
        if (!this.query) this.allArticles = all;
        this.articles = this.category ? all.filter((r) => r.category === this.category) : all;
        this.refreshRecent();
        this.refreshRelated();
        this.loading = false;
        this.cdr.markForCheck();
      },
      error: (e) => { this.loading = false; this.fail(e); },
    });
  }

  /** Every article (not narrowed by search), for "related" and "recent". */
  allArticles: HelpArticle[] = [];
  recent: HelpArticle[] = [];
  related: HelpArticle[] = [];

  /** Kept per user on this computer, newest first, five at most. */
  private recentKey(): string { return 'help.recent.' + (this.auth.getUserProfile()?.id ?? 'anon'); }
  private recentSlugs(): string[] {
    try { const v = JSON.parse(localStorage.getItem(this.recentKey()) || '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []; } catch { return []; }
  }
  private rememberOpened(slug: string) {
    const list = [slug, ...this.recentSlugs().filter((x) => x !== slug)].slice(0, 5);
    try { localStorage.setItem(this.recentKey(), JSON.stringify(list)); } catch { /* storage full or blocked: recent list just stays as it was */ }
  }
  private refreshRecent() {
    const by = new Map(this.allArticles.map((a) => [a.slug, a]));
    this.recent = this.recentSlugs().map((x) => by.get(x)).filter((a): a is HelpArticle => !!a);
  }
  /** Up to three others from the same section, for the foot of an article. */
  private refreshRelated() {
    const o = this.open;
    this.related = o ? this.allArticles.filter((a) => a.category === o.category && a.slug !== o.slug).slice(0, 3) : [];
  }

  /** Copies a link that opens this article straight away. */
  copyLink() {
    if (!this.open) return;
    const url = `${location.origin}/help?a=${encodeURIComponent(this.open.slug)}`;
    const done = () => this.toast.add({ severity: 'success', summary: this.translate.instant('HELP.LINK_COPIED') });
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(url).then(done, () => {});
  }

  get visibleCategories(): HelpCategory[] {
    return HELP_CATEGORIES.filter((c) => (this.counts[c] ?? 0) > 0);
  }

  get grouped(): { category: HelpCategory; items: HelpArticle[] }[] {
    const out: { category: HelpCategory; items: HelpArticle[] }[] = [];
    for (const c of HELP_CATEGORIES) {
      const items = this.articles.filter((a) => a.category === c);
      if (items.length) out.push({ category: c, items });
    }
    return out;
  }

  private openArticle(slug: string) {
    if (this.open?.slug === slug) return;
    this.openLoading = true;
    this.api.get(slug).subscribe({
      next: (a) => {
        this.open = a;
        this.openHtml = renderHelpMarkdown(this.pick(a.body));
        this.rememberOpened(a.slug);
        this.refreshRelated();
        this.openLoading = false;
        this.cdr.markForCheck();
        setTimeout(() => document.querySelector<HTMLElement>('[data-testid="help-article"]')?.scrollIntoView({ block: 'start' }));
      },
      error: (e) => { this.openLoading = false; this.open = null; this.fail(e); this.back(); },
    });
  }

  /** Only the text of the screen language is missing → say English is shown. */
  get showingEnglish(): boolean {
    const l = (this.translate.currentLang || 'en') as HelpLang;
    return !!this.open && l !== 'en' && !this.open.body?.[l];
  }

  // ---- editor -------------------------------------------------------------
  private blank(): Draft {
    return {
      id: null, slug: '', category: this.category || 'GETTING_STARTED', audience: 'ALL',
      title: { en: '', kn: '', hi: '' }, summary: { en: '', kn: '', hi: '' }, body: { en: '', kn: '', hi: '' },
      tags: '', sortOrder: 100, isPublished: true,
    };
  }

  private fill(a: HelpArticle, asCopy: boolean): Draft {
    const t = (x: HelpText | undefined) => ({ en: x?.en ?? '', kn: x?.kn ?? '', hi: x?.hi ?? '' });
    return {
      id: asCopy ? null : a.id, slug: a.slug, category: a.category, audience: a.audience,
      title: t(a.title), summary: t(a.summary), body: t(a.body), tags: a.tags ?? '',
      sortOrder: a.sortOrder, isPublished: asCopy ? true : a.isPublished,
    };
  }

  newArticle() { this.draft = this.blank(); this.openEditor(); }
  editOpen() { if (this.open) { this.draft = this.fill(this.open, false); this.openEditor(); } }
  /** A bank copies a standard article to write its own version (same web name, so it replaces it for the bank). */
  copyOpen() { if (this.open) { this.draft = this.fill(this.open, true); this.openEditor(); } }

  private openEditor() { this.editorLang = 'en'; this.editorPreview = false; this.editorVisible = true; this.cdr.markForCheck(); }

  get draftPreviewHtml(): string { return this.draft ? renderHelpMarkdown(this.draft.body[this.editorLang] || this.draft.body.en) : ''; }

  slugFromTitle() {
    if (!this.draft || this.draft.slug) return;
    this.draft.slug = this.draft.title.en.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
  }

  get canSave(): boolean {
    const d = this.draft;
    return !!d && !!d.title.en.trim() && /^[a-z0-9][a-z0-9-]{1,79}$/.test(d.slug) && !this.saving;
  }

  save() {
    const d = this.draft;
    if (!d || !this.canSave) return;
    const strip = (o: Record<HelpLang, string>) => {
      const r: HelpText = {};
      for (const l of this.langs) if (o[l].trim()) r[l] = o[l].trim();
      return r;
    };
    const dto: SaveHelpArticle = {
      slug: d.slug, category: d.category, audience: this.isPlatform ? d.audience : (d.audience === 'PLATFORM' ? 'ALL' : d.audience),
      title: strip(d.title), summary: strip(d.summary), body: strip(d.body),
      tags: d.tags.trim() || undefined, sortOrder: Number(d.sortOrder) || 0, isPublished: d.isPublished,
    };
    this.saving = true;
    this.cdr.markForCheck();
    const req = d.id ? this.api.update(d.id, dto) : this.api.create(dto);
    req.subscribe({
      next: (a) => {
        this.saving = false;
        this.editorVisible = false;
        this.toast.add({ severity: 'success', summary: this.translate.instant('HELP.SAVED') });
        this.open = null;
        this.load();
        this.setParams({ a: a.slug });
      },
      error: (e) => { this.saving = false; this.fail(e); },
    });
  }

  doDelete() {
    if (!this.open) return;
    this.deleting = true;
    this.api.remove(this.open.id).subscribe({
      next: () => {
        this.deleting = false;
        this.confirmDelete = false;
        this.toast.add({ severity: 'success', summary: this.translate.instant('HELP.DELETED') });
        this.open = null;
        this.load();
        this.back();
      },
      error: (e) => { this.deleting = false; this.fail(e); },
    });
  }

  private fail(e: unknown) {
    this.toast.add({ severity: 'error', summary: this.translate.instant('COMMON.TOAST.ERROR'), detail: extractErrorMessage(e) });
    this.cdr.markForCheck();
  }
}
