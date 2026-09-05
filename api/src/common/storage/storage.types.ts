import { Readable } from 'stream';

/**
 * The contract every document-storage backend implements.
 *
 * Documents live on the API server's local disk today. That is fine for a
 * single box, and wrong the moment there are two: a second instance cannot see
 * the first one's files, and a container redeploy loses them. The intended
 * destination is object storage (S3 / Azure Blob / GCS).
 *
 * Rather than leave that as a rewrite, everything that touches a stored file
 * goes through this interface, so switching backends is implementing one class
 * and changing STORAGE_DRIVER — no call site changes.
 *
 * The critical design point is the KEY. A driver-neutral key
 * ("customers/9f2c….png") is what gets persisted on the owning record, never a
 * backend-specific URL. A URL is derived from the key at read time by whichever
 * driver is active — a static path today, a pre-signed object URL later. Had
 * the URL been the stored value (as it was originally), every historical row
 * would have pointed at a dead path the day storage moved.
 */
export interface StoredObject {
  /** Driver-neutral location, e.g. "customers/9f2c….png". Never a URL. */
  key: string;
  /** The name the user uploaded it under — display only, never a path. */
  filename: string;
  mimeType: string;
  size: number;
}

export interface StorageDriver {
  /** Stable identifier persisted alongside the key, so a record written under
   *  one backend can still be read after the platform moves to another. */
  readonly name: 'local' | 's3';

  /** Persist an already-received file and return its driver-neutral key. */
  save(context: string, file: Express.Multer.File): Promise<StoredObject>;

  /** A URL a browser can fetch. Static path for local; for object storage this
   *  becomes a short-lived pre-signed URL, which is why it may be async. */
  resolveUrl(key: string): Promise<string>;

  /** Read the object back — used by the authenticated download route, and the
   *  only viable path once files no longer sit on the API's own disk. */
  read(key: string): Promise<{ stream: Readable; mimeType?: string; size?: number }>;

  /** Best-effort delete. Used when an upload is rejected after being written,
   *  and by any future retention/erasure policy. */
  delete(key: string): Promise<void>;

  /** Whether this driver is usable with the current configuration. Lets the
   *  app fail loudly at boot rather than on a customer's first upload. */
  isConfigured(): boolean;
}
