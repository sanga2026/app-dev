import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Backs the self-service "set your password" invite-link flow — see
 * UsersService.createUser()'s no-password branch and
 * AuthService.setInitialPassword(). `initialPasswordSet` defaults true so
 * every existing account (which already has a real, known password) is
 * unaffected; only a newly-created passwordless account starts false.
 */
export class AddUserPasswordSetupFields1786840000000
  implements MigrationInterface
{
  name = 'AddUserPasswordSetupFields1786840000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "users" ADD "initialPasswordSet" boolean NOT NULL DEFAULT true`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ADD "passwordSetupTokenHash" varchar(64)`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ADD "passwordSetupTokenExpiresAt" TIMESTAMPTZ`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "users" DROP COLUMN "passwordSetupTokenExpiresAt"`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" DROP COLUMN "passwordSetupTokenHash"`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" DROP COLUMN "initialPasswordSet"`,
    );
  }
}
