import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Which societies carry which catalogue head, recorded platform-side.
 *
 * The GL Catalogue screen's "Banks" column read 0 for every head while 126
 * bank heads were linked, because it counted from `gl_accounts` — Tier A,
 * scoped to one bank, and the only person who opens that screen is a Platform
 * Owner with no bank at all. Rather than punch a hole in that policy, the
 * count moves to a table the platform legitimately owns.
 *
 * Tier D, like the catalogue tables it belongs to. Backfilled here from the
 * existing links, which this migration can read because migrations run as the
 * owning superuser rather than as the RLS-bound app role.
 */
export class AddGlCatalogueAdoptions1787220000000 implements MigrationInterface {
  name = 'AddGlCatalogueAdoptions1787220000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "gl_catalogue_adoptions" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "catalogue_code" integer NOT NULL,
        "bank_id" uuid NOT NULL,
        "adopted_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_gl_catalogue_adoptions" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_GL_CAT_ADOPTION" UNIQUE ("catalogue_code", "bank_id")
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_gl_cat_adopt_code" ON "gl_catalogue_adoptions" ("catalogue_code")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_gl_cat_adopt_bank" ON "gl_catalogue_adoptions" ("bank_id")`,
    );

    // Backfill from what the banks already carry. ON CONFLICT so re-running
    // after a partial failure is harmless.
    await queryRunner.query(`
      INSERT INTO "gl_catalogue_adoptions" ("catalogue_code", "bank_id")
      SELECT DISTINCT a."catalogueCode", a."bankId"
        FROM "gl_accounts" a
       WHERE a."catalogueCode" IS NOT NULL AND a."deleted_at" IS NULL
      ON CONFLICT ("catalogue_code", "bank_id") DO NOTHING
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "gl_catalogue_adoptions"`);
  }
}
