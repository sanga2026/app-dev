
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

/**
 * THE one place the app turns a stored document into where it can be read.
 *
 * Documents are private: the API serves them only at
 * /documents/<context>/<file>, to a signed-in user who may see the record
 * they belong to. The path is API-relative — the HTTP interceptor adds the
 * API address and the sign-in token — so it must be fetched through
 * HttpClient, never used as a bare <img src>/<a href>. Templates use the
 * appDocSrc / appDocOpen directives (shared/directives/secure-doc.directive),
 * which do that.
 *
 * Records written before storageKey existed only carry the old
 * "/uploads/<context>/<file>" url; the key is the part after /uploads/.
 * Returns null for an absolute external URL (nothing of ours to protect).
 */
export function documentApiPath(a: Pick<UploadedAttachment, 'url' | 'storageKey'> | null | undefined): string | null {
  if (!a) return null;
  const key = a.storageKey || (a.url ?? '').replace(/^.*?\/uploads\//, '');
  if (!key || /^https?:/i.test(key)) return null;
  return `/documents/${key}`;
}
