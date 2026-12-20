import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Users split by level (docs/plans.md):
 *  - includedUsers now means bank-level (head office) users included;
 *  - includedUsersPerBranch: users each branch gets; maxUsersPerBranch: the
 *    most users one branch may have.
 * NULL includedUsersPerBranch = the older single pool (all users against
 * includedUsers); banks keep it until the platform applies new terms.
 * Plan values are filled once by the seed.
 */
export class PlanUsersPerBranch1787480000000 implements MigrationInterface {
  public async up(q: QueryRunner): Promise<void> {
    for (const t of ['subscription_plans', 'bank_subscriptions']) {
      await q.query(`ALTER TABLE ${t}
        ADD COLUMN IF NOT EXISTS "includedUsersPerBranch" integer NULL,
        ADD COLUMN IF NOT EXISTS "maxUsersPerBranch" integer NULL`);
    }
  }

  public async down(q: QueryRunner): Promise<void> {
    for (const t of ['bank_subscriptions', 'subscription_plans']) {
      await q.query(`ALTER TABLE ${t} DROP COLUMN IF EXISTS "maxUsersPerBranch", DROP COLUMN IF EXISTS "includedUsersPerBranch"`);
    }
  }
}
