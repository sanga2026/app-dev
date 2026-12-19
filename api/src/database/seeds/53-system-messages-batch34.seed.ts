import { AppDataSource } from '../../config/data-source';
import { SystemMessageEntity } from '../../modules/system-messages/entities/system-message.entity';

/** Thirty-fourth batch — profile edits and plan message terms. Same pattern as 1-33. */
const T = (en: string, kn: string, hi: string) => ({ en, kn, hi });
const MESSAGES: { code: string; category: string; texts: Record<string, string> }[] = [
  { code: 'BRANCHES.DUPLICATE_IFSC', category: 'BRANCHES', texts: T("IFSC '{value}' is already used by another branch.", "IFSC '{value}' ಅನ್ನು ಈಗಾಗಲೇ ಇನ್ನೊಂದು ಶಾಖೆ ಬಳಸುತ್ತಿದೆ.", "IFSC '{value}' पहले से किसी दूसरी शाखा में उपयोग हो रहा है।") },
  { code: 'SUBSCRIPTION_PLANS.UPDATED_WITH_MESSAGES', category: 'SUBSCRIPTION_PLANS', texts: T("Plan '{name}' updated. The new message prices now apply to {count} bank(s) on this plan, from their current bill period.", "'{name}' ಯೋಜನೆ ನವೀಕರಿಸಲಾಗಿದೆ. ಹೊಸ ಸಂದೇಶ ಬೆಲೆಗಳು ಈ ಯೋಜನೆಯ {count} ಬ್ಯಾಂಕ್‌ಗಳಿಗೆ ಅವರ ಈಗಿನ ಬಿಲ್ ಅವಧಿಯಿಂದ ಅನ್ವಯಿಸುತ್ತವೆ.", "योजना '{name}' अपडेट की गई। नई संदेश दरें अब इस योजना के {count} बैंकों पर उनकी मौजूदा बिल अवधि से लागू हैं।") },
];

export async function seedSystemMessagesBatch34() {
  const repo = AppDataSource.getRepository(SystemMessageEntity);
  let created = 0;
  for (const m of MESSAGES) {
    const exists = await repo.findOne({ where: { code: m.code } });
    if (!exists) {
      const row = await repo
        .createQueryBuilder('m')
        .select('MAX(m.messageNumber)', 'max')
        .where('m.category = :category', { category: m.category })
        .getRawOne<{ max: number | null }>();
      await repo.save(repo.create({ ...m, messageNumber: (row?.max ?? 0) + 1, isSystem: false }));
      created++;
    }
  }
  console.log(`✅ System messages batch 34 seeded (${created} new, ${MESSAGES.length - created} already present)`);
}
