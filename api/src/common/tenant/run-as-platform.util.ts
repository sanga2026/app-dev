import { DataSource } from 'typeorm';
import { Propagation, runInTransaction } from 'typeorm-transactional';

/**
 * For the non-HTTP paths that never pass through
 * TenantTransactionInterceptor (no HTTP request to hang ALS context off) —
 * the three cron services (interest crediting, deposit renewal, billing
 * reminders), which legitimately span every bank, and RealtimeGateway,
 * which authenticates off a bare JWT payload with no HTTP request object.
 * See the architecture plan, Phase 2.4.
 *
 * Wraps `fn` in its own transaction (joining an ambient one via
 * `runInTransaction()` if somehow already inside one, starting a fresh one
 * otherwise) and sets the RLS session variables before running it —
 * `app.platform_scope = 'on'` always, plus `app.current_bank_id` when a
 * specific bank is known (the per-bank loop inside a cron job should pass
 * its current bank's id here so even a platform-wide batch job stays
 * genuinely tenant-scoped row-by-row, not just "platform can see
 * everything").
 *
 * Seed scripts do NOT use this — `run-seeds.ts` connects via `AppDataSource`
 * directly as the owner/superuser role (see data-source.ts), which bypasses
 * RLS unconditionally regardless of session variables. That's by design:
 * seeding is an elevated, explicit admin operation, not app runtime
 * traffic.
 */
export async function runAsPlatform<T>(
  dataSource: DataSource,
  fn: () => Promise<T>,
  bankId?: string | null,
): Promise<T> {
  return runInTransaction(async () => {
    await dataSource.query(
      `SELECT set_config('app.current_bank_id', $1, true), set_config('app.platform_scope', 'on', true)`,
      [bankId ?? ''],
    );
    return fn();
  });
}

/**
 * Like runAsPlatform, but always in its own transaction that commits when fn
 * returns, even if the surrounding request later fails. For steps that must
 * stay recorded whatever happens next (money sent to or from a gateway).
 */
export async function runAsPlatformCommitted<T>(
  dataSource: DataSource,
  fn: () => Promise<T>,
  bankId?: string | null,
): Promise<T> {
  return runInTransaction(async () => {
    await dataSource.query(
      `SELECT set_config('app.current_bank_id', $1, true), set_config('app.platform_scope', 'on', true)`,
      [bankId ?? ''],
    );
    return fn();
  }, { propagation: Propagation.REQUIRES_NEW });
}

