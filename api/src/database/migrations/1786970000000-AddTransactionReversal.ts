import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Backs the transaction-reversal feature — see AccountsService.
 * reverseTransaction()'s own doc comment for the full design. `reversed`
 * defaults false for every existing transaction (there's no way to know
 * retroactively whether an old transaction was ever "undone" by some other
 * manual correction); `reversalOfTransactionId`/`reversalReason` are only
 * ever set going forward, on a NEW reversal transaction.
 */
export class AddTransactionReversal1786970000000
  implements MigrationInterface
{
  name = 'AddTransactionReversal1786970000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "transactions" ADD "reversed" boolean NOT NULL DEFAULT false`,
    );
    await queryRunner.query(
      `ALTER TABLE "transactions" ADD "reversalOfTransactionId" uuid`,
    );
    await queryRunner.query(
      `ALTER TABLE "transactions" ADD "reversalReason" character varying(255)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "transactions" DROP COLUMN "reversalReason"`,
    );
    await queryRunner.query(
      `ALTER TABLE "transactions" DROP COLUMN "reversalOfTransactionId"`,
    );
    await queryRunner.query(`ALTER TABLE "transactions" DROP COLUMN "reversed"`);
  }
}
