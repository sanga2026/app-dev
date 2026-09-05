import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * record_locks previously had nothing to show a viewer of the platform's
 * Record Locks admin page but the raw entityId UUID — meaningless to a
 * human. Every acquire()/heartbeat() call already sends a human-readable
 * `displayName` (an account number, a bank/customer/role/user name) purely
 * for building the "locked by X" conflict message; this just also persists
 * it so the admin list can show it instead of the id. Nullable — a lock
 * acquired before this column existed, or by a caller with no better label,
 * simply has none; the UI hides the field rather than falling back to the id.
 */
export class AddRecordLockEntityDisplayName1787020000000
  implements MigrationInterface
{
  name = 'AddRecordLockEntityDisplayName1787020000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "record_locks" ADD "entityDisplayName" character varying(200)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "record_locks" DROP COLUMN "entityDisplayName"`,
    );
  }
}
