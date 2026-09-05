import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Backs the generic "Change History" feature — see EntityChangeLogEntity's
 * own doc comment. Tier F (rls-table-tiers.const.ts): audit-adjacent, not
 * RLS-enabled, same as data_audit_logs/access_logs/system_logs — protected
 * by the reading endpoint's own permission gate + an explicit
 * resource/entityId filter, not by RLS.
 */
export class AddEntityChangeLogs1787030000000 implements MigrationInterface {
  name = 'AddEntityChangeLogs1787030000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "entity_change_logs" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_by" uuid,
        "updated_by" uuid,
        "deleted_by" uuid,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMPTZ,
        "version" integer NOT NULL DEFAULT 1,
        "resource" character varying(50) NOT NULL,
        "entityId" uuid NOT NULL,
        "bankId" uuid,
        "branchId" uuid,
        "changes" jsonb NOT NULL,
        CONSTRAINT "PK_entity_change_logs" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`CREATE INDEX "IDX_ecl_resource" ON "entity_change_logs" ("resource")`);
    await queryRunner.query(`CREATE INDEX "IDX_ecl_entityId" ON "entity_change_logs" ("entityId")`);
    await queryRunner.query(`CREATE INDEX "IDX_ecl_bankId" ON "entity_change_logs" ("bankId")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "entity_change_logs"`);
  }
}
