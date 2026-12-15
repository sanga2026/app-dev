import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Closing the books: period locks and the year-end record.
 *
 * A closed period is what turns a running ledger into an audited one — after
 * it, the figures a statement showed cannot quietly change underneath the
 * people who signed them off. The row carries the audit facts an auditor
 * asks for (who closed it, when, what the surplus was, whether it was ever
 * reopened), which a bare `lockedUpTo` date on a settings table could not.
 *
 * RLS is applied here in the same migration rather than a follow-up, because
 * the last ledger tables were registered in RLS_TABLE_TIERS without policies
 * and the app refused to boot until that was fixed. Doing both together is
 * the lesson from that.
 */
export class AddLedgerPeriodCloses1787120000000 implements MigrationInterface {
  name = 'AddLedgerPeriodCloses1787120000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "ledger_period_closes" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_by" uuid, "updated_by" uuid, "deleted_by" uuid,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP WITH TIME ZONE,
        "version" integer NOT NULL DEFAULT 1,
        "bankId" uuid NOT NULL,
        "periodType" character varying(10) NOT NULL,
        "fromDate" date NOT NULL,
        "toDate" date NOT NULL,
        "netProfit" numeric(18,2),
        "appropriationEntryId" uuid,
        "notes" character varying(300),
        "isReopened" boolean NOT NULL DEFAULT false,
        "reopenedBy" uuid,
        "reopenedAt" TIMESTAMP WITH TIME ZONE,
        "reopenReason" character varying(300),
        CONSTRAINT "PK_ledger_period_closes" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_lpc_range" CHECK ("toDate" >= "fromDate")
      )`);

    await queryRunner.query(`CREATE INDEX "IDX_lpc_bank" ON "ledger_period_closes" ("bankId")`);
    // The lock test on every single posting is "does an un-reopened close for
    // this bank cover this date", so that is the index it gets.
    await queryRunner.query(`
      CREATE INDEX "IDX_lpc_lock_lookup"
      ON "ledger_period_closes" ("bankId", "toDate")
      WHERE "isReopened" = false AND "deleted_at" IS NULL`);
    // A bank may not close the same span twice; reopening first is the
    // deliberate step that makes re-closing possible.
    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_lpc_open_span"
      ON "ledger_period_closes" ("bankId", "periodType", "fromDate", "toDate")
      WHERE "isReopened" = false AND "deleted_at" IS NULL`);

    // Tier A, same as every other ledger table — a bank's books are the most
    // sensitive tenant data in the schema and the platform reaches them only
    // under an explicit support grant.
    const bankMatch = `"bankId"::text = NULLIF(current_setting('app.current_bank_id', true), '')`;
    await queryRunner.query(`ALTER TABLE "ledger_period_closes" ENABLE ROW LEVEL SECURITY`);
    await queryRunner.query(`ALTER TABLE "ledger_period_closes" FORCE ROW LEVEL SECURITY`);
    await queryRunner.query(`
      CREATE POLICY "tenant_isolation" ON "ledger_period_closes"
        USING (${bankMatch})
        WITH CHECK (${bankMatch})
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP POLICY IF EXISTS "tenant_isolation" ON "ledger_period_closes"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "ledger_period_closes"`);
  }
}
