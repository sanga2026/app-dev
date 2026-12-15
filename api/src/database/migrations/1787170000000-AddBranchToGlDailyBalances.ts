import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Give the daily balance rollup a branch.
 *
 * The society's own software runs one installation per branch — the title bar
 * names the branch you are logged into and every screen below it, masters
 * included, is that branch's. Matching that means a branch's balance sheet
 * and trial balance have to be first-class, not a filter bolted onto a
 * bank-wide figure.
 *
 * The rollup was keyed (bank, head, date), which can only answer bank-wide
 * questions. Adding the branch to the grain lets a branch statement stay the
 * short indexed read the whole rollup exists to provide — a bank-wide figure
 * is then just the same rows summed across branches.
 *
 * Rebuilt from the journal rather than migrated in place: the journal is the
 * only source of truth and re-deriving is always safe.
 */
export class AddBranchToGlDailyBalances1787170000000 implements MigrationInterface {
  name = 'AddBranchToGlDailyBalances1787170000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "gl_daily_balances" ADD COLUMN IF NOT EXISTS "branchId" uuid`);

    // The old key cannot survive: two branches posting to the same head on
    // the same day are now two rows, not one.
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_gdb_head_day"`);
    await queryRunner.query(`DELETE FROM "gl_daily_balances"`);
    await queryRunner.query(`
      INSERT INTO "gl_daily_balances" ("bankId", "branchId", "glAccountId", "date", "debit", "credit")
      SELECT l."bankId", e."branchId", l."glAccountId", e."entryDate",
             COALESCE(SUM(l."debit"), 0), COALESCE(SUM(l."credit"), 0)
        FROM "journal_lines" l
        JOIN "journal_entries" e ON e."id" = l."entryId"
       WHERE l."deleted_at" IS NULL AND e."deleted_at" IS NULL
       GROUP BY l."bankId", e."branchId", l."glAccountId", e."entryDate"`);

    // A NULL branch is head office's own books, and NULL never equals NULL in
    // a unique index — so the branch is coalesced to a fixed sentinel for
    // uniqueness only. Without this, every head-office posting to the same
    // head on the same day would insert a fresh row instead of accumulating.
    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_gdb_head_day"
      ON "gl_daily_balances" ("bankId", COALESCE("branchId", '00000000-0000-0000-0000-000000000000'::uuid), "glAccountId", "date")`);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_gdb_branch_date"
      ON "gl_daily_balances" ("bankId", "branchId", "date")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_gdb_branch_date"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_gdb_head_day"`);
    await queryRunner.query(`ALTER TABLE "gl_daily_balances" DROP COLUMN IF EXISTS "branchId"`);
    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_gdb_head_day"
      ON "gl_daily_balances" ("bankId", "glAccountId", "date")`);
  }
}
