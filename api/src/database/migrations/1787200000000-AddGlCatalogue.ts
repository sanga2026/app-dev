import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The platform's own chart of accounts, and a language map on the bank's.
 *
 * Three things happen here, and they belong together because the third one
 * is only safe once the first two exist:
 *
 *  1. gl_catalogue_groups / gl_catalogue_heads — platform-global template
 *     rows with no bankId, Tier D (no RLS), mirroring reference_list_entries.
 *
 *  2. `names` jsonb on gl_groups and gl_accounts, backfilled from the
 *     existing nameEn/nameKn columns, which stay on as denormalised mirrors
 *     for the reporting layer to keep grouping on. Plus `catalogueCode` on
 *     both, recording which platform row a bank's own row came from.
 *
 *  3. The liability and income GROUP numbers are renumbered contiguously.
 *     They read 1,2,3,4,12,136,140 and 11,12,13, which looked like a
 *     society's historical numbering but was not: their scanned index is a
 *     HEAD index with no group master in it, and 136/140 are their
 *     Celebration Fund and Govt Audit Fee — neither a balance-sheet heading.
 *     The numbers were never meaningful, so they are made explicable.
 *
 * The renumber is guarded per row: a target number already taken at that bank
 * is left alone rather than failing the migration. A stale number is a
 * cosmetic problem; a migration that will not apply is an outage.
 */
export class AddGlCatalogue1787200000000 implements MigrationInterface {
  name = 'AddGlCatalogue1787200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // ── 1. The catalogue ────────────────────────────────────────────────
    await queryRunner.query(`
      CREATE TABLE "gl_catalogue_groups" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "type" character varying(20) NOT NULL,
        "code" integer NOT NULL,
        "names" jsonb NOT NULL,
        "display_order" integer NOT NULL DEFAULT 0,
        "is_protected" boolean NOT NULL DEFAULT false,
        "is_active" boolean NOT NULL DEFAULT true,
        "created_by" uuid,
        "updated_by" uuid,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_gl_catalogue_groups" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_GL_CAT_GROUP_TYPE_CODE" UNIQUE ("type", "code")
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_gl_cat_groups_type" ON "gl_catalogue_groups" ("type")`,
    );

    await queryRunner.query(`
      CREATE TABLE "gl_catalogue_heads" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "group_type" character varying(20) NOT NULL,
        "group_code" integer NOT NULL,
        "code" integer NOT NULL,
        "names" jsonb NOT NULL,
        "kind" character varying(20) NOT NULL DEFAULT 'STANDARD',
        "control_account_type" character varying(40),
        "system_key" character varying(60),
        "display_order" integer NOT NULL DEFAULT 0,
        "is_protected" boolean NOT NULL DEFAULT false,
        "is_active" boolean NOT NULL DEFAULT true,
        "created_by" uuid,
        "updated_by" uuid,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_gl_catalogue_heads" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_GL_CAT_HEAD_CODE" UNIQUE ("code")
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_gl_cat_heads_group" ON "gl_catalogue_heads" ("group_type")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_gl_cat_heads_control" ON "gl_catalogue_heads" ("control_account_type")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_gl_cat_heads_system_key" ON "gl_catalogue_heads" ("system_key")`,
    );

    // ── 2. Language map + provenance on the bank's own chart ────────────
    for (const table of ['gl_groups', 'gl_accounts']) {
      await queryRunner.query(
        `ALTER TABLE "${table}" ADD COLUMN IF NOT EXISTS "names" jsonb NOT NULL DEFAULT '{}'::jsonb`,
      );
      await queryRunner.query(
        `ALTER TABLE "${table}" ADD COLUMN IF NOT EXISTS "catalogueCode" integer`,
      );
      await queryRunner.query(
        `CREATE INDEX IF NOT EXISTS "IDX_${table}_catalogue_code" ON "${table}" ("catalogueCode")`,
      );
      // Backfill: every existing row already has an English name and may have
      // a Kannada one. jsonb_strip_nulls keeps an untranslated slot ABSENT
      // rather than present-and-null, which is what name resolution expects.
      await queryRunner.query(`
        UPDATE "${table}"
           SET "names" = jsonb_strip_nulls(
                 jsonb_build_object('en', "nameEn", 'kn', "nameKn"))
         WHERE "names" = '{}'::jsonb
      `);
    }

    // ── 3. Contiguous group numbers ─────────────────────────────────────
    const REMAP: Array<[string, number, number]> = [
      // Descending old code first so a move can never land on a number that
      // a later move in the same pass is about to vacate.
      ['LIABILITY', 140, 7],
      ['LIABILITY', 136, 6],
      ['LIABILITY', 12, 5],
      ['INCOME', 13, 3],
      ['INCOME', 12, 2],
      ['INCOME', 11, 1],
    ];
    for (const [type, from, to] of REMAP) {
      await queryRunner.query(
        `
        UPDATE "gl_groups" g
           SET "code" = $3
         WHERE g."type" = $1
           AND g."code" = $2
           AND NOT EXISTS (
             SELECT 1 FROM "gl_groups" x
              WHERE x."bankId" = g."bankId" AND x."type" = $1 AND x."code" = $3
           )
        `,
        [type, from, to],
      );
    }

    // Every group a bank now carries came from us, so record that. A group a
    // bank invents later gets a NULL here and is never touched by a
    // catalogue update.
    await queryRunner.query(
      `UPDATE "gl_groups" SET "catalogueCode" = "code" WHERE "catalogueCode" IS NULL`,
    );

    // ── 4. Where our numbers stop ───────────────────────────────────────
    await queryRunner.query(`
      INSERT INTO "global_settings" ("key", "value", "type", "description")
      VALUES (
        'GL_RESERVED_CODE_MAX', '199', 'number',
        'Highest ledger head number reserved for the platform catalogue. A bank numbers its own heads above this.'
      )
      ON CONFLICT ("key") DO NOTHING
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM "global_settings" WHERE "key" = 'GL_RESERVED_CODE_MAX'`,
    );

    const REMAP: Array<[string, number, number]> = [
      ['INCOME', 1, 11],
      ['INCOME', 2, 12],
      ['INCOME', 3, 13],
      ['LIABILITY', 5, 12],
      ['LIABILITY', 6, 136],
      ['LIABILITY', 7, 140],
    ];
    for (const [type, from, to] of REMAP) {
      await queryRunner.query(
        `
        UPDATE "gl_groups" g SET "code" = $3
         WHERE g."type" = $1 AND g."code" = $2
           AND NOT EXISTS (
             SELECT 1 FROM "gl_groups" x
              WHERE x."bankId" = g."bankId" AND x."type" = $1 AND x."code" = $3
           )
        `,
        [type, from, to],
      );
    }

    for (const table of ['gl_groups', 'gl_accounts']) {
      await queryRunner.query(`DROP INDEX IF EXISTS "IDX_${table}_catalogue_code"`);
      await queryRunner.query(`ALTER TABLE "${table}" DROP COLUMN IF EXISTS "catalogueCode"`);
      await queryRunner.query(`ALTER TABLE "${table}" DROP COLUMN IF EXISTS "names"`);
    }

    await queryRunner.query(`DROP TABLE IF EXISTS "gl_catalogue_heads"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "gl_catalogue_groups"`);
  }
}
