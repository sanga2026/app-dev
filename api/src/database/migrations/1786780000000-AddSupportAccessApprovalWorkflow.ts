import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds the columns the bank-side approval workflow needs — deferred out of
 * the original support-access module deliberately (see that entity's own
 * doc comment): a `PENDING` status wide enough to add later with zero
 * *structural* schema change, gated by a `REQUIRE_BANK_APPROVAL_FOR_SUPPORT_
 * ACCESS` global setting. This migration is that "later."
 *
 * `requestedDurationMinutes` remembers what the requester originally asked
 * for so the real access window can be computed FROM APPROVAL TIME, not
 * request time — a grant sitting PENDING for an hour before a Bank Admin
 * gets to it must not silently eat into its own usable window.
 * `decidedByUserId`/`decidedAt` record who approved/denied it, distinct
 * from `revokedBy`/`revokedAt` (denial and revocation are different
 * actions with different meanings for the audit trail).
 *
 * No RLS policy change needed — `support_access_grants`' existing Tier B
 * policy is row-scoped (bankId match / platform_scope), not column-scoped,
 * so new columns are automatically covered by it.
 */
export class AddSupportAccessApprovalWorkflow1786780000000 implements MigrationInterface {
  name = 'AddSupportAccessApprovalWorkflow1786780000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "support_access_grants" ADD "requestedDurationMinutes" integer NOT NULL DEFAULT 60`,
    );
    await queryRunner.query(
      `ALTER TABLE "support_access_grants" ADD "decidedByUserId" uuid`,
    );
    await queryRunner.query(
      `ALTER TABLE "support_access_grants" ADD "decidedAt" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(`
      ALTER TABLE "support_access_grants" ADD CONSTRAINT "FK_support_access_grants_decidedByUserId"
        FOREIGN KEY ("decidedByUserId") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "support_access_grants" DROP CONSTRAINT "FK_support_access_grants_decidedByUserId"`,
    );
    await queryRunner.query(`ALTER TABLE "support_access_grants" DROP COLUMN "decidedAt"`);
    await queryRunner.query(`ALTER TABLE "support_access_grants" DROP COLUMN "decidedByUserId"`);
    await queryRunner.query(`ALTER TABLE "support_access_grants" DROP COLUMN "requestedDurationMinutes"`);
  }
}
