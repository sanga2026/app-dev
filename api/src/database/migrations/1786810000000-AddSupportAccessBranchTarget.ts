import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Lets a support-access request target one specific branch instead of the
 * whole bank — a platform investigator debugging a branch-level issue
 * shouldn't have to route through (and depend entirely on) the Bank
 * Admin; the branch's own manager-tier staff can decide it directly. Null
 * (the default, and every pre-existing row) means "bank-wide", unchanged
 * from before this migration. See SupportAccessService.assertDecider() for
 * the routing rule this column drives.
 *
 * No RLS policy change needed — same reasoning as the two prior
 * support_access_grants migrations: Tier B's policy is row-scoped by
 * bankId, not column-scoped.
 */
export class AddSupportAccessBranchTarget1786810000000 implements MigrationInterface {
  name = 'AddSupportAccessBranchTarget1786810000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "support_access_grants" ADD "branchId" uuid`);
    await queryRunner.query(`
      ALTER TABLE "support_access_grants" ADD CONSTRAINT "FK_support_access_grants_branchId"
        FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE NO ACTION
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "support_access_grants" DROP CONSTRAINT "FK_support_access_grants_branchId"`);
    await queryRunner.query(`ALTER TABLE "support_access_grants" DROP COLUMN "branchId"`);
  }
}
