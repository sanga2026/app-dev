import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Backs the loan-product targeted savings/share crediting feature — see
 * AccountProductEntity.targetSavingsProductId/targetShareProductId's own
 * doc comments. Nullable, no FK constraint (mirrors AccountEntity.productId
 * — plain FK-shaped column, hand-validated in AccountProductsService, not a
 * DB-enforced relation). Every existing product row starts NULL, which is
 * exactly the "legacy behavior" sentinel MakerCheckerService.disburseRequest()
 * checks for — this migration changes zero existing behavior on its own.
 */
export class AddLoanProductTargetAccounts1786880000000
  implements MigrationInterface
{
  name = 'AddLoanProductTargetAccounts1786880000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "account_products" ADD "targetSavingsProductId" uuid`,
    );
    await queryRunner.query(
      `ALTER TABLE "account_products" ADD "targetShareProductId" uuid`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "account_products" DROP COLUMN "targetShareProductId"`,
    );
    await queryRunner.query(
      `ALTER TABLE "account_products" DROP COLUMN "targetSavingsProductId"`,
    );
  }
}
