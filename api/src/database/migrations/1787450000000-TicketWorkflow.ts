import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Support tickets worked like a helpdesk: when the platform first answered,
 * when anything last happened (lists sort by it), and on each thread entry
 * which side wrote it (an internal note is seen only by its own side) and
 * whether it is a message or a status/assignment event.
 */
export class TicketWorkflow1787450000000 implements MigrationInterface {
  name = 'TicketWorkflow1787450000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "support_tickets" ADD COLUMN IF NOT EXISTS "firstResponseAt" timestamptz NULL`);
    await q.query(`ALTER TABLE "support_tickets" ADD COLUMN IF NOT EXISTS "lastActivityAt" timestamptz NULL`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_support_tickets_last_activity" ON "support_tickets" ("lastActivityAt")`);
    // NULL on older rows = written before sides existed: an internal note then
    // was always the platform's.
    await q.query(`ALTER TABLE "support_ticket_comments" ADD COLUMN IF NOT EXISTS "noteSide" varchar(10) NULL`);
    await q.query(`ALTER TABLE "support_ticket_comments" ADD COLUMN IF NOT EXISTS "kind" varchar(20) NOT NULL DEFAULT 'MESSAGE'`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "support_ticket_comments" DROP COLUMN IF EXISTS "kind"`);
    await q.query(`ALTER TABLE "support_ticket_comments" DROP COLUMN IF EXISTS "noteSide"`);
    await q.query(`DROP INDEX IF EXISTS "IDX_support_tickets_last_activity"`);
    await q.query(`ALTER TABLE "support_tickets" DROP COLUMN IF EXISTS "lastActivityAt"`);
    await q.query(`ALTER TABLE "support_tickets" DROP COLUMN IF EXISTS "firstResponseAt"`);
  }
}
