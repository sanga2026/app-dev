import {
  Component, OnInit, OnDestroy, inject, signal, computed,
  ChangeDetectorRef, ChangeDetectionStrategy,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Subject, forkJoin } from 'rxjs';
import { takeUntil, finalize } from 'rxjs/operators';
import { MessageService } from 'primeng/api';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { HasPermissionDirective } from '../../../shared/directives/has-permission.directive';
import { LoadingSkeletonComponent } from '../../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { ConfirmModalComponent } from '../../../shared/components/modals/confirm-modal/confirm-modal.component';
import { ButtonComponent } from '../../../shared/components/ui/button/button.component';
import { ModalShellComponent } from '../../../shared/components/ui/modal-shell/modal-shell.component';
import {
  SearchSelectComponent, SearchSelectOption,
} from '../../../shared/components/ui/search-select/search-select.component';
import { RecordCountComponent } from '../../../shared/components/ui/record-count/record-count.component';
import {
  GlCatalogueService, GlCatalogueGroup, GlCatalogueHead, GlCodeBands,
} from '../../../core/services/gl-catalogue.service';
import {
  PlatformLanguageService, PlatformLanguage,
} from '../../../core/services/platform-language.service';

/** One language slot on the row being edited. */
interface NameRow {
  code: string;
  name: string;
  nativeName: string;
  isDefault: boolean;
  text: string;
}

const GROUP_TYPES = ['LIABILITY', 'ASSET', 'INCOME', 'EXPENDITURE'] as const;
const KINDS = ['STANDARD', 'CONTROL', 'CASH', 'SUSPENSE'] as const;

/**
 * The chart of accounts every society inherits.
 *
 * Two tabs because they are two different jobs: the HEADINGS are the shape of
 * the balance sheet and change almost never; the HEADS are the working list
 * that grows as the platform learns what societies actually need. Both are
 * edited in every language on one screen, so a head is never shipped with an
 * English name and a promise to translate it later.
 *
 * The reserved band is shown on the screen rather than buried in a setting,
 * because it is the rule that makes the whole arrangement work: everything at
 * or below it is ours and identical everywhere, everything above it is the
 * bank's own.
 */
