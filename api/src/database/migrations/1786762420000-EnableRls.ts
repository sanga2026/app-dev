import { MigrationInterface, QueryRunner } from 'typeorm';
import { RLS_TABLE_TIERS, RlsTier } from '../../common/tenant/rls-table-tiers.const';

/**
 * Enables Postgres Row-Level Security as a defense-in-depth backstop behind
 * the application-level tenant isolation that already exists (~150
 * hand-written `WHERE bankId = :x` clauses). See the architecture plan,
 * Phase 2, for the full rationale — short version: this turns a forgotten
 * app-layer filter from "leaks another tenant's rows" into "returns zero
 * rows," and gives the Phase 1 break-glass boundary a second, independent
 * enforcement (Tier A has no platform escape at all — a platform session
 * only reaches it via an active SupportAccessGrant setting
 * `app.current_bank_id`).
 *
 * Policies are generated from the single `RLS_TABLE_TIERS` map so this
 * migration and the boot-time assertion (`rls-health.service.ts`) and the
 * conformance suite can never silently disagree about what should be
 * enabled.
 *
 * `current_setting(name, true)` — the `missing_ok` argument — returns NULL
 * instead of raising when the session variable is unset, so an unset
 * variable makes the policy's equality test evaluate to NULL (filtered
 * out), not an error. This is what makes RLS fail-closed by construction:
 * connecting with neither `app.current_bank_id` nor `app.platform_scope`
 * set returns zero rows on every Tier A/B/C table, never "everything."
 *
 * `WITH CHECK` is specified everywhere `USING` is — a `USING`-only policy
 * silently permits cross-tenant WRITES even though reads are correctly
 * scoped, which is the single most common way teams get this wrong.
 *
 * This migration does NOT change which Postgres role the app connects as —
 * see `CreateAppRuntimeRole`. Applied against a session still connecting
 * as a superuser/table-owner, every policy here is a complete no-op (both
 * bypass RLS unconditionally, `FORCE ROW LEVEL SECURITY` included) — that
 * is intentional and lets this migration ship and be tested well before
 * `RLS_ENFORCED`/the runtime `DB_USERNAME` actually flip.
 */
export class EnableRls1786762420000 implements MigrationInterface {
  name = 'EnableRls1786762420000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const [table, tier] of Object.entries(RLS_TABLE_TIERS)) {
      if (tier === 'D' || tier === 'F') continue;
      await this.enableForTable(queryRunner, table, tier);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const [table, tier] of Object.entries(RLS_TABLE_TIERS)) {
      if (tier === 'D' || tier === 'F') continue;
      await queryRunner.query(`DROP POLICY IF EXISTS "tenant_isolation" ON "${table}"`);
      await queryRunner.query(`ALTER TABLE "${table}" NO FORCE ROW LEVEL SECURITY`);
      await queryRunner.query(`ALTER TABLE "${table}" DISABLE ROW LEVEL SECURITY`);
    }
  }

  private async enableForTable(
    queryRunner: QueryRunner,
    table: string,
    tier: RlsTier,
  ): Promise<void> {
    await queryRunner.query(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`);
    // Belt & braces: without FORCE, a session connected AS the table owner
    // still bypasses RLS even with it "enabled" — this app's own migrations
    // run as the table owner, so FORCE is what makes a stray owner-session
    // query (a script, a manual psql session) also respect the policy.
    await queryRunner.query(`ALTER TABLE "${table}" FORCE ROW LEVEL SECURITY`);

    const bankMatch = `"bankId"::text = NULLIF(current_setting('app.current_bank_id', true), '')`;
    const platformScope = `current_setting('app.platform_scope', true) = 'on'`;

    let using: string;
    let withCheck: string;

    if (tier === 'A') {
      using = bankMatch;
      withCheck = bankMatch;
    } else if (tier === 'B') {
      using = `(${platformScope}) OR (${bankMatch})`;
      withCheck = `(${platformScope}) OR (${bankMatch})`;
    } else {
      // Tier C — read allows platform-owned (bankId IS NULL) rows visible
      // to everyone; write deliberately does NOT allow NULL, so only a
      // platform-scoped session (platformScope='on') can ever create/update
      // a platform-owned template row.
      using = `(${platformScope}) OR ("bankId" IS NULL) OR (${bankMatch})`;
      withCheck = `(${platformScope}) OR (${bankMatch})`;
    }

    await queryRunner.query(`
      CREATE POLICY "tenant_isolation" ON "${table}"
        USING (${using})
        WITH CHECK (${withCheck})
    `);
  }
}
