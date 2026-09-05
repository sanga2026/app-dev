import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Free-text detail for an account's status change.
 *
 * statusReasonCode is varchar(30) and holds a coded value (COURT_ORDER,
 * AML_FLAG…). The UI's "Other" option was being written into that same column,
 * which capped a teller's own explanation at 30 characters — long enough for a
 * label, not for a reason anyone could act on later. This gives the note its
 * own text column so the code stays a small enumerable set for reporting while
 * the explanation can be a real sentence.
 */
export class AddAccountStatusReasonNote1787080000000 implements MigrationInterface {
  name = 'AddAccountStatusReasonNote1787080000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "accounts" ADD COLUMN IF NOT EXISTS "statusReasonNote" text`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "accounts" DROP COLUMN IF EXISTS "statusReasonNote"`,
    );
  }
}
