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
 * and certificate opens here first (shown with the browser's own PDF viewer,
 * which also zooms, searches, prints and saves); the person then chooses to
 * print or save it. Works the same on our cloud and on an office server: the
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

/** "account-statement-SB001006.pdf" → "Account statement SB001006". */
function titleFromFilename(name: string): string {
  const base = name.replace(/\.pdf$/i, '').replace(/[-_]+/g, ' ').trim();
  return base ? base.charAt(0).toUpperCase() + base.slice(1) : 'PDF';
}
