import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Back-dated working day.
 *
 *  - sessions.workingDate: the past date a branch user has switched their
 *    sign-in to (null = today).
 *  - transactions.valueDate is now always set and is what statements sort
 *    and reports filter by, so the handful of older rows that never had one
 *    take the date they were entered on. Runs as the table owner (postgres),
 *    which RLS does not filter.
 *  - Value-date indexes for the per-account statement and per-bank reports.
 */
export class AddWorkingDate1787280000000 implements MigrationInterface {
  name = 'AddWorkingDate1787280000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "sessions" ADD COLUMN IF NOT EXISTS "workingDate" date`);
    await queryRunner.query(`SELECT set_config('app.platform_scope', 'on', true)`);
    await queryRunner.query(
      `UPDATE "transactions" SET "valueDate" = (created_at AT TIME ZONE current_setting('TIMEZONE'))::date WHERE "valueDate" IS NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_transactions_account_value_date" ON "transactions" ("accountId", "valueDate", "created_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_transactions_bank_value_date" ON "transactions" ("bankId", "valueDate")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_transactions_bank_value_date"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_transactions_account_value_date"`);
    await queryRunner.query(`ALTER TABLE "sessions" DROP COLUMN IF EXISTS "workingDate"`);
  }
}
