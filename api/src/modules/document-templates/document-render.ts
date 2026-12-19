import PDFDocument from 'pdfkit';
import * as fs from 'fs';
import { Block, DocumentLayout, PageSetup, TableBlock, BlockStyle, Align, CUSTOM_ROWS } from './document-layout';
import { DocumentContext, fieldKind } from './document-catalog';
import { FormulaScope, evaluateFormula } from './document-formula';

/**
 * Prints one form: a DocumentLayout filled from a DocumentContext → PDF bytes.
 *
 * Tokens: `{{group.field}}` or `{{group.field | format}}`. Formats: amount,
 * money (with the currency sign), words (amount in words), date, number,
 * percent, upper, lower. Without a format a value prints the way its
 * catalogue kind says (amounts with two decimals, dates as 16 Dec 2026).
 *
 * Kannada / Hindi text and the ₹ sign need a Unicode font. Each text block
 * picks one by its script:
 *  - DOCUMENT_FONT_KANNADA_FILE     for Kannada (e.g. Noto Sans Kannada)
 *  - DOCUMENT_FONT_DEVANAGARI_FILE  for Hindi / Marathi (e.g. Noto Sans Devanagari)
 *  - DOCUMENT_FONT_FILE             one font for everything (e.g. Nirmala UI)
 * Each has _BOLD_FILE, and for a .ttc _NAME / _BOLD_NAME. Script fonts win
 * over the general one. Text no font can print is replaced (₹ → Rs., others
 * → ?) so the PDF never shows broken glyph boxes. See deploy/DEPLOY.md.
 */

const MM = 72 / 25.4;
const mm = (v: number) => v * MM;

const SIZES: Record<string, [number, number]> = {
  A4: [595.28, 841.89],
  A5: [419.53, 595.28],
  LETTER: [612, 792],
  LEGAL: [612, 1008],
  // An Indian bank passbook page is about 6 × 8.5 inches.
  PASSBOOK: [432, 612],
};

const STD_FONTS = {
  SANS: { r: 'Helvetica', b: 'Helvetica-Bold', i: 'Helvetica-Oblique', bi: 'Helvetica-BoldOblique' },
  SERIF: { r: 'Times-Roman', b: 'Times-Bold', i: 'Times-Italic', bi: 'Times-BoldItalic' },
  MONO: { r: 'Courier', b: 'Courier-Bold', i: 'Courier-Oblique', bi: 'Courier-BoldOblique' },
};

/** Characters the 14 built-in PDF fonts can print (WinAnsi). */
const NEEDS_UNICODE = /[^\x00-\xFF–—‘’“”•…€]/;

interface UnicodeFont { regular: { file: string; name?: string }; bold?: { file: string; name?: string } }
type FontRole = 'GENERAL' | 'KANNADA' | 'DEVANAGARI';
const FONT_ENV: Record<FontRole, string> = { GENERAL: 'DOCUMENT_FONT', KANNADA: 'DOCUMENT_FONT_KANNADA', DEVANAGARI: 'DOCUMENT_FONT_DEVANAGARI' };
const KANNADA = /[\u0C80-\u0CFF]/;
const DEVANAGARI = /[\u0900-\u097F]/;

function loadFont(prefix: string): UnicodeFont | undefined {
  const file = process.env[`${prefix}_FILE`];
  if (!file || !fs.existsSync(file)) return undefined;
  const boldName = process.env[`${prefix}_BOLD_NAME`];
  const boldFile = process.env[`${prefix}_BOLD_FILE`] || (boldName ? file : undefined);
  return {
    regular: { file, name: process.env[`${prefix}_NAME`] || undefined },
    bold: boldFile && fs.existsSync(boldFile) ? { file: boldFile, name: boldName || undefined } : undefined,
  };
}

let fontCache: Partial<Record<FontRole, UnicodeFont>> | undefined;
/** The Unicode fonts this server has, read once from the environment. */
export function unicodeFonts(): Partial<Record<FontRole, UnicodeFont>> {
  if (fontCache) return fontCache;
  fontCache = {};
  for (const role of Object.keys(FONT_ENV) as FontRole[]) {
    const f = loadFont(FONT_ENV[role]);
    if (f) fontCache[role] = f;
  }
  return fontCache;
}
/** For tests: read the environment again. */
export function resetFontCache() {
  fontCache = undefined;
}

/** Which registered font can print this text, or null if none. */
function pickFont(text: string, have: Partial<Record<FontRole, unknown>>): FontRole | null {
  if (KANNADA.test(text)) return have.KANNADA ? 'KANNADA' : have.GENERAL ? 'GENERAL' : null;
  if (DEVANAGARI.test(text)) return have.DEVANAGARI ? 'DEVANAGARI' : have.GENERAL ? 'GENERAL' : null;
  return have.GENERAL ? 'GENERAL' : have.KANNADA ? 'KANNADA' : have.DEVANAGARI ? 'DEVANAGARI' : null;
}

