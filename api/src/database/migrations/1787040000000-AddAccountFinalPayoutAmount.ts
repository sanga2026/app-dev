import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Durable "total maturity amount" for a CLOSED FD/RD — AccountsService.
 * closeDeposit() always zeroes currentBalance/availableBalance to 0 the
 * moment it pays out (never leaves money sitting in a closed account), which
 * otherwise makes a closed deposit's final settled value unrecoverable from
 * the account row itself. Nullable, no default — NULL for every account
 * never closed via that path (a still-active FD/RD instead shows a LIVE
 * projected maturity amount computed on the fly, and non-renewable types
 * never set this at all).
 */
export class AddAccountFinalPayoutAmount1787040000000
  implements MigrationInterface
{
  name = 'AddAccountFinalPayoutAmount1787040000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "accounts" ADD "finalPayoutAmount" numeric(18,2)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "accounts" DROP COLUMN "finalPayoutAmount"`,
    );
  }
}
