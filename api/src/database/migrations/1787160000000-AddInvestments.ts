import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A register behind the "Investments" line on the balance sheet.
 *
 * The society has always had investments — their own printed balance sheet
 * carries "4. Investments" on the asset side — but the app had only the
 * ledger head, so the figure had nothing behind it. This is what makes it
 * answerable: which institution holds the money, on what terms, maturing
 * when, having paid what.
 *
 * Its own table rather than an account type, because an investment has no
 * member. `accounts.customerId` is mandatory, so an investment there would
 * need a fictional member who would then appear in customer lists, KYC
 * queues and member schedules. It also sits on the opposite side of the
 * balance sheet from every member account: a deposit is money the society
 * owes, an investment is money it holds elsewhere.
 */
export class AddInvestments1787160000000 implements MigrationInterface {
  name = 'AddInvestments1787160000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "investments" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_by" uuid, "updated_by" uuid, "deleted_by" uuid,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP WITH TIME ZONE,
        "version" integer NOT NULL DEFAULT 1,
        "bankId" uuid NOT NULL,
        "branchId" uuid,
        "investmentNumber" character varying(30) NOT NULL,
        "instrumentType" character varying(30) NOT NULL DEFAULT 'BANK_DEPOSIT',
        "counterparty" character varying(150) NOT NULL,
        "instrumentReference" character varying(60),
        "principal" numeric(18,2) NOT NULL,
        "interestRate" numeric(6,3) NOT NULL DEFAULT 0,
        "investedOn" date NOT NULL,
        "maturityDate" date,
        "interestReceived" numeric(18,2) NOT NULL DEFAULT 0,
        "status" character varying(20) NOT NULL DEFAULT 'ACTIVE',
        "closedAmount" numeric(18,2),
        "closedOn" date,
        "notes" text,
        CONSTRAINT "PK_investments" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_inv_status" CHECK ("status" IN ('ACTIVE','MATURED','CLOSED_EARLY')),
        CONSTRAINT "CHK_inv_principal" CHECK ("principal" > 0),
        -- Money cannot mature before it was placed.
        CONSTRAINT "CHK_inv_dates" CHECK ("maturityDate" IS NULL OR "maturityDate" >= "investedOn")
      )`);

    await queryRunner.query(`
      CREATE INDEX "IDX_inv_bank_status" ON "investments" ("bankId", "status")
      WHERE "deleted_at" IS NULL`);
    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_inv_number" ON "investments" ("bankId", "investmentNumber")
      WHERE "deleted_at" IS NULL`);
    // The treasurer's standing question: what is coming back, and when.
    await queryRunner.query(`
      CREATE INDEX "IDX_inv_maturity" ON "investments" ("bankId", "maturityDate")
      WHERE "status" = 'ACTIVE' AND "deleted_at" IS NULL`);

    // Tier A: where a society's own funds are placed is as sensitive as its
    // books. Registered in RLS_TABLE_TIERS in the same change.
    const bankMatch = `"bankId"::text = NULLIF(current_setting('app.current_bank_id', true), '')`;
    await queryRunner.query(`ALTER TABLE "investments" ENABLE ROW LEVEL SECURITY`);
    await queryRunner.query(`ALTER TABLE "investments" FORCE ROW LEVEL SECURITY`);
    await queryRunner.query(`
      CREATE POLICY "tenant_isolation" ON "investments"
        USING (${bankMatch})
        WITH CHECK (${bankMatch})
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP POLICY IF EXISTS "tenant_isolation" ON "investments"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "investments"`);
  }
}
