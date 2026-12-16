import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Offline counter — entries taken while a branch PC had no internet and what
 * became of each when it was sent in (see OfflineEntryEntity and
 * docs/offline-mode.md).
 *
 * Tier A row-level security: bank-owned, never read across banks.
 */
export class AddOfflineEntries1787310000000 implements MigrationInterface {
  name = 'AddOfflineEntries1787310000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "offline_entries" (
        "id" uuid NOT NULL,
        "bankId" uuid NOT NULL,
        "branchId" uuid NOT NULL,
        "takenBy" uuid NOT NULL,
        "deviceId" character varying(64) NOT NULL,
        "kind" character varying(20) NOT NULL,
        "accountNumber" character varying(40) NOT NULL,
        "customerName" character varying(200),
        "amount" numeric(18,2) NOT NULL,
        "note" character varying(255),
        "takenAt" TIMESTAMP WITH TIME ZONE NOT NULL,
        "provisionalNo" character varying(60) NOT NULL,
        "status" character varying(20) NOT NULL,
        "postedFor" date,
        "postedRef" uuid,
        "problemCode" character varying(100),
        "problemParams" jsonb,
        "problemText" character varying(500),
        "resolvedBy" uuid,
        "resolvedAt" TIMESTAMP WITH TIME ZONE,
        "resolutionNote" character varying(255),
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_offline_entries" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_offline_entries_kind" CHECK ("kind" IN ('DEPOSIT', 'LOAN_REPAYMENT')),
        CONSTRAINT "CHK_offline_entries_status" CHECK ("status" IN ('POSTED', 'NEEDS_REVIEW', 'REJECTED')),
        CONSTRAINT "CHK_offline_entries_amount" CHECK ("amount" > 0)
      )`);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_offline_entries_branch_status" ON "offline_entries" ("bankId", "branchId", "status")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_offline_entries_taken" ON "offline_entries" ("bankId", "branchId", "takenAt" DESC)`,
    );

    await queryRunner.query(`ALTER TABLE "offline_entries" ENABLE ROW LEVEL SECURITY`);
    await queryRunner.query(`ALTER TABLE "offline_entries" FORCE ROW LEVEL SECURITY`);
    const bankMatch = `"bankId"::text = NULLIF(current_setting('app.current_bank_id', true), '')`;
    await queryRunner.query(`DROP POLICY IF EXISTS "tenant_isolation" ON "offline_entries"`);
    await queryRunner.query(`
      CREATE POLICY "tenant_isolation" ON "offline_entries"
        USING (${bankMatch})
        WITH CHECK (${bankMatch})`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "offline_entries"`);
  }
}
