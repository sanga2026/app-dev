import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Custom fields for more than customers (docs/custom-fields.md):
 * - entityType / dataType become plain text (checked in the API), so a new
 *   record kind or field type needs no database type change; existing rows
 *   keep their values.
 * - accounts, loan_applications and users get their own "customFields" bag.
 * - helpText for a short hint under the field.
 */
export class CustomFieldsEverywhere1787530000000 implements MigrationInterface {
  name = 'CustomFieldsEverywhere1787530000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "custom_field_definitions" ALTER COLUMN "entityType" TYPE varchar(30) USING "entityType"::text`);
    await q.query(`ALTER TABLE "custom_field_definitions" ALTER COLUMN "dataType" TYPE varchar(20) USING "dataType"::text`);
    await q.query(`DROP TYPE IF EXISTS "public"."custom_field_definitions_entitytype_enum"`);
    await q.query(`DROP TYPE IF EXISTS "public"."custom_field_definitions_datatype_enum"`);
    await q.query(`ALTER TABLE "custom_field_definitions" ADD COLUMN IF NOT EXISTS "helpText" varchar(255)`);
    await q.query(`ALTER TABLE "accounts" ADD COLUMN IF NOT EXISTS "customFields" jsonb`);
    await q.query(`ALTER TABLE "loan_applications" ADD COLUMN IF NOT EXISTS "customFields" jsonb`);
    await q.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "customFields" jsonb`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "customFields"`);
    await q.query(`ALTER TABLE "loan_applications" DROP COLUMN IF EXISTS "customFields"`);
    await q.query(`ALTER TABLE "accounts" DROP COLUMN IF EXISTS "customFields"`);
    await q.query(`ALTER TABLE "custom_field_definitions" DROP COLUMN IF EXISTS "helpText"`);
    await q.query(`CREATE TYPE "public"."custom_field_definitions_entitytype_enum" AS ENUM('CUSTOMER')`);
    await q.query(`CREATE TYPE "public"."custom_field_definitions_datatype_enum" AS ENUM('TEXT', 'NUMBER', 'BOOLEAN', 'DATE', 'SELECT')`);
    await q.query(`DELETE FROM "custom_field_definitions" WHERE "entityType" <> 'CUSTOMER' OR "dataType" NOT IN ('TEXT','NUMBER','BOOLEAN','DATE','SELECT')`);
    await q.query(`ALTER TABLE "custom_field_definitions" ALTER COLUMN "entityType" TYPE "public"."custom_field_definitions_entitytype_enum" USING "entityType"::"public"."custom_field_definitions_entitytype_enum"`);
    await q.query(`ALTER TABLE "custom_field_definitions" ALTER COLUMN "dataType" TYPE "public"."custom_field_definitions_datatype_enum" USING "dataType"::"public"."custom_field_definitions_datatype_enum"`);
  }
}
