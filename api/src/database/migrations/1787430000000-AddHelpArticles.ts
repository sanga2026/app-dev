import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Help portal — articles every user can read and search in one place.
 * bankId NULL = a standard article published by the platform (everyone reads
 * it, only a platform-scoped session writes it); a bank's own articles are
 * read and written by that bank only. Same Tier C policy as document_templates.
 */
export class AddHelpArticles1787430000000 implements MigrationInterface {
  name = 'AddHelpArticles1787430000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS "help_articles" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "bankId" uuid,
        "slug" character varying(80) NOT NULL,
        "category" character varying(40) NOT NULL,
        "audience" character varying(20) NOT NULL DEFAULT 'ALL',
        "title" jsonb NOT NULL,
        "summary" jsonb NOT NULL DEFAULT '{}',
        "body" jsonb NOT NULL DEFAULT '{}',
        "tags" character varying(300),
        "sortOrder" integer NOT NULL DEFAULT 100,
        "isPublished" boolean NOT NULL DEFAULT true,
        "createdById" uuid,
        "updatedById" uuid,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_help_articles" PRIMARY KEY ("id"),
        CONSTRAINT "FK_help_articles_bank" FOREIGN KEY ("bankId") REFERENCES "banks"("id") ON DELETE CASCADE
      )`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "UQ_help_articles_standard_slug" ON "help_articles" ("slug") WHERE "bankId" IS NULL`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "UQ_help_articles_bank_slug" ON "help_articles" ("bankId", "slug") WHERE "bankId" IS NOT NULL`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_help_articles_bank_category" ON "help_articles" ("bankId", "category")`);
    const bankMatch = `"bankId"::text = NULLIF(current_setting('app.current_bank_id', true), '')`;
    const platformScope = `current_setting('app.platform_scope', true) = 'on'`;
    await q.query(`ALTER TABLE "help_articles" ENABLE ROW LEVEL SECURITY`);
    await q.query(`ALTER TABLE "help_articles" FORCE ROW LEVEL SECURITY`);
    await q.query(`DROP POLICY IF EXISTS "tenant_isolation" ON "help_articles"`);
    await q.query(`CREATE POLICY "tenant_isolation" ON "help_articles" USING ((${platformScope}) OR ("bankId" IS NULL) OR (${bankMatch})) WITH CHECK ((${platformScope}) OR (${bankMatch}))`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "help_articles"`);
  }
}
