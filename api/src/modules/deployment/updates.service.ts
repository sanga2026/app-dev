import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash, createPublicKey, verify } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, promises as fs } from 'node:fs';
import { basename, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { Repository } from 'typeorm';
import { CodedBadRequestException, CodedConflictException } from '../../common/utils/coded-exception.util';
import { InstallationStateEntity } from './entities/installation-state.entity';
import { releasePublicKey } from './deployment-keys';
import { LicenceService } from './licence.service';
import { appVersion, compareVersions, isOnPremise, updateFeedUrl, updatesDir } from './deployment.config';

/** One release, as the feed announces it or as read from an uploaded package. */
export interface ReleaseInfo {
  version: string;
  file: string;
  sha256: string;
  signature: string;
  publishedAt?: string | null;
  notes?: string | null;
  url?: string | null;
}

/** What the updater container last reported (updates/status.json). */
export interface UpdaterStatus {
  state: 'IDLE' | 'RUNNING' | 'DONE' | 'FAILED';
  type?: 'update' | 'backup';
  version?: string | null;
  step?: string | null;
  message?: string | null;
  startedAt?: string | null;
  finishedAt?: string | null;
  log?: string | null;
}

const FILE_RE = /^banking-os-(\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?)\.tar\.gz$/; // no "+": Docker tags cannot hold it
const LAST_CHECK_KEY = 'updateCheck';

/**
 * Updates for an on-premise installation (System → Updates):
 *  - online: check the feed and download the package;
 *  - no internet: upload the package (+ its .sig) brought on a USB stick.
 * Either way the package must carry our release signature. Installing is
 * done by the updater container (deploy/updater): the API only writes
 * `updates/request.json` and reads back `updates/status.json`, because a
 * container cannot safely replace itself.
 */
@Injectable()
export class UpdatesService {
  private readonly logger = new Logger(UpdatesService.name);

  constructor(
    @InjectRepository(InstallationStateEntity) private readonly state: Repository<InstallationStateEntity>,
    private readonly licences: LicenceService,
  ) {}

  /** The feed URL plus our licence id and version, so the provider sees which version each office server runs. */
  private async feedUrlWithCheckIn(base: string): Promise<string> {
    let licenceId = '';
    try {
      licenceId = (await this.licences.status()).licence?.licenceId ?? '';
    } catch { /* no licence yet: check anyway */ }
    const u = new URL(base);
    if (licenceId) u.searchParams.set('licence', licenceId);
    u.searchParams.set('version', appVersion());
    return u.toString();
  }

  private dir(sub = ''): string {
    const d = join(updatesDir(), sub);
    if (!existsSync(d)) mkdirSync(d, { recursive: true });
    return d;
  }

  /** Everything the Updates tab shows. */
  async overview() {
    const last = await this.state.findOne({ where: { key: LAST_CHECK_KEY } });
    const ready = await this.readyPackages();
    return {
      mode: isOnPremise() ? 'on-premise' : 'cloud',
      currentVersion: appVersion(),
      feedConfigured: !!updateFeedUrl(),
      lastCheck: last?.value ?? null,
      ready,
      updaterJob: await this.updaterStatus(), // not "updater": the audit-identity interceptor rewrites that key
      updaterSeenAt: await this.updaterSeenAt(),
      pendingRequest: existsSync(join(this.dir(), 'request.json')),
    };
  }

  /** Ask the feed whether a newer version exists (needs the internet). */
  async check() {
    this.assertOnPremise();
    const url = updateFeedUrl();
    if (!url) {
      throw new CodedBadRequestException('UPDATES.NO_FEED', 'Online update checks are not set up on this installation. Upload the update file instead.');
    }
    let feed: ReleaseInfo;
    try {
      const res = await fetch(await this.feedUrlWithCheckIn(url), { signal: AbortSignal.timeout(15_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      feed = (await res.json()) as ReleaseInfo;
    } catch (e: any) {
      const value = { at: new Date().toISOString(), ok: false, error: String(e?.message ?? e).slice(0, 200) };
      await this.state.save({ key: LAST_CHECK_KEY, value });
      throw new CodedBadRequestException('UPDATES.CHECK_FAILED', 'Could not reach the update server. Check the internet connection, or upload the update file instead.');
    }
    const newer = !!feed?.version && compareVersions(feed.version, appVersion()) > 0;
    const value = {
      at: new Date().toISOString(), ok: true, latest: feed?.version ?? null, newer,
      notes: feed?.notes ?? null, publishedAt: feed?.publishedAt ?? null,
    };
    await this.state.save({ key: LAST_CHECK_KEY, value: { ...value, release: feed } });
    return value;
  }

  /** Download the release the last check found, and verify it. */
  async download() {
    this.assertOnPremise();
    const last = await this.state.findOne({ where: { key: LAST_CHECK_KEY } });
    const rel: ReleaseInfo | undefined = last?.value?.release;
    if (!last?.value?.newer || !rel?.url || !FILE_RE.test(rel.file ?? '')) {
      throw new CodedBadRequestException('UPDATES.NOTHING_TO_DOWNLOAD', 'There is no newer version to download. Check for updates first.');
    }
    const target = join(this.dir('packages'), rel.file);
    const part = target + '.part';
    try {
      const res = await fetch(rel.url, { signal: AbortSignal.timeout(30 * 60_000) });
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
      await pipeline(Readable.fromWeb(res.body as any), createWriteStream(part));
    } catch (e: any) {
      await fs.rm(part, { force: true });
      throw new CodedBadRequestException('UPDATES.DOWNLOAD_FAILED', 'The download did not finish. Try again when the connection is steadier.');
    }
    await fs.rename(part, target);
    await fs.writeFile(target + '.sig', rel.signature.trim() + '\n');
    return this.verifyPackage(rel.file);
  }

  /** Save an uploaded package (+ signature) and verify it. */
  async upload(pkg: { originalname: string; path: string }, sig: { path: string } | null, sigText?: string) {
    this.assertOnPremise();
    const name = basename(pkg.originalname ?? '');
    if (!FILE_RE.test(name)) {
      await fs.rm(pkg.path, { force: true });
      throw new CodedBadRequestException('UPDATES.BAD_FILE_NAME', 'Choose the update file named like banking-os-1.2.0.tar.gz, exactly as your provider sent it.');
    }
    const signature = (sig ? await fs.readFile(sig.path, 'utf8') : sigText ?? '').trim();
    if (sig) await fs.rm(sig.path, { force: true });
    if (!signature) {
      await fs.rm(pkg.path, { force: true });
      throw new CodedBadRequestException('UPDATES.NO_SIGNATURE', 'The signature file (.sig) that came with the update is needed too.');
    }
    const target = join(this.dir('packages'), name);
    await fs.rm(target, { force: true });
    await fs.copyFile(pkg.path, target);
    await fs.rm(pkg.path, { force: true });
    await fs.writeFile(target + '.sig', signature + '\n');
    try {
      return await this.verifyPackage(name);
    } catch (e) {
      await fs.rm(target, { force: true });
      await fs.rm(target + '.sig', { force: true });
      throw e;
    }
  }

  /** Check a stored package against our release key. */
  async verifyPackage(file: string) {
    const m = file.match(FILE_RE);
    const path = join(this.dir('packages'), file);
    if (!m || !existsSync(path) || !existsSync(path + '.sig')) {
      throw new CodedBadRequestException('UPDATES.NOT_FOUND', 'That update file is not on this server.');
    }
    const sha256 = await this.sha256(path);
    const signature = (await fs.readFile(path + '.sig', 'utf8')).trim();
    let genuine = false;
    try {
      genuine = verify(null, Buffer.from(`${file}\n${sha256}`), createPublicKey(releasePublicKey()), Buffer.from(signature, 'base64'));
    } catch {
      genuine = false;
    }
    if (!genuine) {
      throw new CodedBadRequestException('UPDATES.NOT_GENUINE', 'This update file was not issued by your provider, or it was damaged on the way. Ask for it again.');
    }
    const { size } = await fs.stat(path);
    return { file, version: m[1], sha256, size, newer: compareVersions(m[1], appVersion()) > 0, verifiedAt: new Date().toISOString() };
  }

  /** Packages on the server that pass the signature check, newest first. */
  async readyPackages() {
    let names: string[] = [];
    try {
      names = (await fs.readdir(this.dir('packages'))).filter((n) => FILE_RE.test(n));
    } catch {
      names = [];
    }
    const out: any[] = [];
    for (const n of names) {
      try {
        out.push(await this.verifyPackage(n));
      } catch {
        /* not genuine or incomplete: not offered */
      }
    }
    return out.sort((a, b) => compareVersions(b.version, a.version));
  }

  /** Ask the updater to install a verified package (backs up first). */
  async requestInstall(file: string, userId: string) {
    this.assertOnPremise();
    const pkg = await this.verifyPackage(file);
    if (!pkg.newer) {
      throw new CodedBadRequestException('UPDATES.NOT_NEWER', `Version ${pkg.version} is not newer than the one running (${appVersion()}).`, { version: pkg.version, current: appVersion() });
    }
    return this.writeRequest({ type: 'update', file, version: pkg.version, sha256: pkg.sha256 }, userId);
  }

  /** Ask the updater for a backup right now. */
  async requestBackup(userId: string) {
    this.assertOnPremise();
    return this.writeRequest({ type: 'backup' }, userId);
  }

  private async writeRequest(body: Record<string, unknown>, userId: string) {
    const status = await this.updaterStatus();
    const reqPath = join(this.dir(), 'request.json');
    if (status.state === 'RUNNING' || existsSync(reqPath)) {
      throw new CodedConflictException('UPDATES.BUSY', 'An update or backup is already running. Wait for it to finish.');
    }
    const request = { ...body, requestedBy: userId, requestedAt: new Date().toISOString(), fromVersion: appVersion() };
    await fs.writeFile(reqPath + '.part', JSON.stringify(request, null, 2));
    await fs.rename(reqPath + '.part', reqPath);
    this.logger.log(`[UPDATES] requested ${body.type}${body.version ? ' ' + body.version : ''} by ${userId}`);
    return request;
  }

  async updaterStatus(): Promise<UpdaterStatus> {
    try {
      return JSON.parse(await fs.readFile(join(this.dir(), 'status.json'), 'utf8'));
    } catch {
      return { state: 'IDLE' };
    }
  }

  /** The updater touches updates/heartbeat every minute; null = never seen. */
  private async updaterSeenAt(): Promise<string | null> {
    try {
      return (await fs.stat(join(this.dir(), 'heartbeat'))).mtime.toISOString();
    } catch {
      return null;
    }
  }

  /** Hashes of packages already read, keyed by path + size + time (packages are 1–2 GB). */
  private readonly hashes = new Map<string, string>();

  private async sha256(path: string): Promise<string> {
    const { size, mtimeMs } = await fs.stat(path);
    const key = `${path}|${size}|${mtimeMs}`;
    const known = this.hashes.get(key);
    if (known) return known;
    const h = createHash('sha256');
    for await (const chunk of createReadStream(path)) h.update(chunk as Buffer);
    const hex = h.digest('hex');
    this.hashes.set(key, hex);
    return hex;
  }

  private assertOnPremise(): void {
    if (!isOnPremise()) {
      throw new CodedBadRequestException('UPDATES.CLOUD', 'This is a cloud installation; updates are installed by the platform team.');
    }
  }
}
