import { AppDataSource } from '../../config/data-source';
import { SystemMessageEntity } from '../../modules/system-messages/entities/system-message.entity';

const T = (en: string, kn: string, hi: string) => ({ en, kn, hi });

/** Messages for the bank onboarding checks (25 Dec 2026). */
const MESSAGES = [
  { code: 'BANKS.DUPLICATE_NAME', category: 'BANKS', texts: T(
    "A bank named '{name}' is already on the platform. Use the bank's full registered name, or open the existing bank.",
    "'{name}' ಹೆಸರಿನ ಬ್ಯಾಂಕ್ ಈಗಾಗಲೇ ಪ್ಲಾಟ್‌ಫಾರ್ಮ್‌ನಲ್ಲಿದೆ. ಬ್ಯಾಂಕಿನ ಪೂರ್ಣ ನೋಂದಾಯಿತ ಹೆಸರು ಬಳಸಿ, ಅಥವಾ ಇರುವ ಬ್ಯಾಂಕ್ ತೆರೆಯಿರಿ.",
    "'{name}' नाम का बैंक पहले से प्लेटफ़ॉर्म पर है। बैंक का पूरा पंजीकृत नाम लिखें, या मौजूदा बैंक खोलें।") },
  { code: 'BANKS.DUPLICATE_CIN', category: 'BANKS', texts: T(
    "Registration number (CIN) '{value}' is already linked to another bank.",
    "ನೋಂದಣಿ ಸಂಖ್ಯೆ (CIN) '{value}' ಈಗಾಗಲೇ ಇನ್ನೊಂದು ಬ್ಯಾಂಕಿಗೆ ಜೋಡಿಸಲಾಗಿದೆ.",
    "पंजीकरण संख्या (CIN) '{value}' पहले से किसी दूसरे बैंक से जुड़ी है।") },
  { code: 'BANKS.SHARED_HQ_EMAIL', category: 'BANKS', texts: T(
    'Another bank already uses this head-office email. You can go on if that is intended.',
    'ಈ ಮುಖ್ಯ ಕಚೇರಿ ಇಮೇಲ್ ಅನ್ನು ಇನ್ನೊಂದು ಬ್ಯಾಂಕ್ ಈಗಾಗಲೇ ಬಳಸುತ್ತಿದೆ. ಉದ್ದೇಶಪೂರ್ವಕವಾಗಿದ್ದರೆ ಮುಂದುವರಿಯಬಹುದು.',
    'यह मुख्य कार्यालय ईमेल पहले से कोई दूसरा बैंक उपयोग करता है। यदि ऐसा ही चाहते हैं तो आगे बढ़ सकते हैं।') },
  { code: 'BANKS.PLATFORM_ONLY', category: 'BANKS', texts: T(
    'Only platform staff can do this.',
    'ಇದನ್ನು ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಸಿಬ್ಬಂದಿ ಮಾತ್ರ ಮಾಡಬಹುದು.',
    'यह केवल प्लेटफ़ॉर्म कर्मचारी कर सकते हैं।') },
];

export async function seedBankOnboardingChecks() {
  const repo = AppDataSource.getRepository(SystemMessageEntity);
  for (const m of MESSAGES) {
    const old = await repo.findOne({ where: { code: m.code } });
    if (old) { await repo.update(old.id, { texts: m.texts } as any); continue; }
    const row = await repo.createQueryBuilder('m').select('MAX(m.messageNumber)', 'max')
      .where('m.category = :category', { category: m.category }).getRawOne<{ max: number | null }>();
    await repo.save(repo.create({ ...m, messageNumber: (row?.max ?? 0) + 1, isSystem: false }));
  }
}
