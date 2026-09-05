import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Backs the cumulative penalty-interest tracking feature — see
 * LoanApplicationEntity.penaltyInterestAccrued's own doc comment for why a
 * persisted running total is needed (the base/penalty split inside
 * computeAccrual() is otherwise lost the moment it's summed into
 * interestOutstanding on every posting). Defaults to 0 for every existing
 * loan — there's no way to reconstruct historical penalty amounts already
 * folded into interestOutstanding, and 0 is the correct "nothing tracked
 * yet" starting point going forward.
 */
export class AddLoanPenaltyInterestAccrued1786920000000
  implements MigrationInterface
{
  name = 'AddLoanPenaltyInterestAccrued1786920000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "loan_applications" ADD "penaltyInterestAccrued" numeric(15,2) NOT NULL DEFAULT 0`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "loan_applications" DROP COLUMN "penaltyInterestAccrued"`,
    );
  }
}
