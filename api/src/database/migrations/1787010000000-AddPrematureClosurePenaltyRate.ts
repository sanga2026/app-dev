import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Deposit-side counterpart to loans' foreclosureChargePercent/penalInterestRate
 * — until now, closing an FD/RD before its maturityDate went through the
 * exact same generic status-update path as any other account, with zero
 * rate/penalty differentiation (see AccountsService.updateStatus()). This
 * gives a bank a real, product-configurable premature-closure penalty: a
 * percentage-point REDUCTION applied to the contracted rate (not a charge on
 * principal like a loan's foreclosure fee) — matching how Indian retail banks
 * actually price early FD/RD withdrawal ("X% below the applicable rate").
 * Nullable, no default — NULL means "no penalty configured" (0% reduction),
 * so every pre-existing product/account is completely unaffected until a
 * bank explicitly opts a product into this.
 */
export class AddPrematureClosurePenaltyRate1787010000000
  implements MigrationInterface
{
  name = 'AddPrematureClosurePenaltyRate1787010000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "account_products" ADD "prematureClosurePenaltyRate" numeric(6,4)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "account_products" DROP COLUMN "prematureClosurePenaltyRate"`,
    );
  }
}
