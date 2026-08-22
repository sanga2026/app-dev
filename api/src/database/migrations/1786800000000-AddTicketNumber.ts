import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A real, human-readable ticket number (displayed as `TKT-000123`) —
 * tickets previously had no identifier a person could reference out loud
 * or search for, only a UUID. Deliberately a plain platform-wide Postgres
 * sequence, NOT routed through NumberRangeService/NumberRangeEntity like
 * customer/loan/branch numbers: those are each BANK's own configurable
 * business sequence (onboarded per-tenant via the deploy checklist), while
 * a support ticket is a platform-facing entity — one global sequence
 * across every bank, same spirit as an incident tracker's ticket IDs.
 *
 * Existing rows are backfilled in creation order (oldest = TKT-000001) via
 * ROW_NUMBER(), not whatever order ALTER TABLE ... ADD COLUMN happens to
 * visit them in.
 */
export class AddTicketNumber1786800000000 implements MigrationInterface {
  name = 'AddTicketNumber1786800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "support_tickets" ADD "ticketNumber" integer`);

    await queryRunner.query(`
      WITH numbered AS (
        SELECT id, ROW_NUMBER() OVER (ORDER BY created_at) AS rn FROM "support_tickets"
      )
      UPDATE "support_tickets" t SET "ticketNumber" = numbered.rn
      FROM numbered WHERE numbered.id = t.id
    `);

    await queryRunner.query(`CREATE SEQUENCE IF NOT EXISTS "support_tickets_ticketNumber_seq" OWNED BY "support_tickets"."ticketNumber"`);
    await queryRunner.query(`
      SELECT setval('"support_tickets_ticketNumber_seq"', COALESCE((SELECT MAX("ticketNumber") FROM "support_tickets"), 0) + 1, false)
    `);
    await queryRunner.query(`ALTER TABLE "support_tickets" ALTER COLUMN "ticketNumber" SET DEFAULT nextval('"support_tickets_ticketNumber_seq"')`);
    await queryRunner.query(`ALTER TABLE "support_tickets" ALTER COLUMN "ticketNumber" SET NOT NULL`);
    await queryRunner.query(`ALTER TABLE "support_tickets" ADD CONSTRAINT "UQ_support_tickets_ticketNumber" UNIQUE ("ticketNumber")`);

    // support_access_grants.ticketReference now stores "TKT-000123 — <title>"
    // (see SupportAccessService.create()), a bit wider than the bare title
    // it held right after the AddSupportAccessTicketLink migration.
    await queryRunner.query(
      `ALTER TABLE "support_access_grants" ALTER COLUMN "ticketReference" TYPE varchar(180)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "support_access_grants" ALTER COLUMN "ticketReference" TYPE varchar(150)`,
    );
    await queryRunner.query(`ALTER TABLE "support_tickets" DROP CONSTRAINT "UQ_support_tickets_ticketNumber"`);
    await queryRunner.query(`ALTER TABLE "support_tickets" DROP COLUMN "ticketNumber"`);
    await queryRunner.query(`DROP SEQUENCE IF EXISTS "support_tickets_ticketNumber_seq"`);
  }
}
