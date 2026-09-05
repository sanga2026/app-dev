import { environment } from '../../../environments/environment';

/** Shared shape for every "attachments" array in the app — ticket attachments,
 * customer KYC documents, loan supporting documents, chat file shares. */
export interface UploadedAttachment {
  /**
   * Where this can be fetched right now. Kept for the records written before
   * the storage abstraction existed; new code should prefer `storageKey`.
   */
  url: string;
  /**
   * Backend-neutral location ("customers/9f2c….png") — the durable identifier
   * that survives a move from local disk to object storage. Optional because
   * records created before this field existed genuinely do not have one.
   */
  storageKey?: string;
  /** Which backend wrote it, so a mixed local/bucket estate resolves correctly
   *  while a migration is in progress. */
  storageDriver?: string;
  filename: string;
  mimeType: string;
  size: number;
  uploadedAt: string;
  uploadedBy: string;
}

// Attachment URLs come back API-relative ("/uploads/tickets/xyz.png") since
// they're served as static files, not through the "/api/v1" JSON API prefix —
// strip that prefix off environment.apiUrl to get the file host to resolve against.
const FILE_ORIGIN = environment.apiUrl.replace(/\/api\/v1\/?$/, '');

/**
 * THE one place the whole app turns a stored document into a fetchable URL.
 * Every template and component already routes through here, which is what
 * makes the eventual switch to authenticated/object-storage delivery a change
 * to this function alone.
 *
 * Today: the static /uploads path the API serves off local disk.
 *
 * When documents are made private, this becomes
 *   `${environment.apiUrl}/documents/${storageKey}`
 * pointing at DocumentsController — which needs the auth header, so callers
 * using it as a bare <img src> or <a href> will need a blob fetch through
 * HttpClient. That is the reason the switch is deliberately NOT flipped yet:
 * it is a real change in how images are loaded, not a URL swap, and it should
 * land on its own rather than in the middle of end-to-end testing.
 */
export function resolveAttachmentUrl(pathOrKey: string): string {
  if (!pathOrKey) return '';
  return pathOrKey.startsWith('http') ? pathOrKey : `${FILE_ORIGIN}${pathOrKey}`;
}

/**
 * Preferred accessor: takes the whole attachment so it can use `storageKey`
 * when present and fall back to the legacy `url` when it is not. New code
 * should call this rather than resolveAttachmentUrl(a.url), so that when
 * delivery moves behind the authenticated route there is nothing left reading
 * the stored URL directly.
 */
export function attachmentUrl(a: Pick<UploadedAttachment, 'url' | 'storageKey'> | null | undefined): string {
  if (!a) return '';
  return resolveAttachmentUrl(a.storageKey ? `/uploads/${a.storageKey}` : a.url);
}
