import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Plans per branch (docs/plans.md): each branch keeps its own copy of its
 * plan's terms (price per frequency, features, users, message prices,
 * deposit, payment terms). A bank-level plan now has an end date: when it
 * ends, every branch carries on with the same plan as its own.
 */
export class BranchPlans1787520000000 implements MigrationInterface {
  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE branch_subscriptions
      ADD COLUMN IF NOT EXISTS "cyclePrice" numeric(12,2) NULL,
      ADD COLUMN IF NOT EXISTS "features" jsonb NULL,
      ADD COLUMN IF NOT EXISTS "includedUsersPerBranch" int NULL,
      ADD COLUMN IF NOT EXISTS "maxUsersPerBranch" int NULL,
      ADD COLUMN IF NOT EXISTS "overagePricePerUser" numeric(12,2) NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS "includedSmsPerMonth" int NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS "includedWhatsappPerMonth" int NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS "includedEmailsPerMonth" int NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS "pricePerSms" numeric(12,4) NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS "pricePerWhatsapp" numeric(12,4) NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS "pricePerEmail" numeric(12,4) NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS "onboardingFee" numeric(12,2) NULL,
      ADD COLUMN IF NOT EXISTS "termsSnapshotAt" timestamptz NULL,
      ADD COLUMN IF NOT EXISTS "paymentTermsDays" int NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS "paymentExtendedUntil" timestamptz NULL,
      ADD COLUMN IF NOT EXISTS "paymentExtensionReason" varchar(300) NULL`);
    await q.query(`ALTER TABLE bank_subscriptions
      ADD COLUMN IF NOT EXISTS "endsAt" timestamptz NULL,
      ADD COLUMN IF NOT EXISTS "convertedAt" timestamptz NULL`);
    await q.query(`ALTER TABLE payment_orders ADD COLUMN IF NOT EXISTS "branchId" uuid NULL`);
  }
  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE payment_orders DROP COLUMN IF EXISTS "branchId"`);
    await q.query(`ALTER TABLE bank_subscriptions DROP COLUMN IF EXISTS "endsAt", DROP COLUMN IF EXISTS "convertedAt"`);
    await q.query(`ALTER TABLE branch_subscriptions
      DROP COLUMN IF EXISTS "cyclePrice", DROP COLUMN IF EXISTS "features", DROP COLUMN IF EXISTS "includedUsersPerBranch",
      DROP COLUMN IF EXISTS "maxUsersPerBranch", DROP COLUMN IF EXISTS "overagePricePerUser", DROP COLUMN IF EXISTS "includedSmsPerMonth",
      DROP COLUMN IF EXISTS "includedWhatsappPerMonth", DROP COLUMN IF EXISTS "includedEmailsPerMonth", DROP COLUMN IF EXISTS "pricePerSms",
      DROP COLUMN IF EXISTS "pricePerWhatsapp", DROP COLUMN IF EXISTS "pricePerEmail", DROP COLUMN IF EXISTS "onboardingFee",
      DROP COLUMN IF EXISTS "termsSnapshotAt", DROP COLUMN IF EXISTS "paymentTermsDays", DROP COLUMN IF EXISTS "paymentExtendedUntil",
      DROP COLUMN IF EXISTS "paymentExtensionReason"`);
  }
}
