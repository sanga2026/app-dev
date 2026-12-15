import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The voucher approval table, per branch.
 *
 * Until now a hand-entered voucher queued on the bank's policy alone, and
 * anyone in the bank holding approveVoucher could pass it. That is neither
 * how loans work here nor how KYC works: both keep a per-branch table naming
 * who actually signs off, and treat an empty table as "no workflow — let it
 * through". This is the third of that family and follows it exactly.
 *
 *   · No active row for a branch -> vouchers raised there post straight away.
 *   · At least one active row    -> they wait, for those people only.
 *
 * Tier A, like every other ledger table, and registered in RLS_TABLE_TIERS in
 * this same change — a table listed there without a policy refuses boot.
 */
export class AddVoucherApprovers1787180000000 implements MigrationInterface {
  name = 'AddVoucherApprovers1787180000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "voucher_approvers" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_by" uuid, "updated_by" uuid, "deleted_by" uuid,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP WITH TIME ZONE,
        "version" integer NOT NULL DEFAULT 1,
        "bankId" uuid NOT NULL,
        "branchId" uuid NOT NULL,
        "approverId" uuid NOT NULL,
        "isActive" boolean NOT NULL DEFAULT true,
        CONSTRAINT "PK_voucher_approvers" PRIMARY KEY ("id")
      )`);

    await queryRunner.query(`CREATE INDEX "IDX_va_bank" ON "voucher_approvers" ("bankId")`);
    await queryRunner.query(`CREATE INDEX "IDX_va_branch" ON "voucher_approvers" ("branchId")`);
    await queryRunner.query(`CREATE INDEX "IDX_va_approver" ON "voucher_approvers" ("approverId")`);

    // One row per person per branch. Partial, so removing someone and adding
    // them back later is not blocked by the soft-deleted row they left.
    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_VOUCHER_APPROVER_BRANCH_APPROVER"
      ON "voucher_approvers" ("branchId", "approverId")
      WHERE "deleted_at" IS NULL`);

    // The one question the posting path asks, on every manual voucher:
    // does this branch have anyone assigned?
    await queryRunner.query(`
      CREATE INDEX "IDX_va_active_for_branch" ON "voucher_approvers" ("branchId")
      WHERE "isActive" = true AND "deleted_at" IS NULL`);

    await queryRunner.query(`
      ALTER TABLE "voucher_approvers"
      ADD CONSTRAINT "FK_va_approver" FOREIGN KEY ("approverId")
      REFERENCES "users"("id") ON DELETE CASCADE`);
    await queryRunner.query(`
      ALTER TABLE "voucher_approvers"
      ADD CONSTRAINT "FK_va_branch" FOREIGN KEY ("branchId")
      REFERENCES "branches"("id") ON DELETE CASCADE`);

    const bankMatch = `"bankId"::text = NULLIF(current_setting('app.current_bank_id', true), '')`;
    await queryRunner.query(`ALTER TABLE "voucher_approvers" ENABLE ROW LEVEL SECURITY`);
    await queryRunner.query(`ALTER TABLE "voucher_approvers" FORCE ROW LEVEL SECURITY`);
    await queryRunner.query(`
      CREATE POLICY "tenant_isolation" ON "voucher_approvers"
        USING (${bankMatch})
        WITH CHECK (${bankMatch})
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP POLICY IF EXISTS "tenant_isolation" ON "voucher_approvers"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "voucher_approvers"`);
  }
}
