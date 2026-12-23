import { CodedBadRequestException } from '../utils/coded-exception.util';
import { MulterOptions } from '@nestjs/platform-express/multer/interfaces/multer-options.interface';
import { diskStorage } from 'multer';
import { join } from 'path';
import { randomUUID } from 'crypto';
import { mkdirSync, unlink, openSync, readSync, closeSync } from 'fs';

// Images + PDFs only — every document-attachment use case in this app
// (support tickets, KYC proofs, loan supporting documents, chat file shares)
// is a screenshot/scan/statement, never an executable or arbitrary file type.
export const ALLOWED_UPLOAD_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'application/pdf',
]);

// multer's own hard limit — an absolute ceiling no platform setting can ever
// exceed, so a misconfigured/malicious MAX_UPLOAD_SIZE_MB setting can't turn
// into an unbounded-upload DoS vector. The actual, operator-tunable limit
// (see resolveMaxUploadBytes below) is enforced separately, after multer
// accepts the file, since MulterOptions are built once at bootstrap and
// can't read a live GlobalSettingsService value per request.
export const UPLOAD_HARD_CEILING_BYTES = 25 * 1024 * 1024; // 25 MB
export const DEFAULT_MAX_UPLOAD_SIZE_MB = 10;

export interface UploadedAttachment {
  /**
   * Where a browser can fetch this right now. Derived from `storageKey` at
   * write time and kept on the record for backwards compatibility with the
   * rows (and readers) that predate storageKey — but it is NOT the durable
   * identifier. Anything resolving a document should prefer storageKey.
   */
  url: string;
  /**
   * The durable, backend-neutral location ("customers/9f2c….png"). This is
   * what survives a move to object storage: the same key addresses the same
   * document whether it lives on local disk or in a bucket, so migrating is a
   * file copy with no database rewrite. See StorageDriver's doc comment.
   */
  storageKey?: string;
  /** Which backend actually wrote it, so reads can be routed per-record while
   *  a migration is in progress rather than needing a big-bang cutover. */
  storageDriver?: string;
  filename: string;
  mimeType: string;
  size: number;
  uploadedAt: string;
  uploadedBy: string;
}

/**
 * Shared multer config for every "attach a document/image" endpoint in the
 * app — one place for the mime/size policy instead of it drifting between
 * tickets/customers/loans/chat as each was added. `subfolder` is a fixed
 * string chosen by the calling controller (never taken from user input), so
 * there's no path-traversal surface even though the folder varies by feature.
 */
export function buildUploadInterceptorOptions(
  subfolder: string,
): MulterOptions {
  const dir = join(process.cwd(), 'uploads', subfolder);
  mkdirSync(dir, { recursive: true });

  return {
    storage: diskStorage({
      destination: dir,
      // Never trust the original filename for the on-disk path — a fresh
      // random name plus the (validated) extension is the only thing written.
      filename: (_req, file, cb) =>
        cb(null, `${randomUUID()}${EXT_FOR_MIME[file.mimetype] ?? ''}`),
    }),
    limits: { fileSize: UPLOAD_HARD_CEILING_BYTES },
    fileFilter: (_req, file, cb) => {
      if (!ALLOWED_UPLOAD_MIME_TYPES.has(file.mimetype)) {
        cb(
          new CodedBadRequestException(
            'UPLOADS.MIME_TYPE_NOT_ALLOWED',
            'Only PNG, JPEG, WEBP, GIF images or PDF files are allowed.',
          ),
          false,
        );
        return;
      }
      cb(null, true);
    },
  };
}

/**
 * Same policy as buildUploadInterceptorOptions, but for a single route that
 * serves several contexts via a `:context` path param (e.g. `/uploads/:context`)
 * — multer's `destination` callback receives the live `req` at request time,
 * so the target subfolder can be picked dynamically instead of needing one
 * static @UseInterceptors config per context. `allowedContexts` is a fixed
 * whitelist the caller controls, never taken from user input beyond matching
 * against it, so this can't be used to write outside `uploads/`.
 */
