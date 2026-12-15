import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Nominee and guarantor names in the society's own script.
 *
 * The member already carries both forms of their name (see
 * AddLocalizedNames1787250000000). The people attached to their accounts and
 * loans were left behind: a Kannada passbook that names the account holder in
 * Kannada and their nominee in English is half-finished, and it is the nominee
 * whose name has to be read aloud when a claim is made.
 *
 * Same shape and the same reasoning as the member's: one jsonb keyed by
 * language, the Latin columns untouched as the record of truth — they are what
 * search matches and what a legal claim form carries — and null whenever the
 * person was captured in one script only.
 */
export class AddNomineeGuarantorLocalizedNames1787260000000
  implements MigrationInterface
{
  name = 'AddNomineeGuarantorLocalizedNames1787260000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "account_nominees"
      ADD COLUMN IF NOT EXISTS "localizedNames" jsonb`);
    await queryRunner.query(`
      ALTER TABLE "loan_guarantors"
      ADD COLUMN IF NOT EXISTS "localizedNames" jsonb`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "loan_guarantors" DROP COLUMN IF EXISTS "localizedNames"`,
    );
    await queryRunner.query(
      `ALTER TABLE "account_nominees" DROP COLUMN IF EXISTS "localizedNames"`,
    );
  }
}
