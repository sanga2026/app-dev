import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * `accounts.closedAt` was a plain `date` column, which silently truncates
 * the time component Postgres actually received from `new Date()` in
 * AccountsService.updateStatus() — the direct cause of "Closed On" showing
 * no time in the UI. Widening to `timestamptz` is a safe, value-preserving
 * cast (Postgres reads an existing date as midnight UTC of that day).
 *
 * `closedBy` is new — there was previously no record of WHO closed an
 * account, only WHEN. Nullable since it can't be backfilled for any
 * already-closed account (no prior record of the actor exists).
 */
export class AddAccountClosedByAndWidenClosedAt1786960000000
  implements MigrationInterface
{
  name = 'AddAccountClosedByAndWidenClosedAt1786960000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "accounts" ALTER COLUMN "closedAt" TYPE timestamptz USING "closedAt"::timestamptz`,
    );
    await queryRunner.query(
      `ALTER TABLE "accounts" ADD "closedBy" uuid`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "accounts" DROP COLUMN "closedBy"`);
    await queryRunner.query(
      `ALTER TABLE "accounts" ALTER COLUMN "closedAt" TYPE date USING "closedAt"::date`,
    );
  }
}
