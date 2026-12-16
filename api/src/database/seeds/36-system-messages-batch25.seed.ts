import { AppDataSource } from '../../config/data-source';
import { SystemMessageEntity } from '../../modules/system-messages/entities/system-message.entity';

/**
 * Twenty-fifth batch — the Offline counter (OfflineSyncService,
 * docs/offline-mode.md). Same idempotent seed pattern as batches 1-24.
 */
const MESSAGES: {
  code: string;
  category: string;
  texts: Record<string, string>;
  description?: string;
}[] = [
  { code: 'OFFLINE.FEATURE_OFF', category: 'OFFLINE',
    texts: {
      en: 'The offline counter is switched off for this bank.',
      kn: 'ಈ ಬ್ಯಾಂಕ್‌ಗೆ ಆಫ್‌ಲೈನ್ ಕೌಂಟರ್ ಆಫ್ ಮಾಡಲಾಗಿದೆ.',
      hi: 'इस बैंक के लिए ऑफ़लाइन काउंटर बंद है।',
    } },
  { code: 'OFFLINE.BRANCH_STAFF_ONLY', category: 'OFFLINE',
    texts: {
      en: "Only this branch's own staff can use its offline counter.",
      kn: 'ಈ ಶಾಖೆಯ ಸ್ವಂತ ಸಿಬ್ಬಂದಿ ಮಾತ್ರ ಅದರ ಆಫ್‌ಲೈನ್ ಕೌಂಟರ್ ಬಳಸಬಹುದು.',
      hi: 'केवल इसी शाखा के कर्मचारी इसका ऑफ़लाइन काउंटर इस्तेमाल कर सकते हैं।',
    } },
  { code: 'OFFLINE.BAD_TAKEN_AT', category: 'OFFLINE',
    texts: {
      en: 'The time the entry was taken is not valid.',
      kn: 'ನಮೂದು ತೆಗೆದುಕೊಂಡ ಸಮಯ ಸರಿಯಾಗಿಲ್ಲ.',
      hi: 'प्रविष्टि लेने का समय मान्य नहीं है।',
    } },
  { code: 'OFFLINE.ID_IN_USE', category: 'OFFLINE',
    texts: {
      en: 'This entry ID belongs to a different entry.',
      kn: 'ಈ ನಮೂದು ಐಡಿ ಬೇರೆ ನಮೂದಿಗೆ ಸೇರಿದೆ.',
      hi: 'यह प्रविष्टि आईडी किसी दूसरी प्रविष्टि की है।',
    } },
  { code: 'OFFLINE.TAKEN_IN_FUTURE', category: 'OFFLINE',
    description: 'The PC clock was ahead of the server when the entry was taken.',
    texts: {
      en: 'The PC clock says this was taken in the future. Check the PC date and time, then post it today.',
      kn: 'ಪಿಸಿ ಗಡಿಯಾರದ ಪ್ರಕಾರ ಇದನ್ನು ಭವಿಷ್ಯದಲ್ಲಿ ತೆಗೆದುಕೊಳ್ಳಲಾಗಿದೆ. ಪಿಸಿಯ ದಿನಾಂಕ ಮತ್ತು ಸಮಯ ಪರಿಶೀಲಿಸಿ, ನಂತರ ಇಂದು ಪೋಸ್ಟ್ ಮಾಡಿ.',
      hi: 'पीसी की घड़ी के अनुसार यह भविष्य में लिया गया है। पीसी की तारीख और समय जाँचें, फिर इसे आज पोस्ट करें।',
    } },
  { code: 'OFFLINE.TOO_OLD', category: 'OFFLINE',
    texts: {
      en: 'Taken more than {days} days ago, so it was not posted automatically. Check it against the cash register, then post it today or reject it.',
      kn: '{days} ದಿನಗಳಿಗಿಂತ ಹಿಂದೆ ತೆಗೆದುಕೊಂಡಿದ್ದರಿಂದ ಸ್ವಯಂಚಾಲಿತವಾಗಿ ಪೋಸ್ಟ್ ಆಗಿಲ್ಲ. ನಗದು ರಿಜಿಸ್ಟರ್‌ನೊಂದಿಗೆ ಪರಿಶೀಲಿಸಿ, ನಂತರ ಇಂದು ಪೋಸ್ಟ್ ಮಾಡಿ ಅಥವಾ ತಿರಸ್ಕರಿಸಿ.',
      hi: '{days} दिन से पहले लिया गया था, इसलिए अपने-आप पोस्ट नहीं हुआ। नकद रजिस्टर से मिलान करें, फिर आज पोस्ट करें या अस्वीकार करें।',
    } },
  { code: 'OFFLINE.ACCOUNT_NOT_FOUND', category: 'OFFLINE',
    texts: {
      en: 'There is no account {accountNumber} at this branch. Check the number on the receipt.',
      kn: 'ಈ ಶಾಖೆಯಲ್ಲಿ {accountNumber} ಖಾತೆ ಇಲ್ಲ. ರಸೀದಿಯಲ್ಲಿರುವ ಸಂಖ್ಯೆ ಪರಿಶೀಲಿಸಿ.',
      hi: 'इस शाखा में खाता {accountNumber} नहीं है। रसीद पर संख्या जाँचें।',
    } },
  { code: 'OFFLINE.IS_LOAN_ACCOUNT', category: 'OFFLINE',
    texts: {
      en: '{accountNumber} is a loan account. Reject this and record it as a loan repayment.',
      kn: '{accountNumber} ಒಂದು ಸಾಲ ಖಾತೆ. ಇದನ್ನು ತಿರಸ್ಕರಿಸಿ ಸಾಲ ಮರುಪಾವತಿಯಾಗಿ ದಾಖಲಿಸಿ.',
      hi: '{accountNumber} एक ऋण खाता है। इसे अस्वीकार करें और ऋण चुकौती के रूप में दर्ज करें।',
    } },
  { code: 'OFFLINE.NOT_A_LOAN', category: 'OFFLINE',
    texts: {
      en: '{accountNumber} is not a loan account. Reject this and record it as a deposit.',
      kn: '{accountNumber} ಸಾಲ ಖಾತೆಯಲ್ಲ. ಇದನ್ನು ತಿರಸ್ಕರಿಸಿ ಠೇವಣಿಯಾಗಿ ದಾಖಲಿಸಿ.',
      hi: '{accountNumber} ऋण खाता नहीं है। इसे अस्वीकार करें और जमा के रूप में दर्ज करें।',
    } },
  { code: 'OFFLINE.COULD_NOT_POST', category: 'OFFLINE',
    texts: {
      en: 'The entry could not be posted. Try posting it today, or contact support.',
      kn: 'ನಮೂದನ್ನು ಪೋಸ್ಟ್ ಮಾಡಲಾಗಲಿಲ್ಲ. ಇಂದು ಪೋಸ್ಟ್ ಮಾಡಲು ಪ್ರಯತ್ನಿಸಿ, ಅಥವಾ ಬೆಂಬಲವನ್ನು ಸಂಪರ್ಕಿಸಿ.',
      hi: 'प्रविष्टि पोस्ट नहीं हो सकी। इसे आज पोस्ट करके देखें, या सहायता से संपर्क करें।',
    } },
  { code: 'OFFLINE.ENTRY_NOT_FOUND', category: 'OFFLINE',
    texts: { en: 'Offline entry not found.', kn: 'ಆಫ್‌ಲೈನ್ ನಮೂದು ಕಂಡುಬಂದಿಲ್ಲ.', hi: 'ऑफ़लाइन प्रविष्टि नहीं मिली।' } },
  { code: 'OFFLINE.ALREADY_SETTLED', category: 'OFFLINE',
    texts: {
      en: 'This entry has already been settled.',
      kn: 'ಈ ನಮೂದನ್ನು ಈಗಾಗಲೇ ಇತ್ಯರ್ಥಗೊಳಿಸಲಾಗಿದೆ.',
      hi: 'इस प्रविष्टि का निपटारा पहले ही हो चुका है।',
    } },
  { code: 'OFFLINE.CANNOT_POST_KIND', category: 'OFFLINE',
    texts: {
      en: 'Your role cannot post this kind of entry.',
      kn: 'ನಿಮ್ಮ ಪಾತ್ರಕ್ಕೆ ಈ ರೀತಿಯ ನಮೂದನ್ನು ಪೋಸ್ಟ್ ಮಾಡಲು ಅನುಮತಿ ಇಲ್ಲ.',
      hi: 'आपकी भूमिका इस तरह की प्रविष्टि पोस्ट नहीं कर सकती।',
    } },
  { code: 'OFFLINE.WAITS_FOR_ACCOUNT', category: 'OFFLINE',
    texts: {
      en: 'This was paid into an account opened offline, which has not been opened yet. Open the account first, then post this.',
      kn: 'ಇದನ್ನು ಆಫ್‌ಲೈನ್‌ನಲ್ಲಿ ತೆರೆದ ಖಾತೆಗೆ ಪಾವತಿಸಲಾಗಿದೆ, ಅದು ಇನ್ನೂ ತೆರೆದಿಲ್ಲ. ಮೊದಲು ಖಾತೆ ತೆರೆಯಿರಿ, ನಂತರ ಇದನ್ನು ಜಮೆ ಮಾಡಿ.',
      hi: 'यह ऑफ़लाइन खोले गए खाते में जमा किया गया था, जो अभी खुला नहीं है। पहले खाता खोलें, फिर इसे जमा करें।',
    } },
  { code: 'OFFLINE.WAITS_FOR_CUSTOMER', category: 'OFFLINE',
    texts: {
      en: 'This account is for a customer added offline who has not been created yet. Settle the new customer first, then this account.',
      kn: 'ಈ ಖಾತೆ ಆಫ್‌ಲೈನ್‌ನಲ್ಲಿ ಸೇರಿಸಿದ ಗ್ರಾಹಕರದ್ದು, ಅವರನ್ನು ಇನ್ನೂ ರಚಿಸಲಾಗಿಲ್ಲ. ಮೊದಲು ಹೊಸ ಗ್ರಾಹಕರನ್ನು ಇತ್ಯರ್ಥಪಡಿಸಿ, ನಂತರ ಈ ಖಾತೆ.',
      hi: 'यह खाता ऑफ़लाइन जोड़े गए ग्राहक का है, जो अभी बना नहीं है। पहले नए ग्राहक को निपटाएँ, फिर यह खाता।',
    } },
  { code: 'OFFLINE.FORM_INVALID', category: 'OFFLINE',
    texts: {
      en: 'The form taken offline could not be accepted: {reason}',
      kn: 'ಆಫ್‌ಲೈನ್‌ನಲ್ಲಿ ತುಂಬಿದ ಫಾರ್ಮ್ ಸ್ವೀಕರಿಸಲಾಗಲಿಲ್ಲ: {reason}',
      hi: 'ऑफ़लाइन भरा गया फ़ॉर्म स्वीकार नहीं हो सका: {reason}',
    } },
];

export async function seedSystemMessagesBatch25() {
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
    `✅ System messages batch 25 seeded (${created} new, ${MESSAGES.length - created} already present)`,
  );
}
