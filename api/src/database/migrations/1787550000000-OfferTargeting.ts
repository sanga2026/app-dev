import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Offers (promotions) for chosen banks, with limits, and a record of every
 * use (docs/offers.md).
 *
 * - promotions: audience ALL | SELECTED + bankIds, maxRedemptions (total
 *   uses), durationCycles (how many bills the discount lasts; NULL = while
 *   the plan lasts).
 * - bank_subscriptions / branch_subscriptions: promotionCyclesLeft — bills
 *   still to get the discount (NULL = no limit).
 * - subscription_bills: promotionId — which offer gave this bill's discount.
 * - promotion_redemptions: one row per use (tier B: the bank's own row,
 *   or the platform).
 */
export class OfferTargeting1787550000000 implements MigrationInterface {
  name = 'OfferTargeting1787550000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE promotions
      ADD COLUMN IF NOT EXISTS audience varchar(10) NOT NULL DEFAULT 'ALL',
      ADD COLUMN IF NOT EXISTS "bankIds" jsonb NULL,
      ADD COLUMN IF NOT EXISTS "maxRedemptions" integer NULL,
      ADD COLUMN IF NOT EXISTS "durationCycles" integer NULL`);
    for (const t of ['bank_subscriptions', 'branch_subscriptions']) {
      await q.query(`ALTER TABLE ${t} ADD COLUMN IF NOT EXISTS "promotionCyclesLeft" integer NULL`);
    }
    await q.query(`ALTER TABLE subscription_bills ADD COLUMN IF NOT EXISTS "promotionId" uuid NULL`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_subscription_bills_promotion" ON subscription_bills ("promotionId") WHERE "promotionId" IS NOT NULL`);

    await q.query(`CREATE TABLE IF NOT EXISTS promotion_redemptions (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      "promotionId" uuid NOT NULL REFERENCES promotions(id) ON DELETE CASCADE,
      "bankId" uuid NOT NULL,
      "branchId" uuid NULL,
      kind varchar(10) NOT NULL,
      "newCustomer" boolean NOT NULL DEFAULT false,
      "discountPerBill" numeric(12,2) NOT NULL DEFAULT 0,
      "billingCycle" varchar(20) NULL,
      "redeemedById" uuid NULL,
      "redeemedAt" timestamptz NOT NULL DEFAULT now()
    )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_promotion_redemptions_promo" ON promotion_redemptions ("promotionId", "redeemedAt")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_promotion_redemptions_bank" ON promotion_redemptions ("bankId")`);

    const bankMatch = `"bankId"::text = NULLIF(current_setting('app.current_bank_id', true), '')`;
    const platformScope = `current_setting('app.platform_scope', true) = 'on'`;
    await q.query(`ALTER TABLE promotion_redemptions ENABLE ROW LEVEL SECURITY`);
    await q.query(`ALTER TABLE promotion_redemptions FORCE ROW LEVEL SECURITY`);
    await q.query(`DROP POLICY IF EXISTS "tenant_isolation" ON promotion_redemptions`);
    await q.query(`CREATE POLICY "tenant_isolation" ON promotion_redemptions
      USING ((${platformScope}) OR (${bankMatch})) WITH CHECK ((${platformScope}) OR (${bankMatch}))`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS promotion_redemptions`);
    await q.query(`ALTER TABLE subscription_bills DROP COLUMN IF EXISTS "promotionId"`);
    for (const t of ['bank_subscriptions', 'branch_subscriptions']) {
      await q.query(`ALTER TABLE ${t} DROP COLUMN IF EXISTS "promotionCyclesLeft"`);
    }
    await q.query(`ALTER TABLE promotions DROP COLUMN IF EXISTS audience, DROP COLUMN IF EXISTS "bankIds",
      DROP COLUMN IF EXISTS "maxRedemptions", DROP COLUMN IF EXISTS "durationCycles"`);
  }
}
