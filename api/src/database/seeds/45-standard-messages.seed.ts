import { AppDataSource } from '../../config/data-source';
import { EVENT_BY_KEY, MESSAGE_EVENTS } from '../../modules/message-templates/message-catalog';
import { STANDARD_MESSAGES } from './45-standard-messages.data';

const LANG_NAME: Record<string, string> = { en: 'English', kn: 'Kannada', hi: 'Hindi' };
const CHANNEL_NAME: Record<string, string> = { EMAIL: 'email', SMS: 'SMS', WHATSAPP: 'WhatsApp' };

/**
 * Messages delivered with the platform (bankId NULL, with a code): every
 * message, by email, SMS and WhatsApp, in English, Kannada and Hindi.
 *
 * Their wording belongs to the platform release, so a re-run brings it up to
 * date; what the Platform Owner sets on them — the SMS/WhatsApp provider's
 * template id and on/off — is kept.
 */
export async function seedStandardMessages() {
  await AppDataSource.query(`SELECT set_config('app.platform_scope', 'on', false)`);
  let added = 0;
  let updated = 0;
  for (const event of MESSAGE_EVENTS.filter((e) => !e.channels)) {
    const texts = STANDARD_MESSAGES[event.key];
    if (!texts) {
      console.warn(`⚠️  No standard wording for message ${event.key}`);
      continue;
    }
    for (const lang of ['en', 'kn', 'hi'] as const) {
      const t = texts[lang];
      for (const channel of ['EMAIL', 'SMS', 'WHATSAPP'] as const) {
        const code = `STD_${event.key}_${channel}_${lang}`;
        const name = `${EVENT_BY_KEY[event.key].label} — ${CHANNEL_NAME[channel]} (${LANG_NAME[lang]})`;
        const subject = channel === 'EMAIL' ? t.subject : null;
        const body = channel === 'EMAIL' ? t.email : channel === 'SMS' ? t.sms : (t.whatsapp ?? t.sms);
        const [found] = await AppDataSource.query(`SELECT id FROM message_templates WHERE code = $1 AND "bankId" IS NULL`, [code]);
        if (found) {
          await AppDataSource.query(
            `UPDATE message_templates SET name = $2, subject = $3, body = $4, "eventKey" = $5, channel = $6, language = $7, updated_at = now()
             WHERE id = $1 AND (name IS DISTINCT FROM $2 OR subject IS DISTINCT FROM $3 OR body IS DISTINCT FROM $4)`,
            [found.id, name, subject, body, event.key, channel, lang],
          ).then((r: any) => { if (r?.[1] > 0) updated++; });
          continue;
        }
        const [hasDefault] = await AppDataSource.query(
          `SELECT 1 FROM message_templates WHERE "bankId" IS NULL AND "eventKey" = $1 AND channel = $2 AND language = $3 AND "isDefault"`,
          [event.key, channel, lang],
        );
        await AppDataSource.query(
          `INSERT INTO message_templates ("bankId", code, "eventKey", channel, language, name, subject, body, "isDefault", "isActive")
           VALUES (NULL, $1, $2, $3, $4, $5, $6, $7, $8, true)`,
          [code, event.key, channel, lang, name, subject, body, !hasDefault],
        );
        added++;
      }
    }
  }
  console.log(`✅ Standard messages: ${added} added, ${updated} brought up to date`);
}
