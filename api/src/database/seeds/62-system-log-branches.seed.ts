import { AppDataSource } from '../../config/data-source';
import { SystemMessageEntity } from '../../modules/system-messages/entities/system-message.entity';

/** Messages added in the 24 Dec 2026 round (locks, sign-in on new devices). */
const MESSAGES = [
  { code: 'RECORD_LOCKS.TAKEN_BACK', category: 'RECORD_LOCKS',
    texts: {
      en: '{byName} unlocked this record. Changes you have not saved yet cannot be saved; open the record again to keep editing.',
      kn: '{byName} ಈ ದಾಖಲೆಯನ್ನು ಅನ್‌ಲಾಕ್ ಮಾಡಿದ್ದಾರೆ. ಉಳಿಸದ ಬದಲಾವಣೆಗಳನ್ನು ಉಳಿಸಲಾಗುವುದಿಲ್ಲ; ತಿದ್ದುವುದನ್ನು ಮುಂದುವರಿಸಲು ದಾಖಲೆಯನ್ನು ಮತ್ತೆ ತೆರೆಯಿರಿ.',
      hi: '{byName} ने यह रिकॉर्ड अनलॉक कर दिया। बिना सहेजे बदलाव सहेजे नहीं जा सकते; संपादन जारी रखने के लिए रिकॉर्ड फिर से खोलें।',
    } },
];

/**
 * System Logs by branch (2026-12-24). Logs written by the server's own checks
 * named the staff member but only their bank, so branch staff's problems were
 * missing from their branch and listed as head-office entries. This puts each
 * such log on the staff member's branch. Safe to run again.
 */
export async function seedSystemLogBranches() {
  const rows = await AppDataSource.query(`
    UPDATE system_logs l
       SET "branchId" = u."branchId", "bankId" = u."bankId"
      FROM users u
     WHERE u.id = l."userId"
       AND u."branchId" IS NOT NULL
       AND l."branchId" IS NULL
       AND (l."bankId" IS NULL OR l."bankId" = u."bankId")
    RETURNING l.id`);
  const n = Array.isArray(rows?.[0]) ? rows[0].length : rows.length;
  console.log(`   System logs: ${n} put on their staff member's branch.`);

  const repo = AppDataSource.getRepository(SystemMessageEntity);
  for (const m of MESSAGES) {
    const old = await repo.findOne({ where: { code: m.code } });
    if (old) { await repo.update(old.id, { texts: m.texts } as any); continue; }
    const row = await repo.createQueryBuilder('m').select('MAX(m.messageNumber)', 'max')
      .where('m.category = :category', { category: m.category }).getRawOne<{ max: number | null }>();
    await repo.save(repo.create({ ...m, messageNumber: (row?.max ?? 0) + 1, isSystem: false }));
  }
}
