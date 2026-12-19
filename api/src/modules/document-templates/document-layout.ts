/**
 * The shape of a form's design, stored as JSON on DocumentTemplateEntity.
 *
 * A form is a page setup plus a top-to-bottom list of blocks. Blocks flow
 * like a word-processor page (no absolute positions), which is what makes the
 * designer simple to use and keeps long statements paging correctly.
 */

export type PageSize = 'A4' | 'A5' | 'LETTER' | 'LEGAL' | 'PASSBOOK' | 'CUSTOM';
export type FontFamily = 'SANS' | 'SERIF' | 'MONO';
export type Align = 'left' | 'center' | 'right' | 'justify';

export interface PageSetup {
  size: PageSize;
  /** Only for CUSTOM. */
  widthMm?: number;
  heightMm?: number;
  orientation: 'portrait' | 'landscape';
  margins: { top: number; right: number; bottom: number; left: number }; // mm
  font: FontFamily;
  fontSize: number; // pt
  color: string; // body text
  accentColor: string; // headings, table header, rules
  /** Faint text across each page, e.g. "DUPLICATE". */
  watermark?: string | null;
  /** Printed at the top of every page after the first (tokens allowed). */
  repeatHeader?: string | null;
  /** Printed at the bottom of every page (tokens allowed). */
  footer?: string | null;
  showPageNumbers: boolean;
  /** Page number wording; {page} and {pages} are filled in. Default "Page {page} of {pages}". */
  pageNumberText?: string | null;
  /** Language the form is written in; the words the system fills in follow it. Unset: read from the form's text. */
  language?: 'en' | 'kn' | 'hi' | null;
  /** End the page right after the last block (slips, receipts): one page, no empty space below. */
  fitToContent?: boolean;
  /** Top margin for pages after the first (mm), e.g. to leave room for a pinned header there. */
  restTopMargin?: number | null;
  /** Which pages carry the footer and page number. */
  footerPages?: PinPages;
}

export type PinPages = 'all' | 'first' | 'rest' | 'last';
export const PIN_PAGES: PinPages[] = ['all', 'first', 'rest', 'last'];

export interface BlockStyle {
  fontSize?: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  /** Text style for this block; the page's font when not set. */
  font?: FontFamily;
  align?: Align;
  color?: string;
  background?: string | null;
  borderColor?: string | null;
  marginTop?: number; // mm
  marginBottom?: number; // mm
  /** Width as a share of the page (10–100 %). */
  width?: number;
  /** Sit beside the block before (when both fit on the line). */
  inline?: boolean;
  /** Where a narrower block sits on its line. */
  place?: 'left' | 'center' | 'right';
  borderWidth?: number; // pt
  radius?: number; // pt
  padding?: number; // mm
  /** Print the block only when this value is not empty (and not zero). */
  showIf?: string | null;
  /**
   * Pinned at an exact spot (mm from the page's top-left corner) instead of
   * flowing with the other blocks; printed on the chosen pages.
   */
  pin?: { x: number; y: number; pages: PinPages } | null;
}

/** A named calculation, used in text as {{calc.<key>}}. */
export interface Calculation {
  key: string;
  label: string;
  formula: string;
  format?: string | null;
}

export interface TableColumn {
  header: string;
  /** Token text, e.g. "{{row.credit}}". */
  value: string;
  align?: Align;
  /** Share of the table width; the rest is split evenly. */
  width?: number;
}

interface BlockBase {
  id: string;
  style?: BlockStyle;
}
export interface HeadingBlock extends BlockBase { type: 'heading'; text: string; level?: 1 | 2 | 3 }
export interface TextBlock extends BlockBase { type: 'text'; text: string }
export interface BoxBlock extends BlockBase { type: 'box'; text: string }
export interface FieldsBlock extends BlockBase {
  type: 'fields';
  columns: 1 | 2 | 3;
  items: { label: string; value: string }[];
}
export interface TableBlock extends BlockBase {
  type: 'table';
  source: string;
  columns: TableColumn[];
  zebra?: boolean;
  /** Optional last row, same column count; tokens allowed. */
  totals?: string[] | null;
  emptyText?: string;
  /** source 'custom': the rows typed in the designer, one text per column. */
  rows?: string[][];
  showHeader?: boolean;
  /** Lines between every cell. */
  grid?: boolean;
  headerBackground?: string | null;
  headerColor?: string | null;
}

/** Table rows the bank types itself. */
export const CUSTOM_ROWS = 'custom';
export interface ColumnsBlock extends BlockBase { type: 'columns'; left: string; right: string }
export interface DividerBlock extends BlockBase { type: 'divider'; thickness?: number }
export interface SpacerBlock extends BlockBase { type: 'spacer'; height: number }
export interface SignatureBlock extends BlockBase { type: 'signature'; items: string[] }
export interface PageBreakBlock extends BlockBase { type: 'pageBreak' }
/**
 * A picture the bank adds (its logo, a seal, a photo). The image is stored in
 * the layout as a PNG or JPEG data URL, already cropped and shrunk in the
 * browser, so it prints the same on our cloud and on an office server.
 */