// ── Values ────────────────────────────────────────────────────────────────

function isEmpty(v: unknown) {
  return v === null || v === undefined || v === '';
}
function fmtAmount(v: unknown): string {
  if (isEmpty(v)) return '';
  const n = Number(v);
  if (!Number.isFinite(n)) return String(v);
  return n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function fmtDate(v: unknown): string {
  if (isEmpty(v)) return '';
  const d = new Date(String(v));
  if (isNaN(d.getTime())) return String(v);
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
function twoDigits(n: number): string {
  return n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? '-' + ONES[n % 10] : '');
}
function threeDigits(n: number): string {
  const h = Math.floor(n / 100);
  const r = n % 100;
  return [h ? ONES[h] + ' Hundred' : '', r ? twoDigits(r) : ''].filter(Boolean).join(' ');
}
/** Indian numbering: crore, lakh, thousand. */
export function amountInWords(v: unknown): string {
  if (isEmpty(v)) return '';
  const n = Math.abs(Number(v));
  if (!Number.isFinite(n)) return String(v);
  let rupees = Math.floor(n);
  const paise = Math.round((n - rupees) * 100);
  const parts: string[] = [];
  const crore = Math.floor(rupees / 10000000); rupees %= 10000000;
  const lakh = Math.floor(rupees / 100000); rupees %= 100000;
  const thousand = Math.floor(rupees / 1000); rupees %= 1000;
  if (crore) parts.push(threeDigits(crore) + ' Crore');
  if (lakh) parts.push(twoDigits(lakh) + ' Lakh');
  if (thousand) parts.push(twoDigits(thousand) + ' Thousand');
  if (rupees) parts.push(threeDigits(rupees));
  const words = 'Rupees ' + (parts.join(' ') || 'Zero');
  return (paise ? `${words} and ${twoDigits(paise)} Paise` : words) + ' Only';
}

function formatValue(key: string, v: unknown, fmt: string | undefined, hasUnicode: boolean): string {
  const kind = fmt ? undefined : fieldKind(key);
  switch (fmt ?? kind) {
    case 'amount': return fmtAmount(v);
    case 'money': return isEmpty(v) ? '' : `${hasUnicode ? '₹' : 'Rs.'} ${fmtAmount(v)}`;
    case 'words': return amountInWords(v);
    case 'date': return fmtDate(v);
    case 'number': return isEmpty(v) ? '' : Number(v).toLocaleString('en-IN');
    case 'percent': return isEmpty(v) ? '' : `${Number(v).toFixed(2)}%`;
    case 'upper': return isEmpty(v) ? '' : String(v).toUpperCase();
    case 'lower': return isEmpty(v) ? '' : String(v).toLowerCase();
    case 'calc': return isEmpty(v) ? '' : Number(v).toLocaleString('en-IN', { maximumFractionDigits: 2 });
    default: return isEmpty(v) ? '' : String(v);
  }
}

/** {{group.field | format}}, {{calc.name}} or a formula {{= a + b | amount}}. */
const TOKEN = /\{\{\s*(=[^}|]*|[A-Za-z][\w.]*)\s*(?:\|\s*([a-z]+)\s*)?\}\}/g;

type Row = Record<string, unknown>;

/** What a formula can see: the form's values, the current row, and every table. */
export function formulaScope(ctx: DocumentContext, row?: Row, tableRows?: Row[], depth = 0): FormulaScope {
  return {
    value: (key) => lookup(key, ctx, row, tableRows, depth),
    column: (key) => {
      const parts = key.split('.');
      if (parts.length !== 2) return undefined;
      if (parts[0] === 'row') return !row && tableRows ? tableRows.map((r) => r[parts[1]]) : undefined;
      const rows = ctx.tables[parts[0]];
      return rows ? rows.map((r) => r[parts[1]]) : undefined;
    },
  };
}

function lookup(key: string, ctx: DocumentContext, row?: Row, tableRows?: Row[], depth = 0): unknown {
  if (key.startsWith('row.')) return row ? row[key.slice(4)] : '';
  if (key.startsWith('calc.')) {
    const c = ctx.calcs?.[key.slice(5)];
    if (!c || depth > 8) return '';
    return evaluateFormula(c.formula, formulaScope(ctx, row, tableRows, depth + 1)) ?? '';
  }
  return ctx.values[key];
}

export function fillTokens(
  text: string,
  ctx: DocumentContext,
  row?: Row,
  extra?: Record<string, unknown>,
  tableRows?: Row[],
): string {
  const hasUnicode = Object.keys(unicodeFonts()).length > 0;
  return (text ?? '').replace(TOKEN, (_m, key: string, fmt?: string) => {
    if (key.startsWith('=')) {
      const v = evaluateFormula(key.slice(1), formulaScope(ctx, row, tableRows));
      return formatValue('', v, fmt ?? 'calc', hasUnicode);
    }
    let v: unknown;
    if (extra && key in extra) v = extra[key];
    else v = lookup(key, ctx, row, tableRows);
    if (key.startsWith('calc.')) return formatValue(key, v, fmt ?? ctx.calcs?.[key.slice(5)]?.format ?? 'calc', hasUnicode);
    return formatValue(key, v, fmt, hasUnicode);
  });
}

