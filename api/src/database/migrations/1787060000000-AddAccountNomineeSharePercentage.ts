import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Each nominee's share of the account's proceeds — the direct counterpart of
 * LoanGuarantorEntity.guaranteedAmount, with the same "every row on one
 * parent must sum to the whole" rule (100% here, the loan's own amount
 * there), enforced in AccountsService.create()/updateNominees().
 *
 * Added NOT NULL DEFAULT 100 so any nominee row already on file (captured
 * before shares were tracked) becomes a sole 100% nominee — the only correct
 * reading of a single un-split nominee — then the default is dropped so
 * every NEW row must state its share explicitly rather than silently
 * inheriting 100 and quietly breaking the sum-to-100 rule for its siblings.
 */
export class AddAccountNomineeSharePercentage1787060000000
  implements MigrationInterface
{
  name = 'AddAccountNomineeSharePercentage1787060000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "account_nominees" ADD "sharePercentage" numeric(5,2) NOT NULL DEFAULT 100`,
    );
    await queryRunner.query(
      `ALTER TABLE "account_nominees" ALTER COLUMN "sharePercentage" DROP DEFAULT`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "account_nominees" DROP COLUMN "sharePercentage"`,
    );
  }
}
