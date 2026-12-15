import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Maker–checker for manual journal vouchers.
 *
 * Every other way money reaches the ledger is driven by a member transaction
 * that already carries its own approval: a disbursement passes through the
 * loan approval path, a counter transaction is a teller acting on a member's
 * instruction. The manual voucher is the exception — it can move any amount
 * between any two heads on one person's say-so, which is exactly the door an
 * auditor asks about.
 *
 * A pending voucher is NOT a journal entry with a status. The journal is the
 * books; everything in it is posted money and every report reads it without
 * asking whether a row counts. A request lives in its own table holding its
 * proposed lines as JSON, and becomes a journal entry only when a second
 * person approves it — so no query, present or future, can accidentally show
 * unapproved money on a balance sheet.
 */
export class AddVoucherApproval1787130000000 implements MigrationInterface {
  name = 'AddVoucherApproval1787130000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // ── How much scrutiny this society wants ────────────────────────────
    await queryRunner.query(`
      DO $$ BEGIN
        CREATE TYPE "banks_voucherapprovalmode_enum" AS ENUM ('ALWAYS', 'ABOVE_THRESHOLD', 'NEVER');
      EXCEPTION WHEN duplicate_object THEN NULL; END $$;`);
    // ALWAYS by default: a society that has not thought about it yet gets the
    // safe answer, and relaxing it is a deliberate act on a settings screen.
    await queryRunner.query(`
      ALTER TABLE "banks"
      ADD COLUMN IF NOT EXISTS "voucherApprovalMode" "banks_voucherapprovalmode_enum" NOT NULL DEFAULT 'ALWAYS'`);
    await queryRunner.query(`
      ALTER TABLE "banks"
      ADD COLUMN IF NOT EXISTS "voucherApprovalThreshold" numeric(18,2) NOT NULL DEFAULT 0`);

    // ── The queue ───────────────────────────────────────────────────────
    await queryRunner.query(`
      CREATE TABLE "voucher_requests" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_by" uuid, "updated_by" uuid, "deleted_by" uuid,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP WITH TIME ZONE,
        "version" integer NOT NULL DEFAULT 1,
        "bankId" uuid NOT NULL,
        "branchId" uuid,
        "requestNumber" character varying(30) NOT NULL,
        "voucherType" character varying(20) NOT NULL DEFAULT 'PAYMENT',
        "entryDate" date NOT NULL,
        "narration" text,
        "narrationKn" text,
        "lines" jsonb NOT NULL,
        "totalAmount" numeric(18,2) NOT NULL DEFAULT 0,
        "status" character varying(20) NOT NULL DEFAULT 'PENDING',
        "postedEntryId" uuid,
        "decidedBy" uuid,
        "decidedAt" TIMESTAMP WITH TIME ZONE,
        "decisionReason" text,
        CONSTRAINT "PK_voucher_requests" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_vr_status" CHECK ("status" IN ('PENDING','APPROVED','REJECTED','CANCELLED')),
        CONSTRAINT "CHK_vr_decided" CHECK (
          ("status" = 'PENDING' AND "decidedAt" IS NULL)
          OR ("status" <> 'PENDING')
        )
      )`);

    // The queue screen's only question: what is pending for this bank.
    await queryRunner.query(`
      CREATE INDEX "IDX_vr_pending" ON "voucher_requests" ("bankId", "status")
      WHERE "deleted_at" IS NULL`);
    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_vr_number" ON "voucher_requests" ("bankId", "requestNumber")
      WHERE "deleted_at" IS NULL`);
    await queryRunner.query(`
      ALTER TABLE "voucher_requests"
      ADD CONSTRAINT "FK_vr_posted_entry" FOREIGN KEY ("postedEntryId")
      REFERENCES "journal_entries"("id") ON DELETE SET NULL`);

    // Tier A, like every other ledger table. Registered in RLS_TABLE_TIERS in
    // the same change - a table listed there without a policy refuses boot.
    const bankMatch = `"bankId"::text = NULLIF(current_setting('app.current_bank_id', true), '')`;
    await queryRunner.query(`ALTER TABLE "voucher_requests" ENABLE ROW LEVEL SECURITY`);
    await queryRunner.query(`ALTER TABLE "voucher_requests" FORCE ROW LEVEL SECURITY`);
    await queryRunner.query(`
      CREATE POLICY "tenant_isolation" ON "voucher_requests"
        USING (${bankMatch})
        WITH CHECK (${bankMatch})
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP POLICY IF EXISTS "tenant_isolation" ON "voucher_requests"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "voucher_requests"`);
    await queryRunner.query(`ALTER TABLE "banks" DROP COLUMN IF EXISTS "voucherApprovalThreshold"`);
    await queryRunner.query(`ALTER TABLE "banks" DROP COLUMN IF EXISTS "voucherApprovalMode"`);
    await queryRunner.query(`DROP TYPE IF EXISTS "banks_voucherapprovalmode_enum"`);
  }
}
