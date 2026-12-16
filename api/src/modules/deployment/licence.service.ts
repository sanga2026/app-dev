import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { createPublicKey, verify } from 'node:crypto';
import { DataSource, Repository } from 'typeorm';
import { CodedBadRequestException } from '../../common/utils/coded-exception.util';
import { InstallationStateEntity } from './entities/installation-state.entity';
import { licencePublicKey } from './deployment-keys';
import { GRACE_DAYS, TRIAL_DAYS, WARN_DAYS, isOnPremise } from './deployment.config';

/** What a licence file says. Signed by us; see deploy/tools/release-keys.mjs. */
export interface LicencePayload {
  v: number;
  licenceId: string;
  edition: 'ON_PREMISE';
  licensee: string;
  bankId: string | null;
  maxBranches: number;
  validFrom: string; // YYYY-MM-DD
  validUntil: string; // YYYY-MM-DD, last day it is valid
  issuedAt: string;
  notes: string | null;
}

/**
 *  NOT_NEEDED  cloud installation — billing works as before
 *  TRIAL       on-premise, no licence yet, inside the first TRIAL_DAYS
 *  VALID       licence valid for more than WARN_DAYS
 *  EXPIRING    licence ends within WARN_DAYS
 *  GRACE       licence ended up to GRACE_DAYS ago — everything still works
 *  EXPIRED     past the grace days (or the trial ended): viewing only
 */
export type LicenceState = 'NOT_NEEDED' | 'TRIAL' | 'VALID' | 'EXPIRING' | 'GRACE' | 'EXPIRED';

export interface LicenceStatus {
  state: LicenceState;
  /** False only when new work must not be saved (EXPIRED). */
  canSave: boolean;
  licence: Omit<LicencePayload, 'v'> | null;
  /** Last day new work can be saved without a new licence (YYYY-MM-DD), if any. */
  saveUntil: string | null;
  daysLeft: number | null;
  trialEndsOn: string | null;
  activeBranches: number;
  installedAt: string | null;
}

const LICENCE_KEY = 'licence';
const FIRST_START_KEY = 'firstStartedAt';
const BEGIN = '-----BEGIN BANKING OS LICENCE-----';
const END = '-----END BANKING OS LICENCE-----';
const DAY = 86_400_000;

const dateOnly = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (ymd: string, n: number) => dateOnly(new Date(Date.parse(ymd + 'T00:00:00Z') + n * DAY));
const fromB64url = (s: string) => Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64');

@Injectable()
export class LicenceService implements OnModuleInit {
  private readonly logger = new Logger(LicenceService.name);
  private cache: { at: number; status: LicenceStatus } | null = null;

  constructor(
    @InjectRepository(InstallationStateEntity) private readonly state: Repository<InstallationStateEntity>,
    private readonly dataSource: DataSource,
  ) {}

  async onModuleInit(): Promise<void> {
    if (!isOnPremise()) return;
    // Remember the first start, so the trial period has a fixed beginning.
    await this.dataSource
      .query(
        `INSERT INTO "installation_state" ("key", "value") VALUES ($1, $2) ON CONFLICT ("key") DO NOTHING`,
        [FIRST_START_KEY, JSON.stringify(new Date().toISOString())],
      )
      .catch((e) => this.logger.warn(`Could not record the first start: ${e?.message ?? e}`));
    const s = await this.status();
    this.logger.log(`[LICENCE] on-premise installation: ${s.state}${s.licence ? ` (${s.licence.licensee}, until ${s.licence.validUntil})` : ''}`);
  }

  /** Read and check a licence file's text. Throws a coded error when it is not genuine. */
  parse(text: string): LicencePayload {
    const body = (text ?? '').replace(BEGIN, '').replace(END, '').replace(/\s+/g, '');
    const [data, sig] = body.split('.');
    if (!data || !sig) {
      throw new CodedBadRequestException('LICENCE.UNREADABLE', 'This is not a Banking OS licence file.');
    }
    const payloadBuf = fromB64url(data);
    let genuine = false;
    try {
      genuine = verify(null, payloadBuf, createPublicKey(licencePublicKey()), fromB64url(sig));
    } catch {
      genuine = false;
    }
    if (!genuine) {
      throw new CodedBadRequestException('LICENCE.NOT_GENUINE', 'This licence file was not issued by your provider, or it has been changed.');
    }
    let p: LicencePayload;
    try {
      p = JSON.parse(payloadBuf.toString('utf8'));
    } catch {
      throw new CodedBadRequestException('LICENCE.UNREADABLE', 'This is not a Banking OS licence file.');
    }
    if (p.v !== 1 || p.edition !== 'ON_PREMISE' || !/^\d{4}-\d{2}-\d{2}$/.test(p.validUntil) || !(p.maxBranches >= 1)) {
      throw new CodedBadRequestException('LICENCE.UNREADABLE', 'This is not a Banking OS licence file.');
    }
    return p;
  }

