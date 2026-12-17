import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Support view — a platform user working inside a bank's own screens under
 * an approved support-access request.
 *
 * support_access_views: one row per page/record the platform user opened
 *   (plus ENTER / EXIT rows), shown to the bank on the request. Insert-only.
 *   Tier F: written outside the request transaction so a failed request is
 *   still recorded; every read filters by bankId in code.
 * support_access_grants.decisionNote: the bank's own words when it approves
 *   or refuses (refusal reasons used to go only to the system log).
 * support_access_grants.enteredAt / exitedAt / viewCount: quick summary for
 *   the request lists.
 */
export class SupportAccessViews1787380000000 implements MigrationInterface {
  name = 'SupportAccessViews1787380000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS "support_access_views" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "grantId" uuid NOT NULL,
        "bankId" uuid NOT NULL,
        "userId" uuid NOT NULL,
        "kind" character varying(10) NOT NULL DEFAULT 'VIEW',
        "method" character varying(8) NOT NULL DEFAULT 'GET',
        "path" character varying(500) NOT NULL DEFAULT '',
        "resource" character varying(60) NOT NULL DEFAULT '',
        "recordId" character varying(80),
        "statusCode" integer NOT NULL DEFAULT 200,
        "ipAddress" character varying(45),
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_support_access_views" PRIMARY KEY ("id"),
        CONSTRAINT "FK_support_access_views_grant" FOREIGN KEY ("grantId") REFERENCES "support_access_grants"("id") ON DELETE CASCADE,
        CONSTRAINT "CHK_support_access_views_kind" CHECK ("kind" IN ('ENTER','VIEW','CHANGE','DENIED','EXIT'))
      )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_support_access_views_grant" ON "support_access_views" ("grantId", "created_at")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_support_access_views_bank" ON "support_access_views" ("bankId", "created_at")`);
    await q.query(`ALTER TABLE "support_access_grants" ADD COLUMN IF NOT EXISTS "decisionNote" character varying(500)`);
    await q.query(`ALTER TABLE "support_access_grants" ADD COLUMN IF NOT EXISTS "enteredAt" TIMESTAMP WITH TIME ZONE`);
    await q.query(`ALTER TABLE "support_access_grants" ADD COLUMN IF NOT EXISTS "lastActivityAt" TIMESTAMP WITH TIME ZONE`);
    await q.query(`ALTER TABLE "support_access_grants" ADD COLUMN IF NOT EXISTS "viewCount" integer NOT NULL DEFAULT 0`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "support_access_grants" DROP COLUMN IF EXISTS "viewCount"`);
    await q.query(`ALTER TABLE "support_access_grants" DROP COLUMN IF EXISTS "lastActivityAt"`);
    await q.query(`ALTER TABLE "support_access_grants" DROP COLUMN IF EXISTS "enteredAt"`);
    await q.query(`ALTER TABLE "support_access_grants" DROP COLUMN IF EXISTS "decisionNote"`);
    await q.query(`DROP TABLE IF EXISTS "support_access_views"`);
  }
}
