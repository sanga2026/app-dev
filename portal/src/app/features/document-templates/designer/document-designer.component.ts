import {
  ChangeDetectionStrategy, ChangeDetectorRef, Component, HostListener, OnDestroy, OnInit, inject,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { AuthService } from '../../auth/auth.service';
import { extractErrorMessage } from '../../../shared/utils/error.util';
import { ButtonComponent } from '../../../shared/components/ui/button/button.component';
import { ModalShellComponent } from '../../../shared/components/ui/modal-shell/modal-shell.component';
import { ConfirmModalComponent } from '../../../shared/components/modals/confirm-modal/confirm-modal.component';
import { LoadingSkeletonComponent } from '../../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import {
  BlockType, CatalogField, DocumentCatalog, DocumentLayout, DocumentTemplate, DocumentTemplatesService,
  LayoutBlock, PageSetup, TableColumn,
} from '../../../shared/services/document-templates.service';
import { DOC_TYPE_ICONS } from '../document-type-icons';
import { blobError } from '../document-templates.component';
import { TokenPartsPipe } from './token-parts.pipe';

interface PaletteItem { type: BlockType; icon: string }
interface FieldGroupView { key: string; label: string; fields: (CatalogField & { name: string })[] }

const PALETTE: PaletteItem[] = [
  { type: 'heading', icon: 'pi-align-center' },
  { type: 'text', icon: 'pi-align-left' },
  { type: 'box', icon: 'pi-stop' },
  { type: 'fields', icon: 'pi-list' },
  { type: 'table', icon: 'pi-table' },
  { type: 'columns', icon: 'pi-pause' },
  { type: 'signature', icon: 'pi-pencil' },
  { type: 'divider', icon: 'pi-minus' },
  { type: 'spacer', icon: 'pi-arrows-v' },
  { type: 'pageBreak', icon: 'pi-file' },
];

/** Page sizes in mm (portrait). */
const PAGE_MM: Record<string, [number, number]> = {
  A4: [210, 297], A5: [148, 210], LETTER: [215.9, 279.4], LEGAL: [215.9, 355.6], PASSBOOK: [152, 216],
};
const FONT_CSS: Record<string, string> = {
  SANS: 'Helvetica, Arial, "Nirmala UI", sans-serif',
  SERIF: '"Times New Roman", Times, "Nirmala UI", serif',
  MONO: '"Courier New", Courier, monospace',
};
const MIME_BLOCK = 'application/x-doc-block';
const MIME_MOVE = 'application/x-doc-move';
const MIME_FIELD = 'application/x-doc-field';

const newId = () => Math.random().toString(36).slice(2, 10);

/**
 * The form designer. A form is a page setup plus blocks that flow top to
 * bottom (like a word processor), so long statements page correctly.
 * Blocks are dragged in from the palette and reordered on the page; values
 * (customer name, balance, ...) are dragged or clicked into any text.
 */
