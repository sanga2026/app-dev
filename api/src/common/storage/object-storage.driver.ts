import { createReadStream } from 'fs';
import { unlink } from 'fs/promises';
import { Readable } from 'stream';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from '@aws-sdk/client-s3';
import { StorageDriver, StoredObject } from './storage.types';
import {
  CodedInternalServerErrorException,
  CodedNotFoundException,
} from '../utils/coded-exception.util';

/**
 * S3-compatible object storage (AWS S3, MinIO, DigitalOcean Spaces, Cloudflare
 * R2, Wasabi, Backblaze B2 …). Selected with STORAGE_DRIVER=s3.
 *
 * The bucket stays PRIVATE. Browsers never fetch from it directly: every read
 * goes through DocumentsController (/api/v1/documents/<key>), which checks who
 * is asking and then streams the object through `read()`. So no pre-signed
 * URLs are handed out and no bucket policy needs to allow public reads.
 *
 * Keys are driver-neutral ("customers/9f2c….png") and are the same on disk and
 * in the bucket, so moving existing files is a straight copy of
 * <api>/uploads/** to the bucket — see database/scripts/move-uploads-to-s3.ts.
 */
export class ObjectStorageDriver implements StorageDriver {
  readonly name = 's3' as const;

  private readonly bucket = process.env.S3_BUCKET ?? '';
  private readonly region = process.env.S3_REGION ?? '';
  /** Leave empty for AWS. Set for MinIO / Spaces / R2 etc. */
  private readonly endpoint = process.env.S3_ENDPOINT || undefined;
  private readonly accessKeyId = process.env.S3_ACCESS_KEY_ID ?? '';
  private readonly secretAccessKey = process.env.S3_SECRET_ACCESS_KEY ?? '';
  /** Path-style addressing (http://host/bucket/key). MinIO needs it; it is the
   *  default whenever a custom endpoint is set, and can be forced either way. */
  private readonly forcePathStyle =
    process.env.S3_FORCE_PATH_STYLE != null && process.env.S3_FORCE_PATH_STYLE !== ''
      ? process.env.S3_FORCE_PATH_STYLE === 'true'
      : !!this.endpoint;
  /** Server-side encryption. AES256 works everywhere that supports SSE; set
   *  S3_SSE=none for stores that reject the header (some MinIO setups). */
  private readonly sse = (process.env.S3_SSE ?? 'AES256').trim();
  /** Optional prefix so one bucket can hold several environments. */
  private readonly prefix = (process.env.S3_PREFIX ?? '').replace(/^\/+|\/+$/g, '');

  private clientInstance: S3Client | null = null;

  private get client(): S3Client {
    if (!this.clientInstance) {
      this.clientInstance = new S3Client({
        region: this.region,
        endpoint: this.endpoint,
        forcePathStyle: this.forcePathStyle,
        credentials: { accessKeyId: this.accessKeyId, secretAccessKey: this.secretAccessKey },
        maxAttempts: 3,
        // Newer SDKs add CRC checksums (aws-chunked bodies) to every upload by
        // default; several S3-compatible stores reject those. Only send them
        // when the operation requires it, unless talking to AWS itself.
        ...(this.endpoint
          ? { requestChecksumCalculation: 'WHEN_REQUIRED' as const, responseChecksumValidation: 'WHEN_REQUIRED' as const }
          : {}),
      });
    }
    return this.clientInstance;
  }

  isConfigured(): boolean {
    return !!(this.bucket && this.region && this.accessKeyId && this.secretAccessKey);
  }

  /** Bucket + endpoint for log lines — never the credentials. */
  describe(): string {
    return `bucket "${this.bucket}"${this.endpoint ? ` at ${this.endpoint}` : ` in ${this.region}`}`;
  }

