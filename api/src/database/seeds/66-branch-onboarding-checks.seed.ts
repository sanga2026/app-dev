import { AppDataSource } from '../../config/data-source';
import { SystemMessageEntity } from '../../modules/system-messages/entities/system-message.entity';

const T = (en: string, kn: string, hi: string) => ({ en, kn, hi });

/** Messages for the branch onboarding checks (25 Dec 2026). */
const MESSAGES = [
  { code: 'BRANCHES.DUPLICATE_NAME', category: 'BRANCHES', texts: T(
    "This bank already has a branch named '{name}' ({branchCode}). Give the new branch a different name, for example with its town.",
    "ಈ ಬ್ಯಾಂಕಿನಲ್ಲಿ ಈಗಾಗಲೇ '{name}' ({branchCode}) ಹೆಸರಿನ ಶಾಖೆ ಇದೆ. ಹೊಸ ಶಾಖೆಗೆ ಬೇರೆ ಹೆಸರು ನೀಡಿ, ಉದಾಹರಣೆಗೆ ಊರಿನ ಹೆಸರಿನೊಂದಿಗೆ.",
    "इस बैंक में '{name}' ({branchCode}) नाम की शाखा पहले से है। नई शाखा को अलग नाम दें, जैसे उसके कस्बे के नाम के साथ।") },
  { code: 'BRANCHES.DUPLICATE_IFSC', category: 'BRANCHES', texts: T(
    'IFSC {value} is already given to another branch. Check the code on the RBI letter.',
    'IFSC {value} ಈಗಾಗಲೇ ಇನ್ನೊಂದು ಶಾಖೆಗೆ ನೀಡಲಾಗಿದೆ. RBI ಪತ್ರದಲ್ಲಿರುವ ಕೋಡ್ ಪರಿಶೀಲಿಸಿ.',
    'IFSC {value} पहले से किसी दूसरी शाखा को दिया गया है। RBI पत्र पर लिखा कोड जाँचें।') },
  { code: 'BRANCHES.DUPLICATE_MICR', category: 'BRANCHES', texts: T(
    'MICR code {value} is already given to another branch. Check the code printed on the cheque book.',
    'MICR ಕೋಡ್ {value} ಈಗಾಗಲೇ ಇನ್ನೊಂದು ಶಾಖೆಗೆ ನೀಡಲಾಗಿದೆ. ಚೆಕ್ ಪುಸ್ತಕದಲ್ಲಿ ಮುದ್ರಿಸಿದ ಕೋಡ್ ಪರಿಶೀಲಿಸಿ.',
    'MICR कोड {value} पहले से किसी दूसरी शाखा को दिया गया है। चेकबुक पर छपा कोड जाँचें।') },
  { code: 'BRANCHES.ONBOARD_DENIED', category: 'BRANCHES', texts: T(
    'Only head office can onboard branches.',
    'ಶಾಖೆಗಳನ್ನು ಮುಖ್ಯ ಕಚೇರಿ ಮಾತ್ರ ಸೇರಿಸಬಹುದು.',
    'शाखाएँ केवल मुख्य कार्यालय जोड़ सकता है।') },
  { code: 'BRANCHES.HEAD_OFFICE_ONLY', category: 'BRANCHES', texts: T(
    'Only head office can see every branch.',
    'ಎಲ್ಲಾ ಶಾಖೆಗಳನ್ನು ಮುಖ್ಯ ಕಚೇರಿ ಮಾತ್ರ ನೋಡಬಹುದು.',
    'सभी शाखाएँ केवल मुख्य कार्यालय देख सकता है।') },
  // Reworded (no "tenants" on screen): replaces the older text in batch 2.
  { code: 'BANKS.DEPLOYED', category: 'BANKS', texts: T(
    "'{name}' has been deployed. Its branches can now start banking work.",
    "'{name}' ಅನ್ನು ನಿಯೋಜಿಸಲಾಗಿದೆ. ಇದರ ಶಾಖೆಗಳು ಈಗ ಬ್ಯಾಂಕಿಂಗ್ ಕೆಲಸ ಆರಂಭಿಸಬಹುದು.",
    "'{name}' चालू कर दिया गया है। इसकी शाखाएँ अब बैंकिंग काम शुरू कर सकती हैं।") },
];

export async function seedBranchOnboardingChecks() {
  const repo = AppDataSource.getRepository(SystemMessageEntity);
  for (const m of MESSAGES) {
    const old = await repo.findOne({ where: { code: m.code } });
    if (old) { await repo.update(old.id, { texts: m.texts } as any); continue; }
    const row = await repo.createQueryBuilder('m').select('MAX(m.messageNumber)', 'max')
      .where('m.category = :category', { category: m.category }).getRawOne<{ max: number | null }>();
    await repo.save(repo.create({ ...m, messageNumber: (row?.max ?? 0) + 1, isSystem: false }));
  }
}
