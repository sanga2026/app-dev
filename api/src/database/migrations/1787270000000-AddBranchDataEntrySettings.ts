import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Data entry language and transliteration engine, chosen once per branch.
 *
 * Replaces the per-form "type in English, save in Kannada" switch, which was
 * a per-browser preference: two clerks at the same branch could fill the same
 * book in two different ways. The branch manager now decides for the branch.
 *
 * Plain varchar with CHECK constraints rather than Postgres enums, so a new
 * language is a constraint change, not an enum migration.
 */
export class AddBranchDataEntrySettings1787270000000 implements MigrationInterface {
  name = 'AddBranchDataEntrySettings1787270000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "branches"
      ADD COLUMN IF NOT EXISTS "dataEntryLanguage" varchar(5) NOT NULL DEFAULT 'en',
      ADD COLUMN IF NOT EXISTS "transliterationEngine" varchar(20) NOT NULL DEFAULT 'OFFLINE'`);
    await queryRunner.query(`
      DO $$ BEGIN
        ALTER TABLE "branches" ADD CONSTRAINT "CHK_branches_dataEntryLanguage"
          CHECK ("dataEntryLanguage" IN ('en', 'kn', 'hi'));
      EXCEPTION WHEN duplicate_object THEN NULL; END $$;`);
    await queryRunner.query(`
      DO $$ BEGIN
        ALTER TABLE "branches" ADD CONSTRAINT "CHK_branches_transliterationEngine"
          CHECK ("transliterationEngine" IN ('OFFLINE', 'ONLINE_GOOGLE'));
      EXCEPTION WHEN duplicate_object THEN NULL; END $$;`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "branches" DROP CONSTRAINT IF EXISTS "CHK_branches_transliterationEngine"`);
    await queryRunner.query(`ALTER TABLE "branches" DROP CONSTRAINT IF EXISTS "CHK_branches_dataEntryLanguage"`);
    await queryRunner.query(`ALTER TABLE "branches" DROP COLUMN IF EXISTS "transliterationEngine"`);
    await queryRunner.query(`ALTER TABLE "branches" DROP COLUMN IF EXISTS "dataEntryLanguage"`);
  }
}
