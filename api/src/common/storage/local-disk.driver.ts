import { createReadStream, existsSync } from 'fs';
import { mkdir, unlink, stat } from 'fs/promises';
import { join, normalize, sep } from 'path';
import { Readable } from 'stream';
import { StorageDriver, StoredObject } from './storage.types';
import { CodedNotFoundException } from '../utils/coded-exception.util';

/**
 * Documents on the API server's own filesystem — the behaviour the app has
 * always had, now expressed through the StorageDriver contract so it can be
 * swapped for object storage without touching a single call site.
 *
 * Files land in <cwd>/uploads/<context>/<uuid>.<ext>, and the key is simply
 * "<context>/<uuid>.<ext>" — the part after the uploads root.
 */
export class LocalDiskStorageDriver implements StorageDriver {
  readonly name = 'local' as const;

  constructor(private readonly root = join(process.cwd(), 'uploads')) {}

  isConfigured(): boolean {
    return true; // a local directory needs no credentials
  }

  /**
   * Keys are built by this app from a fixed context whitelist plus a generated
   * UUID, so they are already safe — but `read`/`delete` take a key that has
   * travelled through the database and, on the download route, the URL. This
   * refuses anything that escapes the uploads root, so a crafted key like
   * "../../.env" can never resolve to a real path.
   */
  private resolvePath(key: string): string {
    const clean = normalize(key).replace(/^([.]{2}[\\/])+/, '');
    const full = join(this.root, clean);
    if (!full.startsWith(this.root + sep)) {
      throw new CodedNotFoundException('UPLOADS.OBJECT_NOT_FOUND', 'Document not found.');
    }
    return full;
  }

  async save(context: string, file: Express.Multer.File): Promise<StoredObject> {
    // multer has already written the file to <root>/<context>/ via diskStorage,
    // so there is nothing to move — just describe where it landed.
    await mkdir(join(this.root, context), { recursive: true });
    return {
      key: `${context}/${file.filename}`,
      filename: file.originalname,
      mimeType: file.mimetype,
      size: file.size,
    };
  }

  async resolveUrl(key: string): Promise<string> {
    // Stored on the record as its identifier only — nothing serves this path
    // publicly; reads go through DocumentsController (/api/v1/documents/…).
    return `/uploads/${key}`;
  }

  async read(key: string) {
    const path = this.resolvePath(key);
    if (!existsSync(path)) {
      throw new CodedNotFoundException('UPLOADS.OBJECT_NOT_FOUND', 'Document not found.');
    }
    const info = await stat(path);
    return { stream: createReadStream(path) as Readable, size: info.size };
  }

  async delete(key: string): Promise<void> {
    try {
      await unlink(this.resolvePath(key));
    } catch {
      // Already gone, or never written — deleting is best-effort by contract.
    }
  }
}
