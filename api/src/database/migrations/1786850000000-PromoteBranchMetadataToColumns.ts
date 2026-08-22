import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Moves BranchEntity's structured, always-relevant business fields
 * (managerId/managerName/weeklySchedule/isAtmAvailable/tier/gstin/
 * cashRetentionLimit) out of the generic `metadata` jsonb bag into real
 * typed columns — see BranchEntity's own doc comment on why `metadata`
 * was never the right place for these (this app already has a purpose-
 * built mechanism for genuinely dynamic bank-configurable fields,
 * CustomFieldDefinitionEntity; `metadata` is reserved for future ad hoc
 * extension needs, not first-class business data).
 *
 * Backfills every existing row from its current `metadata` values before
 * clearing metadata to NULL, so no branch loses data already on file.
 */
export class PromoteBranchMetadataToColumns1786850000000
  implements MigrationInterface
{
  name = 'PromoteBranchMetadataToColumns1786850000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "branches" ADD "managerId" uuid`);
    await queryRunner.query(
      `ALTER TABLE "branches" ADD "managerName" varchar(255)`,
    );
    await queryRunner.query(
      `ALTER TABLE "branches" ADD "weeklySchedule" jsonb`,
    );
    await queryRunner.query(
      `ALTER TABLE "branches" ADD "isAtmAvailable" boolean NOT NULL DEFAULT false`,
    );
    await queryRunner.query(
      `ALTER TABLE "branches" ADD "tier" varchar(20) NOT NULL DEFAULT 'URBAN'`,
    );
    await queryRunner.query(`ALTER TABLE "branches" ADD "gstin" varchar(50)`);
    await queryRunner.query(
      `ALTER TABLE "branches" ADD "cashRetentionLimit" numeric(14,2)`,
    );

    // Backfill from whatever's already in metadata, defensively (a branch
    // predating any of these fields simply leaves the new column at its
    // default/null).
    await queryRunner.query(`
      UPDATE "branches" SET
        "managerId" = NULLIF(metadata->>'managerId', '')::uuid,
        "managerName" = NULLIF(metadata->>'managerName', ''),
        "weeklySchedule" = metadata->'weeklySchedule',
        "isAtmAvailable" = COALESCE((metadata->>'isAtmAvailable')::boolean, false),
        "tier" = COALESCE(NULLIF(metadata->>'tier', ''), 'URBAN'),
        "gstin" = NULLIF(metadata->>'gstin', ''),
        "cashRetentionLimit" = NULLIF(metadata->>'cashRetentionLimit', '')::numeric
      WHERE metadata IS NOT NULL
    `);

    // metadata is now reserved for genuine future extensions only.
    await queryRunner.query(`UPDATE "branches" SET metadata = NULL`);

    await queryRunner.query(
      `ALTER TABLE "branches" ADD CONSTRAINT "FK_branches_managerId" FOREIGN KEY ("managerId") REFERENCES "users"("id") ON DELETE SET NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Restore into metadata before dropping the columns, so `down` is a
    // genuine inverse rather than a silent data loss.
    await queryRunner.query(`
      UPDATE "branches" SET metadata = jsonb_strip_nulls(jsonb_build_object(
        'managerId', "managerId",
        'managerName', "managerName",
        'weeklySchedule', "weeklySchedule",
        'isAtmAvailable', "isAtmAvailable",
        'tier', "tier",
        'gstin', "gstin",
        'cashRetentionLimit', "cashRetentionLimit"
      ))
    `);

    await queryRunner.query(
      `ALTER TABLE "branches" DROP CONSTRAINT "FK_branches_managerId"`,
    );
    await queryRunner.query(`ALTER TABLE "branches" DROP COLUMN "cashRetentionLimit"`);
    await queryRunner.query(`ALTER TABLE "branches" DROP COLUMN "gstin"`);
    await queryRunner.query(`ALTER TABLE "branches" DROP COLUMN "tier"`);
    await queryRunner.query(`ALTER TABLE "branches" DROP COLUMN "isAtmAvailable"`);
    await queryRunner.query(`ALTER TABLE "branches" DROP COLUMN "weeklySchedule"`);
    await queryRunner.query(`ALTER TABLE "branches" DROP COLUMN "managerName"`);
    await queryRunner.query(`ALTER TABLE "branches" DROP COLUMN "managerId"`);
  }
}
