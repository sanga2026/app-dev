import PDFDocument from 'pdfkit';
import * as fs from 'fs';
import { Block, DocumentLayout, PageSetup, TableBlock, BlockStyle, Align } from './document-layout';
import { DocumentContext, fieldKind } from './document-catalog';

/**
 * Prints one form: a DocumentLayout filled from a DocumentContext → PDF bytes.
 *
 * Tokens: `{{group.field}}` or `{{group.field | format}}`. Formats: amount,
 * money (with the currency sign), words (amount in words), date, number,
 * percent, upper, lower. Without a format a value prints the way its
 * catalogue kind says (amounts with two decimals, dates as 16 Dec 2026).
 *
 * Kannada / Hindi text and the ₹ sign need a Unicode font: set
 * DOCUMENT_FONT_FILE (and optionally DOCUMENT_FONT_BOLD_FILE; for a .ttc also
 * DOCUMENT_FONT_NAME / DOCUMENT_FONT_BOLD_NAME). Without one, such text is
 * replaced so the PDF never shows broken glyph boxes. See deploy/DEPLOY.md.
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
let unicodeFontCache: UnicodeFont | null | undefined;
function unicodeFont(): UnicodeFont | null {
  if (unicodeFontCache !== undefined) return unicodeFontCache;
  const file = process.env.DOCUMENT_FONT_FILE;
  if (!file || !fs.existsSync(file)) return (unicodeFontCache = null);
  const boldFile = process.env.DOCUMENT_FONT_BOLD_FILE || (process.env.DOCUMENT_FONT_BOLD_NAME ? file : undefined);
  unicodeFontCache = {
    regular: { file, name: process.env.DOCUMENT_FONT_NAME || undefined },
    bold: boldFile && fs.existsSync(boldFile) ? { file: boldFile, name: process.env.DOCUMENT_FONT_BOLD_NAME || undefined } : undefined,
  };
  return unicodeFontCache;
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
    default: return isEmpty(v) ? '' : String(v);
  }
}

const TOKEN = /\{\{\s*([A-Za-z][\w.]*)\s*(?:\|\s*([a-z]+)\s*)?\}\}/g;

export function fillTokens(
  text: string,
  ctx: DocumentContext,
  row?: Record<string, unknown>,
  extra?: Record<string, unknown>,
): string {
  const hasUnicode = !!unicodeFont();
  return (text ?? '').replace(TOKEN, (_m, key: string, fmt?: string) => {
    let v: unknown;
    if (key.startsWith('row.')) v = row ? row[key.slice(4)] : '';
    else if (extra && key in extra) v = extra[key];
    else v = ctx.values[key];
    return formatValue(key, v, fmt, hasUnicode);
  });
}

// ── Drawing ───────────────────────────────────────────────────────────────

export function renderDocument(
  layout: DocumentLayout,
  ctx: DocumentContext,
  meta: { title: string },
): Promise<Buffer> {
  const page = layout.page;
  const [w0, h0] = page.size === 'CUSTOM' ? [mm(page.widthMm ?? 210), mm(page.heightMm ?? 297)] : SIZES[page.size] ?? SIZES.A4;
  const [W, H] = page.orientation === 'landscape' ? [Math.max(w0, h0), Math.min(w0, h0)] : [Math.min(w0, h0), Math.max(w0, h0)];
  const margins = { top: mm(page.margins.top), right: mm(page.margins.right), bottom: mm(page.margins.bottom), left: mm(page.margins.left) };
  const doc = new PDFDocument({ size: [W, H], margins, bufferPages: true, info: { Title: meta.title, Producer: 'Banking OS' } });
  const ufont = unicodeFont();
  if (ufont) {
    doc.registerFont('U', ufont.regular.file, ufont.regular.name as any);
    doc.registerFont('UB', (ufont.bold ?? ufont.regular).file, (ufont.bold ?? ufont.regular).name as any);
  }
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const r = new Renderer(doc, page, ctx, !!ufont);
  doc.on('pageAdded', () => r.onPageAdded());
  try {
    for (const b of layout.blocks) r.block(b);
  } catch (e) {
    doc.text(`This form could not be printed: ${(e as Error).message}`);
  }
  r.decorate();
  doc.end();
  return done;
}

class Renderer {
  private readonly left: number;
  private readonly width: number;
  constructor(
    private readonly doc: PDFKit.PDFDocument,
    private readonly page: PageSetup,
    private readonly ctx: DocumentContext,
    private readonly hasUnicode: boolean,
  ) {
    this.left = doc.page.margins.left;
    this.width = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  }

  private get bottom() {
    return this.doc.page.height - this.doc.page.margins.bottom;
  }

  /** Chooses a font that can print this text, then sets size and colour. */
  private font(text: string, o: { bold?: boolean; italic?: boolean; size?: number; color?: string } = {}) {
    const fam = STD_FONTS[this.page.font] ?? STD_FONTS.SANS;
    if (NEEDS_UNICODE.test(text) && this.hasUnicode) this.doc.font(o.bold ? 'UB' : 'U');
    else this.doc.font(o.bold && o.italic ? fam.bi : o.bold ? fam.b : o.italic ? fam.i : fam.r);
    this.doc.fontSize(o.size ?? this.page.fontSize).fillColor(o.color ?? this.page.color);
  }

  /** Without a Unicode font, keep the PDF readable instead of printing boxes. */
  private safe(text: string): string {
    if (this.hasUnicode || !NEEDS_UNICODE.test(text)) return text;
    return text.replace(/₹/g, 'Rs.').replace(new RegExp(NEEDS_UNICODE.source, 'g'), '?');
  }

  private fill(text: string, row?: Record<string, unknown>) {
    return this.safe(fillTokens(text, this.ctx, row));
  }

  private ensure(h: number) {
    if (this.doc.y + h > this.bottom) this.doc.addPage();
  }

  onPageAdded() {
    const header = this.page.repeatHeader;
    if (!header) return;
    const t = this.fill(header);
    this.font(t, { size: Math.max(6, this.page.fontSize - 2), color: '#64748b' });
    this.doc.text(t, this.left, this.doc.page.margins.top, { width: this.width, align: 'left' });
    const y = this.doc.y + 3;
    this.doc.moveTo(this.left, y).lineTo(this.left + this.width, y).lineWidth(0.5).strokeColor('#cbd5e1').stroke();
    this.doc.y = y + 8;
  }

  block(b: Block) {
    const s: BlockStyle = b.style ?? {};
    if (b.type === 'pageBreak') { this.doc.addPage(); return; }
    this.doc.y += mm(s.marginTop ?? 0);
    switch (b.type) {
      case 'heading': {
        const size = s.fontSize ?? (b.level === 2 ? 13 : b.level === 3 ? 11 : 16);
        const t = this.fill(b.text);
        this.font(t, { bold: s.bold ?? true, italic: s.italic, size, color: s.color ?? this.page.accentColor });
        this.ensure(size * 1.6);
        this.doc.text(t, this.left, this.doc.y, { width: this.width, align: s.align ?? 'left' });
        this.doc.y += 4;
        break;
      }
      case 'text':
        this.paragraph(this.fill(b.text), s, this.left, this.width);
        this.doc.y += 4;
        break;
      case 'box': {
        const t = this.fill(b.text);
        const pad = 8;
        this.font(t, { bold: s.bold, italic: s.italic, size: s.fontSize, color: s.color });
        const h = this.doc.heightOfString(t, { width: this.width - pad * 2, align: s.align ?? 'left' }) + pad * 2;
        this.ensure(h);
        const y = this.doc.y;
        this.doc.save().roundedRect(this.left, y, this.width, h, 4).fillColor(s.background ?? '#f1f5f9').fill().restore();
        if (s.borderColor) this.doc.save().roundedRect(this.left, y, this.width, h, 4).lineWidth(0.75).strokeColor(s.borderColor).stroke().restore();
        this.font(t, { bold: s.bold, italic: s.italic, size: s.fontSize, color: s.color });
        this.doc.text(t, this.left + pad, y + pad, { width: this.width - pad * 2, align: s.align ?? 'left' });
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
          this.doc.text(t, x, lineY + 4, { width: cell, align: 'center' });
        });
        this.doc.y = lineY + 22;
        break;
      }
    }
    this.doc.y += mm(s.marginBottom ?? 0);
  }

  private paragraph(t: string, s: BlockStyle, x: number, width: number) {
    this.font(t, { bold: s.bold, italic: s.italic, size: s.fontSize, color: s.color });
    if (s.background) {
      const h = this.doc.heightOfString(t, { width, align: s.align ?? 'left' });
      this.ensure(Math.min(h, 100));
      this.doc.save().rect(x - 2, this.doc.y - 2, width + 4, h + 4).fillColor(s.background).fill().restore();
      this.font(t, { bold: s.bold, italic: s.italic, size: s.fontSize, color: s.color });
    } else {
      this.ensure((s.fontSize ?? this.page.fontSize) * 1.4);
    }
    this.doc.text(t, x, this.doc.y, { width, align: (s.align ?? 'left') as Align, lineGap: 1.5 });
  }

  private fields(items: { label: string; value: string }[], columns: number, s: BlockStyle) {
    const size = s.fontSize ?? this.page.fontSize;
    const cell = this.width / columns;
    const labelW = cell * 0.42;
    const valueW = cell - labelW - 8;
    for (let i = 0; i < items.length; i += columns) {
      const row = items.slice(i, i + columns).map((it) => ({ label: this.fill(it.label), value: this.fill(it.value) }));
      let h = 0;
      for (const c of row) {
        this.font(c.label + c.value, { size });
        h = Math.max(h, this.doc.heightOfString(c.label, { width: labelW }), this.doc.heightOfString(c.value, { width: valueW }));
      }
      this.ensure(h + 4);
      const y = this.doc.y;
      row.forEach((c, k) => {
        const x = this.left + cell * k;
        this.font(c.label, { size: size - 0.5, color: '#64748b' });
        this.doc.text(c.label, x, y, { width: labelW });
        this.font(c.value, { size, bold: s.bold ?? true, color: s.color });
        this.doc.text(c.value, x + labelW + 4, y, { width: valueW });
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
    const rows = this.ctx.tables[b.source] ?? [];

    const drawRow = (cells: string[], o: { bold?: boolean; color?: string; bg?: string | null; header?: boolean }) => {
      let h = 0;
      cells.forEach((t, i) => {
        this.font(t, { size, bold: o.bold });
        h = Math.max(h, this.doc.heightOfString(t, { width: widths[i] - pad * 2 }));
      });
      h += pad * 2;
      if (this.doc.y + h > this.bottom) {
        this.doc.addPage();
        if (!o.header) header();
      }
      const y = this.doc.y;
      if (o.bg) this.doc.save().rect(this.left, y, this.width, h).fillColor(o.bg).fill().restore();
      let x = this.left;
      cells.forEach((t, i) => {
        this.font(t, { size, bold: o.bold, color: o.color ?? s.color });
        this.doc.text(t, x + pad, y + pad, { width: widths[i] - pad * 2, align: (cols[i].align ?? 'left') as Align });
        x += widths[i];
      });
      this.doc.y = y + h;
      this.doc.moveTo(this.left, this.doc.y).lineTo(this.left + this.width, this.doc.y).lineWidth(0.3).strokeColor('#e2e8f0').stroke();
    };
    const header = () => drawRow(cols.map((c) => this.fill(c.header)), { bold: true, color: '#ffffff', bg: s.background ?? this.page.accentColor, header: true });

    header();
    if (!rows.length) {
      drawRow([this.safe(b.emptyText ?? 'No entries for this period.'), ...cols.slice(1).map(() => '')], { color: '#64748b' });
    }
    rows.forEach((row, i) => {
      drawRow(cols.map((c) => this.fill(c.value, row)), { bg: b.zebra && i % 2 === 1 ? '#f8fafc' : null });
    });
    if (b.totals && b.totals.some((t) => t)) {
      drawRow(cols.map((_, i) => this.fill(b.totals![i] ?? '')), { bold: true, bg: '#eef2ff' });
    }
    this.doc.y += 8;
  }

  /** Watermark, footer and page numbers on every page, once the page count is known. */
  decorate() {
    const range = this.doc.bufferedPageRange();
    const count = range.count;
    for (let i = 0; i < count; i++) {
      this.doc.switchToPage(range.start + i);
      const savedBottom = this.doc.page.margins.bottom;
      this.doc.page.margins.bottom = 0;
      if (this.page.watermark) {
        const t = this.safe(this.page.watermark);
        this.doc.save();
        this.font(t, { bold: true, size: 64, color: '#94a3b8' });
        this.doc.opacity(0.12);
        this.doc.rotate(-35, { origin: [this.doc.page.width / 2, this.doc.page.height / 2] });
        this.doc.text(t, 0, this.doc.page.height / 2 - 32, { width: this.doc.page.width, align: 'center', lineBreak: false });
        this.doc.restore();
        this.doc.opacity(1);
      }
      const y = this.doc.page.height - Math.max(savedBottom, 22) + 6;
      const size = Math.max(6, this.page.fontSize - 2.5);
      const pageWord = `Page ${i + 1} of ${count}`;
      if (this.page.footer) {
        const t = this.safe(fillTokens(this.page.footer, this.ctx, undefined, { 'document.pageNumber': i + 1, 'document.pageCount': count }));
        this.font(t, { size, color: '#64748b' });
        this.doc.text(t, this.left, y, { width: this.width - (this.page.showPageNumbers ? 70 : 0), align: 'left', lineBreak: false, ellipsis: true });
      }
      if (this.page.showPageNumbers) {
        this.font(pageWord, { size, color: '#64748b' });
        this.doc.text(pageWord, this.left + this.width - 70, y, { width: 70, align: 'right', lineBreak: false });
      }
      this.doc.page.margins.bottom = savedBottom;
    }
  }
}