/** Whether a value counts as "has something" (for Print only when). */
function hasValue(key: string, ctx: DocumentContext): boolean {
  const v = lookup(key, ctx);
  if (isEmpty(v)) return false;
  const n = Number(v);
  return !(typeof v === 'number' || (/^-?[\d.]+$/.test(String(v)) && Number.isFinite(n))) || n !== 0;
}

// ── Drawing ───────────────────────────────────────────────────────────────

export function renderDocument(
  layout: DocumentLayout,
  ctx: DocumentContext,
  meta: { title: string },
): Promise<Buffer> {
  const page = layout.page;
  const [w0, h0] = page.size === 'CUSTOM' ? [mm(page.widthMm ?? 210), mm(page.heightMm ?? 297)] : SIZES[page.size] ?? SIZES.A4;
  let [W, H] = page.orientation === 'landscape' ? [Math.max(w0, h0), Math.min(w0, h0)] : [Math.min(w0, h0), Math.max(w0, h0)];
  const margins = { top: mm(page.margins.top), right: mm(page.margins.right), bottom: mm(page.margins.bottom), left: mm(page.margins.left) };
  const fonts = unicodeFonts();
  ctx = { ...ctx, calcs: Object.fromEntries((layout.calcs ?? []).map((c) => [c.key, { formula: c.formula, format: c.format }])) };

  // "End the page after the last block": lay the form out once on a very
  // tall page, then print it on a page exactly that tall.
  if (page.fitToContent) {
    const probe = new Renderer(scratchDoc(W, margins, fonts), page, ctx, fonts, true, () => scratchDoc(W, margins, fonts));
    probe.blocks(layout.blocks);
    const footerRoom = page.footer || page.showPageNumbers ? Math.max(0, 22 - margins.bottom) + 10 : 0;
    H = Math.max(mm(30), Math.ceil(probe.y + margins.bottom + footerRoom + 2), Math.ceil(probe.pinnedBottom(layout.blocks) + 4));
  }

  const doc = new PDFDocument({ size: [W, H], margins, bufferPages: true, info: { Title: meta.title, Producer: 'Banking OS' } });
  registerFonts(doc, fonts);
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const r = new Renderer(doc, page, ctx, fonts, !!page.fitToContent, () => scratchDoc(W, margins, fonts));
  doc.on('pageAdded', () => r.onPageAdded());
  try {
    r.blocks(layout.blocks);
  } catch (e) {
    doc.text(`This form could not be printed: ${(e as Error).message}`);
  }
  r.decorate(layout.blocks);
  doc.end();
  return done;
}

function registerFonts(doc: PDFKit.PDFDocument, fonts: Partial<Record<FontRole, UnicodeFont>>) {
  for (const [role, f] of Object.entries(fonts) as [FontRole, UnicodeFont][]) {
    doc.registerFont('U_' + role, f.regular.file, f.regular.name as any);
    doc.registerFont('UB_' + role, (f.bold ?? f.regular).file, (f.bold ?? f.regular).name as any);
  }
}

/** A page tall enough that nothing breaks: used to measure blocks before drawing. */
const SCRATCH_HEIGHT = 14000;
function scratchDoc(W: number, margins: { top: number; right: number; bottom: number; left: number }, fonts: Partial<Record<FontRole, UnicodeFont>>) {
  const d = new PDFDocument({ size: [W, SCRATCH_HEIGHT], margins, bufferPages: false });
  registerFonts(d, fonts);
  return d;
}

const GAP = mm(3);

class Renderer {
  /** Where the block being drawn sits; narrower than the page inside a row. */
  private left: number;
  private width: number;
  private readonly pageLeft: number;
  private readonly pageWidth: number;
  private measurer?: Renderer;
  /** Drawing pinned blocks: never start a new page. */
  private noBreak = false;
  constructor(
    private readonly doc: PDFKit.PDFDocument,
    private readonly page: PageSetup,
    private readonly ctx: DocumentContext,
    private readonly fonts: Partial<Record<FontRole, UnicodeFont>>,
    /** One page only: page breaks are ignored. */
    private readonly onePage = false,
    private readonly makeScratch?: () => PDFKit.PDFDocument,
  ) {
    this.left = this.pageLeft = doc.page.margins.left;
    this.width = this.pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  }

  get y() {
    return this.doc.y;
  }

  /** Height a block takes at this width, measured on a scratch page. */
  private measure(b: Block, width: number, inner = false): number {
    if (!this.makeScratch) return 0;
    if (!this.measurer) this.measurer = new Renderer(this.makeScratch(), this.page, this.ctx, this.fonts, true);
    const m = this.measurer;
    m.doc.y = m.doc.page.margins.top;
    m.left = m.pageLeft;
    m.width = width;
    if (inner) m.inner(b, b.style ?? {});
    else m.blockAt(b, m.pageLeft, width);
    return m.doc.y - m.doc.page.margins.top;
  }