@Component({
  selector: 'app-document-designer',
  standalone: true,
  imports: [
    CommonModule, FormsModule, RouterModule, TranslateModule, ButtonComponent, ModalShellComponent,
    ConfirmModalComponent, LoadingSkeletonComponent, TokenPartsPipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './document-designer.component.html',
  styleUrl: './document-designer.component.scss',
})
export class DocumentDesignerComponent implements OnInit, OnDestroy {
  private svc = inject(DocumentTemplatesService);
  private auth = inject(AuthService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private sanitizer = inject(DomSanitizer);
  private toast = inject(MessageService);
  private translate = inject(TranslateService);
  private cdr = inject(ChangeDetectorRef);

  readonly palette = PALETTE;
  readonly icons = DOC_TYPE_ICONS;
  readonly sizes = ['A4', 'A5', 'LETTER', 'LEGAL', 'PASSBOOK', 'CUSTOM'];
  readonly fonts = ['SANS', 'SERIF', 'MONO'];
  readonly aligns: ('left' | 'center' | 'right' | 'justify')[] = ['left', 'center', 'right', 'justify'];
  readonly fontCss = FONT_CSS;
  readonly isPlatform = !this.auth.getUserProfile()?.bankId;
  readonly canCreate = this.auth.hasPermission('document-templates', 'create');

  loading = true;
  saving = false;
  dirty = false;

  template: DocumentTemplate | null = null;
  isNew = false;
  editable = false;
  name = '';
  description = '';
  documentType = '';
  layout: DocumentLayout = { page: null as unknown as PageSetup, blocks: [] };

  catalog: DocumentCatalog | null = null;
  groups: FieldGroupView[] = [];
  tableSources: { key: string; label: string; fields: (CatalogField & { name: string })[] }[] = [];
  /** Field key → its name in the reader's language, for canvas chips. */
  labels: Record<string, string> = {};

  leftTab: 'BLOCKS' | 'VALUES' = 'BLOCKS';
  valueSearch = '';
  insertFormat = '';
  openGroups = new Set<string>();
  selectedId: string | null = null;
  dropIndex: number | null = null;
  private lastField: HTMLInputElement | HTMLTextAreaElement | null = null;

  // Preview
  previewUrl: SafeResourceUrl | null = null;
  private previewRaw: string | null = null;
  previewOpen = false;
  previewLoading = false;

  // Leave / copy
  confirmLeave = false;
  copyOpen = false;
  copyName = '';
  copying = false;

  ngOnInit() {
    this.svc.catalog().subscribe({
      next: (cat) => {
        this.catalog = cat;
        const id = this.route.snapshot.paramMap.get('id');
        if (!id || id === 'new') this.startNew();
        else this.loadForm(id);
      },
      error: (e) => this.fail(e),
    });
  }

  ngOnDestroy() {
    this.revokePreview();
  }

  @HostListener('window:beforeunload', ['$event'])
  beforeUnload(e: BeforeUnloadEvent) {
    if (this.dirty) e.preventDefault();
  }

  private startNew() {
    const q = this.route.snapshot.queryParamMap;
    const type = q.get('type') ?? '';
    if (!this.catalog?.types.some((t) => t.type === type)) {
      this.router.navigate(['/document-templates']);
      return;
    }
    this.isNew = true;
    this.editable = this.canCreate;
    this.name = (q.get('name') ?? '').slice(0, 120);
    this.documentType = type;
    this.layout = {
      page: {
        size: 'A4', orientation: 'portrait', margins: { top: 15, right: 15, bottom: 15, left: 15 },
        font: 'SANS', fontSize: 10, color: '#1e293b', accentColor: '#1e3a8a',
        watermark: null, repeatHeader: null, footer: this.translate.instant('DOCS.DESIGNER.DEFAULT_FOOTER'), showPageNumbers: true,
      },
      blocks: [
        { id: newId(), type: 'heading', text: '{{bank.name}}', level: 1, style: { align: 'center' } },
        { id: newId(), type: 'text', text: '{{branch.name}} · {{branch.address}}', style: { align: 'center', fontSize: 9 } },
        { id: newId(), type: 'divider', thickness: 1 },
      ],
    };
    this.prepareCatalog();
    this.dirty = true;
    this.loading = false;
    this.cdr.markForCheck();
  }

  private loadForm(id: string) {
    this.svc.get(id).subscribe({
      next: (t) => {
        this.template = t;
        this.editable = t.editable && this.auth.hasPermission('document-templates', 'update');
        this.name = t.name;
        this.description = t.description ?? '';
        this.documentType = t.documentType;
        this.layout = JSON.parse(JSON.stringify(t.layout));
        for (const b of this.layout.blocks) if (!b.id) b.id = newId();
        this.prepareCatalog();
        this.dirty = false;
        this.loading = false;
        this.cdr.markForCheck();
      },
      error: (e) => {
        this.fail(e);
        this.router.navigate(['/document-templates']);
      },
    });
  }

  /** Values this kind of document can use, named in the reader's language. */
  private prepareCatalog() {
    const cat = this.catalog!;
    const info = cat.types.find((t) => t.type === this.documentType)!;
    const named = (f: CatalogField) => ({ ...f, name: this.fieldName(f) });
    this.groups = cat.groups
      .filter((g) => info.groups.includes(g.key))
      .map((g) => ({ key: g.key, label: this.groupName(g.key, g.label), fields: g.fields.map(named) }));
    this.tableSources = cat.tables
      .filter((t) => info.tables.includes(t.key))
      .map((t) => ({ key: t.key, label: this.groupName(t.key, t.label), fields: t.fields.map(named) }));
    this.labels = {};
    for (const g of [...this.groups, ...this.tableSources]) for (const f of g.fields) this.labels[f.key] = f.name;
    this.openGroups = new Set(this.groups.slice(0, 3).map((g) => g.key));
  }

  private fieldName(f: CatalogField): string {
    const key = 'DOCS.F.' + f.key.replace(/\./g, '_');
    const v = this.translate.instant(key);
    return v === key ? f.label : v;
  }

  private groupName(key: string, fallback: string): string {
    const k = 'DOCS.G.' + key;
    const v = this.translate.instant(k);
    return v === k ? fallback : v;
  }

  typeLabel(): string {
    const key = 'DOCS.TYPE.' + this.documentType;
    const v = this.translate.instant(key);
    return v === key ? this.documentType : v;
  }

  get selected(): LayoutBlock | null {
    return this.layout.blocks.find((b) => b.id === this.selectedId) ?? null;
  }

  get filteredGroups(): FieldGroupView[] {
    const q = this.valueSearch.trim().toLowerCase();
    if (!q) return this.groups;
    return this.groups
      .map((g) => ({ ...g, fields: g.fields.filter((f) => f.name.toLowerCase().includes(q) || f.key.toLowerCase().includes(q)) }))
      .filter((g) => g.fields.length);
  }

  /** Table row values for the selected table block. */
  get rowFields(): (CatalogField & { name: string })[] {
    const b = this.selected;
    return this.tableSources.find((t) => t.key === b?.source)?.fields ?? [];
  }

  toggleGroup(key: string) {
    if (this.openGroups.has(key)) this.openGroups.delete(key);
    else this.openGroups.add(key);
  }

  // ── Page look on the canvas ──────────────────────────────────────────
  get pageMm(): [number, number] {
    const p = this.layout.page;
    const [w, h] = p.size === 'CUSTOM' ? [p.widthMm ?? 210, p.heightMm ?? 297] : PAGE_MM[p.size] ?? PAGE_MM['A4'];
    return p.orientation === 'landscape' ? [Math.max(w, h), Math.min(w, h)] : [Math.min(w, h), Math.max(w, h)];
  }
  /** Canvas pixels per mm (sheet drawn 680px wide for portrait A4). */
  get scale(): number {
    return Math.min(3.2, 680 / this.pageMm[0]) || 3.2;
  }
  get sheetWidth(): number { return this.pageMm[0] * this.scale; }
  get sheetMinHeight(): number { return this.pageMm[1] * this.scale; }
  /** pt → canvas px. 1pt = 0.3528 mm. */
  pt(n: number | undefined, dflt?: number): number {
    return (n ?? dflt ?? this.layout.page.fontSize) * 0.3528 * this.scale;
  }
  headingSize(b: LayoutBlock): number {
    return this.pt(b.style?.fontSize ?? (b.level === 1 ? 18 : b.level === 3 ? 11 : 14));
  }

  // ── Blocks ───────────────────────────────────────────────────────────
  makeBlock(type: BlockType): LayoutBlock {
    const id = newId();
    const t = (k: string) => this.translate.instant('DOCS.DESIGNER.SAMPLE.' + k);
    switch (type) {
      case 'heading': return { id, type, text: t('HEADING'), level: 2, style: { align: 'center' } };
      case 'text': return { id, type, text: t('TEXT') };
      case 'box': return { id, type, text: t('BOX'), style: { background: '#f1f5f9', borderColor: '#cbd5e1' } };
      case 'fields': {
        const first = this.groups.find((g) => g.key === 'account') ?? this.groups.find((g) => g.key === 'customer') ?? this.groups[0];
        const items = (first?.fields ?? []).slice(0, 4).map((f) => ({ label: f.name, value: `{{${f.key}}}` }));
        return { id, type, columns: 2, items };
      }
      case 'table': {
        const src = this.tableSources[0];
        const columns: TableColumn[] = (src?.fields ?? []).slice(0, 5).map((f) => ({
          header: f.name, value: `{{${f.key}}}`, align: /amount|money|number/.test(f.kind) ? 'right' : 'left',
        }));
        return { id, type, source: src?.key ?? 'transactions', columns, zebra: true, totals: null, emptyText: t('EMPTY') };
      }
      case 'columns': return { id, type, left: t('LEFT'), right: t('RIGHT') };
      case 'signature': return { id, type, items: [t('SIGN_1'), t('SIGN_2')] };
      case 'divider': return { id, type, thickness: 0.75 };
      case 'spacer': return { id, type, height: 8 };
      default: return { id, type: 'pageBreak' };
    }
  }

  canUse(type: BlockType): boolean {
    return type !== 'table' || this.tableSources.length > 0;
  }

  addBlock(type: BlockType, at?: number) {
    if (!this.editable || !this.canUse(type)) return;
    const b = this.makeBlock(type);
    const i = at ?? (this.selected ? this.layout.blocks.indexOf(this.selected) + 1 : this.layout.blocks.length);
    this.layout.blocks.splice(i, 0, b);
    this.selectedId = b.id;
    this.touch();
  }

  select(b: LayoutBlock, e?: Event) {
    e?.stopPropagation();
    this.selectedId = b.id;
    this.lastField = null;
  }

  clearSelection() {
    this.selectedId = null;
    this.lastField = null;
  }

  move(b: LayoutBlock, dir: -1 | 1, e?: Event) {
    e?.stopPropagation();
    const i = this.layout.blocks.indexOf(b);
    const j = i + dir;
    if (!this.editable || j < 0 || j >= this.layout.blocks.length) return;
    [this.layout.blocks[i], this.layout.blocks[j]] = [this.layout.blocks[j], this.layout.blocks[i]];
    this.touch();
  }

  duplicate(b: LayoutBlock, e?: Event) {
    e?.stopPropagation();
    if (!this.editable) return;
    const copy: LayoutBlock = { ...JSON.parse(JSON.stringify(b)), id: newId() };
    this.layout.blocks.splice(this.layout.blocks.indexOf(b) + 1, 0, copy);
    this.selectedId = copy.id;
    this.touch();
  }

  remove(b: LayoutBlock, e?: Event) {
    e?.stopPropagation();
    if (!this.editable) return;
    this.layout.blocks = this.layout.blocks.filter((x) => x !== b);
    if (this.selectedId === b.id) this.selectedId = null;
    this.touch();
  }

  touch() {
    this.dirty = true;
    this.cdr.markForCheck();
  }

  style(b: LayoutBlock) {
    if (!b.style) b.style = {};
    return b.style;
  }

  // Fields / signature / table rows
  addItem(b: LayoutBlock) {
    b.items = [...(b.items ?? []), { label: this.translate.instant('DOCS.DESIGNER.NEW_LABEL'), value: '' }];
    this.touch();
  }
  removeItem(b: LayoutBlock, i: number) {
    b.items = (b.items as unknown[]).filter((_, k) => k !== i);
    this.touch();
  }
  addSignature(b: LayoutBlock) {
    b.items = [...(b.items ?? []), this.translate.instant('DOCS.DESIGNER.SAMPLE.SIGN_1')];
    this.touch();
  }
  setSignature(b: LayoutBlock, i: number, v: string) {
    (b.items as string[])[i] = v;
    this.touch();
  }
  addColumn(b: LayoutBlock, key?: string) {
    const f = this.rowFields.find((x) => x.key === key);
    const col: TableColumn = f
      ? { header: f.name, value: `{{${f.key}}}`, align: /amount|money|number/.test(f.kind) ? 'right' : 'left' }
      : { header: this.translate.instant('DOCS.DESIGNER.NEW_COLUMN'), value: '', align: 'left' };
    b.columns = [...(b.columns ?? []), col];
    if (b.totals) b.totals = [...b.totals, ''];
    this.touch();
  }
  removeColumn(b: LayoutBlock, i: number) {
    b.columns = (b.columns as TableColumn[]).filter((_, k) => k !== i);
    if (b.totals) b.totals = b.totals.filter((_, k) => k !== i);
    this.touch();
  }
  moveColumn(b: LayoutBlock, i: number, dir: -1 | 1) {
    const cols = b.columns as TableColumn[];
    const j = i + dir;
    if (j < 0 || j >= cols.length) return;
    [cols[i], cols[j]] = [cols[j], cols[i]];
    if (b.totals) [b.totals[i], b.totals[j]] = [b.totals[j], b.totals[i]];
    this.touch();
  }
  toggleTotals(b: LayoutBlock, on: boolean) {
    b.totals = on ? (b.columns as TableColumn[]).map(() => '') : null;
    this.touch();
  }
  setTotal(b: LayoutBlock, i: number, v: string) {
    b.totals![i] = v;
    this.touch();
  }
  changeSource(b: LayoutBlock, source: string) {
    b.source = source;
    const src = this.tableSources.find((t) => t.key === source);
    b.columns = (src?.fields ?? []).slice(0, 5).map((f) => ({
      header: f.name, value: `{{${f.key}}}`, align: /amount|money|number/.test(f.kind) ? 'right' : 'left',
    }));
    b.totals = null;
    this.touch();
  }

  // ── Values (tokens) ──────────────────────────────────────────────────
  token(key: string): string {
    return `{{${key}${this.insertFormat ? ' | ' + this.insertFormat : ''}}}`;
  }

  /** Remember the text box the user is typing in, so a clicked value lands there. */
  onFocusIn(e: Event) {
    const el = e.target as HTMLElement;
    if ((el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) && el.dataset['tokens'] === '1') this.lastField = el;
  }

  insertValue(f: CatalogField & { name: string }) {
    if (!this.editable) return;
    const tok = this.token(f.key);
    const el = this.lastField;
    if (el && document.body.contains(el) && !el.disabled) {
      const s = el.selectionStart ?? el.value.length;
      const end = el.selectionEnd ?? s;
      el.value = el.value.slice(0, s) + tok + el.value.slice(end);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.focus();
      el.setSelectionRange(s + tok.length, s + tok.length);
      return;
    }
    // Nothing chosen to type in: put it on the page as a labelled line.
    this.addFieldLine(f);
  }

  private addFieldLine(f: CatalogField & { name: string }, at?: number) {
    const sel = this.selected;
    if (at === undefined && sel?.type === 'fields') {
      sel.items = [...(sel.items ?? []), { label: f.name, value: this.token(f.key) }];
      this.touch();
      return;
    }
    const b: LayoutBlock = { id: newId(), type: 'fields', columns: 2, items: [{ label: f.name, value: this.token(f.key) }] };
    const i = at ?? (sel ? this.layout.blocks.indexOf(sel) + 1 : this.layout.blocks.length);
    this.layout.blocks.splice(i, 0, b);
    this.selectedId = b.id;
    this.touch();
  }

  // ── Drag and drop ────────────────────────────────────────────────────
  dragPalette(e: DragEvent, type: BlockType) {
    if (!this.editable || !this.canUse(type)) { e.preventDefault(); return; }
    e.dataTransfer!.setData(MIME_BLOCK, type);
    e.dataTransfer!.effectAllowed = 'copy';
  }

  dragField(e: DragEvent, f: CatalogField) {
    // text/plain lets the browser drop it straight into any text box.
    e.dataTransfer!.setData('text/plain', this.token(f.key));
    e.dataTransfer!.setData(MIME_FIELD, f.key);
    e.dataTransfer!.effectAllowed = 'copy';
  }

  dragBlock(e: DragEvent, b: LayoutBlock) {
    if (!this.editable) { e.preventDefault(); return; }
    e.dataTransfer!.setData(MIME_MOVE, b.id);
    e.dataTransfer!.effectAllowed = 'move';
  }

  private accepts(e: DragEvent): boolean {
    const t = e.dataTransfer?.types ?? [];
    return this.editable && (t.includes(MIME_BLOCK) || t.includes(MIME_MOVE) || t.includes(MIME_FIELD));
  }

  overBlock(e: DragEvent, index: number) {
    if (!this.accepts(e)) return;
    e.preventDefault();
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const at = e.clientY < r.top + r.height / 2 ? index : index + 1;
    if (this.dropIndex !== at) {
      this.dropIndex = at;
      this.cdr.markForCheck();
    }
  }

  overSheet(e: DragEvent) {
    if (!this.accepts(e)) return;
    e.preventDefault();
    if ((e.target as HTMLElement).dataset['sheet'] === '1' && this.dropIndex === null) {
      this.dropIndex = this.layout.blocks.length;
      this.cdr.markForCheck();
    }
  }

  leaveSheet(e: DragEvent) {
    const to = e.relatedTarget as Node | null;
    if (!to || !(e.currentTarget as HTMLElement).contains(to)) {
      this.dropIndex = null;
      this.cdr.markForCheck();
    }
  }

  drop(e: DragEvent) {
    if (!this.accepts(e)) return;
    e.preventDefault();
    const at = this.dropIndex ?? this.layout.blocks.length;
    this.dropIndex = null;
    const dt = e.dataTransfer!;
    const move = dt.getData(MIME_MOVE);
    const type = dt.getData(MIME_BLOCK) as BlockType;
    const field = dt.getData(MIME_FIELD);
    if (move) {
      const from = this.layout.blocks.findIndex((b) => b.id === move);
      if (from < 0) return;
      const [b] = this.layout.blocks.splice(from, 1);
      this.layout.blocks.splice(at > from ? at - 1 : at, 0, b);
      this.selectedId = b.id;
      this.touch();
    } else if (type) {
      this.addBlock(type, at);
    } else if (field) {
      const f = [...this.groups.flatMap((g) => g.fields)].find((x) => x.key === field);
      if (f) this.addFieldLine(f, at);
    }
  }

  // ── Preview / save ───────────────────────────────────────────────────
  preview() {
    this.revokePreview();
    this.previewOpen = true;
    this.previewLoading = true;
    this.svc.previewLayout(this.documentType, this.layout).subscribe({
      next: (blob) => {
        this.previewRaw = URL.createObjectURL(blob);
        this.previewUrl = this.sanitizer.bypassSecurityTrustResourceUrl(this.previewRaw);
        this.previewLoading = false;
        this.cdr.markForCheck();
      },
      error: async (e) => {
        this.previewLoading = false;
        this.previewOpen = false;
        this.fail(await blobError(e));
      },
    });
  }

  closePreview() {
    this.previewOpen = false;
    this.revokePreview();
  }

  private revokePreview() {
    if (this.previewRaw) URL.revokeObjectURL(this.previewRaw);
    this.previewRaw = null;
    this.previewUrl = null;
  }

  get canSave(): boolean {
    return this.editable && this.dirty && !this.saving && this.name.trim().length >= 3;
  }

  save() {
    if (!this.canSave) return;
    this.saving = true;
    const body = { name: this.name.trim(), description: this.description.trim() || undefined, layout: this.layout };
    const req = this.isNew
      ? this.svc.create({ ...body, documentType: this.documentType })
      : this.svc.update(this.template!.id, { ...body, description: this.description.trim() });
    req.subscribe({
      next: (t) => {
        this.saving = false;
        this.dirty = false;
        this.toast.add({ severity: 'success', summary: this.translate.instant('DOCS.DESIGNER.SAVED') });
        if (this.isNew) {
          this.isNew = false;
          this.template = t;
          this.router.navigate(['/document-templates', t.id], { replaceUrl: true });
        } else {
          this.template = t;
        }
        this.cdr.markForCheck();
      },
      error: (e) => {
        this.saving = false;
        this.fail(e);
      },
    });
  }

  back() {
    if (this.dirty && this.editable) this.confirmLeave = true;
    else this.router.navigate(['/document-templates']);
  }

  leave() {
    this.dirty = false;
    this.confirmLeave = false;
    this.router.navigate(['/document-templates']);
  }

  askCopy() {
    this.copyName = this.translate.instant('DOCS.LIST.COPY_NAME', { name: this.name }).slice(0, 120);
    this.copyOpen = true;
  }

  doCopy() {
    if (!this.template || this.copyName.trim().length < 3) return;
    this.copying = true;
    this.svc.copy(this.template.id, this.copyName.trim()).subscribe({
      next: (t) => {
        this.copying = false;
        this.copyOpen = false;
        this.toast.add({ severity: 'success', summary: this.translate.instant('DOCS.LIST.COPIED') });
        this.loading = true;
        this.selectedId = null;
        this.router.navigate(['/document-templates', t.id], { replaceUrl: true }).then(() => this.loadForm(t.id));
      },
      error: (e) => {
        this.copying = false;
        this.fail(e);
      },
    });
  }

  trackBlock = (_: number, b: LayoutBlock) => b.id;
  trackIndex = (i: number) => i;

  private fail(e: unknown) {
    this.toast.add({ severity: 'error', summary: this.translate.instant('COMMON.TOAST.ERROR'), detail: extractErrorMessage(e) });
    this.cdr.markForCheck();
  }
}
