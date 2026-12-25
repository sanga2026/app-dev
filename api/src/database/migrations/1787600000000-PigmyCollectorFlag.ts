import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * users.isPigmyCollector (2026-12-24): only staff ticked as a pigmy collector
 * can be a pigmy account's collecting agent or use the Pigmy Collect app.
 * Null until seed 48 fills it (on for staff already named as an agent), as
 * data backfills under FORCE RLS belong in the seed.
 */
export class PigmyCollectorFlag1787600000000 implements MigrationInterface {
  name = 'PigmyCollectorFlag1787600000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "isPigmyCollector" boolean DEFAULT NULL`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "isPigmyCollector"`);
  }
}