  /** Install a licence file (System → Licence). Returns the new status. */
  async install(text: string, userId: string): Promise<LicenceStatus> {
    const p = this.parse(text);
    if (p.validUntil < dateOnly(new Date())) {
      throw new CodedBadRequestException('LICENCE.ALREADY_ENDED', `This licence ended on ${p.validUntil}. Ask your provider for a current one.`, { date: p.validUntil });
    }
    if (p.bankId) {
      const [bank] = await this.dataSource.query(`SELECT 1 FROM "banks" WHERE "id" = $1`, [p.bankId]);
      if (!bank) {
        throw new CodedBadRequestException('LICENCE.OTHER_BANK', 'This licence was issued for a different bank.');
      }
    }
    await this.state.save({ key: LICENCE_KEY, value: { raw: text.trim(), installedAt: new Date().toISOString(), installedBy: userId } });
    this.cache = null;
    this.logger.log(`[LICENCE] installed ${p.licenceId} for ${p.licensee}, until ${p.validUntil}, ${p.maxBranches} branch(es)`);
    return this.status();
  }

  /** The licence situation now (cached for a minute; the middleware asks on every save). */
  async status(): Promise<LicenceStatus> {
    if (this.cache && Date.now() - this.cache.at < 60_000) return this.cache.status;
    const status = await this.compute();
    this.cache = { at: Date.now(), status };
    return status;
  }

  private async compute(): Promise<LicenceStatus> {
    const activeBranches = await this.countActiveBranches();
    const empty: LicenceStatus = {
      state: 'NOT_NEEDED', canSave: true, licence: null, saveUntil: null, daysLeft: null,
      trialEndsOn: null, activeBranches, installedAt: null,
    };
    if (!isOnPremise()) return empty;

    const today = dateOnly(new Date());
    const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
    const row = await this.state.findOne({ where: { key: LICENCE_KEY } });
    let licence: LicencePayload | null = null;
    if (row?.value?.raw) {
      try {
        licence = this.parse(row.value.raw);
      } catch {
        licence = null; // a tampered stored licence counts as none
      }
    }

    if (!licence) {
      const first = await this.state.findOne({ where: { key: FIRST_START_KEY } });
      const started = typeof first?.value === 'string' ? first.value.slice(0, 10) : today;
      const trialEndsOn = addDays(started, TRIAL_DAYS - 1);
      const left = daysBetween(today, trialEndsOn);
      return {
        ...empty,
        state: left >= 0 ? 'TRIAL' : 'EXPIRED',
        canSave: left >= 0,
        saveUntil: trialEndsOn,
        daysLeft: left,
        trialEndsOn,
      };
    }

    const { v: _v, ...shown } = licence;
    const left = daysBetween(today, licence.validUntil);
    const graceEnd = addDays(licence.validUntil, GRACE_DAYS);
    const state: LicenceState =
      left > WARN_DAYS ? 'VALID' : left >= 0 ? 'EXPIRING' : today <= graceEnd ? 'GRACE' : 'EXPIRED';
    return {
      ...empty,
      state,
      canSave: state !== 'EXPIRED',
      licence: shown,
      saveUntil: graceEnd,
      daysLeft: left,
      installedAt: row?.value?.installedAt ?? null,
    };
  }

  /** May one more branch be opened under the licence? (Trial: no limit.) */
  async canAddBranch(): Promise<{ ok: boolean; max: number | null; active: number }> {
    const s = await this.status();
    const max = s.licence?.maxBranches ?? null;
    return { ok: max === null || s.activeBranches < max, max, active: s.activeBranches };
  }

  private async countActiveBranches(): Promise<number> {
    try {
      // Runs from middleware with no tenant context, so read it as the platform.
      const rows = await this.dataSource.transaction(async (m) => {
        await m.query(`SELECT set_config('app.platform_scope', 'on', true)`);
        return m.query(`SELECT count(*)::int AS n FROM "branches" WHERE "deleted_at" IS NULL AND "isActive" = true`);
      });
      return rows?.[0]?.n ?? 0;
    } catch {
      return 0;
    }
  }
}
