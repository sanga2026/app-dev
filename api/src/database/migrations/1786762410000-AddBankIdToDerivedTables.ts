import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Denormalizes `bankId` onto `loan_audit_logs` and `support_ticket_comments`
 * — Tier E in the RLS design (see EnableRls migration's own doc comment).
 * Both tables are tenant data with no `bankId` column today; RLS needs one
 * directly on the row to filter without a per-row subquery against the
 * parent (a correctness-neutral but real per-row cost on two of the
 * highest-volume log tables in the app). Both parents (`loan_applications`,
 * `support_tickets`) already carry `bankId` non-null, so the backfill is a
 * single deterministic `UPDATE … FROM`, not a guess.
 *
 * This is purely additive to existing app logic — no service/entity change
 * needed for the column to exist and be backfilled; wiring the entities to
 * actually SET it going forward is a separate, later change (RLS's `WITH
 * CHECK` would otherwise reject inserts that don't set it once policies are
 * enabled — tracked as a prerequisite for turning RLS_ENFORCED on for these
 * two tables specifically).
 */
export class AddBankIdToDerivedTables1786762410000 implements MigrationInterface {
  name = 'AddBankIdToDerivedTables1786762410000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // ── loan_audit_logs ← loan_applications ────────────────────────────
    await queryRunner.query(`ALTER TABLE "loan_audit_logs" ADD "bankId" uuid`);
    await queryRunner.query(`
      UPDATE "loan_audit_logs" AS lal
      SET "bankId" = la."bankId"
      FROM "loan_applications" AS la
      WHERE la."id" = lal."loanId"
    `);
    // Any row whose parent no longer exists (should be none — loanId has an
    // ON DELETE CASCADE FK to loan_applications) would otherwise block the
    // NOT NULL below; fail loudly instead of silently deleting audit rows.
    await queryRunner.query(`
      DO $$
      DECLARE orphan_count integer;
      BEGIN
        SELECT count(*) INTO orphan_count FROM "loan_audit_logs" WHERE "bankId" IS NULL;
        IF orphan_count > 0 THEN
          RAISE EXCEPTION 'AddBankIdToDerivedTables: % loan_audit_logs rows have no resolvable bankId (orphaned loanId) — investigate before re-running', orphan_count;
        END IF;
      END
      $$;
    `);
    await queryRunner.query(`ALTER TABLE "loan_audit_logs" ALTER COLUMN "bankId" SET NOT NULL`);
    await queryRunner.query(`CREATE INDEX "IDX_loan_audit_logs_bankId" ON "loan_audit_logs" ("bankId")`);
    await queryRunner.query(`
      ALTER TABLE "loan_audit_logs" ADD CONSTRAINT "FK_loan_audit_logs_bankId"
        FOREIGN KEY ("bankId") REFERENCES "banks"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
    `);

    // ── support_ticket_comments ← support_tickets ──────────────────────
    await queryRunner.query(`ALTER TABLE "support_ticket_comments" ADD "bankId" uuid`);
    await queryRunner.query(`
      UPDATE "support_ticket_comments" AS stc
      SET "bankId" = st."bankId"
      FROM "support_tickets" AS st
      WHERE st."id" = stc."ticketId"
    `);
    await queryRunner.query(`
      DO $$
      DECLARE orphan_count integer;
      BEGIN
        SELECT count(*) INTO orphan_count FROM "support_ticket_comments" WHERE "bankId" IS NULL;
        IF orphan_count > 0 THEN
          RAISE EXCEPTION 'AddBankIdToDerivedTables: % support_ticket_comments rows have no resolvable bankId (orphaned ticketId) — investigate before re-running', orphan_count;
        END IF;
      END
      $$;
    `);
    await queryRunner.query(`ALTER TABLE "support_ticket_comments" ALTER COLUMN "bankId" SET NOT NULL`);
    await queryRunner.query(`CREATE INDEX "IDX_support_ticket_comments_bankId" ON "support_ticket_comments" ("bankId")`);
    await queryRunner.query(`
      ALTER TABLE "support_ticket_comments" ADD CONSTRAINT "FK_support_ticket_comments_bankId"
        FOREIGN KEY ("bankId") REFERENCES "banks"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "support_ticket_comments" DROP CONSTRAINT "FK_support_ticket_comments_bankId"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_support_ticket_comments_bankId"`);
    await queryRunner.query(`ALTER TABLE "support_ticket_comments" DROP COLUMN "bankId"`);

    await queryRunner.query(`ALTER TABLE "loan_audit_logs" DROP CONSTRAINT "FK_loan_audit_logs_bankId"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_loan_audit_logs_bankId"`);
    await queryRunner.query(`ALTER TABLE "loan_audit_logs" DROP COLUMN "bankId"`);
  }
}
