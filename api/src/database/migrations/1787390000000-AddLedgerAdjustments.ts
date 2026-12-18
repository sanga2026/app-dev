import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Year-end adjustments to the books, and who may approve them.
 *
 * ledger_adjustments — the register. One row per adjustment a branch manager
 * raised for a financial year: ADD a voucher, CHANGE one (reverse it and post
 * the corrected one), or REMOVE one (reverse it). Nothing in the journal is
 * ever edited or deleted; the row records which entries the adjustment wrote.
 *
 * ledger_adjustment_approvers — per branch, who signs off adjustments. Empty
 * means the bank's own officers (approveAdjustment) decide.
 *
 * Both tier A row-level security: bank-owned, never read across banks.
 */
export class AddLedgerAdjustments1787390000000 implements MigrationInterface {
  name = 'AddLedgerAdjustments1787390000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "ledger_adjustments" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "bankId" uuid NOT NULL,
        "branchId" uuid NOT NULL,
        "adjustmentNumber" character varying(40) NOT NULL,
        "financialYear" character varying(9) NOT NULL,
        "fyStart" date NOT NULL,
        "fyEnd" date NOT NULL,
        "action" character varying(10) NOT NULL,
        "originalEntryId" uuid,
        "originalEntryNumber" character varying(40),
        "originalAmount" numeric(18,2),
        "originalDate" date,
        "entryDate" date NOT NULL,
        "voucherType" character varying(20) NOT NULL DEFAULT 'JOURNAL',
        "narration" text,
        "reason" character varying(500) NOT NULL,
        "lines" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "totalAmount" numeric(18,2) NOT NULL DEFAULT 0,
        "status" character varying(12) NOT NULL,
        "reversalEntryId" uuid,
        "postedEntryId" uuid,
        "decidedBy" uuid,
        "decidedAt" TIMESTAMP WITH TIME ZONE,
        "decisionNote" character varying(500),
        "created_by" uuid,
        "updated_by" uuid,
        "deleted_by" uuid,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP WITH TIME ZONE,
        "version" integer NOT NULL DEFAULT 1,
        CONSTRAINT "PK_ledger_adjustments" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_ledger_adjustments_action" CHECK ("action" IN ('ADD', 'CHANGE', 'REMOVE')),
        CONSTRAINT "CHK_ledger_adjustments_status" CHECK ("status" IN ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED')),
        CONSTRAINT "CHK_ledger_adjustments_amount" CHECK ("totalAmount" >= 0),
        CONSTRAINT "CHK_ledger_adjustments_original" CHECK ("action" = 'ADD' OR "originalEntryId" IS NOT NULL)
      )`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_ledger_adjustments_number" ON "ledger_adjustments" ("bankId", "adjustmentNumber")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_ledger_adjustments_branch_fy" ON "ledger_adjustments" ("bankId", "branchId", "financialYear", "created_at" DESC)`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_ledger_adjustments_status" ON "ledger_adjustments" ("bankId", "status")`,
    );
    // One live adjustment per original entry at a time: two pending changes
    // to the same voucher would both try to reverse it.
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_ledger_adjustments_pending_original" ON "ledger_adjustments" ("originalEntryId")
         WHERE "status" = 'PENDING' AND "originalEntryId" IS NOT NULL AND "deleted_at" IS NULL`,
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "ledger_adjustment_approvers" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "bankId" uuid NOT NULL,
        "branchId" uuid NOT NULL,
        "approverId" uuid NOT NULL,
        "isActive" boolean NOT NULL DEFAULT true,
        "created_by" uuid,
        "updated_by" uuid,
        "deleted_by" uuid,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP WITH TIME ZONE,
        "version" integer NOT NULL DEFAULT 1,
        CONSTRAINT "PK_ledger_adjustment_approvers" PRIMARY KEY ("id"),
        CONSTRAINT "FK_ledger_adjustment_approvers_user" FOREIGN KEY ("approverId") REFERENCES "users"("id")
      )`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_ledger_adjustment_approvers_branch_user" ON "ledger_adjustment_approvers" ("branchId", "approverId") WHERE "deleted_at" IS NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_ledger_adjustment_approvers_bank" ON "ledger_adjustment_approvers" ("bankId")`,
    );

    const bankMatch = `"bankId"::text = NULLIF(current_setting('app.current_bank_id', true), '')`;
    for (const t of ['ledger_adjustments', 'ledger_adjustment_approvers']) {
      await queryRunner.query(`ALTER TABLE "${t}" ENABLE ROW LEVEL SECURITY`);
      await queryRunner.query(`ALTER TABLE "${t}" FORCE ROW LEVEL SECURITY`);
      await queryRunner.query(`DROP POLICY IF EXISTS "tenant_isolation" ON "${t}"`);
      await queryRunner.query(`
        CREATE POLICY "tenant_isolation" ON "${t}"
          USING (${bankMatch})
          WITH CHECK (${bankMatch})`);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "ledger_adjustment_approvers"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "ledger_adjustments"`);
  }
}
