// Plain-Node equivalent of test/rls.e2e-spec.ts — see that file's own doc
// comment for why this exists: an environment-specific Jest+pg SASL
// incompatibility (observed on Node 24.14.0 + pg 8.20.0) intermittently
// breaks the Jest version, but every one of these checks passes reliably
// run as a plain script. Use this to independently confirm RLS behavior if
// the Jest suite ever throws "SASL: SCRAM-SERVER-FIRST-MESSAGE: client
// password must be a string" — that error is NOT evidence of a policy
// regression by itself; re-run this script to check the real thing.
//
// Usage: node scripts/rls-conformance-check.mjs
// Env: DB_HOST, DB_PORT, DB_USERNAME/DB_PASSWORD (owner), DB_APP_PASSWORD
// (banking_os_app's password), RLS_TEST_DB (defaults to the scratch DB this
// was developed against).
//
// The Tier A/B/C table list below is a snapshot for the coverage check —
// keep it in sync with src/common/tenant/rls-table-tiers.const.ts (the
// actual source of truth used by the EnableRls migration and
// rls-health.service.ts) if tables are added/reclassified.

import pg from 'pg';
const { Client } = pg;

const DB_HOST = process.env.DB_HOST || 'localhost';
const DB_PORT = Number(process.env.DB_PORT || 5432);
const DATABASE = process.env.RLS_TEST_DB || 'banking_os_migration_scratch';
const OWNER = {
  host: DB_HOST, port: DB_PORT,
  user: process.env.DB_USERNAME || 'postgres',
  password: process.env.DB_PASSWORD || '',
  database: DATABASE,
};
const APP = {
  host: DB_HOST, port: DB_PORT,
  user: 'banking_os_app',
  password: process.env.DB_APP_PASSWORD || 'change_me_banking_os_app_dev_only',
  database: DATABASE,
};

const BANK_A = '11111111-1111-1111-1111-111111111111';
const BANK_B = '22222222-2222-2222-2222-222222222222';
const CUSTOMER_A = '33333333-3333-3333-3333-333333333333';
const CUSTOMER_B = '44444444-4444-4444-4444-444444444444';
const ROLE_TEMPLATE = '55555555-5555-5555-5555-555555555555';

let pass = 0, fail = 0;
function check(name, cond) {
  if (cond) { pass++; console.log(`  PASS: ${name}`); }
  else { fail++; console.log(`  FAIL: ${name}`); }
}

async function asScopedApp(scope, fn) {
  const c = new Client(APP);
  await c.connect();
  try {
    await c.query('BEGIN');
    await c.query(`SELECT set_config('app.current_bank_id', $1, true), set_config('app.platform_scope', $2, true)`, [
      scope.bankId ?? '', scope.platformScope ? 'on' : 'off',
    ]);
    return await fn(c);
  } finally {
    try { await c.query('ROLLBACK'); } catch {}
    await c.end();
  }
}
async function asUnscopedApp(fn) {
  const c = new Client(APP);
  await c.connect();
  try {
    await c.query('BEGIN');
    return await fn(c);
  } finally {
    try { await c.query('ROLLBACK'); } catch {}
    await c.end();
  }
}

const owner = new Client(OWNER);
await owner.connect();

