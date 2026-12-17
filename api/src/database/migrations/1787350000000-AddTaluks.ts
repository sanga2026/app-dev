import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Taluks: Country → State → District (the `towns` table) → Taluk → Village.
 * Villages gain a taluk; customers, banks and branches gain a `taluk` text
 * field next to `city` (the district) and `village`. Reference data, no
 * row-level security (tier D).
 */
export class AddTaluks1787350000000 implements MigrationInterface {
  name = 'AddTaluks1787350000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS "taluks" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "townId" uuid NOT NULL REFERENCES "towns"("id") ON DELETE RESTRICT,
        "name" varchar(150) NOT NULL,
        "pinCode" varchar(10) NULL,
        "isActive" boolean NOT NULL DEFAULT true
      )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_taluks_townId" ON "taluks" ("townId")`);
    await q.query(`ALTER TABLE "villages" ADD COLUMN IF NOT EXISTS "talukId" uuid NULL`);
    await q.query(`ALTER TABLE "villages" DROP CONSTRAINT IF EXISTS "FK_villages_taluk"`);
    await q.query(`ALTER TABLE "villages" ADD CONSTRAINT "FK_villages_taluk" FOREIGN KEY ("talukId") REFERENCES "taluks"("id") ON DELETE RESTRICT`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_villages_talukId" ON "villages" ("talukId")`);
    for (const t of ['customers', 'banks', 'branches']) {
      await q.query(`ALTER TABLE "${t}" ADD COLUMN IF NOT EXISTS "taluk" varchar(100) NULL`);
    }
  }

  public async down(q: QueryRunner): Promise<void> {
    for (const t of ['customers', 'banks', 'branches']) {
      await q.query(`ALTER TABLE "${t}" DROP COLUMN IF EXISTS "taluk"`);
    }
    await q.query(`ALTER TABLE "villages" DROP CONSTRAINT IF EXISTS "FK_villages_taluk"`);
    await q.query(`ALTER TABLE "villages" DROP COLUMN IF EXISTS "talukId"`);
    await q.query(`DROP TABLE IF EXISTS "taluks"`);
  }
}
