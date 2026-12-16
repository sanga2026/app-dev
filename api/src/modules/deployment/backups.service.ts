import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { HeadObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { createReadStream, promises as fs } from 'node:fs';
import { join } from 'node:path';
import { Repository } from 'typeorm';
import { InstallationStateEntity } from './entities/installation-state.entity';
import { backupsDir, isOnPremise } from './deployment.config';

const CLOUD_KEY = 'cloudBackupCopy';
const BACKUP_RE = /^(db|uploads)-(\d{8})-(\d{4})\.(dump|tar\.gz)$/;

/**
 * Backups for the System → Backups tab. The backup container writes the
 * files (deploy/scripts/backup-now.sh: nightly, and on request through the
 * updater) and copies them to a backup disk when one is plugged in. This
 * service lists them and, on an on-premise server with internet, copies the
 * newest one to a cloud bucket (BACKUP_S3_BUCKET) — off the premises, in
 * case of fire or theft.
 */
@Injectable()
export class BackupsService {
  private readonly logger = new Logger(BackupsService.name);
  private running = false;

  constructor(@InjectRepository(InstallationStateEntity) private readonly state: Repository<InstallationStateEntity>) {}

  /** Backup files, newest first, plus copy status. */
  async overview() {
    const dir = backupsDir();
    let files: { name: string; kind: 'db' | 'uploads'; takenAt: string; size: number }[] = [];
    try {
      for (const name of await fs.readdir(dir)) {
        const m = name.match(BACKUP_RE);
        if (!m) continue;
        const st = await fs.stat(join(dir, name));
        const takenAt = `${m[2].slice(0, 4)}-${m[2].slice(4, 6)}-${m[2].slice(6, 8)}T${m[3].slice(0, 2)}:${m[3].slice(2)}:00`;
        files.push({ name, kind: m[1] as 'db' | 'uploads', takenAt, size: st.size });
      }
    } catch {
      files = [];
    }
    files.sort((a, b) => (a.takenAt < b.takenAt ? 1 : -1));
    const read = async (f: string) => fs.readFile(join(dir, f), 'utf8').then((t) => t.trim()).catch(() => null);
    const disk = await read('.last-copy');
    const cloud = await this.state.findOne({ where: { key: CLOUD_KEY } });
    return {
      folderFound: await fs.stat(dir).then(() => true).catch(() => false),
      lastSuccess: await read('.last-success'),
      latest: files[0] ?? null,
      files: files.slice(0, 60),
      disk: disk ? this.parseCopy(disk) : null,
      cloud: {
        configured: !!this.bucket(),
        last: cloud?.value ?? null,
      },
    };
  }

  /** `.last-copy` is "<ISO time> <OK|NO_DISK|FAILED> <detail>". */
  private parseCopy(line: string) {
    const [at, result, ...rest] = line.split(' ');
    return { at, result, detail: rest.join(' ') || null };
  }

  private bucket(): string {
    return (process.env.BACKUP_S3_BUCKET ?? '').trim();
  }

  /** Every hour on an on-premise server: copy the newest backup off-site if it is not there yet. */
  @Cron('17 * * * *')
  async copyToCloud(): Promise<void> {
    if (!isOnPremise() || !this.bucket() || this.running) return;
    this.running = true;
    try {
      const { files } = await this.overview();
      const newestDb = files.find((f) => f.kind === 'db');
      if (!newestDb) return;
      const stamp = newestDb.name.slice(3, 16); // YYYYMMDD-HHMM
      const pair = files.filter((f) => f.name.includes(stamp));
      const client = this.client();
      const prefix = (process.env.BACKUP_S3_PREFIX ?? 'banking-os-backups').replace(/^\/+|\/+$/g, '');
      for (const f of pair) {
        const Key = `${prefix}/${f.name}`;
        const there = await client.send(new HeadObjectCommand({ Bucket: this.bucket(), Key })).then(() => true).catch(() => false);
        if (there) continue;
        await client.send(new PutObjectCommand({
          Bucket: this.bucket(), Key, Body: createReadStream(join(backupsDir(), f.name)), ContentLength: f.size,
          ServerSideEncryption: (process.env.S3_SSE ?? 'AES256') === 'none' ? undefined : 'AES256',
        }));
        this.logger.log(`[BACKUP] copied ${f.name} to the cloud bucket`);
      }
      await this.state.save({ key: CLOUD_KEY, value: { at: new Date().toISOString(), ok: true, file: newestDb.name } });
    } catch (e: any) {
      // No internet is the normal case for some branches — note it, try next hour.
      await this.state
        .save({ key: CLOUD_KEY, value: { at: new Date().toISOString(), ok: false, error: String(e?.name ?? e?.message ?? e).slice(0, 200) } })
        .catch(() => undefined);
    } finally {
      this.running = false;
    }
  }

  private client(): S3Client {
    const env = (k: string) => process.env[`BACKUP_${k}`] || process.env[k] || undefined;
    return new S3Client({
      region: env('S3_REGION') ?? 'ap-south-1',
      endpoint: env('S3_ENDPOINT'),
      forcePathStyle: env('S3_FORCE_PATH_STYLE') === 'true',
      credentials: env('S3_ACCESS_KEY_ID')
        ? { accessKeyId: env('S3_ACCESS_KEY_ID')!, secretAccessKey: env('S3_SECRET_ACCESS_KEY') ?? '' }
        : undefined,
    });
  }
}
