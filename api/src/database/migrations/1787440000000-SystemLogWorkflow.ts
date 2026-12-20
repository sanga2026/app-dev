import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * System logs worked like tickets by the platform team: a status
 * (OPEN / IN_PROGRESS / RESOLVED / IGNORED), an assignee, a history of what
 * was done, and repeats grouped into one entry (fingerprint + occurrences +
 * lastSeenAt) instead of one row per repeat. Existing rows keep their
 * `resolved` flag; the seed sets their status from it.
 */
export class SystemLogWorkflow1787440000000 implements MigrationInterface {
  name = 'SystemLogWorkflow1787440000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE "system_logs"
        ADD COLUMN IF NOT EXISTS "status" character varying(20) NOT NULL DEFAULT 'OPEN',
        ADD COLUMN IF NOT EXISTS "assigneeId" uuid,
        ADD COLUMN IF NOT EXISTS "assignedAt" TIMESTAMP WITH TIME ZONE,
        ADD COLUMN IF NOT EXISTS "fingerprint" character varying(64),
        ADD COLUMN IF NOT EXISTS "occurrences" integer NOT NULL DEFAULT 1,
        ADD COLUMN IF NOT EXISTS "lastSeenAt" TIMESTAMP WITH TIME ZONE,
        ADD COLUMN IF NOT EXISTS "activity" jsonb NOT NULL DEFAULT '[]'::jsonb
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_system_logs_status" ON "system_logs" ("status")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_system_logs_assignee" ON "system_logs" ("assigneeId")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_system_logs_fingerprint_open" ON "system_logs" ("fingerprint") WHERE "status" IN ('OPEN','IN_PROGRESS','IGNORED')`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_system_logs_last_seen" ON "system_logs" ("lastSeenAt")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX IF EXISTS "IDX_system_logs_last_seen"`);
    await q.query(`DROP INDEX IF EXISTS "IDX_system_logs_fingerprint_open"`);
    await q.query(`DROP INDEX IF EXISTS "IDX_system_logs_assignee"`);
    await q.query(`DROP INDEX IF EXISTS "IDX_system_logs_status"`);
    await q.query(`
      ALTER TABLE "system_logs"
        DROP COLUMN IF EXISTS "activity",
        DROP COLUMN IF EXISTS "lastSeenAt",
        DROP COLUMN IF EXISTS "occurrences",
        DROP COLUMN IF EXISTS "fingerprint",
        DROP COLUMN IF EXISTS "assignedAt",
        DROP COLUMN IF EXISTS "assigneeId",
        DROP COLUMN IF EXISTS "status"
    `);
  }
}