export interface ImageBlock extends BlockBase {
  type: 'image';
  src: string;
  /** Height on the page (mm); the width comes from the block's width. */
  height?: number;
  /** contain = whole picture, cover = fill the frame (edges trimmed), stretch = exact frame. */
  fit?: 'contain' | 'cover' | 'stretch';
  /** 0.1–1; lower for a faint background picture. */
  opacity?: number;
}

export type Block =
  | HeadingBlock
  | TextBlock
  | BoxBlock
  | FieldsBlock
  | TableBlock
  | ColumnsBlock
  | DividerBlock
  | SpacerBlock
  | SignatureBlock
  | ImageBlock
  | PageBreakBlock;

export const BLOCK_TYPES = ['heading', 'text', 'box', 'fields', 'table', 'columns', 'divider', 'spacer', 'signature', 'image', 'pageBreak'] as const;

/** Largest picture accepted (data URL length, about 600 KB of image). */
export const IMAGE_MAX_CHARS = 820_000;
export const IMAGE_MAX_COUNT = 8;
const IMAGE_RE = /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/;

export interface DocumentLayout {
  page: PageSetup;
  blocks: Block[];
  calcs?: Calculation[];
}

export const DEFAULT_PAGE: PageSetup = {
  size: 'A4',
  orientation: 'portrait',
  margins: { top: 15, right: 15, bottom: 15, left: 15 },
  font: 'SANS',
  fontSize: 10,
  color: '#1e293b',
  accentColor: '#1e3a8a',
  watermark: null,
  repeatHeader: null,
  footer: 'This is a computer-generated document.',
  showPageNumbers: true,
};

const HEX = /^#[0-9a-fA-F]{6}$/;
const clamp = (n: unknown, lo: number, hi: number, dflt: number) => {
  const v = Number(n);
  return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : dflt;
};
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
const colour = (v: unknown, dflt: string | null) => (typeof v === 'string' && HEX.test(v) ? v : dflt);
const ALIGNS: Align[] = ['left', 'center', 'right', 'justify'];

/**
 * Turns whatever the client sent into a safe layout: unknown block types and
 * keys are dropped, numbers clamped, text length capped. The designer always
 * sends valid data; this protects the renderer from anything else.
 */
