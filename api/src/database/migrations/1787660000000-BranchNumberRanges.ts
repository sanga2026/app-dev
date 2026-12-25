import { MigrationInterface, QueryRunner } from 'typeorm';

/** Number ranges per branch. A row with a branchId is that branch's own
 *  series; a row without one is head office's (branch codes, older banks).
 *  showBranch / showYear decide what goes into the number; resetEachYear
 *  starts the count again every financial year (lastYear remembers which). */
export class BranchNumberRanges1787660000000 implements MigrationInterface {
  name = 'BranchNumberRanges1787660000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE number_ranges
      ADD COLUMN IF NOT EXISTS "branchId" uuid REFERENCES branches(id) ON DELETE CASCADE,
      ADD COLUMN IF NOT EXISTS "showBranch" boolean NOT NULL DEFAULT false,
      ADD COLUMN IF NOT EXISTS "showYear" boolean NOT NULL DEFAULT false,
      ADD COLUMN IF NOT EXISTS "resetEachYear" boolean NOT NULL DEFAULT false,
      ADD COLUMN IF NOT EXISTS "lastYear" integer`);
    await q.query(`ALTER TABLE number_ranges DROP CONSTRAINT IF EXISTS "UQ_fdb24839983890a7a4afbb06b88"`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "UQ_nr_bank_type" ON number_ranges ("bankId", type) WHERE "branchId" IS NULL AND deleted_at IS NULL`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "UQ_nr_branch_type" ON number_ranges ("bankId", "branchId", type) WHERE "branchId" IS NOT NULL AND deleted_at IS NULL`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_nr_branch" ON number_ranges ("branchId")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DELETE FROM number_ranges WHERE "branchId" IS NOT NULL`);
    await q.query(`DROP INDEX IF EXISTS "IDX_nr_branch"`);
    await q.query(`DROP INDEX IF EXISTS "UQ_nr_branch_type"`);
    await q.query(`DROP INDEX IF EXISTS "UQ_nr_bank_type"`);
    await q.query(`ALTER TABLE number_ranges ADD CONSTRAINT "UQ_fdb24839983890a7a4afbb06b88" UNIQUE ("bankId", type)`);
    await q.query(`ALTER TABLE number_ranges DROP COLUMN IF EXISTS "lastYear", DROP COLUMN IF EXISTS "resetEachYear",
      DROP COLUMN IF EXISTS "showYear", DROP COLUMN IF EXISTS "showBranch", DROP COLUMN IF EXISTS "branchId"`);
  }
}