  /** Lowest point any pinned block reaches (for "end the page after the last block"). */
  pinnedBottom(list: Block[]): number {
    let max = 0;
    for (const b of list) {
      const pin = b.style?.pin;
      if (!pin || !this.shows(b)) continue;
      max = Math.max(max, mm(pin.y) + this.measure(b, this.pinWidth(b)));
    }
    return max;
  }

  private pinWidth(b: Block): number {
    const pin = b.style!.pin!;
    const w = (this.pct(b) / 100) * this.pageWidth;
    return Math.max(20, Math.min(w, this.doc.page.width - mm(pin.x)));
  }

  private shows(b: Block): boolean {
    const key = b.style?.showIf;
    return !key || hasValue(key, this.ctx);
  }

  private pct(b: Block): number {
    return b.type === 'pageBreak' ? 100 : Math.min(100, Math.max(10, b.style?.width ?? 100));
  }

  /**
   * Lays blocks out top to bottom. A block marked "beside the one before"
   * shares its line when their widths fit, like cells of a row.
   */
  blocks(list: Block[]) {
    let i = 0;
    while (i < list.length) {
      const b = list[i];
      if (!this.shows(b) || b.style?.pin) { i++; continue; }
      const row = [b];
      let used = this.pct(b);
      let j = i + 1;
      while (j < list.length && list[j].style?.inline && list[j].type !== 'pageBreak' && b.type !== 'pageBreak') {
        if (!this.shows(list[j]) || list[j].style?.pin) { j++; continue; }
        const w = this.pct(list[j]);
        if (used + w > 100.5) break;
        row.push(list[j]);
        used += w;
        j++;
      }
      if (row.length === 1 && used >= 100) this.blockAt(b, this.pageLeft, this.pageWidth);
      else this.row(row, used);
      i = j;
    }
  }

  private row(row: Block[], used: number) {
    const n = row.length;
    const widths = row.map((b) => (this.pct(b) / 100) * this.pageWidth - (GAP * (n - 1)) / n);
    const total = widths.reduce((a, w) => a + w, 0) + GAP * (n - 1);
    const place = row[0].style?.place;
    let x = this.pageLeft + (used < 100 && place === 'center' ? (this.pageWidth - total) / 2 : used < 100 && place === 'right' ? this.pageWidth - total : 0);
    const room = this.doc.page.height - this.doc.page.margins.top - this.doc.page.margins.bottom;
    const tallest = Math.max(...row.map((b, k) => this.measure(b, widths[k])));
    if (tallest < room) this.ensure(tallest);
    const y0 = this.doc.y;
    let bottom = y0;
    const startPage = this.pageIndex();
    row.forEach((b, k) => {
      if (this.pageIndex() !== startPage) this.doc.switchToPage(startPage);
      this.doc.y = y0;
      this.blockAt(b, x, widths[k]);
      bottom = Math.max(bottom, this.doc.y);
      x += widths[k] + GAP;
    });
    this.doc.y = bottom;
  }

  private pageIndex() {
    const r = this.doc.bufferedPageRange?.();
    return r ? r.start + r.count - 1 : 0;
  }

  /** One block in a given column: spacing, fill, border, then its content. */
  private blockAt(b: Block, x: number, width: number) {
    const s: BlockStyle = b.style ?? {};
    if (b.type === 'pageBreak') {
      if (!this.onePage) this.doc.addPage();
      return;
    }
    const [l0, w0] = [this.left, this.width];
    this.doc.y += mm(s.marginTop ?? 0);
    const deco = b.type !== 'box' && (!!s.background || !!s.borderColor || !!s.padding);
    if (deco) {
      const pad = mm(s.padding ?? 2);
      const h = this.measure(b, width - pad * 2, true) + pad * 2;
      const room = this.doc.page.height - this.doc.page.margins.top - this.doc.page.margins.bottom;
      if (h < room) {
        this.ensure(h);
        const y = this.doc.y;
        const r = s.radius ?? 0;
        if (s.background) this.doc.save().roundedRect(x, y, width, h, r).fillColor(s.background).fill().restore();
        if (s.borderColor && (s.borderWidth ?? 0.75) > 0) {
          this.doc.save().roundedRect(x, y, width, h, r).lineWidth(s.borderWidth ?? 0.75).strokeColor(s.borderColor).stroke().restore();
        }
        this.left = x + pad;
        this.width = width - pad * 2;
        this.doc.y = y + pad;
        this.inner(b, s);
        this.doc.y = Math.max(this.doc.y, y + h - pad) + pad;
      } else {
        this.left = x;
        this.width = width;
        this.inner(b, s);
      }
    } else {
      this.left = x;
      this.width = width;
      this.inner(b, s);
    }
    this.left = l0;
    this.width = w0;
    this.doc.y += mm(s.marginBottom ?? 0);
  }

