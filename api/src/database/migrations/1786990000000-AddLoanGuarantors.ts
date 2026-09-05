import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Backs the loan-guarantor/surety feature — see LoanGuarantorEntity's own
 * doc comment. Tier A (hard tenant data, bankId NOT NULL, no platform
 * escape) in rls-table-tiers.const.ts — this migration creates the table
 * AND enables/forces RLS with the standard Tier A policy in one step,
 * mirroring AddLoanSettlementAdjustments/AddLoanTermsChangeLog's own
 * identical pattern.
 */
export class AddLoanGuarantors1786990000000 implements MigrationInterface {
  name = 'AddLoanGuarantors1786990000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "loan_guarantors" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_by" uuid,
        "updated_by" uuid,
        "deleted_by" uuid,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMPTZ,
        "version" integer NOT NULL DEFAULT 1,
        "bankId" uuid NOT NULL,
        "branchId" uuid NOT NULL,
        "loanApplicationId" uuid NOT NULL,
        "firstName" character varying(100) NOT NULL,
        "middleName" character varying(100),
        "lastName" character varying(100) NOT NULL,
        "phoneNumber" character varying(20),
        "guaranteedAmount" numeric(15,2) NOT NULL,
        CONSTRAINT "PK_loan_guarantors" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`
      ALTER TABLE "loan_guarantors"
        ADD CONSTRAINT "FK_loan_guarantors_loan"
        FOREIGN KEY ("loanApplicationId") REFERENCES "loan_applications"("id") ON DELETE CASCADE
    `);
    await queryRunner.query(`CREATE INDEX "IDX_lg_bankId" ON "loan_guarantors" ("bankId")`);
    await queryRunner.query(`CREATE INDEX "IDX_lg_branchId" ON "loan_guarantors" ("branchId")`);
    await queryRunner.query(`CREATE INDEX "IDX_lg_loanApplicationId" ON "loan_guarantors" ("loanApplicationId")`);

    // Tier A RLS — identical shape to EnableRls1786762420000's `enableForTable('A')`.
    await queryRunner.query(`ALTER TABLE "loan_guarantors" ENABLE ROW LEVEL SECURITY`);
    await queryRunner.query(`ALTER TABLE "loan_guarantors" FORCE ROW LEVEL SECURITY`);
    const bankMatch = `"bankId"::text = NULLIF(current_setting('app.current_bank_id', true), '')`;
    await queryRunner.query(`
      CREATE POLICY "tenant_isolation" ON "loan_guarantors"
        USING (${bankMatch})
        WITH CHECK (${bankMatch})
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "loan_guarantors"`);
  }
}
