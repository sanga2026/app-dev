import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Subscription bills — one per billing period of a bank or branch
 * subscription, fixing the amount owed from the usage actually logged in
 * that period (see SubscriptionBillEntity). Payments record how they were
 * allocated across bills in `subscription_payments.allocations`.
 *
 * Tier B row-level security, the same shape as every other bank-owned table.
 */
export class AddSubscriptionBills1787290000000 implements MigrationInterface {
  name = 'AddSubscriptionBills1787290000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "subscription_bills" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_by" uuid, "updated_by" uuid, "deleted_by" uuid,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP WITH TIME ZONE,
        "version" integer NOT NULL DEFAULT 1,
        "bankId" uuid NOT NULL,
        "branchId" uuid,
        "billNumber" character varying(30) NOT NULL,
        "periodStart" TIMESTAMP WITH TIME ZONE NOT NULL,
        "periodEnd" TIMESTAMP WITH TIME ZONE NOT NULL,
        "usageFrom" TIMESTAMP WITH TIME ZONE NOT NULL,
        "usageTo" TIMESTAMP WITH TIME ZONE NOT NULL,
        "planName" character varying(100) NOT NULL,
        "billingModel" character varying(20) NOT NULL,
        "billingCycle" character varying(20) NOT NULL,
        "lines" jsonb NOT NULL DEFAULT '[]',
        "baseAmount" numeric(12,2) NOT NULL DEFAULT 0,
        "discountAmount" numeric(12,2) NOT NULL DEFAULT 0,
        "overageAmount" numeric(12,2) NOT NULL DEFAULT 0,
        "totalAmount" numeric(12,2) NOT NULL,
        "amountPaid" numeric(12,2) NOT NULL DEFAULT 0,
        "status" character varying(20) NOT NULL DEFAULT 'OPEN',
        "paidAt" TIMESTAMP WITH TIME ZONE,
        CONSTRAINT "PK_subscription_bills" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_subscription_bills_number" UNIQUE ("billNumber")
      )`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_subscription_bills_bank" ON "subscription_bills" ("bankId")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_subscription_bills_branch" ON "subscription_bills" ("branchId")`);
    // One bill per subscription per period.
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_subscription_bills_period"
        ON "subscription_bills" ("bankId", COALESCE("branchId", '00000000-0000-0000-0000-000000000000'::uuid), "periodEnd")
        WHERE "deleted_at" IS NULL`);

    await queryRunner.query(`ALTER TABLE "subscription_payments" ADD COLUMN IF NOT EXISTS "allocations" jsonb`);

    await queryRunner.query(`ALTER TABLE "subscription_bills" ENABLE ROW LEVEL SECURITY`);
    await queryRunner.query(`ALTER TABLE "subscription_bills" FORCE ROW LEVEL SECURITY`);
    const bankMatch = `"bankId"::text = NULLIF(current_setting('app.current_bank_id', true), '')`;
    const platformScope = `current_setting('app.platform_scope', true) = 'on'`;
    await queryRunner.query(`DROP POLICY IF EXISTS "tenant_isolation" ON "subscription_bills"`);
    await queryRunner.query(`
      CREATE POLICY "tenant_isolation" ON "subscription_bills"
        USING ((${platformScope}) OR (${bankMatch}))
        WITH CHECK ((${platformScope}) OR (${bankMatch}))`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "subscription_payments" DROP COLUMN IF EXISTS "allocations"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "subscription_bills"`);
  }
}