export function sanitizeLayout(input: any): DocumentLayout {
  const p = input?.page ?? {};
  const sizes: PageSize[] = ['A4', 'A5', 'LETTER', 'LEGAL', 'PASSBOOK', 'CUSTOM'];
  const page: PageSetup = {
    size: sizes.includes(p.size) ? p.size : 'A4',
    widthMm: p.size === 'CUSTOM' ? clamp(p.widthMm, 50, 600, 210) : undefined,
    heightMm: p.size === 'CUSTOM' ? clamp(p.heightMm, 50, 900, 297) : undefined,
    orientation: p.orientation === 'landscape' ? 'landscape' : 'portrait',
    margins: {
      top: clamp(p.margins?.top, 0, 60, 15),
      right: clamp(p.margins?.right, 0, 60, 15),
      bottom: clamp(p.margins?.bottom, 0, 60, 15),
      left: clamp(p.margins?.left, 0, 60, 15),
    },
    font: ['SANS', 'SERIF', 'MONO'].includes(p.font) ? p.font : 'SANS',
    fontSize: clamp(p.fontSize, 6, 20, 10),
    color: colour(p.color, '#1e293b')!,
    accentColor: colour(p.accentColor, '#1e3a8a')!,
    watermark: str(p.watermark, 40) || null,
    repeatHeader: str(p.repeatHeader, 300) || null,
    footer: str(p.footer, 500) || null,
    showPageNumbers: p.showPageNumbers !== false,
    pageNumberText: str(p.pageNumberText, 40) || null,
    language: ['en', 'kn', 'hi'].includes(p.language) ? p.language : null,
    fitToContent: p.fitToContent === true || undefined,
    restTopMargin: p.restTopMargin != null && p.restTopMargin !== '' ? clamp(p.restTopMargin, 0, 150, 15) : null,
    footerPages: PIN_PAGES.includes(p.footerPages) && p.footerPages !== 'all' ? p.footerPages : undefined,
  };
  const blocks: Block[] = [];
  let images = 0;
  for (const b of Array.isArray(input?.blocks) ? input.blocks.slice(0, 200) : []) {
    const style = sanitizeStyle(b?.style);
    const id = str(b?.id, 40) || Math.random().toString(36).slice(2, 10);
    switch (b?.type) {
      case 'heading':
        blocks.push({ id, type: 'heading', text: str(b.text, 500), level: [1, 2, 3].includes(b.level) ? b.level : 1, style });
        break;
      case 'text':
      case 'box':
        blocks.push({ id, type: b.type, text: str(b.text, 5000), style });
        break;
      case 'fields':
        blocks.push({
          id, type: 'fields', style,
          columns: [1, 2, 3].includes(b.columns) ? b.columns : 2,
          items: (Array.isArray(b.items) ? b.items : []).slice(0, 60).map((i: any) => ({ label: str(i?.label, 120), value: str(i?.value, 300) })),
        });
        break;
      case 'table':
        blocks.push({
          id, type: 'table', style,
          source: str(b.source, 40) || 'transactions',
          columns: (Array.isArray(b.columns) ? b.columns : []).slice(0, 12).map((c: any) => ({
            header: str(c?.header, 80),
            value: str(c?.value, 200),
            align: ALIGNS.includes(c?.align) ? c.align : 'left',
            width: c?.width ? clamp(c.width, 3, 80, 10) : undefined,
          })),
          zebra: b.zebra !== false,
          totals: Array.isArray(b.totals) ? b.totals.slice(0, 12).map((t: any) => str(t, 200)) : null,
          emptyText: str(b.emptyText, 200) || undefined,
          rows: Array.isArray(b.rows)
            ? b.rows.slice(0, 100).map((r: any) => (Array.isArray(r) ? r.slice(0, 12).map((c: any) => str(c, 500)) : []))
            : undefined,
          showHeader: b.showHeader === false ? false : undefined,
          grid: b.grid === true || undefined,
          headerBackground: colour(b.headerBackground, null),
          headerColor: colour(b.headerColor, null),
        });
        break;
      case 'columns':
        blocks.push({ id, type: 'columns', left: str(b.left, 3000), right: str(b.right, 3000), style });
        break;
      case 'divider':
        blocks.push({ id, type: 'divider', thickness: clamp(b.thickness, 0.25, 4, 0.75), style });
        break;
      case 'spacer':
        blocks.push({ id, type: 'spacer', height: clamp(b.height, 1, 100, 6), style });
        break;
      case 'signature':
        blocks.push({ id, type: 'signature', items: (Array.isArray(b.items) ? b.items : []).slice(0, 4).map((x: any) => str(x, 80)), style });
        break;
      case 'image': {
        if (images >= IMAGE_MAX_COUNT) break;
        images++;
        const src = typeof b.src === 'string' && b.src.length <= IMAGE_MAX_CHARS && IMAGE_RE.test(b.src) ? b.src : '';
        blocks.push({
          id, type: 'image', src, style,
          height: clamp(b.height, 5, 250, 25),
          fit: b.fit === 'cover' || b.fit === 'stretch' ? b.fit : 'contain',
          opacity: b.opacity != null && Number(b.opacity) < 1 ? clamp(b.opacity, 0.1, 1, 1) : undefined,
        });
        break;
      }
      case 'pageBreak':
        blocks.push({ id, type: 'pageBreak' });
        break;
    }
  }
  const calcs: Calculation[] = [];
  const seen = new Set<string>();
  for (const c of Array.isArray(input?.calcs) ? input.calcs.slice(0, 50) : []) {
    const key = str(c?.key, 40).replace(/[^A-Za-z0-9_]/g, '');
    if (!key || !/^[A-Za-z]/.test(key) || seen.has(key)) continue;
    seen.add(key);
    calcs.push({ key, label: str(c?.label, 80) || key, formula: str(c?.formula, 500), format: FORMATS.includes(c?.format) ? c.format : null });
  }
  return { page, blocks, calcs };
}

export const FORMATS = ['amount', 'money', 'words', 'date', 'number', 'percent', 'upper', 'lower'];

function sanitizeStyle(s: any): BlockStyle | undefined {
  if (!s || typeof s !== 'object') return undefined;
  return {
    fontSize: s.fontSize != null ? clamp(s.fontSize, 6, 40, 10) : undefined,
    bold: !!s.bold || undefined,
    italic: !!s.italic || undefined,
    underline: !!s.underline || undefined,
    font: ['SANS', 'SERIF', 'MONO'].includes(s.font) ? s.font : undefined,
    align: ALIGNS.includes(s.align) ? s.align : undefined,
    color: colour(s.color, null) ?? undefined,
    background: colour(s.background, null),
    borderColor: colour(s.borderColor, null),
    marginTop: s.marginTop != null ? clamp(s.marginTop, 0, 50, 0) : undefined,
    marginBottom: s.marginBottom != null ? clamp(s.marginBottom, 0, 50, 0) : undefined,
    width: s.width != null && Number(s.width) < 100 ? clamp(s.width, 10, 100, 100) : undefined,
    inline: s.inline === true || undefined,
    place: ['center', 'right'].includes(s.place) ? s.place : undefined,
    borderWidth: s.borderWidth != null ? clamp(s.borderWidth, 0, 6, 0.75) : undefined,
    radius: s.radius != null ? clamp(s.radius, 0, 30, 0) : undefined,
    padding: s.padding != null ? clamp(s.padding, 0, 30, 0) : undefined,
    showIf: str(s.showIf, 80).replace(/[^\w.]/g, '') || undefined,
    pin: s.pin && typeof s.pin === 'object'
      ? { x: clamp(s.pin.x, 0, 900, 0), y: clamp(s.pin.y, 0, 900, 0), pages: PIN_PAGES.includes(s.pin.pages) ? s.pin.pages : 'first' }
      : undefined,
  };
}
