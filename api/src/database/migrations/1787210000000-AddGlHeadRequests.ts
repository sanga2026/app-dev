import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A branch asking the bank for a ledger head.
 *
 * Tier A, like every other ledger table, and registered in RLS_TABLE_TIERS in
 * the same change — a table listed there without a policy refuses boot.
 */
export class AddGlHeadRequests1787210000000 implements MigrationInterface {
  name = 'AddGlHeadRequests1787210000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "gl_head_requests" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "bankId" uuid NOT NULL,
        "branchId" uuid,
        "requestNumber" character varying(30) NOT NULL,
        "groupId" uuid NOT NULL,
        "names" jsonb NOT NULL,
        "kind" character varying(20) NOT NULL DEFAULT 'STANDARD',
        "controlAccountType" character varying(40),
        "reason" text NOT NULL,
        "status" character varying(20) NOT NULL DEFAULT 'PENDING',
        "createdGlAccountId" uuid,
        "assignedCode" integer,
        "decidedBy" uuid,
        "decidedAt" TIMESTAMP WITH TIME ZONE,
        "decisionReason" text,
        "created_by" uuid,
        "updated_by" uuid,
        "deleted_by" uuid,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP WITH TIME ZONE,
        -- Optimistic locking. BaseBankingEntity declares it, so every table
        -- extending that base must carry it or every INSERT fails.
        "version" integer NOT NULL DEFAULT 1,
        CONSTRAINT "PK_gl_head_requests" PRIMARY KEY ("id")
      )
    `);

    await queryRunner.query(`CREATE INDEX "IDX_ghr_bank" ON "gl_head_requests" ("bankId")`);
    await queryRunner.query(`CREATE INDEX "IDX_ghr_branch" ON "gl_head_requests" ("branchId")`);
    await queryRunner.query(`CREATE INDEX "IDX_ghr_bank_status" ON "gl_head_requests" ("bankId", "status")`);
    // Partial, so a soft-deleted request releases its number rather than
    // holding it against the bank forever.
    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_ghr_bank_number" ON "gl_head_requests" ("bankId", "requestNumber")
      WHERE "deleted_at" IS NULL`);

    await queryRunner.query(`
      ALTER TABLE "gl_head_requests"
      ADD CONSTRAINT "FK_ghr_group" FOREIGN KEY ("groupId")
      REFERENCES "gl_groups"("id") ON DELETE CASCADE`);
    await queryRunner.query(`
      ALTER TABLE "gl_head_requests"
      ADD CONSTRAINT "FK_ghr_created_head" FOREIGN KEY ("createdGlAccountId")
      REFERENCES "gl_accounts"("id") ON DELETE SET NULL`);

    const bankMatch = `"bankId"::text = NULLIF(current_setting('app.current_bank_id', true), '')`;
    await queryRunner.query(`ALTER TABLE "gl_head_requests" ENABLE ROW LEVEL SECURITY`);
    await queryRunner.query(`ALTER TABLE "gl_head_requests" FORCE ROW LEVEL SECURITY`);
    await queryRunner.query(`
      CREATE POLICY "tenant_isolation" ON "gl_head_requests"
        USING (${bankMatch})
        WITH CHECK (${bankMatch})
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP POLICY IF EXISTS "tenant_isolation" ON "gl_head_requests"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "gl_head_requests"`);
  }
}
