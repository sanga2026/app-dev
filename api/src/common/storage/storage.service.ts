import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { StorageDriver, StoredObject } from './storage.types';
import { LocalDiskStorageDriver } from './local-disk.driver';
import { ObjectStorageDriver } from './object-storage.driver';
import { CodedNotFoundException } from '../utils/coded-exception.util';

export type StorageDriverName = 'local' | 's3';

/**
 * The single entry point for storing and retrieving documents.
 *
 * Everything that touches an uploaded file goes through here, so moving to
 * object storage is a configuration change (STORAGE_DRIVER=s3 plus the S3_*
 * variables) — no controller, service, entity or frontend change anywhere.
 *
 * The part that makes a live migration safe is `driverFor()`. Reads are routed
 * by the driver named ON THE RECORD, not by whatever is configured right now.
 * A document written to local disk last year still resolves through the local
 * driver after the platform switches to S3, so the cutover does not have to be
 * a big-bang copy — files can be migrated in the background while both
 * backends serve reads.
 */
@Injectable()
export class StorageService implements OnModuleInit {
  private readonly logger = new Logger(StorageService.name);
  private readonly local = new LocalDiskStorageDriver();
  private readonly object = new ObjectStorageDriver();

  /** The driver NEW uploads are written with. */
  get active(): StorageDriver {
    return this.configuredName === 's3' ? this.object : this.local;
  }

  get configuredName(): StorageDriverName {
    return (process.env.STORAGE_DRIVER ?? 'local').toLowerCase() === 's3' ? 's3' : 'local';
  }

  /**
   * Fail at boot, not on a customer's first upload, if the platform is pointed
   * at object storage without the credentials to reach it.
   */
  onModuleInit(): void {
    const driver = this.active;
    if (!driver.isConfigured()) {
      this.logger.error(
        `[STORAGE] STORAGE_DRIVER='${this.configuredName}' but it is not fully configured — ` +
          `uploads will fail. Set S3_BUCKET, S3_REGION, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY.`,
      );
      return;
    }
    if (driver === this.object) {
      // Reach the bucket once at startup so a wrong key, region or bucket name
      // shows in the log now rather than on a customer's first upload. Not
      // awaited: a slow store must not hold up the API starting.
      void this.object.checkConnection().then((r) =>
        r.ok
          ? this.logger.log(`[STORAGE] Documents backed by S3 ${this.object.describe()} — bucket reachable.`)
          : this.logger.error(`[STORAGE] Cannot reach S3 ${this.object.describe()}: ${r.error}. Uploads and downloads will fail.`),
      );
      return;
    }
    this.logger.log(`[STORAGE] Documents backed by '${driver.name}' storage.`);
  }

  /** Reads follow the record, not the current configuration — see class doc. */
  private driverFor(name?: string | null): StorageDriver {
    return name === 's3' ? this.object : this.local;
  }

  async save(context: string, file: Express.Multer.File): Promise<StoredObject & { driver: StorageDriverName }> {
    const driver = this.active;
    const stored = await driver.save(context, file);
    return { ...stored, driver: driver.name };
  }

  async resolveUrl(key: string, driver?: string | null): Promise<string> {
    return this.driverFor(driver).resolveUrl(key);
  }

  async read(key: string, driver?: string | null) {
    return this.driverFor(driver).read(key);
  }

  /**
   * Read when the caller does not know which backend holds the object (the
   * download route only has the key). Tries the active driver first, then the
   * other one if it is usable — so during a move to S3 a file that has not been
   * copied yet still opens from disk, and after the move nothing depends on
   * the storageDriver field on old records being rewritten.
   */
  async readAny(key: string): ReturnType<StorageDriver["read"]> {
    const first = this.active;
    const second = first === this.object ? this.local : this.object;
    try {
      return await first.read(key);
    } catch (e) {
      if (!(e instanceof CodedNotFoundException) || !second.isConfigured()) throw e;
      return second.read(key);
    }
  }

  async delete(key: string, driver?: string | null): Promise<void> {
    return this.driverFor(driver).delete(key);
  }

  /**
   * Derives a storage key from a legacy attachment record that only has a URL
   * ("/uploads/customers/9f2c….png" -> "customers/9f2c….png").
   *
   * Every attachment written from now on carries its own `storageKey`. Rows
   * created before that field existed do not, and there are real ones in the
   * database — this keeps them readable through the same path instead of
   * needing a migration before the abstraction is usable.
   */
  static keyFromLegacyUrl(url: string | null | undefined): string | null {
    if (!url) return null;
    const m = /\/uploads\/(.+)$/.exec(url);
    return m ? m[1] : null;
  }
}
