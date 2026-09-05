import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Backs the "why did this settlement figure change" audit feature — see
 * LoanSettlementAdjustmentEntity's own doc comment. Tier A (hard tenant
 * data, bankId NOT NULL, no platform escape) in rls-table-tiers.const.ts —
 * this migration creates the table AND enables/forces RLS with the standard
 * Tier A policy in one step, mirroring EnableRls1786762420000's own
 * `enableForTable()` logic exactly, since that migration already ran and
 * won't pick up a table added after it.
 */
export class AddLoanSettlementAdjustments1786910000000
  implements MigrationInterface
{
  name = 'AddLoanSettlementAdjustments1786910000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "loan_settlement_adjustments" (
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
        "accountId" uuid NOT NULL,
        "loanApplicationId" uuid NOT NULL,
        "mode" character varying NOT NULL,
        "calculatedAmount" numeric(18,2) NOT NULL,
        "enteredAmount" numeric(18,2) NOT NULL,
        "difference" numeric(18,2) NOT NULL,
        "reason" text NOT NULL,
        CONSTRAINT "PK_loan_settlement_adjustments" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`
      ALTER TABLE "loan_settlement_adjustments"
        ADD CONSTRAINT "FK_loan_settlement_adjustments_loan"
        FOREIGN KEY ("loanApplicationId") REFERENCES "loan_applications"("id") ON DELETE CASCADE
    `);
    await queryRunner.query(`CREATE INDEX "IDX_lsa_bankId" ON "loan_settlement_adjustments" ("bankId")`);
    await queryRunner.query(`CREATE INDEX "IDX_lsa_branchId" ON "loan_settlement_adjustments" ("branchId")`);
    await queryRunner.query(`CREATE INDEX "IDX_lsa_accountId" ON "loan_settlement_adjustments" ("accountId")`);
    await queryRunner.query(`CREATE INDEX "IDX_lsa_loanApplicationId" ON "loan_settlement_adjustments" ("loanApplicationId")`);

    // Tier A RLS — identical shape to EnableRls1786762420000's `enableForTable('A')`.
    await queryRunner.query(`ALTER TABLE "loan_settlement_adjustments" ENABLE ROW LEVEL SECURITY`);
    await queryRunner.query(`ALTER TABLE "loan_settlement_adjustments" FORCE ROW LEVEL SECURITY`);
    const bankMatch = `"bankId"::text = NULLIF(current_setting('app.current_bank_id', true), '')`;
    await queryRunner.query(`
      CREATE POLICY "tenant_isolation" ON "loan_settlement_adjustments"
        USING (${bankMatch})
        WITH CHECK (${bankMatch})
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "loan_settlement_adjustments"`);
  }
}
