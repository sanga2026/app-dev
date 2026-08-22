import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The platform-managed, multi-language message catalog — see
 * SystemMessageEntity's own doc comment for the full "why". Tier D (no
 * bankId, no RLS) — same classification as reference_list_entries/
 * platform_languages, which this table structurally mirrors.
 */
export class AddSystemMessages1786820000000 implements MigrationInterface {
  name = 'AddSystemMessages1786820000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "system_messages" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "code" character varying(100) NOT NULL,
        "category" character varying(50) NOT NULL,
        "texts" jsonb NOT NULL,
        "description" text,
        "is_active" boolean NOT NULL DEFAULT true,
        "is_system" boolean NOT NULL DEFAULT false,
        "created_by" uuid,
        "updated_by" uuid,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_system_messages_id" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_system_messages_code" ON "system_messages" ("code")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_system_messages_category" ON "system_messages" ("category")`,
    );
    await queryRunner.query(`
      ALTER TABLE "system_messages" ADD CONSTRAINT "FK_system_messages_created_by"
        FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
    `);
    await queryRunner.query(`
      ALTER TABLE "system_messages" ADD CONSTRAINT "FK_system_messages_updated_by"
        FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "system_messages" DROP CONSTRAINT "FK_system_messages_updated_by"`);
    await queryRunner.query(`ALTER TABLE "system_messages" DROP CONSTRAINT "FK_system_messages_created_by"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_system_messages_category"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_system_messages_code"`);
    await queryRunner.query(`DROP TABLE "system_messages"`);
  }
}
