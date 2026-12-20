import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Plan limits and one-time fees (docs/plans.md):
 *  - maxBranches / maxUsers: the most a bank on the plan may have (NULL = no
 *    upper limit; anything above the included number is charged monthly).
 *  - onboardingFee: the one-time deposit a new bank pays before it goes live.
 *  - branchSetupFee: one-time charge for each branch opened above the
 *    plan's included branches, added to the bank's next bill.
 *  - bank_subscriptions keeps its own copy, plus pendingCharges (one-time
 *    charges waiting for the next bill). onboardingFee NULL on a bank's copy
 *    means "subscribed before deposits had an amount": any deposit counts.
 * Column additions only; plan values are filled once by the seed (NULL on
 * a plan = not set yet; the app reads NULL as 0).
 */
export class PlanLimitsFees1787470000000 implements MigrationInterface {
  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE subscription_plans
      ADD COLUMN IF NOT EXISTS "maxBranches" integer NULL,
      ADD COLUMN IF NOT EXISTS "maxUsers" integer NULL,
      ADD COLUMN IF NOT EXISTS "onboardingFee" numeric(12,2) NULL,
      ADD COLUMN IF NOT EXISTS "branchSetupFee" numeric(12,2) NULL`);
    await q.query(`ALTER TABLE bank_subscriptions
      ADD COLUMN IF NOT EXISTS "maxBranches" integer NULL,
      ADD COLUMN IF NOT EXISTS "maxUsers" integer NULL,
      ADD COLUMN IF NOT EXISTS "onboardingFee" numeric(12,2) NULL,
      ADD COLUMN IF NOT EXISTS "branchSetupFee" numeric(12,2) NULL,
      ADD COLUMN IF NOT EXISTS "pendingCharges" jsonb NULL`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE bank_subscriptions
      DROP COLUMN IF EXISTS "pendingCharges", DROP COLUMN IF EXISTS "branchSetupFee",
      DROP COLUMN IF EXISTS "onboardingFee", DROP COLUMN IF EXISTS "maxUsers", DROP COLUMN IF EXISTS "maxBranches"`);
    await q.query(`ALTER TABLE subscription_plans
      DROP COLUMN IF EXISTS "branchSetupFee", DROP COLUMN IF EXISTS "onboardingFee",
      DROP COLUMN IF EXISTS "maxUsers", DROP COLUMN IF EXISTS "maxBranches"`);
  }
}
