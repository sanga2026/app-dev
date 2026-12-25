import { AppDataSource } from '../../config/data-source';
import { SystemMessageEntity } from '../../modules/system-messages/entities/system-message.entity';

const T = (en: string, kn: string, hi: string) => ({ en, kn, hi });

/** Messages for the Open Account window checks and the list cards (25 Dec 2026). */
const MESSAGES = [
  { code: 'ACCOUNTS.CUSTOMER_BLACKLISTED', category: 'ACCOUNTS', texts: T(
    'This customer is blacklisted, so no new account can be opened. Remove the blacklist on the customer page first.',
    'ಈ ಗ್ರಾಹಕರು ಕಪ್ಪುಪಟ್ಟಿಯಲ್ಲಿದ್ದಾರೆ, ಆದ್ದರಿಂದ ಹೊಸ ಖಾತೆ ತೆರೆಯಲು ಆಗುವುದಿಲ್ಲ. ಮೊದಲು ಗ್ರಾಹಕರ ಪುಟದಲ್ಲಿ ಕಪ್ಪುಪಟ್ಟಿಯಿಂದ ತೆಗೆಯಿರಿ.',
    'यह ग्राहक काली सूची में है, इसलिए नया खाता नहीं खोला जा सकता। पहले ग्राहक पेज पर काली सूची से हटाएँ।') },
  { code: 'ACCOUNTS.CUSTOMER_LOCKED', category: 'ACCOUNTS', texts: T(
    'This customer record is locked, so no new account can be opened. Unlock it on the customer page first.',
    'ಈ ಗ್ರಾಹಕರ ದಾಖಲೆ ಲಾಕ್ ಆಗಿದೆ, ಆದ್ದರಿಂದ ಹೊಸ ಖಾತೆ ತೆರೆಯಲು ಆಗುವುದಿಲ್ಲ. ಮೊದಲು ಗ್ರಾಹಕರ ಪುಟದಲ್ಲಿ ಅನ್‌ಲಾಕ್ ಮಾಡಿ.',
    'यह ग्राहक रिकॉर्ड लॉक है, इसलिए नया खाता नहीं खोला जा सकता। पहले ग्राहक पेज पर इसे अनलॉक करें।') },
  { code: 'ACCOUNTS.CUSTOMER_INACTIVE', category: 'ACCOUNTS', texts: T(
    'This customer is inactive, so no new account can be opened. Make the customer active first.',
    'ಈ ಗ್ರಾಹಕರು ನಿಷ್ಕ್ರಿಯರಾಗಿದ್ದಾರೆ, ಆದ್ದರಿಂದ ಹೊಸ ಖಾತೆ ತೆರೆಯಲು ಆಗುವುದಿಲ್ಲ. ಮೊದಲು ಗ್ರಾಹಕರನ್ನು ಸಕ್ರಿಯಗೊಳಿಸಿ.',
    'यह ग्राहक निष्क्रिय है, इसलिए नया खाता नहीं खोला जा सकता। पहले ग्राहक को सक्रिय करें।') },
  { code: 'ACCOUNTS.OPENING_MINIMUM_NOTE', category: 'ACCOUNTS', texts: T(
    '{productName} needs an opening deposit of at least ₹{amount}.',
    '{productName} ತೆರೆಯಲು ಕನಿಷ್ಠ ₹{amount} ಆರಂಭಿಕ ಠೇವಣಿ ಬೇಕು.',
    '{productName} खोलने के लिए कम से कम ₹{amount} की शुरुआती जमा चाहिए।') },
  { code: 'ROLES.HEAD_OFFICE_ONLY', category: 'ROLES', texts: T(
    'Roles are managed by head office. Ask your bank admin to create or change a role; every branch can then use it.',
    'ಪಾತ್ರಗಳನ್ನು ಮುಖ್ಯ ಕಚೇರಿ ನಿರ್ವಹಿಸುತ್ತದೆ. ಪಾತ್ರವನ್ನು ರಚಿಸಲು ಅಥವಾ ಬದಲಿಸಲು ನಿಮ್ಮ ಬ್ಯಾಂಕ್ ನಿರ್ವಾಹಕರನ್ನು ಕೇಳಿ; ನಂತರ ಎಲ್ಲಾ ಶಾಖೆಗಳೂ ಅದನ್ನು ಬಳಸಬಹುದು.',
    'भूमिकाएँ मुख्य कार्यालय संभालता है। भूमिका बनाने या बदलने के लिए अपने बैंक एडमिन से कहें; फिर हर शाखा उसका उपयोग कर सकती है।') },
  { code: 'COMMON.INVALID_ID', category: 'COMMON', texts: T(
    'The branch id is not valid.',
    'ಶಾಖೆಯ ಗುರುತು ಸರಿಯಾಗಿಲ್ಲ.',
    'शाखा की पहचान सही नहीं है।') },
];

export async function seedAccountOpeningChecks() {
  const repo = AppDataSource.getRepository(SystemMessageEntity);
  for (const m of MESSAGES) {
    const old = await repo.findOne({ where: { code: m.code } });
    if (old) { await repo.update(old.id, { texts: m.texts } as any); continue; }
    const row = await repo.createQueryBuilder('m').select('MAX(m.messageNumber)', 'max')
      .where('m.category = :category', { category: m.category }).getRawOne<{ max: number | null }>();
    await repo.save(repo.create({ ...m, messageNumber: (row?.max ?? 0) + 1, isSystem: false }));
  }
}
