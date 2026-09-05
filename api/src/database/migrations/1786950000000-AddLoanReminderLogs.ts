import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Per-account overdue-reminder history — see LoanReminderLogEntity's own
 * doc comment. Tier A (hard tenant data, bankId NOT NULL, no platform
 * escape) in rls-table-tiers.const.ts, same tier as
 * loan_settlement_adjustments and for the same reason: real per-customer
 * financial-contact history. This migration creates the table AND enables/
 * forces RLS with the standard Tier A policy in one step, mirroring
 * AddLoanSettlementAdjustments1786910000000's own approach exactly.
 */
export class AddLoanReminderLogs1786950000000 implements MigrationInterface {
  name = 'AddLoanReminderLogs1786950000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "loan_reminder_logs" (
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
        "riskBucket" character varying(20) NOT NULL,
        "daysOverdue" integer NOT NULL,
        "channel" character varying(20) NOT NULL DEFAULT 'EMAIL',
        "recipientEmail" character varying(255),
        "emailSent" boolean NOT NULL DEFAULT false,
        "staffNotifiedCount" integer NOT NULL DEFAULT 0,
        "errorMessage" text,
        "triggeredBy" character varying(10) NOT NULL,
        CONSTRAINT "PK_loan_reminder_logs" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`
      ALTER TABLE "loan_reminder_logs"
        ADD CONSTRAINT "FK_loan_reminder_logs_loan"
        FOREIGN KEY ("loanApplicationId") REFERENCES "loan_applications"("id") ON DELETE CASCADE
    `);
    await queryRunner.query(`CREATE INDEX "IDX_lrl_bankId" ON "loan_reminder_logs" ("bankId")`);
    await queryRunner.query(`CREATE INDEX "IDX_lrl_branchId" ON "loan_reminder_logs" ("branchId")`);
    await queryRunner.query(`CREATE INDEX "IDX_lrl_accountId" ON "loan_reminder_logs" ("accountId")`);
    await queryRunner.query(`CREATE INDEX "IDX_lrl_loanApplicationId" ON "loan_reminder_logs" ("loanApplicationId")`);

    // Tier A RLS — identical shape to EnableRls1786762420000's `enableForTable('A')`.
    await queryRunner.query(`ALTER TABLE "loan_reminder_logs" ENABLE ROW LEVEL SECURITY`);
    await queryRunner.query(`ALTER TABLE "loan_reminder_logs" FORCE ROW LEVEL SECURITY`);
    const bankMatch = `"bankId"::text = NULLIF(current_setting('app.current_bank_id', true), '')`;
    await queryRunner.query(`
      CREATE POLICY "tenant_isolation" ON "loan_reminder_logs"
        USING (${bankMatch})
        WITH CHECK (${bankMatch})
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "loan_reminder_logs"`);
  }
}
