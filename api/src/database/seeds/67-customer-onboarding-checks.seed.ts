import { AppDataSource } from '../../config/data-source';
import { SystemMessageEntity } from '../../modules/system-messages/entities/system-message.entity';

const T = (en: string, kn: string, hi: string) => ({ en, kn, hi });

/** Messages for the add-customer checks (25 Dec 2026). */
const MESSAGES = [
  { code: 'CUSTOMERS.ID_TAKEN_HERE', category: 'CUSTOMERS', texts: T(
    'This ID number is already on customer {customerNumber} at this branch. Open that customer instead of adding a new one.',
    'ಈ ಗುರುತಿನ ಸಂಖ್ಯೆ ಈ ಶಾಖೆಯ ಗ್ರಾಹಕ {customerNumber} ಅವರಿಗೆ ಈಗಾಗಲೇ ಇದೆ. ಹೊಸದಾಗಿ ಸೇರಿಸುವ ಬದಲು ಆ ಗ್ರಾಹಕರನ್ನು ತೆರೆಯಿರಿ.',
    'यह पहचान संख्या इस शाखा के ग्राहक {customerNumber} पर पहले से है। नया जोड़ने के बजाय उसी ग्राहक को खोलें।') },
  { code: 'CUSTOMERS.ID_TAKEN_OTHER_BRANCH', category: 'CUSTOMERS', texts: T(
    'This ID number is already on a customer at {branch}. One person is one customer in the bank.',
    'ಈ ಗುರುತಿನ ಸಂಖ್ಯೆ {branch} ಶಾಖೆಯ ಒಬ್ಬ ಗ್ರಾಹಕರಿಗೆ ಈಗಾಗಲೇ ಇದೆ. ಬ್ಯಾಂಕಿನಲ್ಲಿ ಒಬ್ಬ ವ್ಯಕ್ತಿ ಒಬ್ಬನೇ ಗ್ರಾಹಕ.',
    'यह पहचान संख्या {branch} शाखा के एक ग्राहक पर पहले से है। बैंक में एक व्यक्ति एक ही ग्राहक होता है।') },
  { code: 'CUSTOMERS.ID_TAKEN_DELETED', category: 'CUSTOMERS', texts: T(
    'This ID number belongs to deleted customer {customerNumber}. Ask head office before adding them again.',
    'ಈ ಗುರುತಿನ ಸಂಖ್ಯೆ ಅಳಿಸಲಾದ ಗ್ರಾಹಕ {customerNumber} ಅವರದು. ಮತ್ತೆ ಸೇರಿಸುವ ಮೊದಲು ಮುಖ್ಯ ಕಚೇರಿಯನ್ನು ಕೇಳಿ.',
    'यह पहचान संख्या हटाए गए ग्राहक {customerNumber} की है। दोबारा जोड़ने से पहले मुख्य कार्यालय से पूछें।') },
  { code: 'CUSTOMERS.PAN_TAKEN_HERE', category: 'CUSTOMERS', texts: T(
    'This PAN is already on customer {customerNumber} at this branch. Open that customer instead of adding a new one.',
    'ಈ PAN ಈ ಶಾಖೆಯ ಗ್ರಾಹಕ {customerNumber} ಅವರಿಗೆ ಈಗಾಗಲೇ ಇದೆ. ಹೊಸದಾಗಿ ಸೇರಿಸುವ ಬದಲು ಆ ಗ್ರಾಹಕರನ್ನು ತೆರೆಯಿರಿ.',
    'यह PAN इस शाखा के ग्राहक {customerNumber} पर पहले से है। नया जोड़ने के बजाय उसी ग्राहक को खोलें।') },
  { code: 'CUSTOMERS.PAN_TAKEN_OTHER_BRANCH', category: 'CUSTOMERS', texts: T(
    'This PAN is already on a customer at {branch}. One person is one customer in the bank.',
    'ಈ PAN {branch} ಶಾಖೆಯ ಒಬ್ಬ ಗ್ರಾಹಕರಿಗೆ ಈಗಾಗಲೇ ಇದೆ. ಬ್ಯಾಂಕಿನಲ್ಲಿ ಒಬ್ಬ ವ್ಯಕ್ತಿ ಒಬ್ಬನೇ ಗ್ರಾಹಕ.',
    'यह PAN {branch} शाखा के एक ग्राहक पर पहले से है। बैंक में एक व्यक्ति एक ही ग्राहक होता है।') },
  { code: 'CUSTOMERS.PAN_TAKEN_DELETED', category: 'CUSTOMERS', texts: T(
    'This PAN belongs to deleted customer {customerNumber}. Ask head office before adding them again.',
    'ಈ PAN ಅಳಿಸಲಾದ ಗ್ರಾಹಕ {customerNumber} ಅವರದು. ಮತ್ತೆ ಸೇರಿಸುವ ಮೊದಲು ಮುಖ್ಯ ಕಚೇರಿಯನ್ನು ಕೇಳಿ.',
    'यह PAN हटाए गए ग्राहक {customerNumber} का है। दोबारा जोड़ने से पहले मुख्य कार्यालय से पूछें।') },
  { code: 'CUSTOMERS.PHONE_SHARED', category: 'CUSTOMERS', texts: T(
    '{count} other customer(s) already use this phone number. That is fine for one family; check it is not the same person.',
    '{count} ಇತರ ಗ್ರಾಹಕರು ಈಗಾಗಲೇ ಈ ಫೋನ್ ಸಂಖ್ಯೆ ಬಳಸುತ್ತಿದ್ದಾರೆ. ಒಂದೇ ಕುಟುಂಬವಾದರೆ ಸರಿ; ಅದೇ ವ್ಯಕ್ತಿ ಅಲ್ಲವೆಂದು ಪರಿಶೀಲಿಸಿ.',
    '{count} दूसरे ग्राहक पहले से यह फ़ोन नंबर इस्तेमाल करते हैं। एक ही परिवार हो तो ठीक है; जाँचें कि वही व्यक्ति तो नहीं।') },
];

export async function seedCustomerOnboardingChecks() {
  const repo = AppDataSource.getRepository(SystemMessageEntity);
  for (const m of MESSAGES) {
    const old = await repo.findOne({ where: { code: m.code } });
    if (old) { await repo.update(old.id, { texts: m.texts } as any); continue; }
    const row = await repo.createQueryBuilder('m').select('MAX(m.messageNumber)', 'max')
      .where('m.category = :category', { category: m.category }).getRawOne<{ max: number | null }>();
    await repo.save(repo.create({ ...m, messageNumber: (row?.max ?? 0) + 1, isSystem: false }));
  }
}
