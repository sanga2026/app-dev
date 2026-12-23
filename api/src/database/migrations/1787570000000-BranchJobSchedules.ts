import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Scheduled jobs move from the bank to each branch (2026-12-23).
 *
 * branch_interest_schedules / branch_deposit_renewal_schedules: one row per
 * branch, same columns as the old bank_* tables plus branchId. Tier B (the
 * bank's own rows, or the platform). The old bank tables are left in place
 * (not read any more) so nothing is lost; seed 61 copies their times to every
 * branch and gives branches without a row the default times.
 */
export class BranchJobSchedules1787570000000 implements MigrationInterface {
  name = 'BranchJobSchedules1787570000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE IF NOT EXISTS branch_interest_schedules (
      "branchId" uuid PRIMARY KEY,
      "bankId" uuid NOT NULL,
      hour int NOT NULL,
      minute int NOT NULL,
      "isPaused" boolean NOT NULL DEFAULT false,
      frequency varchar(20) NOT NULL DEFAULT 'DAILY',
      "includeDeposits" boolean NOT NULL DEFAULT true,
      "includeLoans" boolean NOT NULL DEFAULT true,
      "notifyOnCredit" boolean NOT NULL DEFAULT false,
      "createdBy" uuid NULL,
      "updatedBy" uuid NULL,
      "updatedAt" timestamptz NOT NULL DEFAULT now()
    )`);
    await q.query(`CREATE TABLE IF NOT EXISTS branch_deposit_renewal_schedules (
      "branchId" uuid PRIMARY KEY,
      "bankId" uuid NOT NULL,
      hour int NOT NULL,
      minute int NOT NULL,
      "isPaused" boolean NOT NULL DEFAULT false,
      frequency varchar(20) NOT NULL DEFAULT 'DAILY',
      "notifyOnRenewal" boolean NOT NULL DEFAULT true,
      "createdBy" uuid NULL,
      "updatedBy" uuid NULL,
      "updatedAt" timestamptz NOT NULL DEFAULT now()
    )`);
    const bankMatch = `"bankId"::text = NULLIF(current_setting('app.current_bank_id', true), '')`;
    const platformScope = `current_setting('app.platform_scope', true) = 'on'`;
    for (const t of ['branch_interest_schedules', 'branch_deposit_renewal_schedules']) {
      await q.query(`CREATE INDEX IF NOT EXISTS "IDX_${t}_bank" ON ${t} ("bankId")`);
      await q.query(`ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY`);
      await q.query(`ALTER TABLE ${t} FORCE ROW LEVEL SECURITY`);
      await q.query(`DROP POLICY IF EXISTS "tenant_isolation" ON ${t}`);
      await q.query(`CREATE POLICY "tenant_isolation" ON ${t}
        USING ((${platformScope}) OR (${bankMatch})) WITH CHECK ((${platformScope}) OR (${bankMatch}))`);
    }
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS branch_deposit_renewal_schedules`);
    await q.query(`DROP TABLE IF EXISTS branch_interest_schedules`);
  }
}