export function buildDynamicContextUploadOptions(
  allowedContexts: readonly string[],
): MulterOptions {
  return {
    storage: diskStorage({
      destination: (req, _file, cb) => {
        const context = String(req.params?.context ?? '');
        if (!allowedContexts.includes(context)) {
          cb(
            new CodedBadRequestException('UPLOADS.UNKNOWN_CONTEXT', `Unknown upload context '${context}'.`, { context }),
            '',
          );
          return;
        }
        const dir = join(process.cwd(), 'uploads', context);
        mkdirSync(dir, { recursive: true });
        cb(null, dir);
      },
      filename: (_req, file, cb) =>
        cb(null, `${randomUUID()}${EXT_FOR_MIME[file.mimetype] ?? ''}`),
    }),
    limits: { fileSize: UPLOAD_HARD_CEILING_BYTES },
    fileFilter: (_req, file, cb) => {
      if (!ALLOWED_UPLOAD_MIME_TYPES.has(file.mimetype)) {
        cb(
          new CodedBadRequestException(
            'UPLOADS.MIME_TYPE_NOT_ALLOWED',
            'Only PNG, JPEG, WEBP, GIF images or PDF files are allowed.',
          ),
          false,
        );
        return;
      }
      cb(null, true);
    },
  };
}

export function toUploadedAttachment(
  subfolder: string,
  file: Express.Multer.File,
  uploadedBy: string,
  storage?: { key: string; driver: string; url?: string },
): UploadedAttachment {
  const key = storage?.key ?? `${subfolder}/${file.filename}`;
  return {
    url: storage?.url ?? `/uploads/${key}`,
    storageKey: key,
    storageDriver: storage?.driver ?? 'local',
    filename: file.originalname,
    mimeType: file.mimetype,
    size: file.size,
    uploadedAt: new Date().toISOString(),
    uploadedBy,
  };
}

/**
 * The operator-tunable side of the size policy — reads the platform's
 * MAX_UPLOAD_SIZE_MB setting (falls back to DEFAULT_MAX_UPLOAD_SIZE_MB if
 * unset/invalid) and clamps it to UPLOAD_HARD_CEILING_BYTES. Takes just the
 * one method it needs rather than the concrete GlobalSettingsService type,
 * so this file doesn't have to import across module boundaries.
 */
export async function resolveMaxUploadBytes(settingsSource: {
  getAllSettings(): Promise<Record<string, any>>;
}): Promise<number> {
  const settings = await settingsSource.getAllSettings();
  const configuredMb = Number(settings['MAX_UPLOAD_SIZE_MB']);
  const mb =
    Number.isFinite(configuredMb) && configuredMb > 0
      ? configuredMb
      : DEFAULT_MAX_UPLOAD_SIZE_MB;
  return Math.min(mb * 1024 * 1024, UPLOAD_HARD_CEILING_BYTES);
}

/**
 * multer already accepted the file to disk (under the hard ceiling) before
 * this ever runs — this enforces the live, lower, configurable limit on top,
 * and deletes the now-rejected file so a stricter-than-default setting never
 * leaves orphaned uploads behind.
 */
/** Saved files take their extension from the checked type, never from the uploader's name. */
const EXT_FOR_MIME: Record<string, string> = {
  'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif', 'application/pdf': '.pdf',
};

/** True when the file's first bytes are really the type the browser claimed. */
function contentMatches(path: string, mime: string): boolean {
  let b: Buffer;
  try {
    const fd = openSync(path, 'r');
    try { b = Buffer.alloc(12); readSync(fd, b, 0, 12, 0); } finally { closeSync(fd); }
  } catch { return false; }
  const hex = b.toString('hex');
  switch (mime) {
    case 'image/png': return hex.startsWith('89504e470d0a1a0a');
    case 'image/jpeg': return hex.startsWith('ffd8ff');
    case 'image/gif': return b.toString('ascii', 0, 6) === 'GIF87a' || b.toString('ascii', 0, 6) === 'GIF89a';
    case 'image/webp': return b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP';
    case 'application/pdf': return b.toString('ascii', 0, 5) === '%PDF-';
    default: return false;
  }
}

export function assertWithinUploadLimit(
  file: Express.Multer.File,
  maxBytes: number,
): void {
  if (file.size > maxBytes) {
    if (file.path) unlink(file.path, () => {}); // best-effort cleanup, never blocks the error response on it
    const maxMb = (maxBytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, '');
    throw new CodedBadRequestException(
      'UPLOADS.FILE_TOO_LARGE',
      `File exceeds the maximum allowed size of ${maxMb}MB.`,
      { maxMb },
    );
  }
  // A renamed file (script, page, program) claiming to be an image or PDF is refused.
  if (file.path && !contentMatches(file.path, file.mimetype)) {
    unlink(file.path, () => {});
    throw new CodedBadRequestException(
      'UPLOADS.CONTENT_MISMATCH',
      'This file is not a real PNG, JPEG, WEBP, GIF image or PDF. Please choose the original file.',
    );
  }
}
