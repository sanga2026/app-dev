import { AppDataSource } from '../../config/data-source';
import { SystemMessageEntity } from '../../modules/system-messages/entities/system-message.entity';

/** Thirty-third batch — Help articles. Same pattern as 1-32. */
const T = (en: string, kn: string, hi: string) => ({ en, kn, hi });
const C = 'HELP';
const MESSAGES: { code: string; category: string; texts: Record<string, string> }[] = [
  { code: 'HELP.NOT_FOUND', category: C, texts: T('This help article was not found.', 'ಈ ಸಹಾಯ ಲೇಖನ ಕಂಡುಬಂದಿಲ್ಲ.', 'यह सहायता लेख नहीं मिला।') },
  { code: 'HELP.STANDARD_READ_ONLY', category: C, texts: T('Standard articles are written by the platform. Copy it to write your own version.', 'ಪ್ರಮಾಣಿತ ಲೇಖನಗಳನ್ನು ವೇದಿಕೆ ಬರೆಯುತ್ತದೆ. ನಿಮ್ಮದೇ ಆವೃತ್ತಿ ಬರೆಯಲು ಅದನ್ನು ನಕಲಿಸಿ.', 'मानक लेख प्लेटफ़ॉर्म लिखता है। अपना संस्करण लिखने के लिए इसकी प्रति बनाएँ।') },
  { code: 'HELP.TITLE_REQUIRED', category: C, texts: T('Give the article an English title.', 'ಲೇಖನಕ್ಕೆ ಇಂಗ್ಲಿಷ್ ಶೀರ್ಷಿಕೆ ನೀಡಿ.', 'लेख को अंग्रेज़ी शीर्षक दें।') },
  { code: 'HELP.TOO_LONG', category: C, texts: T('The {field} ({lang}) is longer than {max} characters.', '{field} ({lang}) {max} ಅಕ್ಷರಗಳಿಗಿಂತ ಉದ್ದವಾಗಿದೆ.', '{field} ({lang}) {max} अक्षरों से लंबा है।') },
  { code: 'HELP.SLUG_TAKEN', category: C, texts: T('Another article already uses this web name.', 'ಇನ್ನೊಂದು ಲೇಖನ ಈಗಾಗಲೇ ಈ ವೆಬ್ ಹೆಸರನ್ನು ಬಳಸುತ್ತಿದೆ.', 'एक और लेख पहले से यह वेब नाम उपयोग कर रहा है।') },
];

export async function seedSystemMessagesBatch33() {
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
  console.log(`✅ System messages batch 33 seeded (${created} new, ${MESSAGES.length - created} already present)`);
}
