import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Pay pop-up (docs/payments.md): the way the payer chose to pay (UPI, card,
 * net banking, wallet), which branch paid, and the gateway's customer id
 * so the gateway (never us) can remember cards for next time.
 */
export class PayModes1787510000000 implements MigrationInterface {
  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE payment_orders
      ADD COLUMN IF NOT EXISTS "payMode" varchar(20) NULL,
      ADD COLUMN IF NOT EXISTS "payerBranchId" uuid NULL`);
    await q.query(`ALTER TABLE bank_subscriptions
      ADD COLUMN IF NOT EXISTS "gatewayCustomerId" varchar(100) NULL`);
  }
  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE bank_subscriptions DROP COLUMN IF EXISTS "gatewayCustomerId"`);
    await q.query(`ALTER TABLE payment_orders DROP COLUMN IF EXISTS "payMode", DROP COLUMN IF EXISTS "payerBranchId"`);
  }
}