  /** Startup check: can we reach the bucket with these credentials? */
  async checkConnection(): Promise<{ ok: boolean; error?: string }> {
    try {
      await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }));
      return { ok: true };
    } catch (e) {
      return { ok: false, error: this.errorText(e) };
    }
  }

  /** Object name in the bucket. Rejects anything that is not a plain
   *  "<context>/<file>" key, so a key that travelled through the database or
   *  a URL can never reach outside the app's own objects. */
  private objectKey(key: string): string {
    if (!/^[a-z0-9_-]+\/[A-Za-z0-9._-]+$/.test(key) || key.includes('..')) {
      throw new CodedNotFoundException('UPLOADS.OBJECT_NOT_FOUND', 'Document not found.');
    }
    return this.prefix ? `${this.prefix}/${key}` : key;
  }

  errorText(e: unknown): string {
    if (e instanceof S3ServiceException) {
      return `${e.name}${e.$metadata?.httpStatusCode ? ` (${e.$metadata.httpStatusCode})` : ''}`;
    }
    return e instanceof Error ? e.message : String(e);
  }

  private isMissing(e: unknown): boolean {
    if (!(e instanceof S3ServiceException)) return false;
    return e.name === 'NoSuchKey' || e.name === 'NotFound' || e.$metadata?.httpStatusCode === 404;
  }

  /**
   * multer has already written the upload to local disk (diskStorage), so this
   * streams that temp file into the bucket and removes the local copy. The
   * temp file is removed even if the upload fails — a failed upload must not
   * leave a customer's document sitting on the API's disk.
   */
  async save(context: string, file: Express.Multer.File): Promise<StoredObject> {
    const key = `${context}/${file.filename}`;
    try {
      await this.upload(key, file.path, file.mimetype, file.size, file.originalname);
    } catch (e) {
      throw new CodedInternalServerErrorException(
        'UPLOADS.STORAGE_WRITE_FAILED',
        `Could not store the document: ${this.errorText(e)}`,
      );
    } finally {
      await unlink(file.path).catch(() => {});
    }
    return { key, filename: file.originalname, mimeType: file.mimetype, size: file.size };
  }

  /** Stream a file on disk into the bucket under `key`. Used by save() and by
   *  the one-off move of existing uploads (database/scripts/move-uploads-to-s3). */
  async upload(key: string, path: string, contentType: string, size: number, originalName?: string): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: this.objectKey(key),
        Body: createReadStream(path),
        ContentType: contentType,
        ContentLength: size,
        ...(this.sse && this.sse.toLowerCase() !== 'none'
          ? { ServerSideEncryption: this.sse as 'AES256' }
          : {}),
        ...(originalName ? { Metadata: { originalname: encodeURIComponent(originalName) } } : {}),
      }),
    );
  }

  /** Size of the object in the bucket, or null if it is not there. */
  async sizeOf(key: string): Promise<number | null> {
    try {
      const res = await this.client.send(
        new HeadObjectCommand({ Bucket: this.bucket, Key: this.objectKey(key) }),
      );
      return res.ContentLength ?? 0;
    } catch (e) {
      if (this.isMissing(e)) return null;
      throw e;
    }
  }

  /** The identifier stored on the record — same shape as the local driver, so
   *  records look alike whichever backend wrote them. It is not served; reads
   *  go through DocumentsController. */
  async resolveUrl(key: string): Promise<string> {
    return `/uploads/${key}`;
  }

  async read(key: string): Promise<{ stream: Readable; mimeType?: string; size?: number }> {
    try {
      const res = await this.client.send(
        new GetObjectCommand({ Bucket: this.bucket, Key: this.objectKey(key) }),
      );
      if (!res.Body) {
        throw new CodedNotFoundException('UPLOADS.OBJECT_NOT_FOUND', 'Document not found.');
      }
      return {
        stream: res.Body as Readable,
        mimeType: res.ContentType,
        size: res.ContentLength,
      };
    } catch (e) {
      if (e instanceof CodedNotFoundException || this.isMissing(e)) {
        throw new CodedNotFoundException('UPLOADS.OBJECT_NOT_FOUND', 'Document not found.');
      }
      throw new CodedInternalServerErrorException(
        'UPLOADS.STORAGE_READ_FAILED',
        `Could not read the document: ${this.errorText(e)}`,
      );
    }
  }

  async delete(key: string): Promise<void> {
    try {
      await this.client.send(
        new DeleteObjectCommand({ Bucket: this.bucket, Key: this.objectKey(key) }),
      );
    } catch {
      // Best-effort by contract.
    }
  }
}
