import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Backs the multi-nominee feature — see AccountNomineeEntity's own doc
 * comment. Tier A (hard tenant data, bankId NOT NULL, no platform escape) in
 * rls-table-tiers.const.ts — this migration creates the table AND enables/
 * forces RLS with the standard Tier A policy in one step, mirroring
 * AddLoanGuarantors's identical pattern for the loan-guarantor feature this
 * one is deliberately modeled on.
 */
export class AddAccountNominees1787050000000 implements MigrationInterface {
  name = 'AddAccountNominees1787050000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "account_nominees" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_by" uuid,
        "updated_by" uuid,
        "deleted_by" uuid,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMPTZ,
        "version" integer NOT NULL DEFAULT 1,
        "bankId" uuid NOT NULL,
        "branchId" uuid NOT NULL,
        "accountId" uuid NOT NULL,
        "firstName" character varying(100) NOT NULL,
        "middleName" character varying(100),
        "lastName" character varying(100) NOT NULL,
        "phoneNumber" character varying(20),
        "relationship" character varying(30) NOT NULL,
        CONSTRAINT "PK_account_nominees" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`
      ALTER TABLE "account_nominees"
        ADD CONSTRAINT "FK_account_nominees_account"
        FOREIGN KEY ("accountId") REFERENCES "accounts"("id") ON DELETE CASCADE
    `);
    await queryRunner.query(`CREATE INDEX "IDX_an_bankId" ON "account_nominees" ("bankId")`);
    await queryRunner.query(`CREATE INDEX "IDX_an_branchId" ON "account_nominees" ("branchId")`);
    await queryRunner.query(`CREATE INDEX "IDX_an_accountId" ON "account_nominees" ("accountId")`);

    // Tier A RLS — identical shape to AddLoanGuarantors's own migration.
    await queryRunner.query(`ALTER TABLE "account_nominees" ENABLE ROW LEVEL SECURITY`);
    await queryRunner.query(`ALTER TABLE "account_nominees" FORCE ROW LEVEL SECURITY`);
    const bankMatch = `"bankId"::text = NULLIF(current_setting('app.current_bank_id', true), '')`;
    await queryRunner.query(`
      CREATE POLICY "tenant_isolation" ON "account_nominees"
        USING (${bankMatch})
        WITH CHECK (${bankMatch})
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "account_nominees"`);
  }
}
