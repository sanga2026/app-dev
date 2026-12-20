import { AppDataSource } from '../../config/data-source';
import { SystemMessageEntity } from '../../modules/system-messages/entities/system-message.entity';
import { DEFAULT_SYSTEM_LOG_CAPTURE, SYSTEM_LOG_CAPTURE_KEY } from '../../modules/system-logs/system-log-capture';

/**
 * System Logs worked like tickets — batch 35 of system messages, the default
 * recording rules, and the one-time status backfill for entries written before
 * the status column existed (resolved → RESOLVED; everything else stays OPEN).
 */
const T = (en: string, kn: string, hi: string) => ({ en, kn, hi });
const MESSAGES: { code: string; category: string; texts: Record<string, string> }[] = [
  { code: 'SYSTEM_LOGS.PLATFORM_ONLY', category: 'SYSTEM_LOGS', texts: T('Only the platform team works on system logs.', 'ಸಿಸ್ಟಂ ಲಾಗ್‌ಗಳ ಮೇಲೆ ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ತಂಡ ಮಾತ್ರ ಕೆಲಸ ಮಾಡುತ್ತದೆ.', 'सिस्टम लॉग पर केवल प्लेटफ़ॉर्म टीम काम करती है।') },
  { code: 'SYSTEM_LOGS.INVALID_STATUS', category: 'SYSTEM_LOGS', texts: T('Unknown status.', 'ತಿಳಿಯದ ಸ್ಥಿತಿ.', 'अज्ञात स्थिति।') },
  { code: 'SYSTEM_LOGS.NOTE_REQUIRED', category: 'SYSTEM_LOGS', texts: T('Write what was done (or why it is ignored) before closing it.', 'ಮುಚ್ಚುವ ಮೊದಲು ಏನು ಮಾಡಲಾಯಿತು (ಅಥವಾ ಏಕೆ ಕಡೆಗಣಿಸಲಾಗಿದೆ) ಎಂದು ಬರೆಯಿರಿ.', 'बंद करने से पहले लिखें कि क्या किया गया (या इसे क्यों अनदेखा किया गया)।') },
  { code: 'SYSTEM_LOGS.NOTE_EMPTY', category: 'SYSTEM_LOGS', texts: T('Write a note first.', 'ಮೊದಲು ಟಿಪ್ಪಣಿ ಬರೆಯಿರಿ.', 'पहले एक टिप्पणी लिखें।') },
  { code: 'SYSTEM_LOGS.ASSIGNEE_NOT_PLATFORM', category: 'SYSTEM_LOGS', texts: T('Assign it to someone on the platform team whose role can work on System Logs.', 'ಸಿಸ್ಟಮ್ ಲಾಗ್‌ಗಳ ಮೇಲೆ ಕೆಲಸ ಮಾಡಲು ಪಾತ್ರ ಅನುಮತಿಸುವ ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ತಂಡದ ಸದಸ್ಯರಿಗೆ ನಿಯೋಜಿಸಿ.', 'इसे प्लेटफ़ॉर्म टीम के ऐसे सदस्य को सौंपें जिसकी भूमिका सिस्टम लॉग पर काम कर सकती है।') },
  { code: 'SYSTEM_LOGS.INVALID_FILTER', category: 'SYSTEM_LOGS', texts: T('Unknown bank or branch filter.', 'ತಿಳಿಯದ ಬ್ಯಾಂಕ್ ಅಥವಾ ಶಾಖೆ ಫಿಲ್ಟರ್.', 'अज्ञात बैंक या शाखा फ़िल्टर।') },
];

export async function seedSystemLogsWorkflow() {
  const repo = AppDataSource.getRepository(SystemMessageEntity);
  let created = 0;
  for (const m of MESSAGES) {
    const exists = await repo.findOne({ where: { code: m.code } });
    if (exists) {
      // Not yet hand-edited (still a seeded row): keep its wording current.
      if (JSON.stringify(exists.texts) !== JSON.stringify(m.texts) && !exists.isSystem) {
        exists.texts = m.texts as any;
        await repo.save(exists);
      }
    } else {
      const row = await repo
        .createQueryBuilder('m')
        .select('MAX(m.messageNumber)', 'max')
        .where('m.category = :category', { category: m.category })
        .getRawOne<{ max: number | null }>();
      await repo.save(repo.create({ ...m, messageNumber: (row?.max ?? 0) + 1, isSystem: false }));
      created++;
    }
  }
  const setting = await AppDataSource.query(`SELECT 1 FROM global_settings WHERE key = $1`, [SYSTEM_LOG_CAPTURE_KEY]);
  if (!setting.length) {
    await AppDataSource.query(
      `INSERT INTO global_settings (key, value, type, description) VALUES ($1, $2, 'json', $3)`,
      [SYSTEM_LOG_CAPTURE_KEY, JSON.stringify(DEFAULT_SYSTEM_LOG_CAPTURE), 'What System Logs records: levels, kinds, routine refusals, and how long repeats are grouped.'],
    );
  }
  // A refused request (4xx) is a Warning, not an Error — the filter writes it
  // that way now; bring older entries into line so the levels mean the same.
  const relabel = await AppDataSource.query(
    `UPDATE system_logs SET severity = 'WARNING'
      WHERE severity = 'ERROR' AND category = 'API_ERROR' AND "statusCode" BETWEEN 400 AND 499
      RETURNING id`,
  );
  const relabelled = Array.isArray(relabel?.[0]) ? relabel[0].length : Array.isArray(relabel) ? relabel.length : 0;
  const back = await AppDataSource.query(
    `UPDATE system_logs SET status = 'RESOLVED' WHERE resolved = true AND status = 'OPEN' RETURNING id`,
  );
  const n = Array.isArray(back?.[0]) ? back[0].length : Array.isArray(back) ? back.length : 0;
  console.log(`✅ System logs: ${created} new messages, recording rules ${setting.length ? 'kept' : 'added'}, ${n} resolved entries marked RESOLVED, ${relabelled} refusals relabelled as Warning`);
}