  private get bottom() {
    return this.doc.page.height - this.doc.page.margins.bottom;
  }

  /** Chooses a font that can print this text, then sets size and colour. */
  private font(text: string, o: { bold?: boolean; italic?: boolean; size?: number; color?: string } = {}) {
    const fam = STD_FONTS[(this.blockFont ?? this.page.font) as keyof typeof STD_FONTS] ?? STD_FONTS.SANS;
    const role = NEEDS_UNICODE.test(text) ? pickFont(text, this.fonts) : null;
    this.cur = { role, std: o.bold && o.italic ? fam.bi : o.bold ? fam.b : o.italic ? fam.i : fam.r, uni: role ? (o.bold ? 'UB_' : 'U_') + role : '' };
    this.doc.font(role ? this.cur.uni : this.cur.std);
    this.doc.fontSize(o.size ?? this.page.fontSize).fillColor(o.color ?? this.page.color);
  }

  /** The font chosen by the last font() call. */
  private cur: { role: FontRole | null; std: string; uni: string } = { role: null, std: 'Helvetica', uni: '' };

  /**
   * Draws text in the font chosen by font(). If that Unicode font lacks some
   * characters (an older Noto Kannada has no English letters, for example),
   * those stretches are drawn in the built-in font instead of as boxes.
   */
  private write(t: string, x: number, y: number, opts: PDFKit.Mixins.TextOptions) {
    if (this.underline) opts = { ...opts, underline: true };
    if (!this.cur.role || !NEEDS_UNICODE.test(t) && this.covers(this.cur.uni, t)) {
      this.doc.text(t, x, y, opts);
      return;
    }
    // Each character goes to the first font that has it: the chosen one, the
    // other Unicode fonts (a Hindi word inside Kannada text), then built-in.
    const bold = this.cur.uni.startsWith('UB_');
    const order = [this.cur.uni, ...Object.keys(this.fonts).map((r) => (bold ? 'UB_' : 'U_') + r).filter((n) => n !== this.cur.uni)];
    const runs: { text: string; font: string }[] = [];
    for (const ch of t) {
      const font = /\s/.test(ch) && runs.length
        ? runs[runs.length - 1].font
        : order.find((n) => this.covers(n, ch)) ?? this.cur.std;
      const last = runs[runs.length - 1];
      if (last && last.font === font) last.text += ch;
      else runs.push({ text: ch, font });
    }
    if (runs.length === 1) {
      this.doc.font(runs[0].font);
      this.doc.text(runs[0].font === this.cur.std ? this.plain(t) : t, x, y, opts);
    } else {
      runs.forEach((r, i) => {
        this.doc.font(r.font);
        const o = { ...opts, continued: i < runs.length - 1 };
        const text = r.font === this.cur.std ? this.plain(r.text) : r.text;
        if (i === 0) this.doc.text(text, x, y, o);
        else this.doc.text(text, o);
      });
    }
    this.doc.font(this.cur.uni);
  }

  /** Built-in fonts can't print ₹ or Indian scripts. */
  private plain(t: string) {
    return t.replace(/₹/g, 'Rs.').replace(new RegExp(NEEDS_UNICODE.source, 'g'), '?');
  }

  private glyphs = new Map<string, { hasGlyphForCodePoint(cp: number): boolean } | null>();
  /** Whether a registered font has a glyph for every character of the text. */
  private covers(fontName: string, text: string): boolean {
    if (!this.glyphs.has(fontName)) {
      const prev = (this.doc as any)._font;
      let f: any = null;
      try {
        this.doc.font(fontName);
        f = (this.doc as any)._font?.font ?? null;
      } catch {
        f = null;
      }
      (this.doc as any)._font = prev;
      this.glyphs.set(fontName, typeof f?.hasGlyphForCodePoint === 'function' ? f : null);
    }
    const f = this.glyphs.get(fontName);
    if (!f) return false;
    for (const ch of text) if (!/\s/.test(ch) && !f.hasGlyphForCodePoint(ch.codePointAt(0)!)) return false;
    return true;
  }

  /** Without a Unicode font, keep the PDF readable instead of printing boxes. */
  private safe(text: string): string {
    if (!NEEDS_UNICODE.test(text) || pickFont(text, this.fonts)) return text;
    return text.replace(/₹/g, 'Rs.').replace(new RegExp(NEEDS_UNICODE.source, 'g'), '?');
  }

  private fill(text: string, row?: Record<string, unknown>, tableRows?: Record<string, unknown>[]) {
    return this.safe(fillTokens(text, this.ctx, row, undefined, tableRows));
  }

  private ensure(h: number) {
    if (this.doc.y + h > this.bottom && !this.onePage && !this.noBreak) this.doc.addPage();
  }

