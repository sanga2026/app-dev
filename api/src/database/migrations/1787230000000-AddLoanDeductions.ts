import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Amounts held back from a disbursement and credited to heads the society
 * chose — a building fund, a welfare fund, an admission fee.
 *
 * Processing fee and share credit already have columns of their own because
 * the product computes them. These do not: which funds a society collects is
 * its own decision, so each row names the ledger head the money lands in
 * rather than a fixed field, and the list lives as jsonb alongside
 * `documents`.
 *
 * Only the head id and the amount are stored. The head's NAME is deliberately
 * not snapshotted: names are read back live, so renaming a head does not
 * leave old loans quoting one that no longer exists. The amount is the part
 * that must never move, and that is what is kept.
 *
 * No RLS entry is needed — this is a column on an existing table, which is
 * already covered by loan_applications' own policy.
 */
export class AddLoanDeductions1787230000000 implements MigrationInterface {
  name = 'AddLoanDeductions1787230000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "loan_applications"
        ADD COLUMN IF NOT EXISTS "deductions" jsonb NOT NULL DEFAULT '[]'::jsonb
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "loan_applications" DROP COLUMN IF EXISTS "deductions"
    `);
  }
}
