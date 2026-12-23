import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Chat v2: conversations (one-to-one and teams), members, replies, forwards,
 * and chat with the platform support team. See docs/chat.md.
 *
 * - chat_conversations / chat_conversation_members hold names and ids only
 *   (no message text): readable by the row's own bank, or by the platform.
 *   bankId NULL = a platform-only conversation.
 * - chat_messages stays strict: only its own bank reads it; a platform member
 *   reaches a bank conversation's messages only after the server has checked
 *   membership (it sets that one bank for the call). bankId NULL messages
 *   (platform-only conversations) are readable by the platform only.
 *
 * Existing one-to-one messages are moved into conversations by the seed
 * (data backfills under FORCE RLS belong in the seed, not here).
 */
export class ChatTeams1787540000000 implements MigrationInterface {
  name = 'ChatTeams1787540000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE IF NOT EXISTS chat_conversations (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      kind varchar(10) NOT NULL,
      "bankId" uuid NULL,
      name varchar(80) NULL,
      description varchar(255) NULL,
      "ownerId" uuid NULL,
      "directKey" varchar(80) NULL,
      "lastMessageAt" timestamptz NULL,
      "createdById" uuid NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "UQ_chat_conversations_direct" ON chat_conversations ("directKey") WHERE "directKey" IS NOT NULL`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_chat_conversations_bank" ON chat_conversations ("bankId")`);

    await q.query(`CREATE TABLE IF NOT EXISTS chat_conversation_members (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      "conversationId" uuid NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
      "userId" uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      "bankId" uuid NULL,
      role varchar(10) NOT NULL DEFAULT 'MEMBER',
      "lastReadAt" timestamptz NULL,
      "addedById" uuid NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    )`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "UQ_chat_members_conv_user" ON chat_conversation_members ("conversationId", "userId")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_chat_members_user" ON chat_conversation_members ("userId")`);

    await q.query(`ALTER TABLE chat_messages
      ADD COLUMN IF NOT EXISTS "conversationId" uuid NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
      ADD COLUMN IF NOT EXISTS "replyToId" uuid NULL,
      ADD COLUMN IF NOT EXISTS "forwardedFromId" uuid NULL,
      ADD COLUMN IF NOT EXISTS "eventType" varchar(20) NULL,
      ADD COLUMN IF NOT EXISTS "eventData" jsonb NULL`);
    await q.query(`ALTER TABLE chat_messages ALTER COLUMN "recipientId" DROP NOT NULL`);
    await q.query(`ALTER TABLE chat_messages ALTER COLUMN "bankId" DROP NOT NULL`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_chat_messages_conv_created" ON chat_messages ("conversationId", created_at DESC)`);

    const bankMatch = `"bankId"::text = NULLIF(current_setting('app.current_bank_id', true), '')`;
    const platformScope = `current_setting('app.platform_scope', true) = 'on'`;
    for (const t of ['chat_conversations', 'chat_conversation_members']) {
      await q.query(`ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY`);
      await q.query(`ALTER TABLE ${t} FORCE ROW LEVEL SECURITY`);
      await q.query(`DROP POLICY IF EXISTS "tenant_isolation" ON ${t}`);
      await q.query(`CREATE POLICY "tenant_isolation" ON ${t}
        USING ((${platformScope}) OR (${bankMatch})) WITH CHECK ((${platformScope}) OR (${bankMatch}))`);
    }
    // Messages: own bank only, plus platform-only conversations for the platform.
    const platformOnly = `("bankId" IS NULL AND ${platformScope})`;
    await q.query(`DROP POLICY IF EXISTS "tenant_isolation" ON chat_messages`);
    await q.query(`CREATE POLICY "tenant_isolation" ON chat_messages
      USING ((${bankMatch}) OR ${platformOnly}) WITH CHECK ((${bankMatch}) OR ${platformOnly})`);
  }

  public async down(q: QueryRunner): Promise<void> {
    const bankMatch = `"bankId"::text = NULLIF(current_setting('app.current_bank_id', true), '')`;
    await q.query(`DROP POLICY IF EXISTS "tenant_isolation" ON chat_messages`);
    await q.query(`CREATE POLICY "tenant_isolation" ON chat_messages USING (${bankMatch}) WITH CHECK (${bankMatch})`);
    await q.query(`ALTER TABLE chat_messages DROP COLUMN IF EXISTS "conversationId", DROP COLUMN IF EXISTS "replyToId",
      DROP COLUMN IF EXISTS "forwardedFromId", DROP COLUMN IF EXISTS "eventType", DROP COLUMN IF EXISTS "eventData"`);
    await q.query(`DROP TABLE IF EXISTS chat_conversation_members`);
    await q.query(`DROP TABLE IF EXISTS chat_conversations`);
  }
}
