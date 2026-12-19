import { AppDataSource } from '../../config/data-source';
import { SystemMessageEntity } from '../../modules/system-messages/entities/system-message.entity';
import { INAPP_ALERTS } from '../../modules/message-templates/inapp-catalog';

const LANG_NAME: Record<string, string> = { en: 'English', kn: 'Kannada', hi: 'Hindi' };

/**
 * In-app alerts delivered with the platform: the standard title and text of
 * every bell message in English, Kannada and Hindi (channel IN_APP). Like the
 * other standard messages, a re-run brings the wording up to date; what a bank
 * copied or chose is kept. See inapp-catalog.ts and docs/messages.md.
 */
const T = (en: string, kn: string, hi: string) => ({ en, kn, hi });
const MESSAGES = [
  { code: 'MESSAGES.WRONG_CHANNEL', category: 'MESSAGES', texts: T(
    'This message is not sent on that channel.',
    'ಈ ಸಂದೇಶವನ್ನು ಆ ಮಾಧ್ಯಮದಲ್ಲಿ ಕಳುಹಿಸಲಾಗುವುದಿಲ್ಲ.',
    'यह संदेश उस माध्यम से नहीं भेजा जाता।') },
  { code: 'MESSAGES.TITLE_REQUIRED', category: 'MESSAGES', texts: T(
    'Write the alert title.',
    'ಸೂಚನೆಯ ಶೀರ್ಷಿಕೆ ಬರೆಯಿರಿ.',
    'सूचना का शीर्षक लिखें।') },
  { code: 'MESSAGES.TITLE_TOO_LONG', category: 'MESSAGES', texts: T(
    'The alert title is too long (at most {max} characters).',
    'ಸೂಚನೆಯ ಶೀರ್ಷಿಕೆ ತುಂಬಾ ಉದ್ದವಾಗಿದೆ (ಗರಿಷ್ಠ {max} ಅಕ್ಷರಗಳು).',
    'सूचना का शीर्षक बहुत लंबा है (अधिकतम {max} अक्षर)।') },
];

export async function seedInAppAlerts() {
  await AppDataSource.query(`SELECT set_config('app.platform_scope', 'on', false)`);
  let added = 0;
  let updated = 0;
  for (const a of INAPP_ALERTS) {
    for (const lang of ['en', 'kn', 'hi'] as const) {
      const t = a.text[lang];
      const code = `STD_${a.key}_IN_APP_${lang}`;
      const name = `${a.label} — in-app (${LANG_NAME[lang]})`;
      const [found] = await AppDataSource.query(`SELECT id FROM message_templates WHERE code = $1 AND "bankId" IS NULL`, [code]);
      if (found) {
        const r = await AppDataSource.query(
          `UPDATE message_templates SET name = $2, subject = $3, body = $4, updated_at = now()
           WHERE id = $1 AND (name IS DISTINCT FROM $2 OR subject IS DISTINCT FROM $3 OR body IS DISTINCT FROM $4)`,
          [found.id, name, t.title, t.body],
        );
        if (r?.[1] > 0) updated++;
        continue;
      }
      const [hasDefault] = await AppDataSource.query(
        `SELECT 1 FROM message_templates WHERE "bankId" IS NULL AND "eventKey" = $1 AND channel = 'IN_APP' AND language = $2 AND "isDefault"`,
        [a.key, lang],
      );
      await AppDataSource.query(
        `INSERT INTO message_templates ("bankId", code, "eventKey", channel, language, name, subject, body, "isDefault", "isActive")
         VALUES (NULL, $1, $2, 'IN_APP', $3, $4, $5, $6, $7, true)`,
        [code, a.key, lang, name, t.title, t.body, !hasDefault],
      );
      added++;
    }
  }
  const repo = AppDataSource.getRepository(SystemMessageEntity);
  let created = 0;
  for (const m of MESSAGES) {
    if (await repo.findOne({ where: { code: m.code } })) continue;
    const row = await repo.createQueryBuilder('m').select('MAX(m.messageNumber)', 'max')
      .where('m.category = :category', { category: m.category }).getRawOne<{ max: number | null }>();
    await repo.save(repo.create({ ...m, messageNumber: (row?.max ?? 0) + 1, isSystem: false }));
    created++;
  }
  console.log(`✅ In-app alerts: ${added} templates added, ${updated} brought up to date, ${created} new messages`);
}