await owner.query(`DELETE FROM customers WHERE id IN ($1, $2)`, [CUSTOMER_A, CUSTOMER_B]);
await owner.query(`DELETE FROM roles WHERE id = $1`, [ROLE_TEMPLATE]);
await owner.query(`DELETE FROM branches WHERE "bankId" IN ($1, $2)`, [BANK_A, BANK_B]);
await owner.query(`DELETE FROM banks WHERE id IN ($1, $2)`, [BANK_A, BANK_B]);
for (const [id, name] of [[BANK_A, 'RLS Test Bank A'], [BANK_B, 'RLS Test Bank B']]) {
  await owner.query(`INSERT INTO banks (id, name, slug, "addressLine1", city, state, "postalCode") VALUES ($1, $2, $3, 'x', 'x', 'x', '000000')`, [id, name, `rls-test-${id}`]);
}
const branchA = await owner.query(`INSERT INTO branches (id, "bankId", name, slug, "branchCode", "addressLine1", city, state, "postalCode") VALUES (gen_random_uuid(), $1, 'RLS Branch A', $2, 'RLSA', 'x', 'x', 'x', '000000') RETURNING id`, [BANK_A, `rls-branch-${BANK_A}`]);
const branchB = await owner.query(`INSERT INTO branches (id, "bankId", name, slug, "branchCode", "addressLine1", city, state, "postalCode") VALUES (gen_random_uuid(), $1, 'RLS Branch B', $2, 'RLSB', 'x', 'x', 'x', '000000') RETURNING id`, [BANK_B, `rls-branch-${BANK_B}`]);
await owner.query(`INSERT INTO customers (id, "bankId", "branchId", "customerNumber", "firstName", "lastName", "phoneNumber") VALUES ($1, $2, $3, 'RLSTEST-A', 'Test', 'A', '0000000000')`, [CUSTOMER_A, BANK_A, branchA.rows[0].id]);
await owner.query(`INSERT INTO customers (id, "bankId", "branchId", "customerNumber", "firstName", "lastName", "phoneNumber") VALUES ($1, $2, $3, 'RLSTEST-B', 'Test', 'B', '0000000000')`, [CUSTOMER_B, BANK_B, branchB.rows[0].id]);
await owner.query(`INSERT INTO roles (id, role, name, "bankId", "isSystemRole") VALUES ($1, 'RLS_TEST_TEMPLATE', 'RLS Test Template', NULL, true)`, [ROLE_TEMPLATE]);

console.log('\n== fail-closed: no session variable set ==');
{
  const count = await asUnscopedApp(async (c) => Number((await c.query(`SELECT count(*) FROM customers WHERE id IN ($1, $2)`, [CUSTOMER_A, CUSTOMER_B])).rows[0].count));
  check('Tier A: zero rows with no scope set at all', count === 0);
}
{
  const count = await asScopedApp({ platformScope: true }, async (c) => Number((await c.query(`SELECT count(*) FROM customers WHERE id IN ($1, $2)`, [CUSTOMER_A, CUSTOMER_B])).rows[0].count));
  check('Tier A: platform_scope alone (no bankId) still returns zero rows', count === 0);
}

console.log('\n== Tier A bank-vs-bank isolation (customers) ==');
{
  const rows = await asScopedApp({ bankId: BANK_A }, async (c) => (await c.query(`SELECT id FROM customers WHERE id IN ($1, $2)`, [CUSTOMER_A, CUSTOMER_B])).rows.map(r => r.id));
  check('scoped to bank A sees only bank A row', rows.length === 1 && rows[0] === CUSTOMER_A);
}
{
  const rows = await asScopedApp({ bankId: BANK_B }, async (c) => (await c.query(`SELECT id FROM customers WHERE id IN ($1, $2)`, [CUSTOMER_A, CUSTOMER_B])).rows.map(r => r.id));
  check('scoped to bank B sees only bank B row', rows.length === 1 && rows[0] === CUSTOMER_B);
}
{
  let threw = false, msg = '';
  try {
    await asScopedApp({ bankId: BANK_A }, async (c) => {
      await c.query(`INSERT INTO customers (id, "bankId", "branchId", "customerNumber", "firstName", "lastName", "phoneNumber") VALUES (gen_random_uuid(), $1, (SELECT id FROM branches WHERE "bankId" = $1 LIMIT 1), 'RLSTEST-X', 'X', 'X', '0000000000')`, [BANK_B]);
    });
  } catch (e) { threw = true; msg = String(e.message || e); }
  check('WITH CHECK: cross-tenant INSERT (scoped A, row claims bank B) rejected', threw && /row-level security/i.test(msg));
}
{
  const rowCount = await asScopedApp({ bankId: BANK_A }, async (c) => (await c.query(`UPDATE customers SET "firstName" = 'Hacked' WHERE id = $1`, [CUSTOMER_B])).rowCount);
  check('WITH CHECK: cross-tenant UPDATE (scoped A, targeting bank B row) affects zero rows', rowCount === 0);
}

