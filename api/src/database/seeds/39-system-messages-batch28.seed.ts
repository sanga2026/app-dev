import { AppDataSource } from '../../config/data-source';
import { SystemMessageEntity } from '../../modules/system-messages/entities/system-message.entity';

/**
 * Twenty-eighth batch — fixes from the end-to-end screen tests in English,
 * Kannada and Hindi (16 Dec 2026). Same pattern as 1-27.
 */
const MESSAGES: {
  code: string;
  category: string;
  texts: Record<string, string>;
  description?: string;
}[] = [
  { code: 'GEOGRAPHY.STATE_NAME_EXISTS', category: 'GEOGRAPHY',
    texts: {
      en: "A state named '{name}' already exists in this country.",
      kn: "'{name}' ಹೆಸರಿನ ರಾಜ್ಯ ಈ ದೇಶದಲ್ಲಿ ಈಗಾಗಲೇ ಇದೆ.",
      hi: "'{name}' नाम का राज्य इस देश में पहले से है।",
    } },
  { code: 'GEOGRAPHY.TOWN_NAME_EXISTS', category: 'GEOGRAPHY',
    texts: {
      en: "A town named '{name}' already exists in this state.",
      kn: "'{name}' ಹೆಸರಿನ ಊರು ಈ ರಾಜ್ಯದಲ್ಲಿ ಈಗಾಗಲೇ ಇದೆ.",
      hi: "'{name}' नाम का शहर इस राज्य में पहले से है।",
    } },
  { code: 'GEOGRAPHY.VILLAGE_NAME_EXISTS', category: 'GEOGRAPHY',
    texts: {
      en: "A village named '{name}' already exists in this town.",
      kn: "'{name}' ಹೆಸರಿನ ಹಳ್ಳಿ ಈ ಊರಿನಲ್ಲಿ ಈಗಾಗಲೇ ಇದೆ.",
      hi: "'{name}' नाम का गाँव इस शहर में पहले से है।",
    } },
];

export async function seedSystemMessagesBatch28() {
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

  console.log(
    `✅ System messages batch 28 seeded (${created} new, ${MESSAGES.length - created} already present)`,
  );
}
