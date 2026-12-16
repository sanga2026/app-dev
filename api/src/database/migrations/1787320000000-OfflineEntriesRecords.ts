import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Offline mode in the normal screens (docs/offline-mode.md): besides money
 * coming in, a branch PC can now take a NEW CUSTOMER and OPEN AN ACCOUNT
 * while offline. Those entries carry the whole form (`payload`) instead of an
 * account number and amount, may depend on an earlier offline entry
 * (`dependsOn` — an account opened for a customer added offline, or a
 * deposit into an account opened offline), and record what was created
 * (`result` — the new customer's or account's number).
 */
export class OfflineEntriesRecords1787320000000 implements MigrationInterface {
  name = 'OfflineEntriesRecords1787320000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "offline_entries" ALTER COLUMN "accountNumber" DROP NOT NULL`);
    await q.query(`ALTER TABLE "offline_entries" ALTER COLUMN "amount" DROP NOT NULL`);
    await q.query(`ALTER TABLE "offline_entries" ADD COLUMN IF NOT EXISTS "payload" jsonb`);
    await q.query(`ALTER TABLE "offline_entries" ADD COLUMN IF NOT EXISTS "result" jsonb`);
    await q.query(`ALTER TABLE "offline_entries" ADD COLUMN IF NOT EXISTS "dependsOn" uuid`);
    await q.query(`ALTER TABLE "offline_entries" DROP CONSTRAINT IF EXISTS "CHK_offline_entries_kind"`);
    await q.query(`ALTER TABLE "offline_entries" ADD CONSTRAINT "CHK_offline_entries_kind"
      CHECK ("kind" IN ('DEPOSIT', 'LOAN_REPAYMENT', 'CUSTOMER', 'ACCOUNT_OPEN'))`);
    await q.query(`ALTER TABLE "offline_entries" DROP CONSTRAINT IF EXISTS "CHK_offline_entries_amount"`);
    // Money entries always have a positive amount; an account opening may
    // carry its opening deposit; a new customer has none.
    await q.query(`ALTER TABLE "offline_entries" ADD CONSTRAINT "CHK_offline_entries_amount"
      CHECK (
        ("kind" IN ('DEPOSIT', 'LOAN_REPAYMENT') AND "amount" > 0)
        OR ("kind" = 'ACCOUNT_OPEN' AND ("amount" IS NULL OR "amount" >= 0))
        OR ("kind" = 'CUSTOMER' AND "amount" IS NULL)
      )`);
    await q.query(`ALTER TABLE "offline_entries" ADD CONSTRAINT "CHK_offline_entries_target"
      CHECK ("kind" IN ('CUSTOMER', 'ACCOUNT_OPEN') OR "accountNumber" IS NOT NULL OR "dependsOn" IS NOT NULL)`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DELETE FROM "offline_entries" WHERE "kind" IN ('CUSTOMER', 'ACCOUNT_OPEN') OR "accountNumber" IS NULL`);
    await q.query(`ALTER TABLE "offline_entries" DROP CONSTRAINT IF EXISTS "CHK_offline_entries_target"`);
    await q.query(`ALTER TABLE "offline_entries" DROP CONSTRAINT IF EXISTS "CHK_offline_entries_amount"`);
    await q.query(`ALTER TABLE "offline_entries" ADD CONSTRAINT "CHK_offline_entries_amount" CHECK ("amount" > 0)`);
    await q.query(`ALTER TABLE "offline_entries" DROP CONSTRAINT IF EXISTS "CHK_offline_entries_kind"`);
    await q.query(`ALTER TABLE "offline_entries" ADD CONSTRAINT "CHK_offline_entries_kind" CHECK ("kind" IN ('DEPOSIT', 'LOAN_REPAYMENT'))`);
    await q.query(`ALTER TABLE "offline_entries" DROP COLUMN IF EXISTS "dependsOn"`);
    await q.query(`ALTER TABLE "offline_entries" DROP COLUMN IF EXISTS "result"`);
    await q.query(`ALTER TABLE "offline_entries" DROP COLUMN IF EXISTS "payload"`);
    await q.query(`ALTER TABLE "offline_entries" ALTER COLUMN "amount" SET NOT NULL`);
    await q.query(`ALTER TABLE "offline_entries" ALTER COLUMN "accountNumber" SET NOT NULL`);
  }
}
