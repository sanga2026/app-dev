import { MigrationInterface, QueryRunner } from 'typeorm';

/** A renewed investment is closed into a new one: allow the RENEWED status. */
export class InvestmentRenewedStatus1787640000000 implements MigrationInterface {
  name = 'InvestmentRenewedStatus1787640000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE investments DROP CONSTRAINT IF EXISTS "CHK_inv_status"`);
    await q.query(`ALTER TABLE investments ADD CONSTRAINT "CHK_inv_status"
      CHECK (status::text = ANY (ARRAY['ACTIVE','MATURED','CLOSED_EARLY','RENEWED']::text[]))`);
    // Booked-not-received interest and tax kept back can never go below nothing.
    await q.query(`ALTER TABLE investments DROP CONSTRAINT IF EXISTS "CHK_inv_accrued"`);
    await q.query(`ALTER TABLE investments ADD CONSTRAINT "CHK_inv_accrued"
      CHECK ("interestAccrued" >= 0 AND "tdsDeducted" >= 0)`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE investments DROP CONSTRAINT IF EXISTS "CHK_inv_accrued"`);
    await q.query(`ALTER TABLE investments DROP CONSTRAINT IF EXISTS "CHK_inv_status"`);
    await q.query(`ALTER TABLE investments ADD CONSTRAINT "CHK_inv_status"
      CHECK (status::text = ANY (ARRAY['ACTIVE','MATURED','CLOSED_EARLY']::text[]))`);
  }
}
