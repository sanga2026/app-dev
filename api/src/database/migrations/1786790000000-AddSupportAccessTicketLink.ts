import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Links a support-access grant to a real support_tickets row instead of the
 * free-text `ticketReference` string it started with. Nullable at the
 * column level — existing/historical grants keep whatever free-text
 * reference (or nothing) they were created with — but the DTO/service layer
 * now requires every NEW grant to name a real ticket
 * (CreateSupportAccessGrantDto.ticketId), searchable from the requester's
 * side the same way a bank/branch picker works. `ticketReference` stays on
 * the entity as a server-derived display snapshot of that ticket's title at
 * request time (never client-supplied anymore), so every existing read path
 * (the grants table, notifications) keeps working unchanged.
 *
 * No RLS policy change needed — same reasoning as
 * AddSupportAccessApprovalWorkflow: support_access_grants' Tier B policy is
 * row-scoped, not column-scoped.
 */
export class AddSupportAccessTicketLink1786790000000 implements MigrationInterface {
  name = 'AddSupportAccessTicketLink1786790000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "support_access_grants" ADD "ticketId" uuid`,
    );
    await queryRunner.query(`
      ALTER TABLE "support_access_grants" ADD CONSTRAINT "FK_support_access_grants_ticketId"
        FOREIGN KEY ("ticketId") REFERENCES "support_tickets"("id") ON DELETE SET NULL ON UPDATE NO ACTION
    `);
    // Widened to match TicketEntity.title (varchar 150) — ticketReference is
    // now always derived from a real ticket's title, not typed freely.
    await queryRunner.query(
      `ALTER TABLE "support_access_grants" ALTER COLUMN "ticketReference" TYPE varchar(150)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "support_access_grants" DROP CONSTRAINT "FK_support_access_grants_ticketId"`);
    await queryRunner.query(`ALTER TABLE "support_access_grants" DROP COLUMN "ticketId"`);
    await queryRunner.query(
      `ALTER TABLE "support_access_grants" ALTER COLUMN "ticketReference" TYPE varchar(100)`,
    );
  }
}
