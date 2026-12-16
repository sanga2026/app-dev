import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { arch, hostname, platform, release, totalmem, freemem, uptime } from 'node:os';
import { appVersion, deploymentMode } from './deployment.config';
import { LicenceService } from './licence.service';
import { UpdatesService } from './updates.service';
import { BackupsService } from './backups.service';

/**
 * The support file (System → Support): one JSON file the bank sends us when
 * something is wrong. It holds versions, licence, update and backup state,
 * database health and the latest errors — never customer data, passwords
 * or keys.
 */
@Injectable()
export class SupportService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly licence: LicenceService,
    private readonly updates: UpdatesService,
    private readonly backups: BackupsService,
  ) {}

  async build(requestedBy: { id: string; username?: string | null }) {
    const safe = async <T>(fn: () => Promise<T>): Promise<T | { error: string }> => {
      try {
        return await fn();
      } catch (e: any) {
        return { error: String(e?.message ?? e).slice(0, 300) };
      }
    };
    // Counts and errors span every bank on the installation.
    const asPlatform = <T>(fn: (q: (sql: string, p?: any[]) => Promise<any[]>) => Promise<T>) =>
      this.dataSource.transaction(async (m) => {
        await m.query(`SELECT set_config('app.platform_scope', 'on', true)`);
        return fn((sql, p) => m.query(sql, p));
      });

    return {
      kind: 'banking-os-support-file',
      generatedAt: new Date().toISOString(),
      requestedBy: requestedBy.username ?? requestedBy.id,
      app: { version: appVersion(), mode: deploymentMode(), node: process.version, startedAt: new Date(Date.now() - process.uptime() * 1000).toISOString() },
      server: {
        hostname: hostname(), platform: `${platform()} ${release()} (${arch()})`,
        memoryMb: { total: Math.round(totalmem() / 1048576), free: Math.round(freemem() / 1048576) },
        uptimeHours: Math.round(uptime() / 3600),
      },
      licence: await safe(() => this.licence.status()),
      updates: await safe(async () => {
        const o = await this.updates.overview();
        return { ...o, ready: o.ready.map((r: any) => ({ version: r.version, file: r.file, size: r.size })) };
      }),
      backups: await safe(async () => {
        const o = await this.backups.overview();
        return { lastSuccess: o.lastSuccess, latest: o.latest, count: o.files.length, disk: o.disk, cloud: o.cloud };
      }),
      database: await safe(() =>
        asPlatform(async (q) => ({
          sizeMb: Number((await q(`SELECT round(pg_database_size(current_database()) / 1048576.0) AS mb`))[0]?.mb ?? 0),
          postgres: (await q(`SHOW server_version`))[0]?.server_version,
          lastMigrations: (await q(`SELECT name FROM "migrations" ORDER BY id DESC LIMIT 5`)).map((r: any) => r.name),
          counts: (await q(`SELECT
              (SELECT count(*) FROM "banks")::int AS banks,
              (SELECT count(*) FROM "branches" WHERE "deleted_at" IS NULL)::int AS branches,
              (SELECT count(*) FROM "users" WHERE "deleted_at" IS NULL)::int AS users,
              (SELECT count(*) FROM "customers")::int AS customers,
              (SELECT count(*) FROM "accounts")::int AS accounts,
              (SELECT count(*) FROM "transactions")::int AS transactions`))[0],
        })),
      ),
      messagesWaiting: await safe(() =>
        asPlatform(async (q) => q(`SELECT "channel", "status", count(*)::int AS n FROM "outbound_messages" GROUP BY 1, 2 ORDER BY 1, 2`)),
      ),
      recentErrors: await safe(() =>
        asPlatform(async (q) =>
          q(`SELECT "createdAt", "severity", "category", "operation", "message", "path", "statusCode"
               FROM "system_logs"
              WHERE "severity" IN ('ERROR', 'CRITICAL', 'WARNING') AND "createdAt" > now() - interval '14 days'
              ORDER BY "createdAt" DESC LIMIT 100`),
        ),
      ),
    };
  }
}
