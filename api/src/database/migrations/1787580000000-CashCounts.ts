import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Day-end cash count (2026-12-24).
 *
 * cash_counts: one row each time someone counts the branch drawer, note by
 * note. Insert-only, like a signed tally sheet: a recount is a new row, so
 * every count of the day stays visible. The book balance is copied in at the
 * moment of counting, so a later posting never changes what the counter saw.
 * Tier B (the bank's own rows, or the platform).
 */
export class CashCounts1787580000000 implements MigrationInterface {
  name = 'CashCounts1787580000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE IF NOT EXISTS cash_counts (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      "bankId" uuid NOT NULL,
      "branchId" uuid NOT NULL,
      "countDate" date NOT NULL,
      denominations jsonb NOT NULL DEFAULT '{}'::jsonb,
      "countedTotal" numeric(18,2) NOT NULL,
      "bookBalance" numeric(18,2) NOT NULL,
      difference numeric(18,2) NOT NULL,
      note varchar(500) NULL,
      "countedBy" uuid NOT NULL,
      "countedByName" varchar(200) NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_cash_counts_branch_date" ON cash_counts ("branchId", "countDate" DESC, created_at DESC)`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_cash_counts_bank" ON cash_counts ("bankId")`);
    const bankMatch = `"bankId"::text = NULLIF(current_setting('app.current_bank_id', true), '')`;
    const platformScope = `current_setting('app.platform_scope', true) = 'on'`;
    await q.query(`ALTER TABLE cash_counts ENABLE ROW LEVEL SECURITY`);
    await q.query(`ALTER TABLE cash_counts FORCE ROW LEVEL SECURITY`);
    await q.query(`DROP POLICY IF EXISTS "tenant_isolation" ON cash_counts`);
    await q.query(`CREATE POLICY "tenant_isolation" ON cash_counts
      USING ((${platformScope}) OR (${bankMatch})) WITH CHECK ((${platformScope}) OR (${bankMatch}))`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS cash_counts`);
  }
}
