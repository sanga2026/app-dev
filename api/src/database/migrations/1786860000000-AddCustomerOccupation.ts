import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Promotes "occupation" from an ad hoc per-bank custom field (TEXT, no
 * standard options, no i18n) to a real, universal KYC attribute — same
 * shape/reasoning as gender/maritalStatus: platform-managed reference list
 * (ReferenceListKey.OCCUPATION, seeded in 09-reference-lists.seed.ts) backing
 * a real column, not something that should vary in meaning per institution.
 */
export class AddCustomerOccupation1786860000000
  implements MigrationInterface
{
  name = 'AddCustomerOccupation1786860000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TYPE "public"."reference_list_entries_list_key_enum" ADD VALUE IF NOT EXISTS 'OCCUPATION'`,
    );
    await queryRunner.query(
      `ALTER TABLE "customers" ADD "occupation" varchar(50)`,
    );

    // Best-effort backfill — a bank that already had its own ad hoc
    // "occupation" custom field (fieldKey 'occupation', the key this
    // codebase's own customers.service.ts select whitelist already
    // referenced under metadata) gets its existing values carried into the
    // new real column rather than silently losing them. Free-text values
    // that don't match a seeded OCCUPATION option just won't resolve to a
    // label in the new dropdown — same "unmapped legacy value" tradeoff any
    // free-text-to-enum promotion has; the raw string is preserved either
    // way, nothing is deleted.
    await queryRunner.query(`
      UPDATE "customers" SET "occupation" = metadata->>'occupation'
      WHERE metadata ? 'occupation' AND metadata->>'occupation' <> ''
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "customers" DROP COLUMN "occupation"`);
    // Postgres has no DROP VALUE for enums — recreate the type without it,
    // mirroring InitialSchema's own CREATE TYPE for this column exactly.
    await queryRunner.query(`DELETE FROM "reference_list_entries" WHERE "list_key" = 'OCCUPATION'`);
    await queryRunner.query(`ALTER TABLE "reference_list_entries" ALTER COLUMN "list_key" TYPE varchar(50)`);
    await queryRunner.query(`DROP TYPE "public"."reference_list_entries_list_key_enum"`);
    await queryRunner.query(`CREATE TYPE "public"."reference_list_entries_list_key_enum" AS ENUM('TICKET_CATEGORY', 'BANK_CATEGORY', 'CUSTOMER_CATEGORY', 'GENDER', 'MARITAL_STATUS', 'BRANCH_TYPE')`);
    await queryRunner.query(`ALTER TABLE "reference_list_entries" ALTER COLUMN "list_key" TYPE "public"."reference_list_entries_list_key_enum" USING "list_key"::"public"."reference_list_entries_list_key_enum"`);
  }
}
