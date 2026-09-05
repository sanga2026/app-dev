import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Backs the "auto-open default accounts on KYC approval" feature — see
 * CustomerEntity.autoCreateSavingsAccount/autoCreateShareAccount's own doc
 * comments and AccountsService.autoOpenDefaultAccounts(). Both default TRUE
 * (existing rows included) since the whole point is to save branch staff a
 * manual step for the common case; a customer/branch that doesn't want it
 * opts out per-customer instead of every customer having to opt in.
 */
export class AddCustomerAutoAccountFlags1786900000000
  implements MigrationInterface
{
  name = 'AddCustomerAutoAccountFlags1786900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "customers" ADD "autoCreateSavingsAccount" boolean NOT NULL DEFAULT true`,
    );
    await queryRunner.query(
      `ALTER TABLE "customers" ADD "autoCreateShareAccount" boolean NOT NULL DEFAULT true`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "customers" DROP COLUMN "autoCreateShareAccount"`,
    );
    await queryRunner.query(
      `ALTER TABLE "customers" DROP COLUMN "autoCreateSavingsAccount"`,
    );
  }
}
