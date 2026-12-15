import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Pigmy: the agent-collected daily deposit.
 *
 * A separate account type rather than a flavour of RECURRING_DEPOSIT, for
 * three reasons that all show up in the books:
 *
 *   - An agent calls on the depositor and earns commission on what they
 *     collect. No other deposit product has a cost of collection, and that
 *     commission is an expenditure head the society already prints
 *     ("95 Agent Commission").
 *   - Collection is daily and irregular — ₹20 today, nothing tomorrow, ₹50 on
 *     Friday — where an RD is one fixed instalment a month by standing
 *     instruction. The maturity maths differ accordingly.
 *   - It needs its own control head. Folded into RECURRING_DEPOSIT, pigmy
 *     money would disappear into the RD line and the balance sheet would stop
 *     saying how much of the society's deposits are agent-collected.
 *
 * Adding an enum value is additive: every existing row keeps its type, every
 * existing query still matches, and nothing behaves differently until a pigmy
 * product is actually created.
 */
export class AddPigmyAccountType1787150000000 implements MigrationInterface {
  name = 'AddPigmyAccountType1787150000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Postgres enums only grow. IF NOT EXISTS keeps this re-runnable.
    await queryRunner.query(
      `ALTER TYPE "accounts_accounttype_enum" ADD VALUE IF NOT EXISTS 'PIGMY'`);
    await queryRunner.query(
      `ALTER TYPE "account_products_accounttype_enum" ADD VALUE IF NOT EXISTS 'PIGMY'`);

    // What the agent earns, as a percentage of each collection. Lives on the
    // product because it is a scheme term, not a per-member negotiation.
    await queryRunner.query(`
      ALTER TABLE "account_products"
      ADD COLUMN IF NOT EXISTS "agentCommissionRate" numeric(5,2) NOT NULL DEFAULT 0`);

    // Who collects for this particular account. Nullable: a member may walk
    // into the branch and pay in directly, and a pigmy account with no agent
    // is a perfectly ordinary daily-deposit account.
    await queryRunner.query(`
      ALTER TABLE "accounts" ADD COLUMN IF NOT EXISTS "agentUserId" uuid`);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_accounts_agent" ON "accounts" ("agentUserId")
      WHERE "agentUserId" IS NOT NULL`);
    await queryRunner.query(`
      ALTER TABLE "accounts" ADD CONSTRAINT "FK_accounts_agent"
      FOREIGN KEY ("agentUserId") REFERENCES "users"("id") ON DELETE SET NULL`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "accounts" DROP CONSTRAINT IF EXISTS "FK_accounts_agent"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_accounts_agent"`);
    await queryRunner.query(`ALTER TABLE "accounts" DROP COLUMN IF EXISTS "agentUserId"`);
    await queryRunner.query(
      `ALTER TABLE "account_products" DROP COLUMN IF EXISTS "agentCommissionRate"`);
    // The enum values stay: Postgres cannot drop one, and any row still using
    // it would be orphaned if it could.
  }
}
