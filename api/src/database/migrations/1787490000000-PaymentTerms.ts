import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Flexible pay-by date (docs/plans.md): billing still happens at the period
 * end, but reminders, "overdue" and suspension count from the pay-by date:
 * period end + paymentTermsDays, or a later date the platform granted
 * (paymentExtendedUntil, with a reason). Nothing is cancelled meanwhile.
 */
export class PaymentTerms1787490000000 implements MigrationInterface {
  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE bank_subscriptions
      ADD COLUMN IF NOT EXISTS "paymentTermsDays" integer NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS "paymentExtendedUntil" timestamptz NULL,
      ADD COLUMN IF NOT EXISTS "paymentExtensionReason" varchar(300) NULL,
      ADD COLUMN IF NOT EXISTS "paymentExtendedBy" uuid NULL`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE bank_subscriptions
      DROP COLUMN IF EXISTS "paymentExtendedBy", DROP COLUMN IF EXISTS "paymentExtensionReason",
      DROP COLUMN IF EXISTS "paymentExtendedUntil", DROP COLUMN IF EXISTS "paymentTermsDays"`);
  }
}
