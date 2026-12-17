import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Forms & Reports — printable bank forms and each bank's choice of form per
 * document type (see DocumentTemplateEntity).
 *
 * document_templates: Tier C — every bank reads the standard forms
 * (bankId NULL), only a platform-scoped session writes them, a bank reads and
 * writes only its own.
 * document_template_defaults: Tier A — a bank's own choices.
 */
export class AddDocumentTemplates1787360000000 implements MigrationInterface {
  name = 'AddDocumentTemplates1787360000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS "document_templates" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "bankId" uuid,
        "code" character varying(60),
        "name" character varying(150) NOT NULL,
        "description" character varying(500),
        "documentType" character varying(40) NOT NULL,
        "isDefault" boolean NOT NULL DEFAULT false,
        "isActive" boolean NOT NULL DEFAULT true,
        "layout" jsonb NOT NULL,
        "copiedFromId" uuid,
        "createdById" uuid,
        "updatedById" uuid,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_document_templates" PRIMARY KEY ("id"),
        CONSTRAINT "FK_document_templates_bank" FOREIGN KEY ("bankId") REFERENCES "banks"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_document_templates_copied_from" FOREIGN KEY ("copiedFromId") REFERENCES "document_templates"("id") ON DELETE SET NULL
      )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_document_templates_bank_type" ON "document_templates" ("bankId", "documentType")`);
    // Delivered forms are found again by code when the seed re-runs.
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "UQ_document_templates_standard_code" ON "document_templates" ("code") WHERE "bankId" IS NULL AND "code" IS NOT NULL`);
    // At most one standard default per document type.
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "UQ_document_templates_standard_default" ON "document_templates" ("documentType") WHERE "bankId" IS NULL AND "isDefault"`);

    await q.query(`
      CREATE TABLE IF NOT EXISTS "document_template_defaults" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "bankId" uuid NOT NULL,
        "documentType" character varying(40) NOT NULL,
        "templateId" uuid NOT NULL,
        "updatedById" uuid,
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_document_template_defaults" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_document_template_defaults_bank_type" UNIQUE ("bankId", "documentType"),
        CONSTRAINT "FK_document_template_defaults_bank" FOREIGN KEY ("bankId") REFERENCES "banks"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_document_template_defaults_template" FOREIGN KEY ("templateId") REFERENCES "document_templates"("id") ON DELETE RESTRICT
      )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_document_template_defaults_template" ON "document_template_defaults" ("templateId")`);

    const bankMatch = `"bankId"::text = NULLIF(current_setting('app.current_bank_id', true), '')`;
    const platformScope = `current_setting('app.platform_scope', true) = 'on'`;
    for (const [table, using, check] of [
      ['document_templates', `(${platformScope}) OR ("bankId" IS NULL) OR (${bankMatch})`, `(${platformScope}) OR (${bankMatch})`],
      ['document_template_defaults', bankMatch, bankMatch],
    ]) {
      await q.query(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`);
      await q.query(`ALTER TABLE "${table}" FORCE ROW LEVEL SECURITY`);
      await q.query(`DROP POLICY IF EXISTS "tenant_isolation" ON "${table}"`);
      await q.query(`CREATE POLICY "tenant_isolation" ON "${table}" USING (${using}) WITH CHECK (${check})`);
    }
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "document_template_defaults"`);
    await q.query(`DROP TABLE IF EXISTS "document_templates"`);
  }
}
