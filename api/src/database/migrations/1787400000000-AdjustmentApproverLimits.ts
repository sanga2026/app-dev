import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * An "up to ₹" limit per adjustment approver, the same way loan approvers
 * have one. NULL means no limit. An approver's own adjustment within their
 * limit posts straight away; above it, it goes to someone whose limit covers it.
 */
export class AdjustmentApproverLimits1787400000000 implements MigrationInterface {
  name = 'AdjustmentApproverLimits1787400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "ledger_adjustment_approvers" ADD COLUMN IF NOT EXISTS "maxAmount" numeric(15,2)`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "ledger_adjustment_approvers" DROP COLUMN IF EXISTS "maxAmount"`);
  }
}
