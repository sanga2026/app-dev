import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Entity-relationship audit follow-up (see the "Common Prompt" entity-audit
 * series, plus a dedicated relationship/FK-integrity pass): closes two
 * classes of gap found by grepping every FK-shaped column against its
 * actual indexes/constraints.
 *
 * 1. Three FK columns that back a real WHERE clause (delete-guard counts,
 *    role lookups) had no index at all — every one of those queries was a
 *    sequential scan. `branches.parentBranchId`/`branches.managerId` back
 *    BranchesService.delete()'s childBranchCount check and manager lookups;
 *    `users.roleId` backs RolesService.remove()'s activeUsers guard and is
 *    the single most-queried FK in the whole schema (users is the largest
 *    active table).
 *
 * 2. `UQ_TENANT_ROLE_SLUG` on roles(bankId, role) and `UQ_PRODUCT_CODE` on
 *    account_products(bankId, productCode) both rely on a plain composite
 *    UNIQUE constraint — but Postgres treats NULL as never equal to
 *    another NULL, so neither constraint actually stops two different
 *    PLATFORM-level rows (bankId IS NULL) from colliding on the same
 *    role/productCode. A partial unique index (WHERE "bankId" IS NULL) is
 *    the standard Postgres fix for exactly this "global template" case.
 *    Verified against the live dev DB before authoring this migration:
 *    zero existing duplicate global rows on either table, so this is safe
 *    to apply as-is with no backfill/cleanup step needed.
 */
export class AddMissingFkIndexesAndGlobalUniqueGuards1786890000000
  implements MigrationInterface
{
  name = 'AddMissingFkIndexesAndGlobalUniqueGuards1786890000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE INDEX "IDX_branches_parentBranchId" ON "branches" ("parentBranchId")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_branches_managerId" ON "branches" ("managerId")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_users_roleId" ON "users" ("roleId")`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_GLOBAL_ROLE_SLUG" ON "roles" ("role") WHERE "bankId" IS NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_GLOBAL_PRODUCT_CODE" ON "account_products" ("productCode") WHERE "bankId" IS NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "UQ_GLOBAL_PRODUCT_CODE"`);
    await queryRunner.query(`DROP INDEX "UQ_GLOBAL_ROLE_SLUG"`);
    await queryRunner.query(`DROP INDEX "IDX_users_roleId"`);
    await queryRunner.query(`DROP INDEX "IDX_branches_managerId"`);
    await queryRunner.query(`DROP INDEX "IDX_branches_parentBranchId"`);
  }
}