@Component({
  selector: 'app-gl-catalogue',
  standalone: true,
  imports: [
    CommonModule, FormsModule, TranslateModule,
    HasPermissionDirective, LoadingSkeletonComponent, ConfirmModalComponent,
    ButtonComponent, ModalShellComponent, SearchSelectComponent, RecordCountComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './gl-catalogue.component.html',
  // The component's own host element sits between <main>'s sized wrapper and
  // this page's flex column, and an Angular host is height:auto by default —
  // which would break the chain that lets the TABLE own the vertical scroll
  // instead of the page. Scoped to this component; nothing else is touched.
  host: { class: 'block h-full' },
})
export class GlCatalogueComponent implements OnInit, OnDestroy {
  private svc = inject(GlCatalogueService);
  private languageSvc = inject(PlatformLanguageService);
  private msg = inject(MessageService);
  private translate = inject(TranslateService);
  readonly cdr = inject(ChangeDetectorRef);
  private destroy$ = new Subject<void>();

  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly deleting = signal(false);

  readonly groups = signal<GlCatalogueGroup[]>([]);
  readonly heads = signal<GlCatalogueHead[]>([]);
  readonly languages = signal<PlatformLanguage[]>([]);
  /** What the server said when it refused the last save, shown in the modal. */
  editorError: string | null = null;
  readonly reservedMax = signal<number>(0);
  /** Which numbers belong to which side of the books, straight from the API. */
  readonly bands = signal<GlCodeBands | null>(null);

  activeTab: 'heads' | 'groups' = 'heads';
  /** '' = all, 'ACTIVE' or 'INACTIVE' (retired). Starts on All. */
  filterStatus: '' | 'ACTIVE' | 'INACTIVE' = '';
  filterType = '';
  filterKind = '';
  search = '';

  // ── Editing ─────────────────────────────────────────────────────────────
  showEditor = false;
  editorKind: 'head' | 'group' = 'head';
  editingId: string | null = null;
  form: {
    code: number | null;
    type: string;
    groupCode: number | null;
    kind: string;
    controlAccountType: string;
    systemKey: string;
    displayOrder: number | null;
  } = this.blankForm();
  nameRows: NameRow[] = [];

  showBandEditor = false;
  bandValue = 0;

  showDeleteModal = false;
  deletingHead: GlCatalogueHead | null = null;

  ngOnInit(): void {
    this.load();
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  private blankForm() {
    return {
      code: null as number | null, type: 'LIABILITY', groupCode: null as number | null,
      kind: 'STANDARD', controlAccountType: '', systemKey: '',
      displayOrder: null as number | null,
    };
  }

  load(): void {
    this.loading.set(true);
    forkJoin({
      groups: this.svc.groups(true),
      heads: this.svc.heads(true),
      languages: this.languageSvc.getAll(),
      reserved: this.svc.reservedInfo(),
    })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.loading.set(false); this.cdr.markForCheck(); }))
      .subscribe({
        next: (r) => {
          this.groups.set(r.groups);
          this.heads.set(r.heads);
          this.languages.set(r.languages);
          this.reservedMax.set(r.reserved.reservedMax);
          this.bandValue = r.reserved.reservedMax;
          this.bands.set(r.reserved.bands ?? null);
        },
        error: () => this.toastError('GL_CATALOGUE.LOAD_FAILED'),
      });
  }

  // ── Display ─────────────────────────────────────────────────────────────

  /** The name in the viewer's own language, falling back rather than blanking. */
  nameOf(row: { names: Record<string, string> }): string {
    return this.svc.resolveName(row?.names);
  }

  /** Which languages this row is still missing — the honest signal that a
   *  head has been shipped before it was translated. */
  missingLanguages(row: { names: Record<string, string> }): string[] {
    const have = new Set(Object.keys(row?.names ?? {}));
    return this.languages().filter((l) => !have.has(l.code)).map((l) => l.code);
  }

  groupLabel(type: string, code: number): string {
    const g = this.groups().find((x) => x.type === type && x.code === code);
    return g ? `${g.code} · ${this.nameOf(g)}` : `${type} ${code}`;
  }

  /**
   * Whether this row opens a new band, and what to call it.
   *
   * The catalogue is read in code order and jumps — 30, then 40, then 45 —
   * which reads as heads missing from the middle. They are not: each side of
   * the books owns a range, and the unused numbers inside it are deliberate
   * room to grow (a deposit numbered 45 would sit in the asset range and read
   * as an asset to anyone who knows the scheme). Naming the band at the point
   * the number jumps is what turns an apparent gap into structure.
   *
   * Returns null when the previous row was already in this band, so the label
   * appears once per band rather than on every line. Also null while a filter
   * is narrowing to one side, where a single repeated header says nothing.
   */
  /** Which numbering band a CODE falls in — not which side the head is
   *  classified under. The two differ for exactly one head: Suspense is a
   *  liability but numbered 99, inside the expenditure range, which the seed
   *  documents as deliberate. Deriving from the code is what stops that one
   *  head opening a spurious second "Liabilities" section two thirds down. */
  private bandForCode(code: number): { type: string; from: number; to: number } | null {
    const b = this.bands();
    if (!b) return null;
    for (const [type, range] of Object.entries(b)) {
      if (code >= range.from && code <= range.to) return { type, ...range };
    }
    return null;
  }

  bandStart(rows: GlCatalogueHead[], i: number): { label: string; from: number; to: number } | null {
    if (this.filterType) return null;
    const row = rows[i];
    if (!row) return null;
    const here = this.bandForCode(row.code);
    if (!here) return null;
    const prev = i > 0 ? this.bandForCode(rows[i - 1].code) : null;
    if (prev && prev.type === here.type) return null;
    return {
      label: this.translate.instant('GL_CATALOGUE.SIDE.' + here.type),
      from: here.from,
      to: here.to,
    };
  }

  readonly visibleHeads = computed(() => this.heads());

  filteredHeads(): GlCatalogueHead[] {
    const q = this.search.trim().toLowerCase();
    return this.heads().filter((h) => {
      if (this.filterStatus && h.isActive !== (this.filterStatus === 'ACTIVE')) return false;
      if (this.filterType && h.groupType !== this.filterType) return false;
      if (this.filterKind && h.kind !== this.filterKind) return false;
      if (!q) return true;
      return String(h.code).includes(q)
        || Object.values(h.names ?? {}).some((n) => n.toLowerCase().includes(q))
        || (h.systemKey ?? '').toLowerCase().includes(q);
    })
      .sort((a, b) => a.code - b.code);
  }

  filteredGroups(): GlCatalogueGroup[] {
    const q = this.search.trim().toLowerCase();
    return this.groups().filter((g) => {
      if (this.filterStatus && g.isActive !== (this.filterStatus === 'ACTIVE')) return false;
      if (this.filterType && g.type !== this.filterType) return false;
      if (!q) return true;
      return String(g.code).includes(q)
        || Object.values(g.names ?? {}).some((n) => n.toLowerCase().includes(q));
    });
  }

  // ── Options ─────────────────────────────────────────────────────────────

  get typeOptions(): SearchSelectOption[] {
    return GROUP_TYPES.map((t) => ({
      value: t, label: this.translate.instant(`GL_CATALOGUE.TYPE.${t}`),
    }));
  }

  get typeFilterOptions(): SearchSelectOption[] {
    return [{ value: '', label: this.translate.instant('GL_CATALOGUE.ALL_TYPES') }, ...this.typeOptions];
  }

  get statusFilterOptions(): SearchSelectOption[] {
    return [
      { value: '', label: this.translate.instant('GL_CATALOGUE.ALL_STATUSES') },
      { value: 'ACTIVE', label: this.translate.instant('COMMON.STATUS.ACTIVE') },
      { value: 'INACTIVE', label: this.translate.instant('GL_CATALOGUE.RETIRED') },
    ];
  }

  get kindFilterOptions(): SearchSelectOption[] {
    return [{ value: '', label: this.translate.instant('GL_CATALOGUE.ALL_KINDS') }, ...this.kindOptions];
  }

  get hasFilters(): boolean {
    return !!this.filterType || !!this.filterKind || !!this.filterStatus || !!this.search.trim();
  }

  clearFilters() {
    this.filterType = '';
    this.filterKind = '';
    this.filterStatus = '';
    this.search = '';
    this.cdr.markForCheck();
  }

  get kindOptions(): SearchSelectOption[] {
    return KINDS.map((k) => ({
      value: k, label: this.translate.instant(`GL_CATALOGUE.KIND.${k}`),
    }));
  }

  /** Only headings of the type currently chosen — a head cannot sit under a
   *  heading on the other side of the balance sheet. */
  get groupCodeOptions(): SearchSelectOption[] {
    return this.groups()
      .filter((g) => g.type === this.form.type && g.isActive)
      .map((g) => ({
        value: String(g.code),
        label: `${g.code} · ${this.nameOf(g)}`,
        searchText: Object.values(g.names ?? {}).join(' '),
      }));
  }

  // ── Editor ──────────────────────────────────────────────────────────────

  private buildNameRows(names: Record<string, string> = {}): NameRow[] {
    const def = this.languages().find((l) => l.isDefault)?.code ?? 'en';
    return this.languages()
      .map((l) => ({
        code: l.code, name: l.name, nativeName: l.nativeName,
        isDefault: l.code === def, text: names[l.code] ?? '',
      }))
      .sort((a, b) => (Number(b.isDefault) - Number(a.isDefault)) || a.name.localeCompare(b.name));
  }

  openNewHead(): void {
    this.editorKind = 'head';
    this.editingId = null;
    this.form = this.blankForm();
    this.form.code = this.nextFreeCatalogueCode();
    this.nameRows = this.buildNameRows();
    this.showEditor = true;
  }

  openNewGroup(): void {
    this.editorKind = 'group';
    this.editingId = null;
    this.form = this.blankForm();
    this.nameRows = this.buildNameRows();
    this.showEditor = true;
  }

  editHead(h: GlCatalogueHead): void {
    this.editorKind = 'head';
    this.editingId = h.id;
    this.form = {
      code: h.code, type: h.groupType, groupCode: h.groupCode, kind: h.kind,
      controlAccountType: h.controlAccountType ?? '', systemKey: h.systemKey ?? '',
      displayOrder: h.displayOrder,
    };
    this.nameRows = this.buildNameRows(h.names);
    this.showEditor = true;
  }

  editGroup(g: GlCatalogueGroup): void {
    this.editorKind = 'group';
    this.editingId = g.id;
    this.form = { ...this.blankForm(), code: g.code, type: g.type, displayOrder: g.displayOrder };
    this.nameRows = this.buildNameRows(g.names);
    this.showEditor = true;
  }

  closeEditor(): void {
    this.showEditor = false;
    this.editingId = null;
    // Cleared on the way out, so reopening the editor never shows the
    // refusal from the last thing somebody tried.
    this.editorError = null;
  }

  /** The lowest unused number inside the reserved band, so a new head does
   *  not have to be numbered by hand or land above the boundary. */
  private nextFreeCatalogueCode(): number {
    const used = new Set(this.heads().map((h) => h.code));
    let n = 1;
    while (used.has(n) && n <= this.reservedMax()) n++;
    return n;
  }

  private namesPayload(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const row of this.nameRows) {
      const t = row.text.trim();
      if (t) out[row.code] = t;
    }
    return out;
  }

  get defaultNameMissing(): boolean {
    const def = this.nameRows.find((r) => r.isDefault);
    return !def || !def.text.trim();
  }

  get canSave(): boolean {
    if (this.defaultNameMissing) return false;
    if (this.editorKind === 'group') return this.form.code != null;
    if (this.form.code == null || this.form.groupCode == null) return false;
    if (this.form.kind === 'CONTROL' && !this.form.controlAccountType.trim()) return false;
    return true;
  }

  save(): void {
    if (!this.canSave) return;
    this.saving.set(true);
    const names = this.namesPayload();

    this.editorError = null;
    const done = {
      next: () => {
        this.toastOk(this.editingId ? 'COMMON.SAVED' : 'GL_CATALOGUE.CREATED');
        this.closeEditor();
        this.load();
      },
      error: (e: any) => {
        // Pinned inside the modal, not only as a toast. A toast fires behind
        // the modal overlay, so a refusal like «Head 4 is already "Retained
        // Surplus"» reached the browser and told the person nothing — they
        // saw a Save that simply did not work. The banner sits above the
        // scrollable body via modal-shell's own error slot, the same way
        // every other modal in the app reports a server refusal.
        this.editorError = e?.error?.message
          ? (Array.isArray(e.error.message) ? e.error.message[0] : e.error.message)
          : this.translate.instant('COMMON.SAVE_FAILED');
        this.cdr.markForCheck();
      },
    };
    const stop = finalize(() => { this.saving.set(false); this.cdr.markForCheck(); });

    if (this.editorKind === 'group') {
      const payload: any = {
        type: this.form.type, code: Number(this.form.code), names,
        ...(this.form.displayOrder != null ? { displayOrder: Number(this.form.displayOrder) } : {}),
      };
      const call = this.editingId
        // The type never changes on an existing heading: a head sitting under
        // it would move sides of the balance sheet with it.
        ? this.svc.updateGroup(this.editingId, {
            names, code: Number(this.form.code),
            ...(this.form.displayOrder != null ? { displayOrder: Number(this.form.displayOrder) } : {}),
          })
        : this.svc.createGroup(payload);
      call.pipe(takeUntil(this.destroy$), stop).subscribe(done);
      return;
    }

    const payload: any = {
      groupType: this.form.type,
      groupCode: Number(this.form.groupCode),
      code: Number(this.form.code),
      names,
      kind: this.form.kind,
      controlAccountType: this.form.controlAccountType.trim() || null,
      ...(this.form.displayOrder != null ? { displayOrder: Number(this.form.displayOrder) } : {}),
    };
    const call = this.editingId
      ? this.svc.updateHead(this.editingId, payload)
      // systemKey is settable only at creation: posting rules resolve on it,
      // and changing one on a live head would silently redirect real money.
      : this.svc.createHead({ ...payload, systemKey: this.form.systemKey.trim() || null });
    call.pipe(takeUntil(this.destroy$), stop).subscribe(done);
  }

  // ── Status / delete ─────────────────────────────────────────────────────

  /**
   * A protected head cannot be RETIRED — the books stop working without it.
   * It can always be brought back, which is why this is not simply
   * `isProtected`: the API's own guard is `!isActive && isProtected` (see
   * GlCatalogueService.toggleHead), and disabling both directions meant a
   * protected head that had been retired could never be reactivated from
   * this screen.
   */
  isHeadToggleLocked(h: GlCatalogueHead): boolean {
    return !!h.isUpdating || (!!h.isProtected && !!h.isActive);
  }

  /** What the toggle will do, or why it will not do it. */
  headToggleHint(h: GlCatalogueHead): string {
    if (this.isHeadToggleLocked(h)) return 'GL_CATALOGUE.PROTECTED_HINT';
    return h.isActive ? 'GL_CATALOGUE.RETIRE_HINT' : 'GL_CATALOGUE.REACTIVATE_HINT';
  }

  /** Same rule for a heading — automatic posting resolves to a protected
   *  one, so it cannot be retired, but it can be reactivated. */
  isGroupToggleLocked(g: GlCatalogueGroup): boolean {
    return !!g.isProtected && !!g.isActive;
  }

  toggleHead(h: GlCatalogueHead): void {
    h.isUpdating = true;
    this.svc.toggleHead(h.id, !h.isActive)
      .pipe(takeUntil(this.destroy$), finalize(() => { h.isUpdating = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: () => { this.toastOk('COMMON.SAVED'); this.load(); },
        error: (e) => this.toastApiError(e),
      });
  }

  toggleGroup(g: GlCatalogueGroup): void {
    this.svc.toggleGroup(g.id, !g.isActive)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: () => { this.toastOk('COMMON.SAVED'); this.load(); },
        error: (e) => this.toastApiError(e),
      });
  }

  confirmDeleteHead(h: GlCatalogueHead): void {
    this.deletingHead = h;
    this.showDeleteModal = true;
  }

  executeDelete(): void {
    if (!this.deletingHead) return;
    this.deleting.set(true);
    this.svc.removeHead(this.deletingHead.id)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.deleting.set(false); this.cdr.markForCheck(); }))
      .subscribe({
        next: () => {
          this.toastOk('GL_CATALOGUE.DELETED');
          this.showDeleteModal = false;
          this.deletingHead = null;
          this.load();
        },
        error: (e) => this.toastApiError(e),
      });
  }

  // ── The reserved band ───────────────────────────────────────────────────

  openBandEditor(): void {
    this.bandValue = this.reservedMax();
    this.showBandEditor = true;
  }

  saveBand(): void {
    this.saving.set(true);
    this.svc.setReservedMax(Number(this.bandValue))
      .pipe(takeUntil(this.destroy$), finalize(() => { this.saving.set(false); this.cdr.markForCheck(); }))
      .subscribe({
        next: () => {
          this.toastOk('COMMON.SAVED');
          this.showBandEditor = false;
          this.load();
        },
        error: (e) => this.toastApiError(e),
      });
  }

  // ── Toasts ──────────────────────────────────────────────────────────────

  private toastOk(key: string) {
    this.msg.add({
      severity: 'success',
      summary: this.translate.instant('COMMON.SUCCESS'),
      detail: this.translate.instant(key),
    });
  }

  private toastError(key: string) {
    this.msg.add({
      severity: 'error',
      summary: this.translate.instant('COMMON.ERROR'),
      detail: this.translate.instant(key),
    });
  }

  /** The server's own sentence wherever it sent one — those messages say
   *  exactly which rule was hit and what to do instead. */
  private toastApiError(e: any) {
    const detail = e?.error?.message ?? this.translate.instant('COMMON.ERROR');
    this.msg.add({
      severity: 'error',
      summary: this.translate.instant('COMMON.ERROR'),
      detail: Array.isArray(detail) ? detail.join(' ') : detail,
    });
  }
}
