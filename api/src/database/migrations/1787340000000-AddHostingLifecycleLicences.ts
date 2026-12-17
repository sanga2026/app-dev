import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Cloud vs office-server customers, the life history of banks and branches
 * (with reasons), and the platform's register of issued licences and
 * published office-server releases.
 *
 * All three new tables are platform-side records: no row-level security
 * (tier D in rls-table-tiers.const.ts); only platform endpoints and a bank
 * admin's own-bank history endpoint read them.
 */
export class AddHostingLifecycleLicences1787340000000 implements MigrationInterface {
  name = 'AddHostingLifecycleLicences1787340000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "banks" ADD COLUMN IF NOT EXISTS "hostingModel" varchar(20) NOT NULL DEFAULT 'CLOUD'`);
    await q.query(`ALTER TABLE "banks" DROP CONSTRAINT IF EXISTS "CHK_banks_hosting_model"`);
    await q.query(`ALTER TABLE "banks" ADD CONSTRAINT "CHK_banks_hosting_model" CHECK ("hostingModel" IN ('CLOUD','ON_PREMISE'))`);

    await q.query(`
      CREATE TABLE IF NOT EXISTS "tenant_lifecycle_events" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "bank_id" uuid NOT NULL REFERENCES "banks"("id") ON DELETE CASCADE,
        "branch_id" uuid NULL,
        "action" varchar(40) NOT NULL,
        "reason_code" varchar(40) NULL,
        "note" varchar(500) NULL,
        "actor_id" uuid NULL,
        "actor_name" varchar(200) NULL,
        "details" jsonb NULL,
        "created_at" timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_tenant_lifecycle_bank_created" ON "tenant_lifecycle_events" ("bank_id", "created_at")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_tenant_lifecycle_created" ON "tenant_lifecycle_events" ("created_at" DESC)`);

    await q.query(`
      CREATE TABLE IF NOT EXISTS "issued_licences" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "bank_id" uuid NOT NULL REFERENCES "banks"("id") ON DELETE CASCADE,
        "licence_id" varchar(40) NOT NULL,
        "licensee" varchar(255) NOT NULL,
        "max_branches" int NOT NULL CHECK ("max_branches" >= 1),
        "valid_from" date NOT NULL,
        "valid_until" date NOT NULL,
        "notes" varchar(500) NULL,
        "text" text NOT NULL,
        "issued_by" uuid NULL,
        "issued_at" timestamptz NOT NULL DEFAULT now(),
        "last_seen_at" timestamptz NULL,
        "last_seen_version" varchar(40) NULL,
        CONSTRAINT "CHK_issued_licences_dates" CHECK ("valid_until" >= "valid_from")
      )`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_issued_licences_licence_id" ON "issued_licences" ("licence_id")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_issued_licences_bank_issued" ON "issued_licences" ("bank_id", "issued_at")`);

    await q.query(`
      CREATE TABLE IF NOT EXISTS "software_releases" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "version" varchar(40) NOT NULL UNIQUE,
        "file" varchar(120) NOT NULL,
        "url" varchar(500) NOT NULL,
        "sha256" char(64) NOT NULL,
        "signature" varchar(200) NOT NULL,
        "notes" varchar(2000) NULL,
        "withdrawn" boolean NOT NULL DEFAULT false,
        "published_by" uuid NULL,
        "published_at" timestamptz NOT NULL DEFAULT now()
      )`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "software_releases"`);
    await q.query(`DROP TABLE IF EXISTS "issued_licences"`);
    await q.query(`DROP TABLE IF EXISTS "tenant_lifecycle_events"`);
    await q.query(`ALTER TABLE "banks" DROP CONSTRAINT IF EXISTS "CHK_banks_hosting_model"`);
    await q.query(`ALTER TABLE "banks" DROP COLUMN IF EXISTS "hostingModel"`);
  }
}
