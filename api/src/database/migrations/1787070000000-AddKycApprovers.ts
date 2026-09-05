import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The KYC approval table — see KycApproverEntity's own doc comment. Modelled
 * directly on loan_approval_limits (its loan-side twin), minus the per-row
 * amount, and registered at the same Tier B in rls-table-tiers.const.ts, so
 * this migration creates the table AND enables/forces RLS with the standard
 * Tier B policy (platform-scoped session OR matching bankId) in one step.
 */
export class AddKycApprovers1787070000000 implements MigrationInterface {
  name = 'AddKycApprovers1787070000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "kyc_approvers" (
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
        "approverId" uuid NOT NULL,
        "isActive" boolean NOT NULL DEFAULT true,
        CONSTRAINT "UQ_KYC_APPROVER_BRANCH_APPROVER" UNIQUE ("branchId", "approverId"),
        CONSTRAINT "PK_kyc_approvers" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`CREATE INDEX "IDX_kyc_approvers_bankId" ON "kyc_approvers" ("bankId")`);
    await queryRunner.query(`CREATE INDEX "IDX_kyc_approvers_branchId" ON "kyc_approvers" ("branchId")`);
    await queryRunner.query(`CREATE INDEX "IDX_kyc_approvers_approverId" ON "kyc_approvers" ("approverId")`);

    // Tier B RLS — identical shape to EnableRls1786762420000's enableForTable('B').
    await queryRunner.query(`ALTER TABLE "kyc_approvers" ENABLE ROW LEVEL SECURITY`);
    await queryRunner.query(`ALTER TABLE "kyc_approvers" FORCE ROW LEVEL SECURITY`);
    const bankMatch = `"bankId"::text = NULLIF(current_setting('app.current_bank_id', true), '')`;
    const platformScope = `current_setting('app.platform_scope', true) = 'on'`;
    await queryRunner.query(`
      CREATE POLICY "tenant_isolation" ON "kyc_approvers"
        USING ((${platformScope}) OR (${bankMatch}))
        WITH CHECK ((${platformScope}) OR (${bankMatch}))
    `);

    // Backfill: every branch that ALREADY has isKycApprover-flagged staff keeps
    // working exactly as before this table existed. Without this, the new
    // "empty table means auto-verify" rule would silently switch every
    // configured branch to auto-verifying its customers the moment this
    // deploys — the opposite of what those branches set up.
    await queryRunner.query(`
      INSERT INTO "kyc_approvers" ("bankId", "branchId", "approverId", "isActive")
      SELECT DISTINCT u."bankId", u."branchId", u."id", true
        FROM "users" u
       WHERE u."isKycApprover" = true
         AND u."isActive" = true
         AND u."bankId" IS NOT NULL
         AND u."branchId" IS NOT NULL
      ON CONFLICT ON CONSTRAINT "UQ_KYC_APPROVER_BRANCH_APPROVER" DO NOTHING
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "kyc_approvers"`);
  }
}
