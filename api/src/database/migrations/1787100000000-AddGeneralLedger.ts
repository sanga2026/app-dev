import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The society's own books: a two-level chart of accounts and a double-entry
 * journal.
 *
 * Everything the app records today is one side of an entry — the customer's.
 * A ₹100 processing fee is deducted from a borrower and then exists nowhere
 * as income; a ₹96 deposit-interest credit reaches the member and is never
 * booked as a cost. That is why no Balance Sheet can be produced: a sum of
 * one side of an entry has no opposite side to balance against.
 *
 * The structure here is copied from the society's live legacy system rather
 * than from a generic banking template — groups typed and coded the way
 * theirs are, bilingual names, and a control head keyed on the customer
 * ACCOUNT TYPE (their "Typ" column, where 62 is Vehicle Loan both on the
 * loan screen and in the ledger).
 *
 * The one thing this migration does that application code cannot: enforce
 * "debits equal credits" in the database itself, as a DEFERRABLE constraint
 * trigger. Deferred because an entry is written header-then-lines inside one
 * transaction, so it is legitimately unbalanced right up until COMMIT — at
 * which point it must balance or the whole transaction dies. No code path,
 * present or future, can post a crooked entry.
 */
export class AddGeneralLedger1787100000000 implements MigrationInterface {
  name = 'AddGeneralLedger1787100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // ── Chart of accounts: groups ────────────────────────────────────────
    await queryRunner.query(`
      CREATE TABLE "gl_groups" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_by" uuid, "updated_by" uuid, "deleted_by" uuid,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP WITH TIME ZONE,
        "version" integer NOT NULL DEFAULT 1,
        "bankId" uuid NOT NULL,
        "type" character varying(20) NOT NULL,
        "code" integer NOT NULL,
        "nameEn" character varying(120) NOT NULL,
        "nameKn" character varying(200),
        "displayOrder" integer NOT NULL DEFAULT 0,
        "isSystem" boolean NOT NULL DEFAULT false,
        "isActive" boolean NOT NULL DEFAULT true,
        CONSTRAINT "PK_gl_groups" PRIMARY KEY ("id")
      )`);
    // Codes are scoped per type because the society's liabilities AND income
    // groups both start at 1 — a global unique index would reject their own
    // existing numbering.
    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_GL_GROUP_CODE_PER_BANK_TYPE"
      ON "gl_groups" ("bankId", "type", "code") WHERE "deleted_at" IS NULL`);
    await queryRunner.query(`CREATE INDEX "IDX_gl_groups_bank" ON "gl_groups" ("bankId")`);
    await queryRunner.query(`CREATE INDEX "IDX_gl_groups_type" ON "gl_groups" ("type")`);

    // ── Chart of accounts: ledger heads ──────────────────────────────────
    await queryRunner.query(`
      CREATE TABLE "gl_accounts" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_by" uuid, "updated_by" uuid, "deleted_by" uuid,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP WITH TIME ZONE,
        "version" integer NOT NULL DEFAULT 1,
        "bankId" uuid NOT NULL,
        "groupId" uuid NOT NULL,
        "code" integer NOT NULL,
        "nameEn" character varying(150) NOT NULL,
        "nameKn" character varying(250),
        "kind" character varying(20) NOT NULL DEFAULT 'STANDARD',
        "controlAccountType" character varying(40),
        "controlProductId" uuid,
        "isSystem" boolean NOT NULL DEFAULT false,
        "systemKey" character varying(60),
        "isActive" boolean NOT NULL DEFAULT true,
        CONSTRAINT "PK_gl_accounts" PRIMARY KEY ("id"),
        CONSTRAINT "FK_gl_accounts_group" FOREIGN KEY ("groupId")
          REFERENCES "gl_groups"("id") ON DELETE RESTRICT
      )`);
    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_GL_ACCOUNT_CODE_PER_BANK"
      ON "gl_accounts" ("bankId", "code") WHERE "deleted_at" IS NULL`);
    // Posting rules find heads by systemKey, so it must resolve to exactly
    // one head per bank or a rule becomes ambiguous at runtime.
    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_GL_ACCOUNT_SYSTEM_KEY_PER_BANK"
      ON "gl_accounts" ("bankId", "systemKey")
      WHERE "systemKey" IS NOT NULL AND "deleted_at" IS NULL`);
    // A given account type may roll up to only one control head, otherwise
    // the reconciliation has two answers for the same balance.
    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_GL_CONTROL_TYPE_PER_BANK"
      ON "gl_accounts" ("bankId", "controlAccountType")
      WHERE "controlAccountType" IS NOT NULL
        AND "controlProductId" IS NULL AND "deleted_at" IS NULL`);
    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_GL_CONTROL_PRODUCT_PER_BANK"
      ON "gl_accounts" ("bankId", "controlProductId")
      WHERE "controlProductId" IS NOT NULL AND "deleted_at" IS NULL`);
    await queryRunner.query(`CREATE INDEX "IDX_gl_accounts_bank" ON "gl_accounts" ("bankId")`);
    await queryRunner.query(`CREATE INDEX "IDX_gl_accounts_group" ON "gl_accounts" ("groupId")`);

    // ── Journal ──────────────────────────────────────────────────────────
    await queryRunner.query(`
      CREATE TABLE "journal_entries" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_by" uuid, "updated_by" uuid, "deleted_by" uuid,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP WITH TIME ZONE,
        "version" integer NOT NULL DEFAULT 1,
        "bankId" uuid NOT NULL,
        "branchId" uuid,
        "entryNumber" character varying(30),
        "docNo" integer,
        "entryDate" date NOT NULL,
        "voucherType" character varying(20) NOT NULL DEFAULT 'JOURNAL',
        "source" character varying(20) NOT NULL DEFAULT 'AUTO',
        "sourceType" character varying(60),
        "sourceId" uuid,
        "transactionId" uuid,
        "narration" character varying(300),
        "narrationKn" character varying(400),
        "totalAmount" numeric(18,2) NOT NULL DEFAULT 0,
        "reversalOfEntryId" uuid,
        "isReversed" boolean NOT NULL DEFAULT false,
        "reversalReason" character varying(300),
        CONSTRAINT "PK_journal_entries" PRIMARY KEY ("id")
      )`);
    await queryRunner.query(`CREATE INDEX "IDX_je_bank" ON "journal_entries" ("bankId")`);
    await queryRunner.query(`CREATE INDEX "IDX_je_branch" ON "journal_entries" ("branchId")`);
    // The Day Book, Trial Balance and Balance Sheet are all "everything for
    // this bank up to / within these dates", so this composite is the index
    // every report leans on.
    await queryRunner.query(`CREATE INDEX "IDX_je_bank_date" ON "journal_entries" ("bankId", "entryDate")`);
    await queryRunner.query(`CREATE INDEX "IDX_je_txn" ON "journal_entries" ("transactionId")`);
    await queryRunner.query(`CREATE INDEX "IDX_je_source" ON "journal_entries" ("sourceType", "sourceId")`);
    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_JE_NUMBER_PER_BANK"
      ON "journal_entries" ("bankId", "entryNumber")
      WHERE "entryNumber" IS NOT NULL AND "deleted_at" IS NULL`);

    await queryRunner.query(`
      CREATE TABLE "journal_lines" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_by" uuid, "updated_by" uuid, "deleted_by" uuid,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP WITH TIME ZONE,
        "version" integer NOT NULL DEFAULT 1,
        "bankId" uuid NOT NULL,
        "entryId" uuid NOT NULL,
        "glAccountId" uuid NOT NULL,
        "debit" numeric(18,2) NOT NULL DEFAULT 0,
        "credit" numeric(18,2) NOT NULL DEFAULT 0,
        "accountId" uuid,
        "particular" character varying(250),
        "remarks" character varying(300),
        "lineOrder" integer NOT NULL DEFAULT 0,
        CONSTRAINT "PK_journal_lines" PRIMARY KEY ("id"),
        CONSTRAINT "FK_jl_entry" FOREIGN KEY ("entryId")
          REFERENCES "journal_entries"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_jl_gl_account" FOREIGN KEY ("glAccountId")
          REFERENCES "gl_accounts"("id") ON DELETE RESTRICT,
        -- A line is one side or the other, never both and never neither.
        -- Without this, "debits equal credits" can be satisfied by two lines
        -- that are each internally nonsense.
        CONSTRAINT "CHK_jl_one_sided" CHECK (
          ("debit" >= 0 AND "credit" >= 0)
          AND (("debit" > 0 AND "credit" = 0) OR ("credit" > 0 AND "debit" = 0))
        )
      )`);
    await queryRunner.query(`CREATE INDEX "IDX_jl_bank" ON "journal_lines" ("bankId")`);
    await queryRunner.query(`CREATE INDEX "IDX_jl_entry" ON "journal_lines" ("entryId")`);
    await queryRunner.query(`CREATE INDEX "IDX_jl_gl" ON "journal_lines" ("glAccountId")`);
    await queryRunner.query(`CREATE INDEX "IDX_jl_account" ON "journal_lines" ("accountId")`);
    // Ledger Summary / Details and the Trial Balance all read "this head,
    // these dates" — the join back to the entry for its date is the hot path.
    await queryRunner.query(`CREATE INDEX "IDX_jl_gl_entry" ON "journal_lines" ("glAccountId", "entryId")`);

    // ── Balanced or rejected, in the database ────────────────────────────
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION assert_journal_entry_balanced()
      RETURNS TRIGGER AS $$
      DECLARE
        v_entry uuid;
        v_debit numeric(18,2);
        v_credit numeric(18,2);
        v_lines integer;
      BEGIN
        v_entry := COALESCE(NEW."entryId", OLD."entryId");

        SELECT COALESCE(SUM("debit"), 0), COALESCE(SUM("credit"), 0), COUNT(*)
          INTO v_debit, v_credit, v_lines
        FROM "journal_lines"
        WHERE "entryId" = v_entry AND "deleted_at" IS NULL;

        -- An entry whose lines were all removed is not an unbalanced entry,
        -- it is an absent one; the header is cleaned up by its own cascade.
        IF v_lines = 0 THEN
          RETURN NULL;
        END IF;

        IF v_debit <> v_credit THEN
          RAISE EXCEPTION
            'Journal entry % is out of balance: debits %, credits %',
            v_entry, v_debit, v_credit
            USING ERRCODE = 'check_violation';
        END IF;

        RETURN NULL;
      END;
      $$ LANGUAGE plpgsql;
    `);
    // DEFERRABLE INITIALLY DEFERRED is the whole point: lines are inserted
    // one at a time, so the entry is transiently unbalanced by design. The
    // check fires once, at COMMIT.
    await queryRunner.query(`
      CREATE CONSTRAINT TRIGGER "TRG_journal_lines_balanced"
      AFTER INSERT OR UPDATE OR DELETE ON "journal_lines"
      DEFERRABLE INITIALLY DEFERRED
      FOR EACH ROW EXECUTE FUNCTION assert_journal_entry_balanced();
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TRIGGER IF EXISTS "TRG_journal_lines_balanced" ON "journal_lines"`);
    await queryRunner.query(`DROP FUNCTION IF EXISTS assert_journal_entry_balanced()`);
    await queryRunner.query(`DROP TABLE IF EXISTS "journal_lines"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "journal_entries"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "gl_accounts"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "gl_groups"`);
  }
}
