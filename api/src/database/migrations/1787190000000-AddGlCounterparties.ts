import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The institution master, and the link from a head to it.
 *
 * Fifty-nine of the society's hundred and fifty-one heads exist only because
 * of fifteen relationships — each bank or society they deal with opens a
 * balance, a deposit, a shareholding, the interest it earns and sometimes a
 * loan. Recorded once here instead of five times by hand.
 *
 * The link lives on gl_accounts as two nullable columns rather than in a
 * join table: a counterparty head IS an ordinary head, and every report,
 * schedule and posting rule must keep working without knowing this exists.
 *
 * Tier A with the rest of the books — who a society banks with, and how much
 * it holds there, is exactly as sensitive as the entries themselves.
 */
export class AddGlCounterparties1787190000000 implements MigrationInterface {
  name = 'AddGlCounterparties1787190000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "gl_counterparties" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_by" uuid, "updated_by" uuid, "deleted_by" uuid,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP WITH TIME ZONE,
        "version" integer NOT NULL DEFAULT 1,
        "bankId" uuid NOT NULL,
        "name" character varying(150) NOT NULL,
        "shortName" character varying(60) NOT NULL,
        "type" character varying(20) NOT NULL DEFAULT 'SOCIETY',
        "balanceKind" character varying(4) NOT NULL DEFAULT 'S.B',
        "place" character varying(60),
        "isActive" boolean NOT NULL DEFAULT true,
        CONSTRAINT "PK_gl_counterparties" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_glc_type" CHECK ("type" IN ('BANK','SOCIETY'))
      )`);

    await queryRunner.query(`CREATE INDEX "IDX_glc_bank" ON "gl_counterparties" ("bankId")`);
    // Partial, so a removed institution's name can be used again later.
    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_GL_COUNTERPARTY_NAME_PER_BANK"
      ON "gl_counterparties" ("bankId", lower("name"))
      WHERE "deleted_at" IS NULL`);

    // ── The link, on the heads themselves ────────────────────────────────
    await queryRunner.query(`
      ALTER TABLE "gl_accounts"
      ADD COLUMN IF NOT EXISTS "counterpartyId" uuid,
      ADD COLUMN IF NOT EXISTS "counterpartyRole" character varying(20)`);
    await queryRunner.query(`
      CREATE INDEX "IDX_gl_accounts_counterparty" ON "gl_accounts" ("counterpartyId")
      WHERE "counterpartyId" IS NOT NULL`);
    await queryRunner.query(`
      ALTER TABLE "gl_accounts"
      ADD CONSTRAINT "FK_gl_accounts_counterparty" FOREIGN KEY ("counterpartyId")
      REFERENCES "gl_counterparties"("id") ON DELETE SET NULL`);
    await queryRunner.query(`
      ALTER TABLE "gl_accounts"
      ADD CONSTRAINT "CHK_gl_accounts_cp_role" CHECK (
        "counterpartyRole" IS NULL
        OR "counterpartyRole" IN ('BALANCE','DEPOSIT','SHARE','INTEREST','LOAN'))`);
    // One head per role per institution — two "Share Deposit Mahalaxmi"
    // heads is the duplication this whole table exists to stop.
    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_GL_COUNTERPARTY_ROLE"
      ON "gl_accounts" ("counterpartyId", "counterpartyRole")
      WHERE "counterpartyId" IS NOT NULL AND "deleted_at" IS NULL`);

    const bankMatch = `"bankId"::text = NULLIF(current_setting('app.current_bank_id', true), '')`;
    await queryRunner.query(`ALTER TABLE "gl_counterparties" ENABLE ROW LEVEL SECURITY`);
    await queryRunner.query(`ALTER TABLE "gl_counterparties" FORCE ROW LEVEL SECURITY`);
    await queryRunner.query(`
      CREATE POLICY "tenant_isolation" ON "gl_counterparties"
        USING (${bankMatch})
        WITH CHECK (${bankMatch})
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_GL_COUNTERPARTY_ROLE"`);
    await queryRunner.query(`ALTER TABLE "gl_accounts" DROP CONSTRAINT IF EXISTS "CHK_gl_accounts_cp_role"`);
    await queryRunner.query(`ALTER TABLE "gl_accounts" DROP CONSTRAINT IF EXISTS "FK_gl_accounts_counterparty"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_gl_accounts_counterparty"`);
    await queryRunner.query(`ALTER TABLE "gl_accounts" DROP COLUMN IF EXISTS "counterpartyRole"`);
    await queryRunner.query(`ALTER TABLE "gl_accounts" DROP COLUMN IF EXISTS "counterpartyId"`);
    await queryRunner.query(`DROP POLICY IF EXISTS "tenant_isolation" ON "gl_counterparties"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "gl_counterparties"`);
  }
}
