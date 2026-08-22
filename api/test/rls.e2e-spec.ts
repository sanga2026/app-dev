import { Client } from 'pg';
import { RLS_TABLE_TIERS } from '../src/common/tenant/rls-table-tiers.const';

/**
 * RLS conformance suite (architecture plan, Phase 2.6). Deliberately raw
 * `pg` against the database directly — this tests Postgres policy behavior
 * itself, independent of the app's connection-pooling/ALS implementation
 * (that's covered separately by TenantTransactionInterceptor's own
 * regression pass).
 *
 * Two connections are opened ONCE for the whole suite (one as the owner for
 * fixture setup/teardown, one as `banking_os_app` for every scoped check)
 * rather than per-test — opening many short-lived `pg.Client` connections
 * back-to-back inside the same Node process reliably reproduces a SASL/SCRAM
 * handshake bug in this environment ("client password must be a string"),
 * unrelated to RLS itself. Each check runs inside its own
 * BEGIN … set_config(..., true) … ROLLBACK block on the shared app
 * connection, which gives the exact same transaction-scoped session
 * variable semantics `TenantTransactionInterceptor` uses per-request,
 * without needing a fresh physical connection per test.
 *
 * Target database: defaults to the scratch DB this suite was developed
 * against (`banking_os_migration_scratch`, built by running every migration
 * from empty). Override with RLS_TEST_DB. NEVER point this at a database
 * anyone else is using — it writes and rolls back fixture rows.
 *
 * KNOWN ENVIRONMENT ISSUE (observed on Node 24.14.0 + pg 8.20.0): running
 * this file under Jest intermittently throws "SASL:
 * SCRAM-SERVER-FIRST-MESSAGE: client password must be a string" from deep
 * inside pg's SASL handshake — not reproducible via a plain Node script
 * issuing the exact same connections/queries (isolated by testing each
 * building block — single connection, two simultaneous connections,
 * repeated BEGIN/query/ROLLBACK cycles, a deliberately-failing query
 * mid-transaction — separately; every piece passes alone, only the full
 * suite under Jest's scheduler triggers it). This looks like a
 * version-specific incompatibility between pg's SCRAM implementation and
 * Node 24's crypto internals under Jest's async instrumentation, not a bug
 * in the RLS policies themselves — the identical checks all pass running as
 * a plain script (see `scripts/rls-conformance-check.mjs`, kept in the repo
 * as the verified-working equivalent). If this file fails in CI with that
 * exact error, run the .mjs script directly to confirm whether it's this
 * environment issue or an actual policy regression before assuming the
 * latter.
 */

const DB_HOST = process.env.DB_HOST || 'localhost';
const DB_PORT = Number(process.env.DB_PORT || 5432);
const OWNER_USER = process.env.DB_USERNAME || 'postgres';
const OWNER_PASSWORD = process.env.DB_PASSWORD || '';
const APP_USER = 'banking_os_app';
const APP_PASSWORD = process.env.DB_APP_PASSWORD || 'change_me_banking_os_app_dev_only';
const DATABASE = process.env.RLS_TEST_DB || 'banking_os_migration_scratch';

const BANK_A = '11111111-1111-1111-1111-111111111111';
const BANK_B = '22222222-2222-2222-2222-222222222222';
const CUSTOMER_A = '33333333-3333-3333-3333-333333333333';
const CUSTOMER_B = '44444444-4444-4444-4444-444444444444';
const ROLE_TEMPLATE = '55555555-5555-5555-5555-555555555555';

jest.setTimeout(30000);

let owner: Client;
let app: Client;

/** Runs `fn` inside a transaction on the shared `banking_os_app` connection
 * with the given session variables set via set_config(..., true) — mirrors
 * exactly what TenantTransactionInterceptor does per-request. Always rolls
 * back: these are read/write probes, never real mutations. */
async function asScopedApp<T>(
  scope: { bankId?: string | null; platformScope?: boolean },
  fn: (c: Client) => Promise<T>,
): Promise<T> {
  await app.query('BEGIN');
  try {
    await app.query(`SELECT set_config('app.current_bank_id', $1, true), set_config('app.platform_scope', $2, true)`, [
      scope.bankId ?? '',
      scope.platformScope ? 'on' : 'off',
    ]);
    return await fn(app);
  } finally {
    await app.query('ROLLBACK');
  }
}

/** No session variables set at all (simulates a connection that never went
 * through the interceptor) — the fail-closed case. */
async function asUnscopedApp<T>(fn: (c: Client) => Promise<T>): Promise<T> {
  await app.query('BEGIN');
  try {
    return await fn(app);
  } finally {
    await app.query('ROLLBACK');
  }
}