  onPageAdded() {
    if (this.page.restTopMargin != null) {
      this.doc.page.margins.top = mm(this.page.restTopMargin);
      this.doc.y = this.doc.page.margins.top;
    }
    const header = this.page.repeatHeader;
    if (!header) return;
    const t = this.fill(header);
    this.font(t, { size: Math.max(6, this.page.fontSize - 2), color: '#64748b' });
    this.write(t, this.left, this.doc.page.margins.top, { width: this.width, align: 'left' });
    const y = this.doc.y + 3;
    this.doc.moveTo(this.left, y).lineTo(this.left + this.width, y).lineWidth(0.5).strokeColor('#cbd5e1').stroke();
    this.doc.y = y + 8;
  }

  /** A block's own content, at this.left / this.width. */
  /** Text style and underline of the block being drawn. */
  private blockFont?: string;
  private underline = false;

  private inner(b: Block, s: BlockStyle) {
    const prev = [this.blockFont, this.underline] as const;
    this.blockFont = s.font;
    this.underline = !!s.underline;
    try {
      this.innerBody(b, s);
    } finally {
      [this.blockFont, this.underline] = prev;
    }
  }

  private images = new Map<string, Buffer | null>();
  /** The picture's bytes, only for real PNG or JPEG files. */
  private imageBytes(src: string): Buffer | null {
    if (!src) return null;
    if (!this.images.has(src)) {
      let buf: Buffer | null = null;
      const m = /^data:image\/(png|jpeg);base64,(.+)$/.exec(src);
      if (m) {
        buf = Buffer.from(m[2], 'base64');
        const png = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
        const jpg = buf[0] === 0xff && buf[1] === 0xd8;
        if (!(m[1] === 'png' ? png : jpg)) buf = null;
      }
      this.images.set(src, buf);
    }
    return this.images.get(src) ?? null;
  }

  private innerBody(b: Block, s: BlockStyle) {
    switch (b.type) {
      case 'heading': {
        const size = s.fontSize ?? (b.level === 2 ? 13 : b.level === 3 ? 11 : 16);
        const t = this.fill(b.text);
        this.font(t, { bold: s.bold ?? true, italic: s.italic, size, color: s.color ?? this.page.accentColor });
        this.ensure(size * 1.6);
        this.write(t, this.left, this.doc.y, { width: this.width, align: s.align ?? 'left' });
        this.doc.y += 4;
        break;
      }
      case 'text':
        this.paragraph(this.fill(b.text), s, this.left, this.width);
        this.doc.y += 4;
        break;
      case 'box': {
        const t = this.fill(b.text);
        const pad = s.padding != null ? mm(s.padding) : 8;
        const radius = s.radius ?? 4;
        this.font(t, { bold: s.bold, italic: s.italic, size: s.fontSize, color: s.color });
        const h = this.doc.heightOfString(t, { width: this.width - pad * 2, align: s.align ?? 'left' }) + pad * 2;
        this.ensure(h);
        const y = this.doc.y;
        this.doc.save().roundedRect(this.left, y, this.width, h, radius).fillColor(s.background ?? '#f1f5f9').fill().restore();
        if (s.borderColor && (s.borderWidth ?? 0.75) > 0) {
          this.doc.save().roundedRect(this.left, y, this.width, h, radius).lineWidth(s.borderWidth ?? 0.75).strokeColor(s.borderColor).stroke().restore();
        }
        this.font(t, { bold: s.bold, italic: s.italic, size: s.fontSize, color: s.color });
        this.write(t, this.left + pad, y + pad, { width: this.width - pad * 2, align: s.align ?? 'left' });
        this.doc.y = y + h + 6;
        break;
      }
      case 'fields':
        this.fields(b.items, b.columns, s);
        break;
      case 'table':
        this.table(b, s);
        break;
      case 'columns': {
        const gap = 14;
        const half = (this.width - gap) / 2;
        const lt = this.fill(b.left);
        const rt = this.fill(b.right);
        this.font(lt + rt, { bold: s.bold, italic: s.italic, size: s.fontSize, color: s.color });
        const hl = this.doc.heightOfString(lt, { width: half });
        const hr = this.doc.heightOfString(rt, { width: half });
        this.ensure(Math.min(Math.max(hl, hr), 200));
        const y = this.doc.y;
        this.paragraph(lt, { ...s, align: s.align ?? 'left' }, this.left, half);
        const yl = this.doc.y;
        this.doc.y = y;
        this.paragraph(rt, { ...s, align: 'right' }, this.left + half + gap, half);
        this.doc.y = Math.max(yl, this.doc.y) + 4;
        break;
      }
      case 'divider': {
        this.ensure(8);
        const y = this.doc.y + 3;
        this.doc.moveTo(this.left, y).lineTo(this.left + this.width, y).lineWidth(b.thickness ?? 0.75).strokeColor(s.color ?? this.page.accentColor).stroke();
        this.doc.y = y + 6;
        break;
      }
      case 'spacer':
        this.doc.y += mm(b.height);
        break;
      case 'image': {
        const h = mm(b.height ?? 25);
        this.ensure(h);
        const y = this.doc.y;
        const w = this.width;
        const img = this.imageBytes(b.src);
        if (img) {
          const align = s.align === 'center' ? 'center' : s.align === 'right' ? 'right' : undefined;
          this.doc.save();
          if (s.radius) this.doc.roundedRect(this.left, y, w, h, s.radius).clip();
          else this.doc.rect(this.left, y, w, h).clip();
          if (b.opacity != null && b.opacity < 1) this.doc.opacity(b.opacity);
          try {
            if (b.fit === 'cover') this.doc.image(img, this.left, y, { cover: [w, h], align: 'center', valign: 'center' });
            else if (b.fit === 'stretch') this.doc.image(img, this.left, y, { width: w, height: h });
            else this.doc.image(img, this.left, y, { fit: [w, h], align, valign: 'center' });
          } catch {
            // A damaged picture leaves its frame empty instead of failing the whole form.
          }
          this.doc.restore();
        }
        this.doc.y = y + h + 2;
        break;
      }
      case 'signature': {
        const items = b.items.length ? b.items : ['Authorised signatory'];
        this.ensure(60);
        const cell = this.width / items.length;
        const lineY = this.doc.y + 36;
        items.forEach((label, i) => {
          const x = this.left + cell * i;
          this.doc.moveTo(x + 10, lineY).lineTo(x + cell - 10, lineY).lineWidth(0.75).strokeColor('#475569').stroke();
          const t = this.fill(label);
          this.font(t, { size: s.fontSize ?? this.page.fontSize - 1, color: s.color ?? '#475569', bold: s.bold });
          this.write(t, x, lineY + 4, { width: cell, align: 'center' });
        });
        this.doc.y = lineY + 22;
        break;
      }
    }
  }

