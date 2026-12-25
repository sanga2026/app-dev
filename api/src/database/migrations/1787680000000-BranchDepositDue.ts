import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A live branch whose onboarding deposit is still unpaid is billed like a
 * bill: the deposit gets a pay-by date, reminders, and the same automatic
 * stop after the grace days (docs/plans.md, "Unpaid deposit").
 */
export class BranchDepositDue1787680000000 implements MigrationInterface {
  name = 'BranchDepositDue1787680000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE branch_subscriptions
      ADD COLUMN IF NOT EXISTS "depositDueDate" date NULL,
      ADD COLUMN IF NOT EXISTS "depositReminderStage" varchar(20) NULL,
      ADD COLUMN IF NOT EXISTS "depositReminderSentAt" timestamptz NULL`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE branch_subscriptions
      DROP COLUMN IF EXISTS "depositReminderSentAt",
      DROP COLUMN IF EXISTS "depositReminderStage",
      DROP COLUMN IF EXISTS "depositDueDate"`);
  }
}
