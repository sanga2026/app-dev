import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Backs the payment-driven auto-suspend feature — see BankEntity
 * .suspendedForNonPaymentAt's own doc comment. Nullable on both tables;
 * every existing bank/branch simply starts null (never auto-suspended),
 * unaffected by this migration.
 */
export class AddSuspendedForNonPaymentAt1786870000000
  implements MigrationInterface
{
  name = 'AddSuspendedForNonPaymentAt1786870000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "banks" ADD "suspendedForNonPaymentAt" TIMESTAMPTZ`,
    );
    await queryRunner.query(
      `ALTER TABLE "branches" ADD "suspendedForNonPaymentAt" TIMESTAMPTZ`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "branches" DROP COLUMN "suspendedForNonPaymentAt"`,
    );
    await queryRunner.query(
      `ALTER TABLE "banks" DROP COLUMN "suspendedForNonPaymentAt"`,
    );
  }
}
