import { Pipe, PipeTransform } from '@angular/core';

export interface TokenPart {
  kind: 'text' | 'token';
  text: string;
  /** For tokens: the field's name in the reader's language. */
  label?: string;
  format?: string;
}

const TOKEN = /\{\{\s*(=[^}|]*|[\w.]+)\s*(?:\|\s*(\w+))?\s*\}\}/g;

/**
 * Splits "Dear {{customer.fullName}}," into text and value parts, so the
 * designer canvas can show each value as a labelled chip.
 */
@Pipe({ name: 'tokenParts', standalone: true })
export class TokenPartsPipe implements PipeTransform {
  transform(text: string | null | undefined, labels: Record<string, string>): TokenPart[] {
    const s = text ?? '';
    const out: TokenPart[] = [];
    let last = 0;
    for (const m of s.matchAll(TOKEN)) {
      if (m.index! > last) out.push({ kind: 'text', text: s.slice(last, m.index) });
      const key = m[1].trim();
      // {{= a + b}} is a formula typed straight into the text.
      const label = key.startsWith('=') ? '= ' + key.slice(1).trim() : labels[key] ?? key;
      out.push({ kind: 'token', text: m[0], label, format: m[2] });
      last = m.index! + m[0].length;
    }
    if (last < s.length) out.push({ kind: 'text', text: s.slice(last) });
    return out;
  }
}
