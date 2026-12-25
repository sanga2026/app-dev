import { MigrationInterface, QueryRunner } from 'typeorm';

/** A branch can ask for its plan change to start when the current period
 *  ends (like the bank-level plan already could): the new terms wait here. */
export class BranchPlanSwitch1787650000000 implements MigrationInterface {
  name = 'BranchPlanSwitch1787650000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE branch_subscriptions
      ADD COLUMN IF NOT EXISTS "pendingTerms" jsonb,
      ADD COLUMN IF NOT EXISTS "pendingFrom" timestamptz,
      ADD COLUMN IF NOT EXISTS "pendingRequestedBy" uuid,
      ADD COLUMN IF NOT EXISTS "pendingRequestedAt" timestamptz`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE branch_subscriptions
      DROP COLUMN IF EXISTS "pendingTerms", DROP COLUMN IF EXISTS "pendingFrom",
      DROP COLUMN IF EXISTS "pendingRequestedBy", DROP COLUMN IF EXISTS "pendingRequestedAt"`);
  }
}
