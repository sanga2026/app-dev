import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Pigmy collections from the mobile app (2026-12-24).
 *
 * pigmy_collections: one row per daily collection an agent takes at the
 * member's door. The money itself is an ordinary CREDIT transaction on the
 * pigmy account (so the passbook, ledger and SMS/WhatsApp alert all work as
 * they do at the counter); this row links it to who collected it, when (the
 * phone's time, which can be earlier than posting if the phone was offline),
 * and the phone's own id for it (clientRef) so a resend never posts twice.
 * Insert-only. Tier B (the bank's own rows, or the platform).
 */
export class PigmyCollections1787590000000 implements MigrationInterface {
  name = 'PigmyCollections1787590000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE IF NOT EXISTS pigmy_collections (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      "bankId" uuid NOT NULL,
      "branchId" uuid NOT NULL,
      "accountId" uuid NOT NULL,
      "customerId" uuid NOT NULL,
      "transactionId" uuid NOT NULL,
      amount numeric(18,2) NOT NULL,
      "clientRef" varchar(64) NOT NULL,
      "collectedAt" timestamptz NOT NULL,
      "collectedBy" uuid NOT NULL,
      "collectedByName" varchar(200) NULL,
      note varchar(255) NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    )`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "UQ_pigmy_collections_client_ref" ON pigmy_collections ("bankId", "clientRef")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pigmy_collections_branch_time" ON pigmy_collections ("branchId", "collectedAt" DESC)`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pigmy_collections_account" ON pigmy_collections ("accountId", "collectedAt" DESC)`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pigmy_collections_agent" ON pigmy_collections ("collectedBy", "collectedAt" DESC)`);
    const bankMatch = `"bankId"::text = NULLIF(current_setting('app.current_bank_id', true), '')`;
    const platformScope = `current_setting('app.platform_scope', true) = 'on'`;
    await q.query(`ALTER TABLE pigmy_collections ENABLE ROW LEVEL SECURITY`);
    await q.query(`ALTER TABLE pigmy_collections FORCE ROW LEVEL SECURITY`);
    await q.query(`DROP POLICY IF EXISTS "tenant_isolation" ON pigmy_collections`);
    await q.query(`CREATE POLICY "tenant_isolation" ON pigmy_collections
      USING ((${platformScope}) OR (${bankMatch})) WITH CHECK ((${platformScope}) OR (${bankMatch}))`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS pigmy_collections`);
  }
}
