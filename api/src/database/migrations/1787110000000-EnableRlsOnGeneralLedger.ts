import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Turn on Row-Level Security for the four ledger tables.
 *
 * The original EnableRls migration walks RLS_TABLE_TIERS and provisions every
 * table it finds there, but it has already run — adding entries to that map
 * afterwards registers a table for the boot-time health check without
 * actually giving it a policy. Which is exactly what happened here: the app
 * refused to start, correctly, naming all four tables. This migration is the
 * other half of that one-line map change.
 *
 * Tier A, matching the map: a bank's own books are the most sensitive tenant
 * data in the schema. The policy is a plain bankId match with no platform
 * escape hatch at all — a platform session reaches these only under an active
 * SupportAccessGrant, which works by setting app.current_bank_id rather than
 * app.platform_scope, so it satisfies this policy the same way a tenant
 * session does.
 */
export class EnableRlsOnGeneralLedger1787110000000 implements MigrationInterface {
  name = 'EnableRlsOnGeneralLedger1787110000000';

  private readonly tables = [
    'gl_groups',
    'gl_accounts',
    'journal_entries',
    'journal_lines',
  ];

  public async up(queryRunner: QueryRunner): Promise<void> {
    const bankMatch = `"bankId"::text = NULLIF(current_setting('app.current_bank_id', true), '')`;

    for (const table of this.tables) {
      await queryRunner.query(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`);
      // FORCE as well as ENABLE: without it the table OWNER — which is the
      // role our own migrations and any stray psql session connect as — still
      // bypasses the policy entirely. See EnableRls's own comment.
      await queryRunner.query(`ALTER TABLE "${table}" FORCE ROW LEVEL SECURITY`);
      await queryRunner.query(`DROP POLICY IF EXISTS "tenant_isolation" ON "${table}"`);
      await queryRunner.query(`
        CREATE POLICY "tenant_isolation" ON "${table}"
          USING (${bankMatch})
          WITH CHECK (${bankMatch})
      `);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const table of this.tables) {
      await queryRunner.query(`DROP POLICY IF EXISTS "tenant_isolation" ON "${table}"`);
      await queryRunner.query(`ALTER TABLE "${table}" NO FORCE ROW LEVEL SECURITY`);
      await queryRunner.query(`ALTER TABLE "${table}" DISABLE ROW LEVEL SECURITY`);
    }
  }
}