  private paragraph(t: string, s: BlockStyle, x: number, width: number) {
    this.font(t, { bold: s.bold, italic: s.italic, size: s.fontSize, color: s.color });
    this.ensure((s.fontSize ?? this.page.fontSize) * 1.4);
    this.write(t, x, this.doc.y, { width, align: (s.align ?? 'left') as Align, lineGap: 1.5 });
  }

  private fields(items: { label: string; value: string }[], columns: number, s: BlockStyle) {
    const size = s.fontSize ?? this.page.fontSize;
    const cell = this.width / columns;
    const labelW = cell * 0.42;
    const valueW = cell - labelW - 8;
    for (let i = 0; i < items.length; i += columns) {
      const row = items.slice(i, i + columns).map((it) => ({ label: this.fill(it.label), value: this.fill(it.value) }));
      let h = 0;
      // Measure each part in the font it is drawn in: a Kannada label with an
      // English bold value would otherwise be measured too narrow and overlap.
      for (const c of row) {
        this.font(c.label, { size: size - 0.5, color: '#64748b' });
        h = Math.max(h, this.doc.heightOfString(c.label, { width: labelW }));
        this.font(c.value, { size, bold: s.bold ?? true, color: s.color });
        h = Math.max(h, this.doc.heightOfString(c.value, { width: valueW }));
      }
      this.ensure(h + 4);
      const y = this.doc.y;
      row.forEach((c, k) => {
        const x = this.left + cell * k;
        this.font(c.label, { size: size - 0.5, color: '#64748b' });
        this.write(c.label, x, y, { width: labelW });
        this.font(c.value, { size, bold: s.bold ?? true, color: s.color });
        this.write(c.value, x + labelW + 4, y, { width: valueW });
      });
      this.doc.y = y + h + 4;
    }
    this.doc.y += 2;
  }

