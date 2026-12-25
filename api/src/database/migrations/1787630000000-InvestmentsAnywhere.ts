import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Investments can now be placed with any recorded institution (DCC bank,
 * another society, the post office…) and carry the extra facts each kind
 * of instrument needs: units for shares and mutual funds, an instalment for
 * a recurring deposit, how often interest is paid, TDS taken, interest
 * booked but not yet received, and a market value kept as a memo.
 *
 * Every new column is nullable or has a default, so existing rows keep
 * working exactly as before — a row with no glAccountId still sits in the
 * standard "Investments" head.
 */
export class InvestmentsAnywhere1787630000000 implements MigrationInterface {
  name = 'InvestmentsAnywhere1787630000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE investments
        ADD COLUMN IF NOT EXISTS "institutionId" uuid NULL,
        ADD COLUMN IF NOT EXISTS "glAccountId" uuid NULL,
        ADD COLUMN IF NOT EXISTS "incomeGlAccountId" uuid NULL,
        ADD COLUMN IF NOT EXISTS "interestPayout" varchar(20) NULL,
        ADD COLUMN IF NOT EXISTS "units" numeric(18,4) NULL,
        ADD COLUMN IF NOT EXISTS "instalmentAmount" numeric(18,2) NULL,
        ADD COLUMN IF NOT EXISTS "marketValue" numeric(18,2) NULL,
        ADD COLUMN IF NOT EXISTS "marketValueOn" date NULL,
        ADD COLUMN IF NOT EXISTS "interestAccrued" numeric(18,2) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS "tdsDeducted" numeric(18,2) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS "renewedFromId" uuid NULL,
        ADD COLUMN IF NOT EXISTS "renewedToId" uuid NULL
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_investments_institution" ON investments ("bankId", "institutionId")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX IF EXISTS "IDX_investments_institution"`);
    await q.query(`
      ALTER TABLE investments
        DROP COLUMN IF EXISTS "institutionId", DROP COLUMN IF EXISTS "glAccountId",
        DROP COLUMN IF EXISTS "incomeGlAccountId", DROP COLUMN IF EXISTS "interestPayout",
        DROP COLUMN IF EXISTS "units", DROP COLUMN IF EXISTS "instalmentAmount",
        DROP COLUMN IF EXISTS "marketValue", DROP COLUMN IF EXISTS "marketValueOn",
        DROP COLUMN IF EXISTS "interestAccrued", DROP COLUMN IF EXISTS "tdsDeducted",
        DROP COLUMN IF EXISTS "renewedFromId", DROP COLUMN IF EXISTS "renewedToId"
    `);
  }
}
