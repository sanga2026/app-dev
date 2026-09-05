import { Readable } from 'stream';
import { StorageDriver, StoredObject } from './storage.types';
import { CodedInternalServerErrorException } from '../utils/coded-exception.util';

/**
 * S3-compatible object storage (AWS S3, MinIO, DigitalOcean Spaces, Azure Blob
 * via its S3 gateway, GCS via interoperability).
 *
 * This is the deployment target. It is written out in full — configuration,
 * key layout, URL strategy, error handling — with exactly four SDK calls left
 * to fill in, each marked `SDK:`. Nothing else about the app needs to change
 * to adopt it: no call site, no stored record, no frontend code.
 *
 * TO ACTIVATE, when you are ready to deploy:
 *   1. npm i @aws-sdk/client-s3 @aws-sdk/s3-request-presigner
 *   2. Uncomment the import block and the four `SDK:` bodies below.
 *   3. Set STORAGE_DRIVER=s3 plus the S3_* variables (see isConfigured()).
 *   4. Migrate existing files — see MIGRATION below.
 *
 * MIGRATION of the documents already on disk:
 *   Keys are driver-neutral and unchanged by the move ("customers/9f2c….png"),
 *   and every attachment record already stores its key and the driver that
 *   wrote it. So migrating is a straight copy of <cwd>/uploads/** into the
 *   bucket under the same relative paths — no database rewrite at all. Records
 *   written under 'local' keep working during the transition because
 *   StorageService routes each read to the driver named on the record itself.
 */
export class ObjectStorageDriver implements StorageDriver {
  readonly name = 's3' as const;

  private readonly bucket = process.env.S3_BUCKET ?? '';
  private readonly region = process.env.S3_REGION ?? '';
  private readonly endpoint = process.env.S3_ENDPOINT || undefined; // MinIO/Spaces
  private readonly accessKeyId = process.env.S3_ACCESS_KEY_ID ?? '';
  private readonly secretAccessKey = process.env.S3_SECRET_ACCESS_KEY ?? '';
  /** Pre-signed URL lifetime. Short by design: these URLs grant access to a
   *  customer's KYC document to anyone holding them. */
  private readonly signedUrlTtlSeconds = Number(process.env.S3_SIGNED_URL_TTL_SECONDS ?? 300);

  // private client = new S3Client({
  //   region: this.region,
  //   endpoint: this.endpoint,
  //   forcePathStyle: !!this.endpoint,           // MinIO and most S3 clones need this
  //   credentials: { accessKeyId: this.accessKeyId, secretAccessKey: this.secretAccessKey },
  // });

  isConfigured(): boolean {
    return !!(this.bucket && this.region && this.accessKeyId && this.secretAccessKey);
  }

  private notWired(): never {
    throw new CodedInternalServerErrorException(
      'UPLOADS.STORAGE_DRIVER_NOT_WIRED',
      'Object storage is selected but its SDK calls are not enabled yet. See object-storage.driver.ts.',
    );
  }

  /**
   * The file has already been written to local disk by multer before this
   * runs, so uploading means streaming that temp file up and then removing it.
   * (Switching multer to memoryStorage would avoid the disk hop, but buffers a
   * whole file in RAM per request — not worth it for 10MB scans.)
   */
  async save(context: string, file: Express.Multer.File): Promise<StoredObject> {
    const key = `${context}/${file.filename}`;
    // SDK: upload
    // await this.client.send(new PutObjectCommand({
    //   Bucket: this.bucket,
    //   Key: key,
    //   Body: createReadStream(file.path),
    //   ContentType: file.mimetype,
    //   ContentLength: file.size,
    //   ServerSideEncryption: 'AES256',        // encryption at rest
    //   Metadata: { originalName: encodeURIComponent(file.originalname) },
    // }));
    // await unlink(file.path).catch(() => {}); // drop the local temp copy
    // return { key, filename: file.originalname, mimeType: file.mimetype, size: file.size };
    void key;
    this.notWired();
  }

  /**
   * A short-lived pre-signed URL rather than a public object URL — the bucket
   * itself stays private. This is also why StorageDriver.resolveUrl is async.
   */
  async resolveUrl(key: string): Promise<string> {
    // SDK: presign
    // return getSignedUrl(
    //   this.client,
    //   new GetObjectCommand({ Bucket: this.bucket, Key: key }),
    //   { expiresIn: this.signedUrlTtlSeconds },
    // );
    void key;
    this.notWired();
  }

  async read(key: string): Promise<{ stream: Readable; mimeType?: string; size?: number }> {
    // SDK: get
    // const res = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    // return { stream: res.Body as Readable, mimeType: res.ContentType, size: res.ContentLength };
    void key;
    this.notWired();
  }

  async delete(key: string): Promise<void> {
    // SDK: delete
    // await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
    void key;
    this.notWired();
  }
}
