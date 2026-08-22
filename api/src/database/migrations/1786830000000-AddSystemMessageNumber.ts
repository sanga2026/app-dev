import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * SAP-message-class-style display number ("AUTH-003") — see
 * SystemMessageEntity.messageNumber's own doc comment. Backfills every
 * existing row with a per-category sequential number (ordered by
 * created_at, so the seed's own insertion order becomes message 1, 2, 3...
 * within each category) before making the column NOT NULL.
 */
export class AddSystemMessageNumber1786830000000 implements MigrationInterface {
  name = 'AddSystemMessageNumber1786830000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "system_messages" ADD "message_number" integer`);
    await queryRunner.query(`
      WITH numbered AS (
        SELECT id, ROW_NUMBER() OVER (PARTITION BY category ORDER BY created_at) AS rn
        FROM "system_messages"
      )
      UPDATE "system_messages" sm
      SET "message_number" = numbered.rn
      FROM numbered
      WHERE sm.id = numbered.id
    `);
    await queryRunner.query(`ALTER TABLE "system_messages" ALTER COLUMN "message_number" SET NOT NULL`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "system_messages" DROP COLUMN "message_number"`);
  }
}
