import { MigrationInterface, QueryRunner } from 'typeorm';

/** In-app alerts join the Communication page as a fourth channel (IN_APP). */
export class InAppMessageChannel1787420000000 implements MigrationInterface {
  name = 'InAppMessageChannel1787420000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE message_templates DROP CONSTRAINT IF EXISTS "CHK_message_templates_channel"`);
    await q.query(`ALTER TABLE message_templates ADD CONSTRAINT "CHK_message_templates_channel" CHECK (channel IN ('EMAIL', 'SMS', 'WHATSAPP', 'IN_APP'))`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DELETE FROM message_template_defaults WHERE channel = 'IN_APP'`);
    await q.query(`DELETE FROM message_settings WHERE channel = 'IN_APP'`);
    await q.query(`DELETE FROM message_templates WHERE channel = 'IN_APP'`);
    await q.query(`ALTER TABLE message_templates DROP CONSTRAINT IF EXISTS "CHK_message_templates_channel"`);
    await q.query(`ALTER TABLE message_templates ADD CONSTRAINT "CHK_message_templates_channel" CHECK (channel IN ('EMAIL', 'SMS', 'WHATSAPP'))`);
  }
}
