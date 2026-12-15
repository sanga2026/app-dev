import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { firstValueFrom } from 'rxjs';
import { UploadedAttachment, documentApiPath } from '../models/attachment.model';

type DocRef = Pick<UploadedAttachment, 'url' | 'storageKey'> & { mimeType?: string; filename?: string };

/**
 * Uploaded documents are private: the API serves them only to a signed-in
 * user who may see the record they belong to. A bare <img src> or <a href>
 * cannot send the sign-in token, so documents are fetched here through
 * HttpClient (the interceptor adds the token) and shown from a local
 * blob: URL. Used through the appDocSrc / appDocOpen directives.
 *
 * Blob URLs are cached per document for this browser tab and released on
 * clear() (sign-out), so a thumbnail list doesn't refetch on every render.
 */
@Injectable({ providedIn: 'root' })
export class SecureDocumentService {
  private readonly http = inject(HttpClient);
  private readonly msg = inject(MessageService);
  private readonly translate = inject(TranslateService);
  private readonly cache = new Map<string, Promise<string>>();

  /** Blob URL for a document, fetched once per tab. Rejects if not allowed. */
  objectUrl(doc: DocRef): Promise<string> {
    const path = documentApiPath(doc);
    if (!path) return Promise.resolve(doc.url ?? '');
    let hit = this.cache.get(path);
    if (!hit) {
      hit = firstValueFrom(this.http.get(path, { responseType: 'blob' })).then((blob) => URL.createObjectURL(blob));
      hit.catch(() => this.cache.delete(path));
      this.cache.set(path, hit);
    }
    return hit;
  }

  /** A file just uploaded from this browser belongs to no saved record yet,
   * so the server won't hand it out; preview it from the file in hand. */
  remember(doc: DocRef, file: Blob) {
    const path = documentApiPath(doc);
    if (path) this.cache.set(path, Promise.resolve(URL.createObjectURL(file)));
  }

  /** Opens a document in a new tab. The tab is opened synchronously inside
   * the click (so pop-up blockers allow it) and pointed at the file once it
   * has loaded. */
  async open(doc: DocRef) {
    const tab = window.open('', '_blank');
    if (!tab) {
      // Pop-up blocked. Never fall back to opening the file in THIS tab —
      // the user would lose the page (and any form) they were on.
      this.msg.add({
        severity: 'warn',
        summary: this.translate.instant('DOCUMENTS.POPUP_BLOCKED'),
        detail: this.translate.instant('DOCUMENTS.POPUP_BLOCKED_DETAIL'),
      });
      return;
    }
    tab.opener = null;
    tab.document.title = doc.filename ?? '';
    tab.document.body.style.cssText = 'font-family:sans-serif;color:#64748b;padding:24px';
    tab.document.body.textContent = this.translate.instant('DOCUMENTS.OPENING');
    try {
      tab.location.href = await this.objectUrl(doc);
    } catch {
      tab.close();
      this.msg.add({
        severity: 'warn',
        summary: this.translate.instant('DOCUMENTS.NOT_AVAILABLE'),
        detail: this.translate.instant('DOCUMENTS.NOT_AVAILABLE_DETAIL'),
      });
    }
  }

  /** Releases every cached file (call on sign-out). */
  clear() {
    for (const p of this.cache.values()) p.then((u) => URL.revokeObjectURL(u)).catch(() => undefined);
    this.cache.clear();
  }
}
