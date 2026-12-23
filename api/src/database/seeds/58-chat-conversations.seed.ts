import { AppDataSource } from '../../config/data-source';

/**
 * Moves one-to-one chat messages written before teams existed into
 * conversations (chat_conversations + members). Safe to re-run: only
 * messages with no conversationId are touched. Seeds connect as the owner
 * role, so row-level security does not hide any bank's rows here.
 */
export async function seedChatConversations() {
  const pairs: { bankId: string | null; a: string; b: string }[] = await AppDataSource.query(`
    SELECT DISTINCT "bankId",
      LEAST("senderId"::text, "recipientId"::text) a,
      GREATEST("senderId"::text, "recipientId"::text) b
    FROM chat_messages
    WHERE "conversationId" IS NULL AND "recipientId" IS NOT NULL`);
  let made = 0;
  let moved = 0;
  for (const p of pairs) {
    const key = `${p.a}:${p.b}`;
    let [conv] = await AppDataSource.query(`SELECT id FROM chat_conversations WHERE "directKey" = $1`, [key]);
    if (!conv) {
      [conv] = await AppDataSource.query(
        `INSERT INTO chat_conversations (kind, "bankId", "directKey", "createdById") VALUES ('DIRECT', $1, $2, $3) RETURNING id`,
        [p.bankId, key, p.a],
      );
      made++;
    }
    for (const u of [p.a, p.b]) {
      await AppDataSource.query(
        `INSERT INTO chat_conversation_members ("conversationId", "userId", "bankId", role)
         SELECT $1, $2, $3, 'MEMBER' WHERE EXISTS (SELECT 1 FROM users WHERE id = $2)
         ON CONFLICT ("conversationId", "userId") DO NOTHING`,
        [conv.id, u, p.bankId],
      );
    }
    const r = await AppDataSource.query(
      `UPDATE chat_messages SET "conversationId" = $1
        WHERE "conversationId" IS NULL
          AND LEAST("senderId"::text, "recipientId"::text) = $2 AND GREATEST("senderId"::text, "recipientId"::text) = $3`,
      [conv.id, p.a, p.b],
    );
    moved += Array.isArray(r) ? Number(r[1] ?? 0) : 0;
    // Each member's read point: their newest message they have read or sent.
    await AppDataSource.query(
      `UPDATE chat_conversation_members mb SET "lastReadAt" = x.t FROM (
         SELECT u.id uid, MAX(m.created_at) t FROM (SELECT $2::uuid id UNION SELECT $3::uuid) u
         JOIN chat_messages m ON m."conversationId" = $1
          AND (m."senderId" = u.id OR (m."recipientId" = u.id AND m."readAt" IS NOT NULL))
         GROUP BY u.id) x
       WHERE mb."conversationId" = $1 AND mb."userId" = x.uid AND mb."lastReadAt" IS NULL`,
      [conv.id, p.a, p.b],
    );
    await AppDataSource.query(
      `UPDATE chat_conversations SET "lastMessageAt" = (SELECT MAX(created_at) FROM chat_messages WHERE "conversationId" = $1) WHERE id = $1`,
      [conv.id],
    );
  }
  console.log(`✅ Chat conversations: ${made} new, ${pairs.length} pair(s) checked, ${moved} message(s) moved`);
}
