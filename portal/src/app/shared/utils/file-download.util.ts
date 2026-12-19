import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { PdfPreviewService } from '../services/pdf-preview.service';

// Extracts the server-suggested filename from a Content-Disposition header
// (`attachment; filename="foo.csv"`) — falls back to the caller's default
// when the header is missing/unparseable rather than throwing.
function filenameFromContentDisposition(header: string | null, fallback: string): string {
  if (!header) return fallback;
  const match = /filename="?([^";]+)"?/i.exec(header);
  return match ? match[1] : fallback;
}

// With `responseType: 'blob'`, a failed request's JSON error body arrives as
// an unparsed Blob too — extractErrorMessage() would silently fall through
// to its generic fallback instead of showing the real backend message (e.g.
// a permission/feature-access denial). Re-reads that blob as text/JSON and
// rethrows an HttpErrorResponse shaped the normal way so every caller's
// existing extractErrorMessage(err) handling just works unmodified.
async function normalizeBlobError(err: unknown): Promise<never> {
  if (err instanceof HttpErrorResponse && err.error instanceof Blob) {
    const text = await err.error.text();
    let parsed: any = text;
    try { parsed = JSON.parse(text); } catch { /* not JSON, keep as plain text */ }
    throw new HttpErrorResponse({ error: parsed, status: err.status, statusText: err.statusText, url: err.url ?? undefined });
  }
  throw err;
}

// Fetches a file-download endpoint as a blob and triggers the browser's
// native save dialog — used by every report/export button across the app
// (account statement/passbook PDFs, transaction CSV exports at all 4 tenant
// levels) so each list component only needs a one-line call, not its own
// blob/anchor-tag plumbing.
export async function downloadFile(http: HttpClient, url: string, params: HttpParams, fallbackFilename: string): Promise<void> {
  const response = await firstValueFrom(
    http.get(url, { params, responseType: 'blob', observe: 'response' }),
  ).catch(normalizeBlobError);
  const blob = response.body as Blob;
  const filename = filenameFromContentDisposition(response.headers.get('Content-Disposition'), fallbackFilename);

  // PDFs open in the preview window first; the person prints or saves from there.
  const isPdf = (blob?.type ?? '').includes('pdf') || /\.pdf$/i.test(filename);
  if (isPdf && PdfPreviewService.instance) {
    PdfPreviewService.instance.open(blob, filename);
    return;
  }

  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(objectUrl);
}
