import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Backs the "Edit Terms" feature — a Branch Manager/Bank Admin correcting
 * one disbursed loan's own copy of interestRate/penalInterestRate/
 * interestAccrualFrequency/accrualTimingMode/dueDate (all snapshotted from
 * the product at disbursement — see LoanApplicationEntity's own field
 * comments) without touching the product template. See
 * LoanTermsChangeLogEntity's own doc comment. Tier A (hard tenant data,
 * bankId NOT NULL, no platform escape) in rls-table-tiers.const.ts — this
 * migration creates the table AND enables/forces RLS with the standard
 * Tier A policy in one step, mirroring AddLoanSettlementAdjustments's own
 * identical pattern.
 */
export class AddLoanTermsChangeLog1786980000000 implements MigrationInterface {
  name = 'AddLoanTermsChangeLog1786980000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "loan_terms_change_logs" (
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
        "changes" jsonb NOT NULL,
        "reason" text NOT NULL,
        CONSTRAINT "PK_loan_terms_change_logs" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`
      ALTER TABLE "loan_terms_change_logs"
        ADD CONSTRAINT "FK_loan_terms_change_logs_loan"
        FOREIGN KEY ("loanApplicationId") REFERENCES "loan_applications"("id") ON DELETE CASCADE
    `);
    await queryRunner.query(`CREATE INDEX "IDX_ltcl_bankId" ON "loan_terms_change_logs" ("bankId")`);
    await queryRunner.query(`CREATE INDEX "IDX_ltcl_branchId" ON "loan_terms_change_logs" ("branchId")`);
    await queryRunner.query(`CREATE INDEX "IDX_ltcl_accountId" ON "loan_terms_change_logs" ("accountId")`);
    await queryRunner.query(`CREATE INDEX "IDX_ltcl_loanApplicationId" ON "loan_terms_change_logs" ("loanApplicationId")`);

    // Tier A RLS — identical shape to EnableRls1786762420000's `enableForTable('A')`.
    await queryRunner.query(`ALTER TABLE "loan_terms_change_logs" ENABLE ROW LEVEL SECURITY`);
    await queryRunner.query(`ALTER TABLE "loan_terms_change_logs" FORCE ROW LEVEL SECURITY`);
    const bankMatch = `"bankId"::text = NULLIF(current_setting('app.current_bank_id', true), '')`;
    await queryRunner.query(`
      CREATE POLICY "tenant_isolation" ON "loan_terms_change_logs"
        USING (${bankMatch})
        WITH CHECK (${bankMatch})
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "loan_terms_change_logs"`);
  }
}
