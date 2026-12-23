import { AppDataSource } from '../../config/data-source';
import { SystemMessageEntity } from '../../modules/system-messages/entities/system-message.entity';

/** Thirty-fifth batch — custom fields on accounts, loans and staff users. Same pattern as 1-34. */
const T = (en: string, kn: string, hi: string) => ({ en, kn, hi });
const MESSAGES: { code: string; category: string; texts: Record<string, string> }[] = [
  { code: 'CUSTOM_FIELDS.IN_USE', category: 'CUSTOM_FIELDS', texts: T("Custom field '{key}' can't be deleted: {count} record(s) still hold a value for it. Switch it off instead if it shouldn't be collected any more.", "'{key}' ಕಸ್ಟಮ್ ಕ್ಷೇತ್ರವನ್ನು ಅಳಿಸಲು ಆಗುವುದಿಲ್ಲ: {count} ದಾಖಲೆಗಳಲ್ಲಿ ಇದಕ್ಕೆ ಇನ್ನೂ ಮೌಲ್ಯವಿದೆ. ಇನ್ನು ಸಂಗ್ರಹಿಸಬೇಕಿಲ್ಲದಿದ್ದರೆ ಬದಲಿಗೆ ಇದನ್ನು ಆಫ್ ಮಾಡಿ.", "कस्टम फ़ील्ड '{key}' हटाया नहीं जा सकता: {count} रिकॉर्ड में इसका मान अभी भी है। अगर इसे अब नहीं भरना है तो इसकी जगह इसे बंद करें।") },
  { code: 'CUSTOM_FIELDS.TOO_LONG', category: 'CUSTOM_FIELDS', texts: T("Custom field '{label}' can be at most {max} characters.", "ಕಸ್ಟಮ್ ಕ್ಷೇತ್ರ '{label}' ಗರಿಷ್ಠ {max} ಅಕ್ಷರಗಳಿರಬಹುದು.", "कस्टम फ़ील्ड '{label}' में अधिकतम {max} अक्षर हो सकते हैं।") },
  { code: 'CUSTOM_FIELDS.MUST_BE_EMAIL', category: 'CUSTOM_FIELDS', texts: T("Custom field '{label}' must be a valid email address.", "ಕಸ್ಟಮ್ ಕ್ಷೇತ್ರ '{label}' ಸರಿಯಾದ ಇಮೇಲ್ ವಿಳಾಸವಾಗಿರಬೇಕು.", "कस्टम फ़ील्ड '{label}' एक सही ईमेल पता होना चाहिए।") },
  { code: 'CUSTOM_FIELDS.MUST_BE_PHONE', category: 'CUSTOM_FIELDS', texts: T("Custom field '{label}' must be a valid phone number.", "ಕಸ್ಟಮ್ ಕ್ಷೇತ್ರ '{label}' ಸರಿಯಾದ ಫೋನ್ ಸಂಖ್ಯೆಯಾಗಿರಬೇಕು.", "कस्टम फ़ील्ड '{label}' एक सही फ़ोन नंबर होना चाहिए।") },
  { code: 'USERS.BRANCH_MANAGE_ONLY', category: 'USERS', texts: T("Only your branch manager can change users, and only users of your own branch. Head office and other branches' users can only be viewed.", "ನಿಮ್ಮ ಶಾಖಾ ವ್ಯವಸ್ಥಾಪಕರು ಮಾತ್ರ ಬಳಕೆದಾರರನ್ನು ಬದಲಾಯಿಸಬಹುದು, ಅದೂ ನಿಮ್ಮ ಶಾಖೆಯ ಬಳಕೆದಾರರನ್ನು ಮಾತ್ರ. ಮುಖ್ಯ ಕಚೇರಿ ಮತ್ತು ಇತರ ಶಾಖೆಗಳ ಬಳಕೆದಾರರನ್ನು ನೋಡಲು ಮಾತ್ರ ಸಾಧ್ಯ.", "केवल आपके शाखा प्रबंधक उपयोगकर्ताओं को बदल सकते हैं, और केवल अपनी शाखा के उपयोगकर्ताओं को। मुख्य कार्यालय और दूसरी शाखाओं के उपयोगकर्ता केवल देखे जा सकते हैं।") },
];

export async function seedSystemMessagesBatch35() {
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
  console.log(`✅ System messages batch 35 seeded (${created} new, ${MESSAGES.length - created} already present)`);
}