  private table(b: TableBlock, s: BlockStyle) {
    const cols = b.columns.length ? b.columns : [{ header: '', value: '' }];
    const fixed = cols.reduce((a, c) => a + (c.width ?? 0), 0);
    const flexCount = cols.filter((c) => !c.width).length;
    const flexShare = flexCount ? Math.max(0, 100 - fixed) / flexCount : 0;
    const totalShare = fixed + flexShare * flexCount || 100;
    const widths = cols.map((c) => ((c.width ?? flexShare) / totalShare) * this.width);
    const size = s.fontSize ?? Math.max(6, this.page.fontSize - 1);
    const pad = 4;
    const custom = b.source === CUSTOM_ROWS;
    const rows = custom ? [] : this.ctx.tables[b.source] ?? [];
    const showHeader = b.showHeader !== false;
    const lineColor = s.borderColor ?? '#e2e8f0';

    const drawRow = (cells: string[], o: { bold?: boolean; color?: string; bg?: string | null; header?: boolean }) => {
      let h = 0;
      cells.forEach((t, i) => {
        this.font(t, { size, bold: o.bold });
        h = Math.max(h, this.doc.heightOfString(t, { width: widths[i] - pad * 2 }));
      });
      h += pad * 2;
      if (this.doc.y + h > this.bottom && !this.onePage && !this.noBreak) {
        this.doc.addPage();
        if (!o.header && showHeader) header();
      }
      const y = this.doc.y;
      if (o.bg) this.doc.save().rect(this.left, y, this.width, h).fillColor(o.bg).fill().restore();
      let x = this.left;
      cells.forEach((t, i) => {
        this.font(t, { size, bold: o.bold, color: o.color ?? s.color });
        this.write(t, x + pad, y + pad, { width: widths[i] - pad * 2, align: (cols[i].align ?? 'left') as Align });
        x += widths[i];
      });
      this.doc.y = y + h;
      if (b.grid) {
        this.doc.save().lineWidth(0.5).strokeColor(lineColor);
        this.doc.rect(this.left, y, this.width, h).stroke();
        let gx = this.left;
        for (let i = 0; i < widths.length - 1; i++) {
          gx += widths[i];
          this.doc.moveTo(gx, y).lineTo(gx, y + h).stroke();
        }
        this.doc.restore();
      } else {
        this.doc.moveTo(this.left, this.doc.y).lineTo(this.left + this.width, this.doc.y).lineWidth(0.3).strokeColor(lineColor).stroke();
      }
    };
    const header = () =>
      drawRow(cols.map((c) => this.fill(c.header)), {
        bold: true, color: b.headerColor ?? '#ffffff', bg: b.headerBackground ?? this.page.accentColor, header: true,
      });

    if (showHeader) header();
    if (custom) {
      (b.rows ?? []).forEach((cells, i) => {
        drawRow(cols.map((_, k) => this.fill(cells[k] ?? '')), { bg: b.zebra && i % 2 === 1 ? '#f8fafc' : null });
      });
    } else if (!rows.length) {
      drawRow([this.safe(b.emptyText ?? 'No entries for this period.'), ...cols.slice(1).map(() => '')], { color: '#64748b' });
    }
    rows.forEach((row, i) => {
      drawRow(cols.map((c) => this.fill(c.value, row)), { bg: b.zebra && i % 2 === 1 ? '#f8fafc' : null });
    });
    if (b.totals && b.totals.some((t) => t)) {
      // In the total line, sum(row.credit) adds up this table's rows.
      drawRow(cols.map((_, i) => this.fill(b.totals![i] ?? '', undefined, rows)), { bold: true, bg: '#eef2ff' });
    }
    this.doc.y += 8;
  }

  /** Watermark, footer and page numbers on every page, once the page count is known. */
  decorate(blocks: Block[] = []) {
    const range = this.doc.bufferedPageRange();
    const count = range.count;
    const onPage = (pages: string | undefined, i: number) =>
      !pages || pages === 'all' || (pages === 'first' && i === 0) || (pages === 'rest' && i > 0) || (pages === 'last' && i === count - 1);
    const pinned = blocks.filter((b) => b.style?.pin && this.shows(b));
    for (let i = 0; i < count; i++) {
      this.doc.switchToPage(range.start + i);
      const savedBottom = this.doc.page.margins.bottom;
      this.doc.page.margins.bottom = 0;
      // Pinned blocks: exactly where they were put, on their pages.
      this.noBreak = true;
      for (const b of pinned) {
        const pin = b.style!.pin!;
        if (!onPage(pin.pages, i)) continue;
        this.doc.y = Math.min(mm(pin.y), this.doc.page.height - 12);
        this.blockAt(b, Math.min(mm(pin.x), this.doc.page.width - 20), this.pinWidth(b));
      }
      this.noBreak = false;
      const footerHere = onPage(this.page.footerPages, i);
      if (this.page.watermark) {
        const t = this.safe(this.page.watermark);
        this.doc.save();
        this.font(t, { bold: true, size: 64, color: '#94a3b8' });
        this.doc.opacity(0.12);
        this.doc.rotate(-35, { origin: [this.doc.page.width / 2, this.doc.page.height / 2] });
        this.write(t, 0, this.doc.page.height / 2 - 32, { width: this.doc.page.width, align: 'center', lineBreak: false });
        this.doc.restore();
        this.doc.opacity(1);
      }
      const y = this.doc.page.height - Math.max(savedBottom, 22) + 6;
      const size = Math.max(6, this.page.fontSize - 2.5);
      const pageWord = (this.page.pageNumberText || 'Page {page} of {pages}')
        .replace(/\{page\}/g, String(i + 1))
        .replace(/\{pages\}/g, String(count));
      if (this.page.footer && footerHere) {
        const t = this.safe(fillTokens(this.page.footer, this.ctx, undefined, { 'document.pageNumber': i + 1, 'document.pageCount': count }));
        this.font(t, { size, color: '#64748b' });
        this.write(t, this.left, y, { width: this.width - (this.page.showPageNumbers ? 70 : 0), align: 'left', lineBreak: false, ellipsis: true });
      }
      if (this.page.showPageNumbers && footerHere) {
        this.font(pageWord, { size, color: '#64748b' });
        this.write(pageWord, this.left + this.width - 70, y, { width: 70, align: 'right', lineBreak: false });
      }
      this.doc.page.margins.bottom = savedBottom;
    }
  }
}
