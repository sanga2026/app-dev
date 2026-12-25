import { PdfPreviewService } from '../../../shared/services/pdf-preview.service';
import {
  ChangeDetectionStrategy, ChangeDetectorRef, Component, ElementRef, HostListener, OnDestroy, OnInit, ViewChild, inject,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { ImageCropComponent } from './image-crop/image-crop.component';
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
import { FormulaError, FormulaScope, evaluateFormula, parseFormula } from '../formula';
import { Calculation } from '../../../shared/services/document-templates.service';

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
  { type: 'image', icon: 'pi-image' },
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
const ROW_KEY = /\{\{\s*row\.(\w+)/;

/** Buttons under the formula box: what they type, and their tooltip. */
const CALC_OPS = [
  { label: '+', insert: ' + ', hint: 'DOCS.CALC.OP_ADD' },
  { label: '−', insert: ' - ', hint: 'DOCS.CALC.OP_SUB' },
  { label: '×', insert: ' * ', hint: 'DOCS.CALC.OP_MUL' },
  { label: '÷', insert: ' / ', hint: 'DOCS.CALC.OP_DIV' },
  { label: '( )', insert: '()', hint: 'DOCS.CALC.OP_BRACKETS' },
  { label: 'sum', insert: 'sum()', hint: 'DOCS.CALC.OP_SUM' },
  { label: 'min', insert: 'min()', hint: 'DOCS.CALC.OP_MIN' },
  { label: 'max', insert: 'max()', hint: 'DOCS.CALC.OP_MAX' },
  { label: 'avg', insert: 'avg()', hint: 'DOCS.CALC.OP_AVG' },
  { label: 'count', insert: 'count()', hint: 'DOCS.CALC.OP_COUNT' },
  { label: 'round', insert: 'round(, 2)', hint: 'DOCS.CALC.OP_ROUND' },
  { label: 'if', insert: 'if(, , )', hint: 'DOCS.CALC.OP_IF' },
];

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
    ConfirmModalComponent, LoadingSkeletonComponent, TokenPartsPipe, ImageCropComponent,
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
  private pdf = inject(PdfPreviewService);
  private toast = inject(MessageService);
  private translate = inject(TranslateService);
  private cdr = inject(ChangeDetectorRef);

  readonly palette = PALETTE;
  readonly icons = DOC_TYPE_ICONS;
  readonly sizes = ['A4', 'A5', 'LETTER', 'LEGAL', 'PASSBOOK', 'CUSTOM'];
  readonly fonts = ['SANS', 'SERIF', 'MONO'];
  readonly imageFits: ('contain' | 'cover' | 'stretch')[] = ['contain', 'cover', 'stretch'];

  // ── Pictures ──────────────────────────────────────────────────────────
  @ViewChild('imageFile') imageFile?: ElementRef<HTMLInputElement>;
  cropOpen = false;
  cropSrc: string | null = null;
  private imageTarget: LayoutBlock | null = null;

  /** Blocks that hold text (and so take a text style, bold, italic, underline). */
  hasText(b: LayoutBlock): boolean {
    return !['divider', 'spacer', 'image', 'pageBreak'].includes(b.type);
  }

  pickImage(b: LayoutBlock) {
    if (!this.editable) return;
    this.imageTarget = b;
    const input = this.imageFile?.nativeElement;
    if (!input) return;
    input.value = '';
    input.click();
  }

  onImageFile(e: Event) {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!this.imageTarget && this.selected?.type === 'image') this.imageTarget = this.selected;
    if (!file || !this.imageTarget) return;
    if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) {
      this.toast.add({ severity: 'warn', summary: this.translate.instant('DOCS.IMAGE.BAD_TYPE') });
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      this.toast.add({ severity: 'warn', summary: this.translate.instant('DOCS.IMAGE.FILE_TOO_BIG') });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      this.cropSrc = String(reader.result);
      this.cropOpen = true;
      this.cdr.markForCheck();
    };
    reader.readAsDataURL(file);
  }

  openCrop(b: LayoutBlock) {
    if (!this.editable || !b.src) return;
    this.imageTarget = b;
    this.cropSrc = b.src;
    this.cropOpen = true;
  }

  cropDone(dataUrl: string) {
    const b = this.imageTarget;
    if (!b) return;
    b.src = dataUrl;
    // A new picture takes the frame's shape: height follows the width.
    const img = new Image();
    img.onload = () => {
      const st = this.style(b);
      const wMm = ((st.width ?? 100) / 100) * (this.pageMm[0] - this.layout.page.margins.left - this.layout.page.margins.right);
      if (b.fit !== 'stretch' && img.naturalWidth) b.height = Math.max(5, Math.min(250, Math.round((wMm * img.naturalHeight) / img.naturalWidth)));
      this.touch();
    };
    img.src = dataUrl;
    this.touch();
  }

  imageObjectPosition(b: LayoutBlock): string {
    const a = b.style?.align;
    return `${a === 'center' ? 'center' : a === 'right' ? 'right' : 'left'} center`;
  }

  // ── Snap guides ───────────────────────────────────────────────────────
  /** Lines shown while moving a block: where it lines up with others (mm). */
  guides: { v: number[]; h: number[] } | null = null;

  /** Edges and centres of the other blocks on the page, in mm from the page corner. */
  private otherRects(sheet: HTMLElement, exclude: HTMLElement | null) {
    const sr = sheet.getBoundingClientRect();
    const k = this.scale;
    return [...sheet.querySelectorAll<HTMLElement>('.block-wrap')]
      .filter((el) => el !== exclude && !(exclude && (exclude.contains(el) || el.contains(exclude))))
      .map((el) => {
        const r = el.getBoundingClientRect();
        const l = (r.left - sr.left) / k, t = (r.top - sr.top) / k, w = r.width / k, h = r.height / k;
        return { l, t, r: l + w, b: t + h, cx: l + w / 2, cy: t + h / 2 };
      })
      .filter((r) => r.r - r.l > 1 && r.b - r.t > 1);
  }

  /**
   * Pulls a block at (x, y) of size w × h onto the nearest line it can share
   * with the page margins or another block: same left, right or centre, the
   * same top, bottom or middle, or just below / beside it.
   */
  private snapToOthers(x: number, y: number, w: number, h: number, others: ReturnType<DocumentDesignerComponent['otherRects']>) {
    const tol = 6 / this.scale;
    const gap = 2;
    const [pw, ph] = this.pageMm;
    const m = this.layout.page.margins;
    const xs = [m.left, pw - m.right, pw / 2];
    const ys = [m.top, ph - m.bottom];
    for (const o of others) {
      xs.push(o.l, o.r, o.cx, o.r + gap, o.l - gap);
      ys.push(o.t, o.b, o.cy, o.b + gap, o.t - gap);
    }
    const best = (pos: number, size: number, targets: number[]) => {
      let r = { d: tol, shift: 0, line: NaN };
      for (const t of targets) {
        for (const a of [pos, pos + size / 2, pos + size]) {
          const d = Math.abs(a - t);
          if (d < r.d) r = { d, shift: t - a, line: t };
        }
      }
      return r;
    };
    const bx = best(x, w, xs);
    const by = best(y, h, ys);
    return {
      x: x + bx.shift, y: y + by.shift,
      v: Number.isNaN(bx.line) ? [] : [bx.line],
      h: Number.isNaN(by.line) ? [] : [by.line],
    };
  }
  readonly aligns: ('left' | 'center' | 'right' | 'justify')[] = ['left', 'center', 'right', 'justify'];
  readonly places: ('left' | 'center' | 'right')[] = ['left', 'center', 'right'];
  readonly calcOps = CALC_OPS;
  readonly pinPages = ['first', 'all', 'rest', 'last'] as const;
  readonly corners = [
    { key: 'TL', icon: 'pi-arrow-up-left' },
    { key: 'TR', icon: 'pi-arrow-up-right' },
    { key: 'BL', icon: 'pi-arrow-down-left' },
    { key: 'BR', icon: 'pi-arrow-down-right' },
  ];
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

  // Resizing a block by its handle / moving a pinned block
  resizing = false;
  pinMoving: string | null = null;
  pinGuide: { x: number; y: number } | null = null;

  // Calculations
  calcOpen = false;
  calcEditing: Calculation | null = null;
  calcDraft: { label: string; formula: string; format: string | null } = { label: '', formula: '', format: null };
  calcSearch = '';
  private sampleValues: Record<string, unknown> = {};
  private sampleTables: Record<string, Record<string, unknown>[]> = {};

  // Leave / copy
  confirmLeave = false;
  copyOpen = false;
  copyName = '';
  copying = false;

  /** Footer page number as it will print on page 1 of 1. */
  get pageNumberPreview(): string {
    const t = this.layout?.page?.pageNumberText;
    return t ? t.replace(/\{page\}/g, '1').replace(/\{pages\}/g, '1') : this.translate.instant('DOCS.DESIGNER.PAGE_X_OF_Y');
  }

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
    this.resetHistory();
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
        this.resetHistory();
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
    this.sampleValues = {};
    for (const g of cat.groups) for (const f of g.fields) this.sampleValues[f.key] = f.sample;
    this.sampleTables = {};
    for (const t of cat.tables) this.sampleTables[t.key] = t.sampleRows ?? [];
    this.refreshLabels();
    // Every group starts closed; searching opens the matching ones.
    this.openGroups = new Set<string>();
  }

  /** Chip names for every value and calculation (a new object, so the pipe re-runs). */
  private refreshLabels() {
    const labels: Record<string, string> = {};
    for (const g of [...this.groups, ...this.tableSources]) for (const f of g.fields) labels[f.key] = f.name;
    for (const c of this.layout.calcs ?? []) labels['calc.' + c.key] = '= ' + c.label;
    this.labels = labels;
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
  /** Gap between blocks that share a line (3 mm, as printed). */
  get gapPx(): number { return 3 * this.scale; }
  blockWidth(b: LayoutBlock): string {
    const w = b.style?.width;
    return !w || w >= 100 ? '100%' : `calc(${w}% - ${this.gapPx}px)`;
  }
  /** Line widths and corners are in pt. */
  ptPx(n: number | undefined): number {
    return (n ?? 0) * 0.3528 * this.scale;
  }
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
      case 'image': return { id, type, src: '', height: 25, fit: 'contain', style: { width: 30 } };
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
    // A new picture asks for its file straight away.
    if (type === 'image') setTimeout(() => this.pickImage(b));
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
    this.recordStep();
    this.cdr.markForCheck();
  }

  // ── Undo / redo ───────────────────────────────────────────────────────
  private undoStack: string[] = [];
  private redoStack: string[] = [];
  /** The design as it was after the last recorded change. */
  private lastSnap = '';
  private lastChangeAt = 0;
  private lastEditBox: EventTarget | null = null;
  private static readonly MAX_STEPS = 100;

  get canUndo(): boolean { return this.editable && this.undoStack.length > 0; }
  get canRedo(): boolean { return this.editable && this.redoStack.length > 0; }

  private snapshot(): string {
    return JSON.stringify({ layout: this.layout, name: this.name, description: this.description });
  }

  /** Starts the history afresh (after the form loads). */
  private resetHistory() {
    this.undoStack = [];
    this.redoStack = [];
    this.lastSnap = this.snapshot();
  }

  /**
   * One click is one step. A drag, a slider, or typing in the same box
   * without a pause counts as one step, so undo doesn't go letter by letter.
   */
  private recordStep() {
    if (!this.lastSnap) return;
    const now = this.snapshot();
    if (now === this.lastSnap) return;
    const t = Date.now();
    const el = document.activeElement as HTMLInputElement | null;
    const typing = !!el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !['checkbox', 'radio', 'color', 'file'].includes(el.type)));
    const sameGesture = (this.resizing || (typing && el === this.lastEditBox)) && t - this.lastChangeAt < 1200;
    if (!sameGesture) {
      this.undoStack.push(this.lastSnap);
      if (this.undoStack.length > DocumentDesignerComponent.MAX_STEPS) this.undoStack.shift();
    }
    this.redoStack = [];
    this.lastSnap = now;
    this.lastChangeAt = t;
    this.lastEditBox = typing ? el : null;
  }

  private restore(snap: string) {
    const v = JSON.parse(snap);
    this.layout = v.layout;
    this.name = v.name;
    this.description = v.description;
    this.lastSnap = snap;
    this.lastChangeAt = 0;
    this.lastEditBox = null;
    if (this.selectedId && !this.layout.blocks.some((b) => b.id === this.selectedId)) this.selectedId = null;
    this.guides = null;
    this.pinGuide = null;
    this.dirty = true;
    this.cdr.markForCheck();
  }

  undo() {
    if (!this.canUndo) return;
    this.redoStack.push(this.snapshot());
    this.restore(this.undoStack.pop()!);
  }

  redo() {
    if (!this.canRedo) return;
    this.undoStack.push(this.snapshot());
    this.restore(this.redoStack.pop()!);
  }

  /** Ctrl+Z / Ctrl+Y (and Ctrl+Shift+Z). Inside a text box the box's own undo is used. */
  @HostListener('document:keydown', ['$event'])
  onUndoKeys(e: KeyboardEvent) {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k !== 'z' && k !== 'y') return;
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && (t as HTMLInputElement).type !== 'checkbox') || t.isContentEditable)) return;
    e.preventDefault();
    if (k === 'y' || e.shiftKey) this.redo();
    else this.undo();
  }

  style(b: LayoutBlock) {
    if (!b.style) b.style = {};
    return b.style;
  }

  // ── Size and place ───────────────────────────────────────────────────
  setWidth(b: LayoutBlock, v: number) {
    const w = Math.round(Number(v) / 5) * 5;
    this.style(b).width = w >= 100 ? undefined : Math.max(10, w);
    if (!this.style(b).width) { this.style(b).place = undefined; }
    this.touch();
  }

  canInline(b: LayoutBlock): boolean {
    return this.layout.blocks.indexOf(b) > 0 && b.type !== 'pageBreak';
  }

  /** Drag the handle on the right edge of the selected block to change its width. */
  startResize(e: PointerEvent, b: LayoutBlock) {
    if (!this.editable) return;
    e.preventDefault();
    e.stopPropagation();
    const el = (e.target as HTMLElement).closest('.block-wrap') as HTMLElement | null;
    const flow = el?.parentElement;
    if (!el || !flow) return;
    const left = el.getBoundingClientRect().left;
    const pinned = !!b.style?.pin;
    const full = pinned ? this.contentPx : flow.clientWidth;
    this.resizing = true;
    const moveTo = (ev: PointerEvent) => {
      const pct = ((ev.clientX - left + (pinned ? 0 : this.gapPx)) / full) * 100;
      const w = Math.min(100, Math.max(10, Math.round(pct / 5) * 5));
      if ((b.style?.width ?? 100) !== w) {
        this.style(b).width = w >= 100 ? undefined : w;
        this.touch();
      }
    };
    const up = () => {
      this.resizing = false;
      window.removeEventListener('pointermove', moveTo);
      window.removeEventListener('pointerup', up);
      this.cdr.markForCheck();
    };
    window.addEventListener('pointermove', moveTo);
    window.addEventListener('pointerup', up);
  }

  // ── Pinned anywhere on the page ──────────────────────────────────────
  /** Width of the printable area (inside the margins), in canvas px. */
  get contentPx(): number {
    const m = this.layout.page.margins;
    return (this.pageMm[0] - m.left - m.right) * this.scale;
  }
  pinWidthPx(b: LayoutBlock): number {
    const w = ((b.style?.width ?? 100) / 100) * this.contentPx;
    return Math.max(20, Math.min(w, this.sheetWidth - (b.style?.pin?.x ?? 0) * this.scale));
  }

  /**
   * Drag a block by its grip to any spot: it leaves the top-to-bottom flow and
   * stays pinned there (mm from the page corner). It snaps to the margins.
   */
  startPin(e: PointerEvent, b: LayoutBlock) {
    if (!this.editable || b.type === 'pageBreak') return;
    e.preventDefault();
    e.stopPropagation();
    const wrap = (e.target as HTMLElement).closest('.block-wrap') as HTMLElement | null;
    const sheet = wrap?.closest('.sheet') as HTMLElement | null;
    if (!wrap || !sheet) return;
    const sr = sheet.getBoundingClientRect();
    const br = wrap.getBoundingClientRect();
    const offX = e.clientX - br.left;
    const offY = e.clientY - br.top;
    const [sx, sy] = [e.clientX, e.clientY];
    const [pw, ph] = this.pageMm;
    let started = !!b.style?.pin;
    const others = this.otherRects(sheet, wrap);
    this.resizing = true;
    this.selectedId = b.id;
    this.cdr.detectChanges();
    const move = (ev: PointerEvent) => {
      if (!started) {
        if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 5) return;
        started = true;
        // A full-width block can't sit in a corner: start it at 40%.
        if (!b.style?.width) this.style(b).width = 40;
      }
      const el = sheet.querySelector(`[data-testid="block-${this.layout.blocks.indexOf(b)}"]`) as HTMLElement | null;
      const wMm = (el?.offsetWidth ?? br.width) / this.scale;
      const hMm = (el?.offsetHeight ?? br.height) / this.scale;
      let x = (ev.clientX - sr.left - offX) / this.scale;
      let y = (ev.clientY - sr.top - offY) / this.scale;
      const sn = this.snapToOthers(x, y, wMm, hMm, others);
      this.guides = { v: sn.v, h: sn.h };
      x = Math.round(Math.min(Math.max(0, sn.x), Math.max(0, pw - wMm)) * 2) / 2;
      y = Math.round(Math.min(Math.max(0, sn.y), Math.max(0, ph - hMm)) * 2) / 2;
      const st = this.style(b);
      if (st.pin) { st.pin.x = x; st.pin.y = y; } else st.pin = { x, y, pages: 'first' };
      st.inline = undefined;
      this.pinMoving = b.id;
      this.pinGuide = { x, y };
      this.touch();
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      this.resizing = false;
      this.pinMoving = null;
      this.pinGuide = null;
      this.guides = null;
      this.cdr.markForCheck();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  /** Pin a block so its grabbed point lands under the pointer (mm from the page corner). */
  /** Where a dragged block would land (mm), lined up with the others. */
  private dropSpot(b: LayoutBlock, sheet: HTMLElement, clientX: number, clientY: number) {
    const g = this.grab?.id === b.id ? this.grab : { offX: 0, offY: 0, w: 0, h: 0 };
    const sr = sheet.getBoundingClientRect();
    const [pw, ph] = this.pageMm;
    const width = b.style?.pin || b.style?.width ? (b.style?.width ?? 100) : 40;
    const wMm = Math.max(20, (width / 100) * this.contentPx) / this.scale;
    const hMm = (g.h || 20) / this.scale;
    const el = sheet.querySelector(`[data-testid="block-${this.layout.blocks.indexOf(b)}"]`) as HTMLElement | null;
    const sn = this.snapToOthers((clientX - sr.left - g.offX) / this.scale, (clientY - sr.top - g.offY) / this.scale, wMm, hMm, this.otherRects(sheet, el));
    return {
      x: Math.round(Math.min(Math.max(0, sn.x), Math.max(0, pw - wMm)) * 2) / 2,
      y: Math.round(Math.min(Math.max(0, sn.y), Math.max(0, ph - hMm)) * 2) / 2,
      v: sn.v, h: sn.h,
    };
  }

  private placeAt(b: LayoutBlock, sheet: HTMLElement, clientX: number, clientY: number) {
    const { x, y } = this.dropSpot(b, sheet, clientX, clientY);
    const st = this.style(b);
    if (!st.pin && !st.width) st.width = 40;
    this.guides = null;
    this.pinGuide = null;
    if (st.pin) { st.pin.x = x; st.pin.y = y; } else st.pin = { x, y, pages: 'first' };
    st.inline = undefined;
    this.grab = null;
    this.selectedId = b.id;
    this.touch();
  }

  /** Pinned blocks move by dragging anywhere on them, not only the grip. */
  pinnedPointerDown(e: PointerEvent, b: LayoutBlock) {
    if ((e.target as HTMLElement).closest('button, .resize-handle, .tool-grip')) return;
    this.startPin(e, b);
  }

  /** Back into the top-to-bottom flow. */
  unpin(b: LayoutBlock, e?: Event) {
    e?.stopPropagation();
    if (!this.editable || !b.style) return;
    b.style.pin = undefined;
    this.touch();
  }

  /** Put a pinned block in a corner, inside the margins. */
  snapCorner(b: LayoutBlock, corner: string) {
    const pin = b.style?.pin;
    if (!pin) return;
    const el = document.querySelector(`[data-testid="block-${this.layout.blocks.indexOf(b)}"]`) as HTMLElement | null;
    const wMm = (el?.offsetWidth ?? 0) / this.scale;
    const hMm = (el?.offsetHeight ?? 0) / this.scale;
    const [pw, ph] = this.pageMm;
    const m = this.layout.page.margins;
    pin.x = Math.round((corner.endsWith('R') ? Math.max(0, pw - m.right - wMm) : m.left) * 2) / 2;
    pin.y = Math.round((corner.startsWith('B') ? Math.max(0, ph - m.bottom - hMm) : m.top) * 2) / 2;
    this.touch();
  }

  /** Values a block can depend on for "Print only when". */
  get showIfGroups(): FieldGroupView[] {
    const calcs = (this.layout.calcs ?? []).map((c) => this.calcField(c));
    return calcs.length
      ? [{ key: 'calc', label: this.translate.instant('DOCS.CALC.TITLE'), fields: calcs }, ...this.groups]
      : this.groups;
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
    if (b.source === 'custom') b.rows = (b.rows ?? []).map((r) => [...r, '']);
    const f = key === '__blank' ? undefined : this.rowFields.find((x) => x.key === key);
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
    if (b.rows) b.rows = b.rows.map((r) => r.filter((_, k) => k !== i));
    this.touch();
  }
  moveColumn(b: LayoutBlock, i: number, dir: -1 | 1) {
    const cols = b.columns as TableColumn[];
    const j = i + dir;
    if (j < 0 || j >= cols.length) return;
    [cols[i], cols[j]] = [cols[j], cols[i]];
    if (b.totals) [b.totals[i], b.totals[j]] = [b.totals[j], b.totals[i]];
    for (const r of b.rows ?? []) [r[i], r[j]] = [r[j], r[i]];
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
    if (source === 'custom') {
      const t = (k: string) => this.translate.instant('DOCS.DESIGNER.SAMPLE.' + k);
      b.columns = [
        { header: t('OWN_COL_1'), value: '', align: 'left' },
        { header: t('OWN_COL_2'), value: '', align: 'right' },
      ];
      b.rows = [['', '']];
      b.totals = null;
      this.touch();
      return;
    }
    b.rows = undefined;
    const src = this.tableSources.find((t) => t.key === source);
    b.columns = (src?.fields ?? []).slice(0, 5).map((f) => ({
      header: f.name, value: `{{${f.key}}}`, align: /amount|money|number/.test(f.kind) ? 'right' : 'left',
    }));
    b.totals = null;
    this.touch();
  }

  addRow(b: LayoutBlock) {
    b.rows = [...(b.rows ?? []), (b.columns as TableColumn[]).map(() => '')];
    this.touch();
  }
  removeRow(b: LayoutBlock, i: number) {
    b.rows = (b.rows ?? []).filter((_, k) => k !== i);
    this.touch();
  }
  setCell(b: LayoutBlock, r: number, c: number, v: string) {
    b.rows![r][c] = v;
    this.touch();
  }
  /** The row value a column shows, e.g. "credit" for {{row.credit}}. */
  rowKey(value: string | undefined): string | null {
    return ROW_KEY.exec(value ?? '')?.[1] ?? null;
  }
  /** Σ: the column's total in the total line. */
  sumColumn(b: LayoutBlock, k: number) {
    const key = this.rowKey((b.columns as TableColumn[])[k]?.value);
    if (!key || !b.totals) return;
    const kind = this.rowFields.find((f) => f.key === 'row.' + key)?.kind;
    b.totals[k] = `{{= sum(row.${key}) | ${kind === 'amount' ? 'amount' : 'number'}}}`;
    this.touch();
  }

  // ── Calculations ─────────────────────────────────────────────────────
  calcField(c: Calculation): CatalogField & { name: string } {
    return { key: 'calc.' + c.key, label: c.label, kind: 'number', name: c.label };
  }

  openCalc(c?: Calculation) {
    if (!this.editable) return;
    this.calcEditing = c ?? null;
    this.calcDraft = { label: c?.label ?? '', formula: c?.formula ?? '', format: c?.format ?? null };
    this.calcSearch = '';
    this.calcOpen = true;
  }

  /** Values to click into a formula: this form's values, table columns, other calculations. */
  get calcValueGroups(): FieldGroupView[] {
    const q = this.calcSearch.trim().toLowerCase();
    const numeric = (f: CatalogField) => /amount|number|percent/.test(f.kind);
    const tables: FieldGroupView[] = this.tableSources.map((t) => ({
      key: 'tbl-' + t.key,
      label: t.label,
      fields: t.fields.filter(numeric).map((f) => ({ ...f, key: t.key + '.' + f.key.slice(4) })),
    }));
    const calcs = (this.layout.calcs ?? []).filter((c) => c.key !== this.calcEditing?.key).map((c) => this.calcField(c));
    const all: FieldGroupView[] = [
      ...(calcs.length ? [{ key: 'calc', label: this.translate.instant('DOCS.CALC.TITLE'), fields: calcs }] : []),
      ...this.groups.map((g) => ({ ...g, fields: q ? g.fields : g.fields.filter(numeric) })),
      ...tables,
    ];
    return all
      .map((g) => ({ ...g, fields: q ? g.fields.filter((f) => f.name.toLowerCase().includes(q) || f.key.toLowerCase().includes(q)) : g.fields }))
      .filter((g) => g.fields.length);
  }

  insertFormula(el: HTMLTextAreaElement, text: string) {
    const s = el.selectionStart ?? el.value.length;
    const e = el.selectionEnd ?? s;
    el.value = el.value.slice(0, s) + text + el.value.slice(e);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    // Inside "sum()" or "round(, 2)", put the cursor where the value goes.
    const inside = text.indexOf('(');
    const at = inside >= 0 && text.endsWith(')') ? s + inside + 1 : s + text.length;
    el.focus();
    el.setSelectionRange(at, at);
  }

  private sampleScope(depth = 0): FormulaScope {
    return {
      value: (key) => {
        if (key.startsWith('calc.')) {
          const c = (this.layout.calcs ?? []).find((x) => x.key === key.slice(5));
          return c && depth < 8 ? evaluateFormula(c.formula, this.sampleScope(depth + 1)) : 0;
        }
        return this.sampleValues[key];
      },
      column: (key) => {
        const [t, f, extra] = key.split('.');
        if (extra !== undefined) return undefined;
        if (t === 'row') return (this.sampleTables[this.tableSources[0]?.key] ?? []).map((r) => r[f]);
        const rows = this.sampleTables[t];
        return rows ? rows.map((r) => r[f]) : undefined;
      },
    };
  }

  /** The formula's result with the sample values, or why it can't be read. */
  get calcPreview(): { text: string; error: string } {
    const src = this.calcDraft.formula.trim();
    if (!src) return { text: '', error: this.translate.instant('DOCS.CALC.ERR_EMPTY') };
    try {
      parseFormula(src);
    } catch (e) {
      return { text: '', error: this.translate.instant('DOCS.CALC.ERR_SYNTAX', { detail: e instanceof FormulaError ? e.message : String(e) }) };
    }
    const known = (key: string) =>
      key.startsWith('calc.') ? (this.layout.calcs ?? []).some((c) => c.key === key.slice(5) && c.key !== this.calcEditing?.key)
        : key in this.sampleValues || this.sampleScope().column(key) !== undefined;
    const refs = src.match(/[A-Za-z_][\w]*(?:\.[A-Za-z_][\w]*)+/g) ?? [];
    const unknown = refs.find((r) => !known(r));
    if (unknown) return { text: '', error: this.translate.instant('DOCS.CALC.ERR_UNKNOWN', { name: unknown }) };
    const v = evaluateFormula(src, this.sampleScope());
    if (v === null) return { text: '', error: this.translate.instant('DOCS.CALC.ERR_EMPTY') };
    return { text: this.formatSample(v, this.calcDraft.format), error: '' };
  }

  private formatSample(v: number, fmt: string | null): string {
    const two = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    switch (fmt) {
      case 'amount': return two(v);
      case 'money': return '₹ ' + two(v);
      case 'percent': return v.toFixed(2) + '%';
      case 'number': return v.toLocaleString('en-IN');
      default: return v.toLocaleString('en-IN', { maximumFractionDigits: 2 });
    }
  }

  saveCalc() {
    const label = this.calcDraft.label.trim().slice(0, 80);
    if (!label || this.calcPreview.error) return;
    const calcs = [...(this.layout.calcs ?? [])];
    if (this.calcEditing) {
      const i = calcs.findIndex((c) => c.key === this.calcEditing!.key);
      calcs[i] = { ...calcs[i], label, formula: this.calcDraft.formula.trim(), format: this.calcDraft.format };
    } else {
      const base = label
        .normalize('NFKD').replace(/[^A-Za-z0-9 ]/g, '').trim()
        .split(/\s+/).map((w, i) => (i ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : w.toLowerCase())).join('') || 'calc';
      let key = /^[A-Za-z]/.test(base) ? base.slice(0, 30) : 'calc' + base.slice(0, 26);
      for (let n = 2; calcs.some((c) => c.key === key); n++) key = key.replace(/\d*$/, '') + n;
      calcs.push({ key, label, formula: this.calcDraft.formula.trim(), format: this.calcDraft.format });
    }
    this.layout.calcs = calcs;
    this.calcOpen = false;
    this.refreshLabels();
    this.touch();
  }

  removeCalc() {
    if (!this.calcEditing) return;
    this.layout.calcs = (this.layout.calcs ?? []).filter((c) => c.key !== this.calcEditing!.key);
    this.calcOpen = false;
    this.refreshLabels();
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

  /** Where the block was grabbed (px from its top-left), for placing it on drop. */
  private grab: { id: string; offX: number; offY: number; w: number; h: number } | null = null;

  dragBlock(e: DragEvent, b: LayoutBlock) {
    if (!this.editable) { e.preventDefault(); return; }
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    this.grab = { id: b.id, offX: e.clientX - r.left, offY: e.clientY - r.top, w: r.width, h: r.height };
    e.dataTransfer!.setData(MIME_MOVE, b.id);
    (e.currentTarget as HTMLElement).addEventListener('dragend', () => {
      this.guides = null;
      this.pinGuide = null;
      this.cdr.markForCheck();
    }, { once: true });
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
    // Moving a block over empty page: it will be placed right there, so no
    // "goes at the end" line.
    if (e.dataTransfer?.types.includes(MIME_MOVE) && !(e.target as HTMLElement).closest('.block-wrap')) {
      if (this.dropIndex !== null) this.dropIndex = null;
      const b = this.layout.blocks.find((x) => x.id === this.grab?.id);
      const sheet = (e.target as HTMLElement).closest('.sheet') as HTMLElement | null;
      if (b && sheet) {
        const spot = this.dropSpot(b, sheet, e.clientX, e.clientY);
        this.guides = { v: spot.v, h: spot.h };
        this.pinGuide = { x: spot.x, y: spot.y };
      }
      this.cdr.markForCheck();
      return;
    }
    if (this.guides) { this.guides = null; this.pinGuide = null; }
    if ((e.target as HTMLElement).dataset['sheet'] === '1' && this.dropIndex === null) {
      this.dropIndex = this.layout.blocks.length;
      this.cdr.markForCheck();
    }
  }

  leaveSheet(e: DragEvent) {
    const to = e.relatedTarget as Node | null;
    if (!to || !(e.currentTarget as HTMLElement).contains(to)) {
      this.dropIndex = null;
      this.guides = null;
      this.pinGuide = null;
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
      // Dropped on an empty part of the page (not onto another block): it
      // stays exactly where it was let go, like the grip does.
      const sheet = (e.target as HTMLElement).closest('.sheet') as HTMLElement | null;
      const onBlock = (e.target as HTMLElement).closest('.block-wrap');
      if (sheet && !onBlock) {
        this.placeAt(this.layout.blocks[from], sheet, e.clientX, e.clientY);
        return;
      }
      const [b] = this.layout.blocks.splice(from, 1);
      this.layout.blocks.splice(at > from ? at - 1 : at, 0, b);
      this.selectedId = b.id;
      this.touch();
    } else if (type) {
      this.addBlock(type, at);
    } else if (field) {
      const f = [...this.groups.flatMap((g) => g.fields), ...(this.layout.calcs ?? []).map((c) => this.calcField(c))].find((x) => x.key === field);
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
        // The sample opens in the app's shared preview (Download / Print in its top bar).
        this.previewLoading = false;
        this.previewOpen = false;
        this.pdf.open(blob, sampleFileName(this.name, String(this.documentType || 'form')), this.name || undefined);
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

/** A sample PDF's file name from the form's name: "Account statement (copy)" → "account-statement-copy-sample.pdf". */
function sampleFileName(name: string, fallback: string): string {
  const base = (name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || fallback.toLowerCase().replace(/_/g, '-');
  return `${base}-sample.pdf`;
}
