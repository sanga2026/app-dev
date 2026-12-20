import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Online payment (docs/payments.md): how each payment was received, and the
 * gateway checkout attempts (Razorpay, Stripe, or the test gateway). A
 * gateway payment id can be recorded only once, so a repeated webhook can
 * never count the same money twice.
 */
export class OnlinePayments1787500000000 implements MigrationInterface {
  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE subscription_payments
      ADD COLUMN IF NOT EXISTS "method" varchar(20) NOT NULL DEFAULT 'OTHER',
      ADD COLUMN IF NOT EXISTS "gateway" varchar(20) NULL,
      ADD COLUMN IF NOT EXISTS "gatewayPaymentId" varchar(100) NULL,
      ADD COLUMN IF NOT EXISTS "gatewayOrderId" varchar(100) NULL,
      ADD COLUMN IF NOT EXISTS "refundedAmount" numeric(12,2) NOT NULL DEFAULT 0`);
    await q.query(`CREATE TABLE IF NOT EXISTS subscription_refunds (
      id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
      "bankId" uuid NOT NULL REFERENCES banks(id),
      "paymentId" uuid NOT NULL REFERENCES subscription_payments(id),
      amount numeric(12,2) NOT NULL CHECK (amount > 0),
      reason varchar(300) NOT NULL,
      method varchar(20) NOT NULL,
      reference varchar(100) NULL,
      status varchar(20) NOT NULL DEFAULT 'PENDING',
      "gatewayRefundId" varchar(100) NULL,
      "failureReason" varchar(300) NULL,
      "createdBy" uuid NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_subscription_refunds_bank" ON subscription_refunds ("bankId", created_at DESC)`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "UQ_subscription_payments_gateway_payment"
      ON subscription_payments ("gateway", "gatewayPaymentId") WHERE "gatewayPaymentId" IS NOT NULL`);

    await q.query(`CREATE TABLE IF NOT EXISTS payment_orders (
      id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
      "bankId" uuid NOT NULL REFERENCES banks(id),
      "paymentType" varchar(20) NOT NULL,
      amount numeric(12,2) NOT NULL,
      currency varchar(3) NOT NULL DEFAULT 'INR',
      provider varchar(20) NOT NULL,
      "providerOrderId" varchar(100) NULL,
      "providerPaymentId" varchar(100) NULL,
      status varchar(20) NOT NULL DEFAULT 'CREATED',
      "failureReason" varchar(300) NULL,
      "paymentId" uuid NULL,
      "createdBy" uuid NULL,
      "paidAt" timestamptz NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "UQ_payment_orders_provider_order" ON payment_orders (provider, "providerOrderId") WHERE "providerOrderId" IS NOT NULL`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_payment_orders_bank" ON payment_orders ("bankId", created_at DESC)`);
    const bankMatch = `"bankId"::text = NULLIF(current_setting('app.current_bank_id', true), '')`;
    const platformScope = `current_setting('app.platform_scope', true) = 'on'`;
    for (const t of ['payment_orders', 'subscription_refunds']) {
      await q.query(`ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY`);
      await q.query(`ALTER TABLE ${t} FORCE ROW LEVEL SECURITY`);
      await q.query(`DROP POLICY IF EXISTS "tenant_isolation" ON ${t}`);
      await q.query(`CREATE POLICY "tenant_isolation" ON ${t}
        USING ((${platformScope}) OR (${bankMatch})) WITH CHECK ((${platformScope}) OR (${bankMatch}))`);
    }
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS subscription_refunds`);
    await q.query(`DROP TABLE IF EXISTS payment_orders`);
    await q.query(`DROP INDEX IF EXISTS "UQ_subscription_payments_gateway_payment"`);
    await q.query(`ALTER TABLE subscription_payments DROP COLUMN IF EXISTS "refundedAmount", DROP COLUMN IF EXISTS "gatewayOrderId", DROP COLUMN IF EXISTS "gatewayPaymentId",
      DROP COLUMN IF EXISTS "gateway", DROP COLUMN IF EXISTS "method"`);
  }
}
