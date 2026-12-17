import { AppDataSource } from '../../config/data-source';
import { SystemMessageEntity } from '../../modules/system-messages/entities/system-message.entity';

/**
 * Twenty-ninth batch — the bank-specific form checks (phone, PAN, IFSC, names…)
 * had no code of their own, so their errors always came back in English. Each
 * check now has a constraint name, and VALIDATION.<name> is its message.
 * Same pattern as 1-28.
 */
const T = (en: string, kn: string, hi: string) => ({ en, kn, hi });
const MESSAGES: { code: string; category: string; texts: Record<string, string> }[] = [
  { code: 'VALIDATION.isBankEmail', category: 'VALIDATION', texts: T(
    'Invalid email address format.',
    'ಇಮೇಲ್ ವಿಳಾಸದ ಸ್ವರೂಪ ಸರಿಯಿಲ್ಲ.',
    'ईमेल पते का प्रारूप सही नहीं है।') },
  { code: 'VALIDATION.isBankIdentifier', category: 'VALIDATION', texts: T(
    'Identifier must be a valid email or a system ID.',
    'ಮಾನ್ಯ ಇಮೇಲ್ ಅಥವಾ ಸಿಸ್ಟಮ್ ಐಡಿ ನಮೂದಿಸಿ.',
    'मान्य ईमेल या सिस्टम आईडी दर्ज करें।') },
  { code: 'VALIDATION.isBankPassword', category: 'VALIDATION', texts: T(
    'Password must be 8-25 chars with uppercase, lowercase, number, and special character.',
    'ಪಾಸ್‌ವರ್ಡ್ 8-25 ಅಕ್ಷರಗಳಿರಬೇಕು; ದೊಡ್ಡ ಅಕ್ಷರ, ಸಣ್ಣ ಅಕ್ಷರ, ಸಂಖ್ಯೆ ಮತ್ತು ವಿಶೇಷ ಚಿಹ್ನೆ ಇರಬೇಕು.',
    'पासवर्ड 8-25 अक्षरों का हो, जिसमें बड़ा अक्षर, छोटा अक्षर, अंक और विशेष चिह्न हो।') },
  { code: 'VALIDATION.isBankFirstName', category: 'VALIDATION', texts: T(
    'First name must be between 2 and 100 characters long and contain only letters.',
    'ಮೊದಲ ಹೆಸರು 2ರಿಂದ 100 ಅಕ್ಷರಗಳಿರಬೇಕು ಮತ್ತು ಅಕ್ಷರಗಳು ಮಾತ್ರ ಇರಬೇಕು.',
    'पहला नाम 2 से 100 अक्षरों का हो और उसमें केवल अक्षर हों।') },
  { code: 'VALIDATION.isBankMiddleName', category: 'VALIDATION', texts: T(
    'Middle name must contain only letters and valid name characters.',
    'ಮಧ್ಯದ ಹೆಸರಿನಲ್ಲಿ ಅಕ್ಷರಗಳು ಮತ್ತು ಹೆಸರಿನ ಮಾನ್ಯ ಚಿಹ್ನೆಗಳು ಮಾತ್ರ ಇರಬೇಕು.',
    'मध्य नाम में केवल अक्षर और नाम के मान्य चिह्न हों।') },
  { code: 'VALIDATION.isBankLastName', category: 'VALIDATION', texts: T(
    'Last name must contain only letters and valid name characters.',
    'ಕೊನೆಯ ಹೆಸರಿನಲ್ಲಿ ಅಕ್ಷರಗಳು ಮತ್ತು ಹೆಸರಿನ ಮಾನ್ಯ ಚಿಹ್ನೆಗಳು ಮಾತ್ರ ಇರಬೇಕು.',
    'अंतिम नाम में केवल अक्षर और नाम के मान्य चिह्न हों।') },
  { code: 'VALIDATION.isBankMobile', category: 'VALIDATION', texts: T(
    'Mobile number must be a valid 10-digit number with a supported country code.',
    'ಮೊಬೈಲ್ ಸಂಖ್ಯೆ ಬೆಂಬಲಿತ ದೇಶದ ಕೋಡ್‌ನೊಂದಿಗೆ ಮಾನ್ಯ 10 ಅಂಕಿಗಳ ಸಂಖ್ಯೆಯಾಗಿರಬೇಕು.',
    'मोबाइल नंबर समर्थित देश कोड के साथ मान्य 10 अंकों का होना चाहिए।') },
  { code: 'VALIDATION.isBankIfscPrefix', category: 'VALIDATION', texts: T(
    'IFSC Prefix must be exactly 4 letters (e.g., SBIN).',
    'IFSC ಪೂರ್ವಪ್ರತ್ಯಯ ನಿಖರವಾಗಿ 4 ಅಕ್ಷರಗಳಿರಬೇಕು (ಉದಾ: SBIN).',
    'IFSC उपसर्ग ठीक 4 अक्षरों का हो (जैसे SBIN)।') },
  { code: 'VALIDATION.isBankTaxId', category: 'VALIDATION', texts: T(
    "GSTIN must be exactly 15 alphanumeric characters (e.g. 27ABCDE1234F1Z5). For the institution's own PAN, use the separate PAN field instead.",
    'GSTIN ನಿಖರವಾಗಿ 15 ಅಕ್ಷರ-ಅಂಕಿಗಳಿರಬೇಕು (ಉದಾ: 27ABCDE1234F1Z5). ಸಂಸ್ಥೆಯ PAN ಗಾಗಿ ಪ್ರತ್ಯೇಕ PAN ಕ್ಷೇತ್ರ ಬಳಸಿ.',
    'GSTIN ठीक 15 अक्षर-अंकों का हो (जैसे 27ABCDE1234F1Z5)। संस्था के PAN के लिए अलग PAN फ़ील्ड का उपयोग करें।') },
  { code: 'VALIDATION.isBankPostalCode', category: 'VALIDATION', texts: T(
    'Postal Code (PIN) must be exactly 6 digits.',
    'ಪಿನ್ ಕೋಡ್ ನಿಖರವಾಗಿ 6 ಅಂಕಿಗಳಿರಬೇಕು.',
    'पिन कोड ठीक 6 अंकों का होना चाहिए।') },
  { code: 'VALIDATION.isBankRegistrationNumber', category: 'VALIDATION', texts: T(
    'Registration Number must be a valid 21-character CIN (e.g., U74140KA2026PLC123456).',
    'ನೋಂದಣಿ ಸಂಖ್ಯೆ ಮಾನ್ಯ 21 ಅಕ್ಷರಗಳ CIN ಆಗಿರಬೇಕು (ಉದಾ: U74140KA2026PLC123456).',
    'पंजीकरण संख्या मान्य 21 अक्षरों का CIN हो (जैसे U74140KA2026PLC123456)।') },
  { code: 'VALIDATION.isBankPan', category: 'VALIDATION', texts: T(
    'PAN must be in the format ABCDE1234F.',
    'PAN ABCDE1234F ಸ್ವರೂಪದಲ್ಲಿರಬೇಕು.',
    'PAN ABCDE1234F प्रारूप में होना चाहिए।') },
  { code: 'VALIDATION.isBankSwiftCode', category: 'VALIDATION', texts: T(
    'SWIFT/BIC Code must be 8 or 11 alphanumeric characters (e.g., SBININBB or SBININBB123).',
    'SWIFT/BIC ಕೋಡ್ 8 ಅಥವಾ 11 ಅಕ್ಷರ-ಅಂಕಿಗಳಿರಬೇಕು (ಉದಾ: SBININBB ಅಥವಾ SBININBB123).',
    'SWIFT/BIC कोड 8 या 11 अक्षर-अंकों का हो (जैसे SBININBB या SBININBB123)।') },
  { code: 'VALIDATION.isPastDate', category: 'VALIDATION', texts: T(
    'Date cannot be in the future.',
    'ದಿನಾಂಕ ಭವಿಷ್ಯದ್ದಾಗಿರಬಾರದು.',
    'तारीख भविष्य की नहीं हो सकती।') },
  { code: 'VALIDATION.isBankRbiLicense', category: 'VALIDATION', texts: T(
    'RBI License Number must be 4-30 characters (letters, numbers, dot, hyphen, slash, space).',
    'RBI ಪರವಾನಗಿ ಸಂಖ್ಯೆ 4-30 ಅಕ್ಷರಗಳಿರಬೇಕು (ಅಕ್ಷರ, ಅಂಕಿ, ಚುಕ್ಕೆ, ಹೈಫನ್, ಸ್ಲ್ಯಾಶ್, ಸ್ಪೇಸ್).',
    'RBI लाइसेंस संख्या 4-30 अक्षरों की हो (अक्षर, अंक, बिंदु, हाइफ़न, स्लैश, स्पेस)।') },
  { code: 'GEOGRAPHY.TALUK_NOT_FOUND', category: 'GEOGRAPHY', texts: T(
    "Taluk '{id}' not found.", "ತಾಲೂಕು '{id}' ಸಿಗಲಿಲ್ಲ.", "तालुका '{id}' नहीं मिला।") },
  { code: 'GEOGRAPHY.TALUK_NAME_EXISTS', category: 'GEOGRAPHY', texts: T(
    "A taluk named '{name}' already exists in this district.", "'{name}' ಹೆಸರಿನ ತಾಲೂಕು ಈ ಜಿಲ್ಲೆಯಲ್ಲಿ ಈಗಾಗಲೇ ಇದೆ.", "'{name}' नाम का तालुका इस ज़िले में पहले से है।") },
  { code: 'GEOGRAPHY.TALUK_HAS_VILLAGES', category: 'GEOGRAPHY', texts: T(
    'Cannot delete this taluk — {count} village(s) exist under it. Delete those first.',
    'ಈ ತಾಲೂಕನ್ನು ಅಳಿಸಲಾಗದು — ಇದರ ಅಡಿಯಲ್ಲಿ {count} ಹಳ್ಳಿ(ಗಳು) ಇವೆ. ಮೊದಲು ಅವನ್ನು ಅಳಿಸಿ.',
    'यह तालुका हटाया नहीं जा सकता — इसके अंतर्गत {count} गाँव हैं। पहले उन्हें हटाएँ।') },
  { code: 'GEOGRAPHY.TALUK_DELETED', category: 'GEOGRAPHY', texts: T(
    "Taluk '{name}' deleted.", "ತಾಲೂಕು '{name}' ಅಳಿಸಲಾಗಿದೆ.", "तालुका '{name}' हटाया गया।") },
  { code: 'GEOGRAPHY.TOWN_HAS_TALUKS', category: 'GEOGRAPHY', texts: T(
    'Cannot delete this district — {count} taluk(s) exist under it. Delete those first.',
    'ಈ ಜಿಲ್ಲೆಯನ್ನು ಅಳಿಸಲಾಗದು — ಇದರ ಅಡಿಯಲ್ಲಿ {count} ತಾಲೂಕು(ಗಳು) ಇವೆ. ಮೊದಲು ಅವನ್ನು ಅಳಿಸಿ.',
    'यह ज़िला हटाया नहीं जा सकता — इसके अंतर्गत {count} तालुके हैं। पहले उन्हें हटाएँ।') },
];

export async function seedSystemMessagesBatch29() {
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
  console.log(`✅ System messages batch 29 seeded (${created} new, ${MESSAGES.length - created} already present)`);
}
