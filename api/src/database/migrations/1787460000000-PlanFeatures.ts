import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Plans decide which optional features a bank gets (docs/plans.md):
 *  - subscription_plans.features: the optional feature keys the plan
 *    includes (NULL = every optional feature, as before).
 *  - priceQuarterly/HalfYearly/Annual: the full price for that billing
 *    frequency (NULL = monthly price x months).
 *  - bank_subscriptions keeps its own copy (features, cyclePrice) so a plan
 *    edit never changes what a bank already signed up for, plus a planned
 *    switch (pendingTerms from pendingFrom).
 * Column additions only; values are filled by the seed.
 */
export class PlanFeatures1787460000000 implements MigrationInterface {
  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE subscription_plans
      ADD COLUMN IF NOT EXISTS "features" jsonb NULL,
      ADD COLUMN IF NOT EXISTS "priceQuarterly" numeric(12,2) NULL,
      ADD COLUMN IF NOT EXISTS "priceHalfYearly" numeric(12,2) NULL,
      ADD COLUMN IF NOT EXISTS "priceAnnual" numeric(12,2) NULL,
      ADD COLUMN IF NOT EXISTS "sortOrder" integer NOT NULL DEFAULT 100`);
    await q.query(`ALTER TABLE bank_subscriptions
      ADD COLUMN IF NOT EXISTS "features" jsonb NULL,
      ADD COLUMN IF NOT EXISTS "cyclePrice" numeric(12,2) NULL,
      ADD COLUMN IF NOT EXISTS "pendingTerms" jsonb NULL,
      ADD COLUMN IF NOT EXISTS "pendingFrom" timestamptz NULL,
      ADD COLUMN IF NOT EXISTS "pendingRequestedBy" uuid NULL,
      ADD COLUMN IF NOT EXISTS "pendingRequestedAt" timestamptz NULL`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE bank_subscriptions
      DROP COLUMN IF EXISTS "pendingRequestedAt", DROP COLUMN IF EXISTS "pendingRequestedBy",
      DROP COLUMN IF EXISTS "pendingFrom", DROP COLUMN IF EXISTS "pendingTerms",
      DROP COLUMN IF EXISTS "cyclePrice", DROP COLUMN IF EXISTS "features"`);
    await q.query(`ALTER TABLE subscription_plans
      DROP COLUMN IF EXISTS "sortOrder", DROP COLUMN IF EXISTS "priceAnnual",
      DROP COLUMN IF EXISTS "priceHalfYearly", DROP COLUMN IF EXISTS "priceQuarterly",
      DROP COLUMN IF EXISTS "features"`);
  }
}
