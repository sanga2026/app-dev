import { DataSource } from 'typeorm';
import { Propagation, runInTransaction } from 'typeorm-transactional';
import { runAsPlatform } from '../../common/tenant/run-as-platform.util';
import { SupportViewContext } from './support-view.util';
import type { SupportAccessViewKind } from './entities/support-access-view.entity';

/** Calls the portal makes on every page that say nothing about the bank's
 * data (bell, locks, lookups of fixed lists) — left out of the bank's list
 * so the pages that matter are easy to read. */
const QUIET_RESOURCES = new Set([
  'auth',
  'notifications',
  'record-locks',
  'working-date',
  'system-messages',
  'health',
  'support-access',
  'currencies',
  'geography',
  'nav',
  'navigation',
  'realtime',
  'feature-access',
  'users-preferences',
]);

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/** The area a call was about: /banks/:id/branches/:id/customers/… →
 * customers, /banks/:id/ledger/… → ledger, /accounts/… → accounts. */
export function resourceOfPath(path: string): string {
  const parts = path.split('?')[0].replace(/^\/api\/v\d+\//, '').split('/').filter(Boolean);
  let i = 0;
  while ((parts[i] === 'banks' || parts[i] === 'branches') && parts[i + 1] && UUID.test(parts[i + 1])) i += 2;
  return parts[i] ?? parts[0] ?? '';
}

/** The record a call was about: the last id in the address, else a
 * customer / account number style value (CUS001004, SB001006). */
export function recordOfPath(path: string): string | null {
  const bare = path.split('?')[0];
  const ids = bare.match(new RegExp(UUID.source, 'gi'));
  if (ids?.length) return ids[ids.length - 1];
  const parts = bare.split('/').filter(Boolean);
  const code = parts.reverse().find((p) => /^[A-Z]{2,4}\d{3,}$/.test(p));
  return code ?? null;
}

/** Writes one row of what the platform user did in support view, outside
 * the request transaction (a refused or failed request is still recorded).
 * Never throws. */
export function recordSupportView(
  dataSource: DataSource,
  view: SupportViewContext,
  entry: {
    kind: SupportAccessViewKind;
    method: string;
    path: string;
    statusCode: number;
    ipAddress?: string | null;
  },
): void {
  const resource = resourceOfPath(entry.path);
  if (entry.kind === 'VIEW' && QUIET_RESOURCES.has(resource)) return;
  const path = entry.path.length > 500 ? entry.path.slice(0, 500) : entry.path;
  runInTransaction(
    () =>
      runAsPlatform(dataSource, async () => {
        await dataSource.query(
          `INSERT INTO support_access_views ("grantId","bankId","userId",kind,method,path,resource,"recordId","statusCode","ipAddress")
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
          [
            view.grantId,
            view.bankId,
            view.platformUserId,
            entry.kind,
            entry.method.slice(0, 8),
            path,
            resource.slice(0, 60),
            recordOfPath(entry.path)?.slice(0, 80) ?? null,
            entry.statusCode,
            entry.ipAddress ?? null,
          ],
        );
        await dataSource.query(
          `UPDATE support_access_grants
              SET "lastActivityAt" = now(),
                  "viewCount" = "viewCount" + CASE WHEN $2 IN ('VIEW','CHANGE') THEN 1 ELSE 0 END
            WHERE id = $1`,
          [view.grantId, entry.kind],
        );
      }),
    { propagation: Propagation.NOT_SUPPORTED },
  ).catch(() => undefined);
}
