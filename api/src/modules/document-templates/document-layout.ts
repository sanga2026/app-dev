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
}

export interface BlockStyle {
  fontSize?: number;
  bold?: boolean;
  italic?: boolean;
  align?: Align;
  color?: string;
  background?: string | null;
  borderColor?: string | null;
  marginTop?: number; // mm
  marginBottom?: number; // mm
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
}
export interface ColumnsBlock extends BlockBase { type: 'columns'; left: string; right: string }
export interface DividerBlock extends BlockBase { type: 'divider'; thickness?: number }
export interface SpacerBlock extends BlockBase { type: 'spacer'; height: number }
export interface SignatureBlock extends BlockBase { type: 'signature'; items: string[] }
export interface PageBreakBlock extends BlockBase { type: 'pageBreak' }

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
  | PageBreakBlock;

export const BLOCK_TYPES = ['heading', 'text', 'box', 'fields', 'table', 'columns', 'divider', 'spacer', 'signature', 'pageBreak'] as const;

export interface DocumentLayout {
  page: PageSetup;
  blocks: Block[];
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
  };
  const blocks: Block[] = [];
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
      case 'pageBreak':
        blocks.push({ id, type: 'pageBreak' });
        break;
    }
  }
  return { page, blocks };
}

function sanitizeStyle(s: any): BlockStyle | undefined {
  if (!s || typeof s !== 'object') return undefined;
  return {
    fontSize: s.fontSize != null ? clamp(s.fontSize, 6, 40, 10) : undefined,
    bold: !!s.bold || undefined,
    italic: !!s.italic || undefined,
    align: ALIGNS.includes(s.align) ? s.align : undefined,
    color: colour(s.color, null) ?? undefined,
    background: colour(s.background, null),
    borderColor: colour(s.borderColor, null),
    marginTop: s.marginTop != null ? clamp(s.marginTop, 0, 50, 0) : undefined,
    marginBottom: s.marginBottom != null ? clamp(s.marginBottom, 0, 50, 0) : undefined,
  };
}
