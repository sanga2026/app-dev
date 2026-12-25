import { Injectable, inject, signal } from '@angular/core';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';

export interface PdfPreviewState {
  title: string;
  filename: string;
  url: SafeResourceUrl;
  rawUrl: string;
}

/**
 * One PDF preview window for the whole app. Every report, statement, passbook
 * and certificate opens here first (in the browser's PDF viewer, with its own
 * bar); the person then downloads it under its proper name or prints it. Works the same on our cloud and on an office server: the
 * file is shown from memory, nothing is sent anywhere else.
 */
@Injectable({ providedIn: 'root' })
export class PdfPreviewService {
  /** Set when the service is first created, so plain helper functions can reach it. */
  static instance: PdfPreviewService | null = null;
  private sanitizer = inject(DomSanitizer);
  readonly state = signal<PdfPreviewState | null>(null);

  constructor() { PdfPreviewService.instance = this; }

  open(blob: Blob, filename: string, title?: string): void {
    this.close();
    const pdf = blob.type === 'application/pdf' ? blob : new Blob([blob], { type: 'application/pdf' });
    const rawUrl = URL.createObjectURL(pdf);
    this.state.set({
      title: title || titleFromFilename(filename),
      filename,
      rawUrl,
      // The browser viewer keeps its own bar (zoom, pages, search). Our
      // Download in the top bar saves under the proper file name.
      url: this.sanitizer.bypassSecurityTrustResourceUrl(rawUrl),
    });
  }

  close(): void {
    const s = this.state();
    if (s) URL.revokeObjectURL(s.rawUrl);
    this.state.set(null);
  }

  save(): void {
    const s = this.state();
    if (!s) return;
    const a = document.createElement('a');
    a.href = s.rawUrl;
    a.download = s.filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
}

/**
 * "trial-balance-BR003-2026-04-01-to-2026-12-25.pdf"
 *   → "Trial balance · BR003 · 01 Apr 2026 – 25 Dec 2026".
 */
function titleFromFilename(name: string): string {
  const M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const base = name.replace(/\.pdf$/i, '')
    .replace(/(\d{4})-(\d{2})-(\d{2})/g, (_m, y, mo, d) => `${d} ${M[Number(mo) - 1] ?? mo} ${y}`);
  const tokens = base.split(/[-_]+/).filter(Boolean);
  const words: string[] = [];
  while (tokens.length && /^[a-z]+$/.test(tokens[0])) words.push(tokens.shift()!);
  // Codes and dates are set apart with "·"; "a to b" becomes "a – b".
  let rest = '';
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t === 'up' && tokens[i + 1] === 'to') { rest += (rest ? ' · ' : '') + 'up to '; i++; continue; }
    if (t === 'to') { rest += ' – '; continue; }
    if (t === 'as' && tokens[i + 1] === 'on') { rest += (rest ? ' · ' : '') + 'as on '; i++; continue; }
    if (t === 'from') { rest += (rest ? ' · ' : '') + 'from '; continue; }
    // A number made of several parts stays whole: "INV-2026-000123".
    const prev = i > 0 ? tokens[i - 1] : '';
    const code = /^[A-Z0-9]+$/;
    if (code.test(t) && code.test(prev) && rest.endsWith(prev)) { rest += '-' + t; continue; }
    rest += (rest && !rest.endsWith(' ') ? ' · ' : '') + t;
  }
  const head = words.join(' ');
  const title = [head ? head.charAt(0).toUpperCase() + head.slice(1) : '', rest].filter(Boolean).join(' · ');
  return title || 'PDF';
}
