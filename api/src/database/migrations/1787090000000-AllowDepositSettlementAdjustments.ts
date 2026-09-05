import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Let loan_settlement_adjustments also record a DEPOSIT closure's rounding.
 *
 * The table was built for loan settlements, so loanApplicationId was NOT NULL.
 * Whole-rupee rounding now applies to deposit closures too, and those have no
 * loan application — but they need exactly the same audit trail (calculated vs
 * transacted, difference, reason). Giving them a second, near-identical table
 * would mean every report that asks "what rounding did we take" has to union
 * two shapes, so the column becomes nullable instead and the existing rows are
 * untouched.
 */
export class AllowDepositSettlementAdjustments1787090000000 implements MigrationInterface {
  name = 'AllowDepositSettlementAdjustments1787090000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "loan_settlement_adjustments" ALTER COLUMN "loanApplicationId" DROP NOT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Only reversible if no deposit-closure rows exist; drop them first so the
    // NOT NULL can be restored without failing on legitimately-null rows.
    await queryRunner.query(
      `DELETE FROM "loan_settlement_adjustments" WHERE "loanApplicationId" IS NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "loan_settlement_adjustments" ALTER COLUMN "loanApplicationId" SET NOT NULL`,
    );
  }
}