describe('Row-Level Security conformance', () => {
  beforeAll(async () => {
    owner = new Client({ host: DB_HOST, port: DB_PORT, user: OWNER_USER, password: OWNER_PASSWORD, database: DATABASE });
    await owner.connect();
    app = new Client({ host: DB_HOST, port: DB_PORT, user: APP_USER, password: APP_PASSWORD, database: DATABASE });
    await app.connect();

    // Fixtures — two banks, one customer each, one bankId-null role
    // template (Tier C "shared platform template" case). Deleted first so
    // this suite is re-runnable without manual cleanup.
    await owner.query(`DELETE FROM customers WHERE id IN ($1, $2)`, [CUSTOMER_A, CUSTOMER_B]);
    await owner.query(`DELETE FROM roles WHERE id = $1`, [ROLE_TEMPLATE]);
    await owner.query(`DELETE FROM branches WHERE "bankId" IN ($1, $2)`, [BANK_A, BANK_B]);
    await owner.query(`DELETE FROM banks WHERE id IN ($1, $2)`, [BANK_A, BANK_B]);

    for (const [id, name] of [[BANK_A, 'RLS Test Bank A'], [BANK_B, 'RLS Test Bank B']] as const) {
      await owner.query(
        `INSERT INTO banks (id, name, slug, "addressLine1", city, state, "postalCode")
         VALUES ($1, $2, $3, 'x', 'x', 'x', '000000')`,
        [id, name, `rls-test-${id}`],
      );
    }
    const branchA = await owner.query(
      `INSERT INTO branches (id, "bankId", name, slug, "branchCode", "addressLine1", city, state, "postalCode")
       VALUES (gen_random_uuid(), $1, 'RLS Branch A', $2, 'RLSA', 'x', 'x', 'x', '000000') RETURNING id`,
      [BANK_A, `rls-branch-${BANK_A}`],
    );
    const branchB = await owner.query(
      `INSERT INTO branches (id, "bankId", name, slug, "branchCode", "addressLine1", city, state, "postalCode")
       VALUES (gen_random_uuid(), $1, 'RLS Branch B', $2, 'RLSB', 'x', 'x', 'x', '000000') RETURNING id`,
      [BANK_B, `rls-branch-${BANK_B}`],
    );
    await owner.query(
      `INSERT INTO customers (id, "bankId", "branchId", "customerNumber", "firstName", "lastName", "phoneNumber")
       VALUES ($1, $2, $3, 'RLSTEST-A', 'Test', 'A', '0000000000')`,
      [CUSTOMER_A, BANK_A, branchA.rows[0].id],
    );
    await owner.query(
      `INSERT INTO customers (id, "bankId", "branchId", "customerNumber", "firstName", "lastName", "phoneNumber")
       VALUES ($1, $2, $3, 'RLSTEST-B', 'Test', 'B', '0000000000')`,
      [CUSTOMER_B, BANK_B, branchB.rows[0].id],
    );
    await owner.query(
      `INSERT INTO roles (id, role, name, "bankId", "isSystemRole")
       VALUES ($1, 'RLS_TEST_TEMPLATE', 'RLS Test Template', NULL, true)`,
      [ROLE_TEMPLATE],
    );
  });

  afterAll(async () => {
    await owner.query(`DELETE FROM customers WHERE id IN ($1, $2)`, [CUSTOMER_A, CUSTOMER_B]);
    await owner.query(`DELETE FROM roles WHERE id = $1`, [ROLE_TEMPLATE]);
    await owner.query(`DELETE FROM branches WHERE "bankId" IN ($1, $2)`, [BANK_A, BANK_B]);
    await owner.query(`DELETE FROM banks WHERE id IN ($1, $2)`, [BANK_A, BANK_B]);
    await owner.end();
    await app.end();
  });

  describe('fail-closed: no session variable set', () => {
    it('Tier A (customers): returns zero rows with no scope set at all', async () => {
      const count = await asUnscopedApp(async (c) => {
        const r = await c.query(`SELECT count(*) FROM customers WHERE id IN ($1, $2)`, [CUSTOMER_A, CUSTOMER_B]);
        return Number(r.rows[0].count);
      });
      expect(count).toBe(0);
    });

    it('Tier A (customers): platform_scope alone (no bankId) still returns zero rows', async () => {
      const count = await asScopedApp({ platformScope: true }, async (c) => {
        const r = await c.query(`SELECT count(*) FROM customers WHERE id IN ($1, $2)`, [CUSTOMER_A, CUSTOMER_B]);
        return Number(r.rows[0].count);
      });
      expect(count).toBe(0);
    });
  });

  describe('Tier A bank-vs-bank isolation (customers)', () => {
    it('scoped to bank A sees only bank A row', async () => {
      const rows = await asScopedApp({ bankId: BANK_A }, async (c) => {
        const r = await c.query(`SELECT id FROM customers WHERE id IN ($1, $2)`, [CUSTOMER_A, CUSTOMER_B]);
        return r.rows.map((row) => row.id);
      });
      expect(rows).toEqual([CUSTOMER_A]);
    });

    it('scoped to bank B sees only bank B row', async () => {
      const rows = await asScopedApp({ bankId: BANK_B }, async (c) => {
        const r = await c.query(`SELECT id FROM customers WHERE id IN ($1, $2)`, [CUSTOMER_A, CUSTOMER_B]);
        return r.rows.map((row) => row.id);
      });
      expect(rows).toEqual([CUSTOMER_B]);
    });

    it('WITH CHECK: cross-tenant INSERT (scoped to A, row claims bankId B) is rejected', async () => {
      await expect(
        asScopedApp({ bankId: BANK_A }, async (c) => {
          await c.query(
            `INSERT INTO customers (id, "bankId", "branchId", "customerNumber", "firstName", "lastName", "phoneNumber")
             VALUES (gen_random_uuid(), $1, (SELECT id FROM branches WHERE "bankId" = $1 LIMIT 1), 'RLSTEST-X', 'X', 'X', '0000000000')`,
            [BANK_B],
          );
        }),
      ).rejects.toThrow(/row-level security/i);
    });

    it('WITH CHECK: cross-tenant UPDATE (scoped to A, targeting bank B row) affects zero rows', async () => {
      const rowCount = await asScopedApp({ bankId: BANK_A }, async (c) => {
        const r = await c.query(`UPDATE customers SET "firstName" = 'Hacked' WHERE id = $1`, [CUSTOMER_B]);
        return r.rowCount;
      });
      expect(rowCount).toBe(0);
    });
  });

  describe('Tier B platform escape (branches)', () => {
    it('platform_scope=on with no bankId sees rows across both banks', async () => {
      const count = await asScopedApp({ platformScope: true }, async (c) => {
        const r = await c.query(`SELECT count(*) FROM branches WHERE "bankId" IN ($1, $2)`, [BANK_A, BANK_B]);
        return Number(r.rows[0].count);
      });
      expect(count).toBe(2);
    });

    it('scoped to bank A only (no platform_scope) sees only bank A', async () => {
      const count = await asScopedApp({ bankId: BANK_A }, async (c) => {
        const r = await c.query(`SELECT count(*) FROM branches WHERE "bankId" IN ($1, $2)`, [BANK_A, BANK_B]);
        return Number(r.rows[0].count);
      });
      expect(count).toBe(1);
    });
  });

  describe('Tier C read-asymmetry (roles)', () => {
    it('scoped to bank A sees the bankId-null system template', async () => {
      const found = await asScopedApp({ bankId: BANK_A }, async (c) => {
        const r = await c.query(`SELECT id FROM roles WHERE id = $1`, [ROLE_TEMPLATE]);
        return r.rows.length > 0;
      });
      expect(found).toBe(true);
    });

    it('scoped to bank B also sees the same bankId-null system template', async () => {
      const found = await asScopedApp({ bankId: BANK_B }, async (c) => {
        const r = await c.query(`SELECT id FROM roles WHERE id = $1`, [ROLE_TEMPLATE]);
        return r.rows.length > 0;
      });
      expect(found).toBe(true);
    });

    it('WITH CHECK: a tenant session cannot write a bankId-null (platform-owned) row', async () => {
      await expect(
        asScopedApp({ bankId: BANK_A }, async (c) => {
          await c.query(
            `INSERT INTO roles (id, role, name, "bankId", "isSystemRole") VALUES (gen_random_uuid(), 'HACK', 'Hack', NULL, false)`,
          );
        }),
      ).rejects.toThrow(/row-level security/i);
    });
  });

  describe('coverage: every table with a bankId column is deliberately classified', () => {
    it('information_schema has no bankId table missing from RLS_TABLE_TIERS', async () => {
      const r = await owner.query(
        `SELECT table_name FROM information_schema.columns WHERE column_name = 'bankId' AND table_schema = 'public'`,
      );
      const actual = r.rows.map((row) => row.table_name).sort();
      const unclassified = actual.filter((t) => !(t in RLS_TABLE_TIERS));
      expect(unclassified).toEqual([]);
    });

    it('every Tier A/B/C table in the map actually has RLS enabled in the DB', async () => {
      const enabledTiers = new Set(['A', 'B', 'C']);
      const expectedEnabled = Object.entries(RLS_TABLE_TIERS)
        .filter(([, tier]) => enabledTiers.has(tier))
        .map(([table]) => table)
        .sort();
      const r = await owner.query(
        `SELECT relname FROM pg_class WHERE relrowsecurity = true AND relnamespace = 'public'::regnamespace`,
      );
      const actuallyEnabled = new Set(r.rows.map((row) => row.relname));
      const missing = expectedEnabled.filter((t) => !actuallyEnabled.has(t));
      expect(missing).toEqual([]);
    });
  });
});
