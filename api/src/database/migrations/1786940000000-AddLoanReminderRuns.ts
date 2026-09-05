import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Run-history table for LoanReminderService's overdue-loan reminder sweep —
 * mirrors billing_reminder_runs/interest_crediting_runs/deposit_renewal_runs
 * exactly (see LoanReminderRunEntity's own doc comment). Tier C (bankId
 * NULLABLE) in rls-table-tiers.const.ts — a platform-total row (bankId =
 * null) sits alongside one row per bank actually touched by a run, same
 * fan-out those three existing run tables already use. This migration
 * creates the table AND enables/forces RLS with the standard Tier C policy
 * in one step, mirroring EnableRls1786762420000's own `enableForTable()`
 * logic exactly, since that migration already ran.
 */
export class AddLoanReminderRuns1786940000000 implements MigrationInterface {
  name = 'AddLoanReminderRuns1786940000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "loan_reminder_runs" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "runBatchId" uuid,
        "runAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "triggeredBy" character varying(10) NOT NULL,
        "triggeredByUserId" uuid,
        "bankId" uuid,
        "loansChecked" integer NOT NULL DEFAULT 0,
        "remindersSent" integer NOT NULL DEFAULT 0,
        "staffNotified" integer NOT NULL DEFAULT 0,
        "errors" jsonb NOT NULL DEFAULT '[]',
        "details" jsonb NOT NULL DEFAULT '[]',
        CONSTRAINT "PK_loan_reminder_runs" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`CREATE INDEX "IDX_lrr_runBatchId" ON "loan_reminder_runs" ("runBatchId")`);
    await queryRunner.query(`CREATE INDEX "IDX_lrr_bankId" ON "loan_reminder_runs" ("bankId")`);

    // Tier C RLS — identical shape to EnableRls1786762420000's `enableForTable('C')`.
    await queryRunner.query(`ALTER TABLE "loan_reminder_runs" ENABLE ROW LEVEL SECURITY`);
    await queryRunner.query(`ALTER TABLE "loan_reminder_runs" FORCE ROW LEVEL SECURITY`);
    const bankMatch = `"bankId"::text = NULLIF(current_setting('app.current_bank_id', true), '')`;
    const platformScope = `current_setting('app.platform_scope', true) = 'on'`;
    await queryRunner.query(`
      CREATE POLICY "tenant_isolation" ON "loan_reminder_runs"
        USING ((${platformScope}) OR ("bankId" IS NULL) OR (${bankMatch}))
        WITH CHECK ((${platformScope}) OR (${bankMatch}))
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "loan_reminder_runs"`);
  }
}
