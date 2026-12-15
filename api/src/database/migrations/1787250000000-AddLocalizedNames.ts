import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A member's name in the society's own script, alongside the Latin one.
 *
 * Staff who read Kannada but type on an English keyboard get an
 * English-to-Kannada aid on the customer forms. That aid used to REPLACE what
 * was typed, so the Latin form was lost — which broke customer search for
 * anyone on an English keyboard, and left nothing to put on a cheque, an NEFT
 * beneficiary line or a regulatory return. Transliteration is lossy in both
 * directions, so neither form can be recovered from the other.
 *
 * Both are kept now: the existing columns stay the record of truth, and the
 * script form lands here. One jsonb keyed by language rather than a column per
 * language per field — `{ "kn": { "firstName": "...", "lastName": "..." } }` —
 * so a new language needs no migration and rows that use only one script cost
 * nothing.
 */
export class AddLocalizedNames1787250000000 implements MigrationInterface {
  name = 'AddLocalizedNames1787250000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "customers"
      ADD COLUMN IF NOT EXISTS "localizedNames" jsonb`);
    // Customer search has to find a member by either script, so the values
    // inside the jsonb are searched as well as the Latin columns.
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_customers_localized_names"
      ON "customers" USING gin ("localizedNames" jsonb_path_ops)`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_customers_localized_names"`);
    await queryRunner.query(`ALTER TABLE "customers" DROP COLUMN IF EXISTS "localizedNames"`);
  }
}
