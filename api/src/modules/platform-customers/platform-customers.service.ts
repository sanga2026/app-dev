import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { createPrivateKey, randomBytes, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { CodedBadRequestException, CodedNotFoundException } from '../../common/utils/coded-exception.util';
import { UserEntity } from '../users/entities/user.entity';
import { TenantLifecycleService } from '../tenant-lifecycle/tenant-lifecycle.service';
import { compareVersions } from '../deployment/deployment.config';
import { IssuedLicenceEntity } from './entities/issued-licence.entity';
import { SoftwareReleaseEntity } from './entities/software-release.entity';
import { BankAdminsQueryDto, IssueLicenceDto, PublishReleaseDto } from './dto/platform-customers.dto';

const b64url = (b: Buffer) => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const today = () => new Date().toISOString().slice(0, 10);

/**
 * The platform's view of its customers (docs/on-premise.md, docs/platform.md):
 * how many banks on the cloud and on office servers, in which state; every
 * bank's primary admin; office servers with their licences and last
 * check-in; signed releases and the update feed office servers read.
 */
@Injectable()
export class PlatformCustomersService {
  private readonly logger = new Logger(PlatformCustomersService.name);

  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(IssuedLicenceEntity) private readonly licences: Repository<IssuedLicenceEntity>,
    @InjectRepository(SoftwareReleaseEntity) private readonly releases: Repository<SoftwareReleaseEntity>,
    private readonly lifecycle: TenantLifecycleService,
  ) {}

  /** Cross-bank reads need the platform scope (tenant tables are under RLS). */
  private platform<T>(fn: (m: EntityManager) => Promise<T>): Promise<T> {
    return this.dataSource.transaction(async (m) => {
      await m.query(`SELECT set_config('app.platform_scope', 'on', true)`);
      return fn(m);
    });
  }

  // ── Analytics ────────────────────────────────────────────────────────

  async summary() {
    return this.platform(async (m) => {
      const [banks] = await m.query(`
        SELECT
          count(*)::int AS total,
          count(*) FILTER (WHERE "hostingModel" = 'CLOUD')::int AS cloud,
          count(*) FILTER (WHERE "hostingModel" = 'ON_PREMISE')::int AS "onPremise",
          count(*) FILTER (WHERE "hostingModel" = 'CLOUD' AND "isActive" AND "deploymentStatus" = 'ACTIVE')::int AS "cloudLive",
          count(*) FILTER (WHERE "hostingModel" = 'CLOUD' AND "isActive" AND "deploymentStatus" = 'DRAFT')::int AS "cloudSettingUp",
          count(*) FILTER (WHERE "hostingModel" = 'CLOUD' AND NOT "isActive")::int AS "cloudSuspended",
          count(*) FILTER (WHERE "hostingModel" = 'ON_PREMISE' AND NOT "isActive")::int AS "onPremiseStopped",
          count(*) FILTER (WHERE created_at >= date_trunc('month', now()))::int AS "newThisMonth",
          count(*) FILTER (WHERE "hostingModel" = 'ON_PREMISE' AND created_at >= date_trunc('month', now()))::int AS "newOnPremiseThisMonth"
        FROM banks WHERE deleted_at IS NULL`);
      const [branches] = await m.query(`
        SELECT count(*)::int AS total,
               count(*) FILTER (WHERE br."isActive")::int AS active,
               count(*) FILTER (WHERE NOT br."isActive" AND br."activatedAt" IS NOT NULL)::int AS suspended,
               count(*) FILTER (WHERE br."activatedAt" IS NULL)::int AS "notYetActive"
          FROM branches br JOIN banks b ON b.id = br."bankId"
         WHERE br.deleted_at IS NULL AND b.deleted_at IS NULL AND b."hostingModel" = 'CLOUD'`);
      const [users] = await m.query(`
        SELECT count(*)::int AS total,
               count(*) FILTER (WHERE u."lastLoginAt" >= now() - interval '30 days')::int AS "activeLast30Days"
          FROM users u JOIN banks b ON b.id = u."bankId"
         WHERE u.deleted_at IS NULL AND u."isActive" AND b."hostingModel" = 'CLOUD'`);
      const [lic] = await m.query(`
        WITH latest AS (
          SELECT DISTINCT ON (l.bank_id) l.* FROM issued_licences l
            JOIN banks b ON b.id = l.bank_id AND b.deleted_at IS NULL AND b."hostingModel" = 'ON_PREMISE'
           ORDER BY l.bank_id, l.valid_until DESC)
        SELECT count(*)::int AS licensed,
               count(*) FILTER (WHERE valid_until >= current_date)::int AS valid,
               count(*) FILTER (WHERE valid_until >= current_date AND valid_until < current_date + 60)::int AS "expiring60",
               count(*) FILTER (WHERE valid_until < current_date)::int AS expired,
               count(*) FILTER (WHERE last_seen_at >= now() - interval '7 days')::int AS "seenLast7Days"
          FROM latest`);
      const [{ unlicensed }] = await m.query(`
        SELECT count(*)::int AS unlicensed FROM banks b
         WHERE b.deleted_at IS NULL AND b."hostingModel" = 'ON_PREMISE'
           AND NOT EXISTS (SELECT 1 FROM issued_licences l WHERE l.bank_id = b.id)`);
      const versions = await m.query(`
        WITH latest AS (
          SELECT DISTINCT ON (l.bank_id) l.last_seen_version FROM issued_licences l
           WHERE l.last_seen_version IS NOT NULL ORDER BY l.bank_id, l.last_seen_at DESC)
        SELECT last_seen_version AS version, count(*)::int AS banks FROM latest GROUP BY 1 ORDER BY 1 DESC`);
      const events30 = await m.query(`
        SELECT action, count(*)::int AS n FROM tenant_lifecycle_events
         WHERE created_at >= now() - interval '30 days' GROUP BY action`);
      const reasons = await m.query(`
        SELECT action, reason_code AS "reasonCode", count(*)::int AS n FROM tenant_lifecycle_events
         WHERE reason_code IS NOT NULL AND created_at >= now() - interval '365 days'
         GROUP BY action, reason_code ORDER BY n DESC LIMIT 20`);
      const latest = await this.releases.find({ where: { withdrawn: false } });
      latest.sort((a, b) => compareVersions(b.version, a.version));
      return {
        banks,
        branches,
        users,
        licences: { ...lic, unlicensed },
        officeServerVersions: versions,
        latestRelease: latest[0]?.version ?? null,
        last30Days: Object.fromEntries(events30.map((r: any) => [r.action, r.n])),
        reasons,
        recent: await this.lifecycle.recent(12),
      };
    });
  }

  async recentEvents(limit: number) {
    return this.lifecycle.recent(limit);
  }

  // ── Bank admins ──────────────────────────────────────────────────────

  /**
   * Every bank's primary admin (the first Bank Admin, the one the platform
   * created at onboarding). The platform always may see and help this one
   * person — the same rule as resend-welcome / reset-password on the bank
   * page — while the rest of a bank's staff stay behind support access.
   */
  async bankAdmins(q: BankAdminsQueryDto) {
    const limit = q.limit ?? 25;
    const offset = q.offset ?? 0;
    const where: string[] = ['b.deleted_at IS NULL'];
    const p: any[] = [];
    if (q.search) {
      p.push(`%${q.search}%`);
      where.push(`(b.name ILIKE $${p.length} OR a.email ILIKE $${p.length} OR a.username ILIKE $${p.length} OR (a."firstName" || ' ' || a."lastName") ILIKE $${p.length})`);
    }
    if (q.hostingModel) { p.push(q.hostingModel); where.push(`b."hostingModel" = $${p.length}`); }
    if (q.state === 'active') where.push(`a."isActive" AND a."lastLoginAt" IS NOT NULL`);
    if (q.state === 'pending') where.push(`a."isActive" AND a."lastLoginAt" IS NULL`);
    if (q.state === 'off') where.push(`NOT a."isActive"`);
    const sql = `
      WITH admins AS (
        SELECT DISTINCT ON (u."bankId") u.*
          FROM users u
         WHERE u."roleType" = 'BANK_ADMIN' AND u.deleted_at IS NULL
         ORDER BY u."bankId", u.created_at ASC)
      SELECT a.id, a."firstName", a."lastName", a.email, a.username, a."phoneNumber",
             a."isActive", a."lastLoginAt", a."initialPasswordSet", a."mustChangePassword", a."isLocked",
             a.created_at AS "createdAt",
             b.id AS "bankId", b.name AS "bankName", b."hostingModel", b."deploymentStatus", b."isActive" AS "bankActive",
             count(*) OVER()::int AS total
        FROM admins a JOIN banks b ON b.id = a."bankId"
       WHERE ${where.join(' AND ')}
       ORDER BY b.name ASC
       LIMIT ${Number(limit)} OFFSET ${Number(offset)}`;
    const rows = await this.platform((m) => m.query(sql, p));
    const total = rows[0]?.total ?? 0;
    return {
      success: true,
      data: rows.map(({ total: _t, ...r }: any) => ({
        ...r,
        // Office-server customers recorded here have no login on the cloud.
        loginHere: r.hostingModel === 'CLOUD',
      })),
      meta: { total, limit, offset, hasMore: offset + rows.length < total },
    };
  }

  // ── Office servers and licences ──────────────────────────────────────

  async officeServers() {
    const rows = await this.platform((m) =>
      m.query(`
        SELECT b.id AS "bankId", b.name AS "bankName", b.city, b.state, b."isActive", b.created_at AS "onboardedAt",
               l.id AS "licenceRowId", l.licence_id AS "licenceId", l.max_branches AS "maxBranches",
               l.valid_from::text AS "validFrom", l.valid_until::text AS "validUntil", l.issued_at AS "issuedAt",
               l.last_seen_at AS "lastSeenAt", l.last_seen_version AS "lastSeenVersion",
               (SELECT count(*)::int FROM issued_licences x WHERE x.bank_id = b.id) AS "licenceCount"
          FROM banks b
          LEFT JOIN LATERAL (
            SELECT * FROM issued_licences i WHERE i.bank_id = b.id ORDER BY i.valid_until DESC, i.issued_at DESC LIMIT 1
          ) l ON true
         WHERE b.deleted_at IS NULL AND b."hostingModel" = 'ON_PREMISE'
         ORDER BY l.valid_until ASC NULLS FIRST, b.name`),
    );
    const t = today();
    return {
      success: true,
      data: rows.map((r: any) => {
        const until = r.validUntil ? String(r.validUntil).slice(0, 10) : null;
        const days = until ? Math.round((Date.parse(until) - Date.parse(t)) / 86_400_000) : null;
        return {
          ...r,
          validFrom: r.validFrom ? String(r.validFrom).slice(0, 10) : null,
          validUntil: until,
          daysLeft: days,
          licenceState: !until ? 'NONE' : days! < 0 ? 'EXPIRED' : days! <= 60 ? 'EXPIRING' : 'VALID',
        };
      }),
      signingReady: !!this.signingKeyPath(),
    };
  }

  async licencesForBank(bankId: string) {
    const data = await this.licences.find({
      where: { bankId },
      order: { issuedAt: 'DESC' },
      select: ['id', 'licenceId', 'licensee', 'maxBranches', 'validFrom', 'validUntil', 'notes', 'issuedAt', 'lastSeenAt', 'lastSeenVersion'],
    });
    return { success: true, data };
  }

  async licenceFile(id: string) {
    const l = await this.licences.findOne({ where: { id } });
    if (!l) throw new CodedNotFoundException('PLATFORM.LICENCE_NOT_FOUND', 'Licence not found.');
    return l;
  }

  private signingKeyPath(): string {
    return (process.env.LICENCE_SIGNING_KEY_FILE ?? '').trim();
  }

  /**
   * Issue a licence file for an office-server bank, signed with the licence
   * key on this (our) server. Same format as deploy/tools/release-keys.mjs.
   * No bankId inside: the bank's row on its own server has a different id.
   */
  async issueLicence(bankId: string, dto: IssueLicenceDto, user: UserEntity) {
    const keyPath = this.signingKeyPath();
    if (!keyPath) {
      throw new CodedBadRequestException(
        'PLATFORM.LICENCE_KEY_MISSING',
        'Licence signing is not set up on this server (LICENCE_SIGNING_KEY_FILE). Use deploy/tools/release-keys.mjs instead.',
      );
    }
    const [bank] = await this.platform((m) =>
      m.query(`SELECT id, name, "hostingModel" FROM banks WHERE id = $1 AND deleted_at IS NULL`, [bankId]),
    );
    if (!bank) throw new CodedNotFoundException('PLATFORM.BANK_NOT_FOUND', 'Bank not found.');
    if (bank.hostingModel !== 'ON_PREMISE') {
      throw new CodedBadRequestException('PLATFORM.LICENCE_CLOUD_BANK', 'Licences are only for banks on their own office server. This bank runs on the cloud.');
    }
    const validFrom = (dto.validFrom ?? today()).slice(0, 10);
    const validUntil = dto.validUntil.slice(0, 10);
    if (validUntil < validFrom || validUntil < today()) {
      throw new CodedBadRequestException('PLATFORM.LICENCE_DATES', 'The end date must be today or later, and after the start date.');
    }
    const payload = {
      v: 1,
      licenceId: `LIC-${new Date().getFullYear()}-${randomBytes(3).toString('hex').toUpperCase()}`,
      edition: 'ON_PREMISE',
      licensee: (dto.licensee ?? bank.name).trim(),
      bankId: null,
      maxBranches: dto.maxBranches,
      validFrom,
      validUntil,
      issuedAt: new Date().toISOString(),
      notes: dto.notes?.trim() || null,
    };
    let key;
    try {
      key = createPrivateKey(readFileSync(keyPath));
    } catch (e: any) {
      this.logger.error(`[LICENCE] signing key unreadable: ${e?.message ?? e}`);
      throw new CodedBadRequestException('PLATFORM.LICENCE_KEY_MISSING', 'Licence signing is not set up on this server (LICENCE_SIGNING_KEY_FILE). Use deploy/tools/release-keys.mjs instead.');
    }
    const body = Buffer.from(JSON.stringify(payload));
    const text = `-----BEGIN BANKING OS LICENCE-----\n${b64url(body)}.${b64url(sign(null, body, key))}\n-----END BANKING OS LICENCE-----\n`;
    const saved = await this.licences.save({
      bankId, licenceId: payload.licenceId, licensee: payload.licensee, maxBranches: payload.maxBranches,
      validFrom, validUntil, notes: payload.notes, text, issuedBy: user.id,
    });
    await this.lifecycle.record({
      bankId, action: 'LICENCE_ISSUED', actor: user, note: payload.notes,
      details: { licenceId: payload.licenceId, maxBranches: payload.maxBranches, validFrom, validUntil },
    });
    this.logger.log(`[LICENCE] issued ${payload.licenceId} for ${bank.name} until ${validUntil} by ${user.email}`);
    return {
      success: true,
      data: { id: saved.id, licenceId: payload.licenceId, licensee: payload.licensee, maxBranches: payload.maxBranches, validFrom, validUntil, text },
    };
  }

  // ── Releases and the update feed ─────────────────────────────────────

  async listReleases() {
    const data = await this.releases.find({ order: { publishedAt: 'DESC' } });
    data.sort((a, b) => compareVersions(b.version, a.version));
    return { success: true, data };
  }

  async publishRelease(dto: PublishReleaseDto, user: UserEntity) {
    if (!dto.file.includes(dto.version)) {
      throw new CodedBadRequestException('PLATFORM.RELEASE_MISMATCH', 'The file name and the version do not match.');
    }
    const exists = await this.releases.findOne({ where: { version: dto.version } });
    if (exists) {
      throw new CodedBadRequestException('PLATFORM.RELEASE_EXISTS', 'Version {version} is already published.', { version: dto.version });
    }
    const saved = await this.releases.save({
      version: dto.version, file: dto.file, url: dto.url, sha256: dto.sha256,
      signature: dto.signature, notes: dto.notes?.trim() || null, publishedBy: user.id,
    });
    this.logger.log(`[RELEASE] published ${dto.version} by ${user.email}`);
    return { success: true, data: saved };
  }

  async setWithdrawn(id: string, withdrawn: boolean) {
    const r = await this.releases.findOne({ where: { id } });
    if (!r) throw new CodedNotFoundException('PLATFORM.RELEASE_NOT_FOUND', 'Release not found.');
    r.withdrawn = withdrawn;
    await this.releases.save(r);
    return { success: true, data: r };
  }

  /**
   * GET /releases/feed — what an office server's "Check for updates" reads
   * (UPDATE_FEED_URL). Public: it only says which version is newest and
   * where to download it, and the server checks the signature itself.
   * When a licence number comes with it, we note that server's version and
   * when we last heard from it (analytics only).
   */
  async feed(licenceId?: string, version?: string) {
    if (licenceId && /^LIC-\d{4}-[0-9A-F]{6}$/.test(licenceId)) {
      const v = version && /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?$/.test(version) ? version : null;
      await this.licences
        .update({ licenceId }, { lastSeenAt: new Date(), ...(v ? { lastSeenVersion: v } : {}) })
        .catch(() => undefined);
    }
    const all = await this.releases.find({ where: { withdrawn: false } });
    all.sort((a, b) => compareVersions(b.version, a.version));
    const r = all[0];
    if (!r) return { version: null };
    return {
      version: r.version, file: r.file, url: r.url, sha256: r.sha256,
      signature: r.signature, notes: r.notes ?? '', publishedAt: r.publishedAt,
    };
  }
}
