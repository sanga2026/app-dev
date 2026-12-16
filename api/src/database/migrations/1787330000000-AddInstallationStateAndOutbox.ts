import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * On-premise support (docs/on-premise.md):
 *  - installation_state: licence file, first start, update checks, backup
 *    copies — facts about the installation, not a bank (RLS tier D).
 *  - outbound_messages: email/SMS that could not be sent yet, retried until
 *    the internet is back (RLS tier F).
 */
export class AddInstallationStateAndOutbox1787330000000 implements MigrationInterface {
  name = 'AddInstallationStateAndOutbox1787330000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "installation_state" (
        "key" varchar(60) PRIMARY KEY,
        "value" jsonb NOT NULL,
        "updated_at" timestamptz NOT NULL DEFAULT now()
      )`);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "outbound_messages" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "bankId" uuid NULL,
        "userId" uuid NULL,
        "channel" varchar(10) NOT NULL,
        "recipient" varchar(200) NOT NULL,
        "subject" varchar(300) NULL,
        "text" text NOT NULL,
        "html" text NULL,
        "template" jsonb NULL,
        "operation" varchar(100) NOT NULL,
        "status" varchar(10) NOT NULL DEFAULT 'PENDING',
        "attempts" int NOT NULL DEFAULT 0,
        "nextAttemptAt" timestamptz NOT NULL,
        "sentAt" timestamptz NULL,
        "lastError" varchar(500) NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "CHK_outbound_messages_channel" CHECK ("channel" IN ('EMAIL', 'SMS', 'WHATSAPP')),
        CONSTRAINT "CHK_outbound_messages_status" CHECK ("status" IN ('PENDING', 'SENT', 'GAVE_UP'))
      )`);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_outbound_messages_due" ON "outbound_messages" ("status", "nextAttemptAt")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "outbound_messages"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "installation_state"`);
  }
}
