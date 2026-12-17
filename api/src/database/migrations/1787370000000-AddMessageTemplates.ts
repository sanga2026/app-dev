import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Messages — email / SMS / WhatsApp wording from the platform and each
 * bank's own, which one each bank sends, what each bank switched off, and a
 * log of what went out (also counted on the bank's bill).
 *
 * message_templates, message_settings: Tier C (platform rows, bankId NULL,
 *   readable by every bank; writable only by a platform session).
 * message_template_defaults, message_preferences: Tier A (a bank's own).
 * message_log: Tier F (written after the request ends).
 */
export class AddMessageTemplates1787370000000 implements MigrationInterface {
  name = 'AddMessageTemplates1787370000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS "message_templates" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "bankId" uuid,
        "code" character varying(80),
        "eventKey" character varying(60) NOT NULL,
        "channel" character varying(10) NOT NULL,
        "language" character varying(5) NOT NULL DEFAULT 'en',
        "name" character varying(150) NOT NULL,
        "subject" character varying(200),
        "body" text NOT NULL,
        "providerTemplateId" character varying(120),
        "isDefault" boolean NOT NULL DEFAULT false,
        "isActive" boolean NOT NULL DEFAULT true,
        "copiedFromId" uuid,
        "createdById" uuid,
        "updatedById" uuid,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_message_templates" PRIMARY KEY ("id"),
        CONSTRAINT "FK_message_templates_bank" FOREIGN KEY ("bankId") REFERENCES "banks"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_message_templates_copied_from" FOREIGN KEY ("copiedFromId") REFERENCES "message_templates"("id") ON DELETE SET NULL,
        CONSTRAINT "CHK_message_templates_channel" CHECK ("channel" IN ('EMAIL','SMS','WHATSAPP'))
      )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_message_templates_bank_event" ON "message_templates" ("bankId", "eventKey", "channel")`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "UQ_message_templates_standard_code" ON "message_templates" ("code") WHERE "bankId" IS NULL AND "code" IS NOT NULL`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "UQ_message_templates_platform_default" ON "message_templates" ("eventKey", "channel", "language") WHERE "bankId" IS NULL AND "isDefault"`);

    await q.query(`
      CREATE TABLE IF NOT EXISTS "message_template_defaults" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "bankId" uuid NOT NULL,
        "eventKey" character varying(60) NOT NULL,
        "channel" character varying(10) NOT NULL,
        "language" character varying(5) NOT NULL,
        "templateId" uuid NOT NULL,
        "updatedById" uuid,
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_message_template_defaults" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_message_template_defaults_choice" UNIQUE ("bankId", "eventKey", "channel", "language"),
        CONSTRAINT "FK_message_template_defaults_bank" FOREIGN KEY ("bankId") REFERENCES "banks"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_message_template_defaults_template" FOREIGN KEY ("templateId") REFERENCES "message_templates"("id") ON DELETE RESTRICT
      )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_message_template_defaults_template" ON "message_template_defaults" ("templateId")`);

    await q.query(`
      CREATE TABLE IF NOT EXISTS "message_settings" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "bankId" uuid,
        "eventKey" character varying(60) NOT NULL,
        "channel" character varying(10) NOT NULL,
        "enabled" boolean NOT NULL,
        "updatedById" uuid,
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_message_settings" PRIMARY KEY ("id"),
        CONSTRAINT "FK_message_settings_bank" FOREIGN KEY ("bankId") REFERENCES "banks"("id") ON DELETE CASCADE
      )`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "UQ_message_settings_bank" ON "message_settings" ("bankId", "eventKey", "channel") WHERE "bankId" IS NOT NULL`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "UQ_message_settings_platform" ON "message_settings" ("eventKey", "channel") WHERE "bankId" IS NULL`);

    await q.query(`
      CREATE TABLE IF NOT EXISTS "message_preferences" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "bankId" uuid NOT NULL,
        "language" character varying(6) NOT NULL DEFAULT 'BRANCH',
        "senderName" character varying(120),
        "accentColor" character varying(7),
        "emailFooter" character varying(300),
        "updatedById" uuid,
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_message_preferences" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_message_preferences_bank" UNIQUE ("bankId"),
        CONSTRAINT "FK_message_preferences_bank" FOREIGN KEY ("bankId") REFERENCES "banks"("id") ON DELETE CASCADE
      )`);

    await q.query(`
      CREATE TABLE IF NOT EXISTS "message_log" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "bankId" uuid,
        "branchId" uuid,
        "eventKey" character varying(60) NOT NULL,
        "channel" character varying(10) NOT NULL,
        "recipient" character varying(120),
        "language" character varying(5),
        "templateId" uuid,
        "status" character varying(10) NOT NULL,
        "reason" character varying(300),
        "parts" integer NOT NULL DEFAULT 1,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "sentAt" TIMESTAMP WITH TIME ZONE,
        CONSTRAINT "PK_message_log" PRIMARY KEY ("id")
      )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_message_log_bank_created" ON "message_log" ("bankId", "created_at")`);

    // A message kept for sending again remembers its log row.
    await q.query(`ALTER TABLE "outbound_messages" ADD COLUMN IF NOT EXISTS "messageLogId" uuid`);

    // Messages on the bill: included per month, then a price each.
    for (const table of ['subscription_plans', 'bank_subscriptions']) {
      await q.query(`ALTER TABLE "${table}" ADD COLUMN IF NOT EXISTS "includedSmsPerMonth" integer NOT NULL DEFAULT 0`);
      await q.query(`ALTER TABLE "${table}" ADD COLUMN IF NOT EXISTS "includedWhatsappPerMonth" integer NOT NULL DEFAULT 0`);
      await q.query(`ALTER TABLE "${table}" ADD COLUMN IF NOT EXISTS "includedEmailsPerMonth" integer NOT NULL DEFAULT 0`);
      await q.query(`ALTER TABLE "${table}" ADD COLUMN IF NOT EXISTS "pricePerSms" numeric(12,4) NOT NULL DEFAULT 0`);
      await q.query(`ALTER TABLE "${table}" ADD COLUMN IF NOT EXISTS "pricePerWhatsapp" numeric(12,4) NOT NULL DEFAULT 0`);
      await q.query(`ALTER TABLE "${table}" ADD COLUMN IF NOT EXISTS "pricePerEmail" numeric(12,4) NOT NULL DEFAULT 0`);
    }

    // Starting prices for the delivered plans (the Platform Owner changes
    // them on the Plans page). Email stays free; custom plans are
    // negotiated, so they are left at zero. Existing subscriptions keep the
    // prices they were signed at (zero) until their plan is changed.
    const starting: [string, number, number, number, number][] = [
      // code, SMS included, price per SMS part, WhatsApp included, price each
      ['PAYG', 0, 0.3, 0, 1.0],
      ['BRONZE', 250, 0.28, 50, 0.95],
      ['SILVER', 500, 0.25, 100, 0.9],
      ['GOLD', 2000, 0.22, 500, 0.85],
      ['PLATINUM', 10000, 0.2, 2000, 0.8],
    ];
    for (const [code, smsIncl, smsPrice, waIncl, waPrice] of starting) {
      await q.query(
        `UPDATE "subscription_plans" SET "includedSmsPerMonth" = $2, "pricePerSms" = $3, "includedWhatsappPerMonth" = $4, "pricePerWhatsapp" = $5
          WHERE code = $1 AND "pricePerSms" = 0 AND "pricePerWhatsapp" = 0 AND "includedSmsPerMonth" = 0`,
        [code, smsIncl, smsPrice, waIncl, waPrice],
      );
    }

    const bankMatch = `"bankId"::text = NULLIF(current_setting('app.current_bank_id', true), '')`;
    const platformScope = `current_setting('app.platform_scope', true) = 'on'`;
    const tierC: [string, string] = [`(${platformScope}) OR ("bankId" IS NULL) OR (${bankMatch})`, `(${platformScope}) OR (${bankMatch})`];
    for (const [table, using, check] of [
      ['message_templates', ...tierC],
      ['message_settings', ...tierC],
      ['message_template_defaults', bankMatch, bankMatch],
      ['message_preferences', bankMatch, bankMatch],
    ]) {
      await q.query(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`);
      await q.query(`ALTER TABLE "${table}" FORCE ROW LEVEL SECURITY`);
      await q.query(`DROP POLICY IF EXISTS "tenant_isolation" ON "${table}"`);
      await q.query(`CREATE POLICY "tenant_isolation" ON "${table}" USING (${using}) WITH CHECK (${check})`);
    }
  }

  public async down(q: QueryRunner): Promise<void> {
    for (const table of ['subscription_plans', 'bank_subscriptions']) {
      for (const col of ['includedSmsPerMonth', 'includedWhatsappPerMonth', 'includedEmailsPerMonth', 'pricePerSms', 'pricePerWhatsapp', 'pricePerEmail']) {
        await q.query(`ALTER TABLE "${table}" DROP COLUMN IF EXISTS "${col}"`);
      }
    }
    await q.query(`ALTER TABLE "outbound_messages" DROP COLUMN IF EXISTS "messageLogId"`);
    await q.query(`DROP TABLE IF EXISTS "message_log"`);
    await q.query(`DROP TABLE IF EXISTS "message_preferences"`);
    await q.query(`DROP TABLE IF EXISTS "message_settings"`);
    await q.query(`DROP TABLE IF EXISTS "message_template_defaults"`);
    await q.query(`DROP TABLE IF EXISTS "message_templates"`);
  }
}
