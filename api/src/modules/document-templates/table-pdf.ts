import type { Response } from 'express';
import type { DataSource } from 'typeorm';
import { DEFAULT_PAGE, DocumentLayout } from './document-layout';
import { renderDocument } from './document-render';

/** One column of a list printed as PDF. */
export interface PdfColumn<T> {
  header: string;
  value: (row: T) => string | number | null | undefined;
  align?: 'left' | 'right' | 'center';
  /** Share of the table width; columns without one split the rest. */
  width?: number;
}

/**
 * Prints any list (transactions, interest register, NPA list...) as a PDF
 * table: title, the filters it was made with, the rows, a row count.
 * Replaces the old CSV exports, so every download in the app is a PDF.
 */
export async function renderTablePdf<T>(opts: {
  title: string;
  subtitle?: string;
  bankName?: string;
  columns: PdfColumn<T>[];
  rows: T[];
}): Promise<Buffer> {
  const { columns, rows } = opts;
  const landscape = columns.length > 6;
  const layout: DocumentLayout = {
    page: {
      ...DEFAULT_PAGE,
      orientation: landscape ? 'landscape' : 'portrait',
      margins: { top: 12, right: 12, bottom: 14, left: 12 },
      fontSize: 8,
      repeatHeader: `${opts.bankName ? opts.bankName + ' · ' : ''}${opts.title}`,
      footer: `Printed on {{document.generatedAt}} · ${rows.length} rows`,
    },
    blocks: [
      ...(opts.bankName ? [{ id: 'b', type: 'heading' as const, text: opts.bankName, level: 1 as const, style: { align: 'center' as const } }] : []),
      { id: 't', type: 'heading', text: opts.title, level: 2, style: { align: 'center' } },
      ...(opts.subtitle ? [{ id: 's', type: 'text' as const, text: opts.subtitle, style: { align: 'center' as const, color: '#64748b', fontSize: 8 } }] : []),
      { id: 'd', type: 'divider' },
      {
        id: 'l',
        type: 'table',
        source: 'list',
        zebra: true,
        emptyText: 'Nothing to show for these filters.',
        columns: columns.map((c, i) => ({ header: c.header, value: `{{row.c${i}}}`, align: c.align ?? 'left', width: c.width })),
      },
    ],
  };
  const now = new Date();
  const table = rows.map((r) => {
    const o: Record<string, string> = {};
    columns.forEach((c, i) => {
      const v = c.value(r);
      // A value containing "{{" would be read as a token; break it up.
      o[`c${i}`] = v === null || v === undefined ? '' : String(v).replace(/\{\{/g, '{ {');
    });
    return o;
  });
  return renderDocument(
    layout,
    {
      values: {
        'document.generatedAt': now.toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }),
      },
      tables: { list: table },
    },
    { title: opts.title },
  );
}

export async function sendTablePdf<T>(
  res: Response,
  fileName: string,
  opts: Parameters<typeof renderTablePdf<T>>[0],
): Promise<void> {
  const pdf = await renderTablePdf(opts);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${fileName.replace(/[^\w.-]/g, '-')}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(pdf);
}

/** "From 01 Apr 2026 to 31 Mar 2027" — the line under a list's title. */
export function periodLine(dateFrom?: string, dateTo?: string): string | undefined {
  const f = (s?: string) => {
    if (!s || isNaN(Date.parse(s))) return null;
    return new Date(s).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
  };
  const a = f(dateFrom);
  // dateTo arrives exclusive (next midnight); show the last day included.
  const b = dateTo && !isNaN(Date.parse(dateTo)) ? f(new Date(Date.parse(dateTo) - 1).toISOString()) : null;
  if (a && b) return `From ${a} to ${b}`;
  if (a) return `From ${a}`;
  if (b) return `Up to ${b}`;
  return undefined;
}

/**
 * A PDF's file name that says what is inside, so the saved copy can be found
 * again in Downloads: "transactions-KTH-2026-04-01-to-2026-12-25.pdf".
 * Empty parts are skipped; only letters, digits, dot and dash are kept.
 */
export function pdfFileName(...parts: Array<string | null | undefined | false>): string {
  const name = parts
    .filter((p): p is string => !!p && !!String(p).trim())
    .map((p) => String(p).trim())
    .join('-')
    .replace(/[^\w.-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-|-$/g, '');
  return `${name || 'document'}.pdf`;
}

/** "2026-04-01"+"2026-12-25" → "2026-04-01-to-2026-12-25"; one date stays as it is; none → today. */
export function dateSpan(from?: string, to?: string): string {
  const ok = (s?: string) => (s && !isNaN(Date.parse(s)) ? s.slice(0, 10) : '');
  const f = ok(from), t = ok(to);
  if (f && t) return f === t ? t : `${f}-to-${t}`;
  if (f) return `from-${f}`;
  if (t) return `up-to-${t}`;
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

/** The branch code and customer number for a file name (blank when not found). */
export async function pdfNameCodes(ds: DataSource, ids: { branchId?: string | null; customerId?: string | null }): Promise<{ branch: string; customer: string }> {
  const out = { branch: '', customer: '' };
  try {
    if (ids.branchId) {
      const b = await ds.getRepository('BranchEntity').findOne({ where: { id: ids.branchId }, select: { branchCode: true } as any });
      out.branch = (b as any)?.branchCode ?? '';
    }
    if (ids.customerId) {
      const c = await ds.getRepository('CustomerEntity').findOne({ where: { id: ids.customerId }, select: { customerNumber: true } as any });
      out.customer = (c as any)?.customerNumber ?? '';
    }
  } catch { /* the name just stays shorter */ }
  return out;
}