console.log('\n== Tier B platform escape (branches) ==');
{
  const count = await asScopedApp({ platformScope: true }, async (c) => Number((await c.query(`SELECT count(*) FROM branches WHERE "bankId" IN ($1, $2)`, [BANK_A, BANK_B])).rows[0].count));
  check('platform_scope=on with no bankId sees rows across both banks', count === 2);
}
{
  const count = await asScopedApp({ bankId: BANK_A }, async (c) => Number((await c.query(`SELECT count(*) FROM branches WHERE "bankId" IN ($1, $2)`, [BANK_A, BANK_B])).rows[0].count));
  check('scoped to bank A only (no platform_scope) sees only bank A', count === 1);
}

console.log('\n== Tier C read-asymmetry (roles) ==');
{
  const found = await asScopedApp({ bankId: BANK_A }, async (c) => (await c.query(`SELECT id FROM roles WHERE id = $1`, [ROLE_TEMPLATE])).rows.length > 0);
  check('scoped to bank A sees the bankId-null system template', found);
}
{
  const found = await asScopedApp({ bankId: BANK_B }, async (c) => (await c.query(`SELECT id FROM roles WHERE id = $1`, [ROLE_TEMPLATE])).rows.length > 0);
  check('scoped to bank B also sees the same bankId-null system template', found);
}
{
  let threw = false, msg = '';
  try {
    await asScopedApp({ bankId: BANK_A }, async (c) => {
      await c.query(`INSERT INTO roles (id, role, name, "bankId", "isSystemRole") VALUES (gen_random_uuid(), 'HACK', 'Hack', NULL, false)`);
    });
  } catch (e) { threw = true; msg = String(e.message || e); }
  check('WITH CHECK: tenant session cannot write a bankId-null (platform-owned) row', threw && /row-level security/i.test(msg));
}

console.log('\n== coverage ==');
{
  // Snapshot of Tier A+B+C — keep in sync with rls-table-tiers.const.ts.
  const enabledTiersTables = [
    'customers', 'accounts', 'transactions', 'loan_applications', 'chat_messages', 'loan_products', 'loan_audit_logs', 'support_ticket_comments',
    'branches', 'support_tickets', 'bank_subscriptions', 'branch_subscriptions', 'subscription_payments', 'number_ranges', 'loan_approval_limits',
    'bank_interest_schedules', 'bank_deposit_renewal_schedules', 'feature_exclusions', 'support_access_grants',
    'users', 'roles', 'account_products', 'custom_field_definitions', 'record_locks', 'interest_crediting_runs', 'deposit_renewal_runs', 'billing_reminder_runs',
  ];
  const r = await owner.query(`SELECT relname FROM pg_class WHERE relrowsecurity = true AND relnamespace = 'public'::regnamespace`);
  const actuallyEnabled = new Set(r.rows.map(row => row.relname));
  const missing = enabledTiersTables.filter(t => !actuallyEnabled.has(t));
  check('every Tier A/B/C table has RLS enabled in the DB', missing.length === 0);
  if (missing.length) console.log('  missing:', missing);
}

await owner.query(`DELETE FROM customers WHERE id IN ($1, $2)`, [CUSTOMER_A, CUSTOMER_B]);
await owner.query(`DELETE FROM roles WHERE id = $1`, [ROLE_TEMPLATE]);
await owner.query(`DELETE FROM branches WHERE "bankId" IN ($1, $2)`, [BANK_A, BANK_B]);
await owner.query(`DELETE FROM banks WHERE id IN ($1, $2)`, [BANK_A, BANK_B]);
await owner.end();

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail > 0 ? 1 : 0);
