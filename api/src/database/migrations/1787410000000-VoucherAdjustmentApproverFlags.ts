import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Profile flags for who may be named a voucher approver and a ledger
 * adjustment approver, like isLoanApprover / isKycApprover. Null means "not
 * decided yet": the seed fills it from the user's role, so today's lists stay.
 */
export class VoucherAdjustmentApproverFlags1787410000000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "isVoucherApprover" boolean`);
    await q.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "isAdjustmentApprover" boolean`);
  }
  async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "isAdjustmentApprover"`);
    await q.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "isVoucherApprover"`);
  }
}
