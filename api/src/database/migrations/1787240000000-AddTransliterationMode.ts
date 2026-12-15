import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Per-society consent for the online transliteration aid.
 *
 * Staff who read Kannada but type on an English keyboard get an
 * English-to-Kannada aid on the customer forms. It runs offline by default,
 * inside this application, so nothing a member tells the society ever leaves
 * it and a branch with no connectivity is unaffected.
 *
 * A society may decide it wants Google's transliteration as well, which is a
 * trained model and reads unusual names better than any rule can. That means
 * member names reaching a third party as they are typed, so it is opt-in per
 * society and OFFLINE is the default — a society that has not considered the
 * question gets the private answer.
 */
export class AddTransliterationMode1787240000000 implements MigrationInterface {
  name = 'AddTransliterationMode1787240000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$ BEGIN
        CREATE TYPE "banks_transliterationmode_enum" AS ENUM ('OFFLINE', 'ONLINE_GOOGLE');
      EXCEPTION WHEN duplicate_object THEN NULL; END $$;`);
    await queryRunner.query(`
      ALTER TABLE "banks"
      ADD COLUMN IF NOT EXISTS "transliterationMode" "banks_transliterationmode_enum"
      NOT NULL DEFAULT 'OFFLINE'`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "banks" DROP COLUMN IF EXISTS "transliterationMode"`,
    );
    await queryRunner.query(`DROP TYPE IF EXISTS "banks_transliterationmode_enum"`);
  }
}
