// Generic CSV builder for report/export endpoints — no external dependency,
// since CSV is simple enough that pulling in a library (and its transitive
// deps) isn't worth it for straightforward flat rows.
export interface CsvColumn<T> {
  header: string;
  value: (row: T) => string | number | null | undefined;
}

function escapeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  // Quote whenever the cell contains a comma, quote, or newline; double up
  // any embedded quotes per RFC 4180.
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function toCsv<T>(rows: T[], columns: CsvColumn<T>[]): string {
  const headerLine = columns.map((c) => escapeCsvCell(c.header)).join(',');
  const lines = rows.map((row) =>
    columns.map((c) => escapeCsvCell(c.value(row))).join(','),
  );
  // Leading BOM so Excel opens the file as UTF-8 instead of guessing the
  // system codepage and mangling non-ASCII names/references.
  return '﻿' + [headerLine, ...lines].join('\r\n');
}
