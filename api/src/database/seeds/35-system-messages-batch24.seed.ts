import { AppDataSource } from '../../config/data-source';
import { SystemMessageEntity } from '../../modules/system-messages/entities/system-message.entity';

/**
 * Twenty-fourth batch — the back-dated working date (WorkingDateService and
 * BackdatedPostingService). Same idempotent seed pattern as batches 1-23.
 */
const MESSAGES: {
  code: string;
  category: string;
  texts: Record<string, string>;
  description?: string;
}[] = [
  { code: 'WORKING_DATE.NOT_ALLOWED', category: 'WORKING_DATE',
    description: 'set(): caller is not branch staff, or their role lacks working-date:update.',
    texts: {
      en: 'Only branch staff whose role allows it can work on a past date.',
      kn: 'ಅನುಮತಿ ಇರುವ ಶಾಖೆಯ ಸಿಬ್ಬಂದಿ ಮಾತ್ರ ಹಿಂದಿನ ದಿನಾಂಕದಲ್ಲಿ ಕೆಲಸ ಮಾಡಬಹುದು.',
      hi: 'केवल वे शाखा कर्मचारी पिछली तारीख पर काम कर सकते हैं जिनकी भूमिका इसकी अनुमति देती है।',
    } },
  { code: 'WORKING_DATE.NO_SESSION', category: 'WORKING_DATE',
    texts: {
      en: 'Sign in again to change the working date.',
      kn: 'ಕೆಲಸದ ದಿನಾಂಕ ಬದಲಿಸಲು ಮತ್ತೆ ಸೈನ್ ಇನ್ ಮಾಡಿ.',
      hi: 'कार्य तिथि बदलने के लिए फिर से साइन इन करें।',
    } },
  { code: 'WORKING_DATE.INVALID', category: 'WORKING_DATE',
    texts: { en: 'That is not a valid date.', kn: 'ಇದು ಸರಿಯಾದ ದಿನಾಂಕವಲ್ಲ.', hi: 'यह मान्य तारीख नहीं है।' } },
  { code: 'WORKING_DATE.FUTURE_NOT_ALLOWED', category: 'WORKING_DATE',
    texts: {
      en: 'You cannot work on a future date. Today is {today}.',
      kn: 'ಭವಿಷ್ಯದ ದಿನಾಂಕದಲ್ಲಿ ಕೆಲಸ ಮಾಡಲು ಸಾಧ್ಯವಿಲ್ಲ. ಇಂದು {today}.',
      hi: 'आप भविष्य की तारीख पर काम नहीं कर सकते। आज {today} है।',
    } },
  { code: 'WORKING_DATE.BOOKS_CLOSED', category: 'WORKING_DATE',
    texts: {
      en: 'The books are closed up to {lockedUpTo}. The earliest date you can work on is {minDate}. Reopen that period first to work before it.',
      kn: '{lockedUpTo} ವರೆಗೆ ಪುಸ್ತಕಗಳನ್ನು ಮುಚ್ಚಲಾಗಿದೆ. ನೀವು ಕೆಲಸ ಮಾಡಬಹುದಾದ ಮೊದಲ ದಿನಾಂಕ {minDate}. ಅದಕ್ಕಿಂತ ಹಿಂದೆ ಕೆಲಸ ಮಾಡಲು ಮೊದಲು ಆ ಅವಧಿಯನ್ನು ಮತ್ತೆ ತೆರೆಯಿರಿ.',
      hi: 'खाते {lockedUpTo} तक बंद हैं। आप सबसे पहले {minDate} पर काम कर सकते हैं। उससे पहले काम करने के लिए वह अवधि फिर से खोलें।',
    } },
  { code: 'WORKING_DATE.BEFORE_OPENING', category: 'WORKING_DATE',
    texts: {
      en: 'The books open on {minDate}. You cannot work on a date before that.',
      kn: 'ಪುಸ್ತಕಗಳು {minDate} ರಂದು ಆರಂಭವಾಗುತ್ತವೆ. ಅದಕ್ಕಿಂತ ಹಿಂದಿನ ದಿನಾಂಕದಲ್ಲಿ ಕೆಲಸ ಮಾಡಲು ಸಾಧ್ಯವಿಲ್ಲ.',
      hi: 'खाते {minDate} को शुरू होते हैं। आप उससे पहले की तारीख पर काम नहीं कर सकते।',
    } },
  { code: 'WORKING_DATE.TOO_FAR_BACK', category: 'WORKING_DATE',
    texts: {
      en: 'You can go back as far as {minDate}, the start of the previous financial year.',
      kn: 'ಹಿಂದಿನ ಆರ್ಥಿಕ ವರ್ಷದ ಆರಂಭ {minDate} ವರೆಗೆ ಮಾತ್ರ ಹಿಂದೆ ಹೋಗಬಹುದು.',
      hi: 'आप पिछले वित्तीय वर्ष की शुरुआत {minDate} तक ही पीछे जा सकते हैं।',
    } },
  { code: 'WORKING_DATE.SWITCHED', category: 'WORKING_DATE',
    texts: {
      en: 'You are now working on {date}. Everything you do is dated that day.',
      kn: 'ನೀವು ಈಗ {date} ರಂದು ಕೆಲಸ ಮಾಡುತ್ತಿದ್ದೀರಿ. ನೀವು ಮಾಡುವ ಎಲ್ಲವೂ ಆ ದಿನಾಂಕದಲ್ಲಿ ದಾಖಲಾಗುತ್ತದೆ.',
      hi: 'अब आप {date} पर काम कर रहे हैं। आप जो भी करेंगे वह उसी तारीख का दर्ज होगा।',
    } },
  { code: 'WORKING_DATE.RESET', category: 'WORKING_DATE',
    texts: {
      en: 'You are back on the current date.',
      kn: 'ನೀವು ಮತ್ತೆ ಇಂದಿನ ದಿನಾಂಕಕ್ಕೆ ಬಂದಿದ್ದೀರಿ.',
      hi: 'आप फिर से आज की तारीख पर हैं।',
    } },
  { code: 'WORKING_DATE.ACCOUNT_HAS_LATER_ENTRIES', category: 'WORKING_DATE',
    description: 'A back-dated entry on an account that already has staff entries after the working date.',
    texts: {
      en: 'This account already has entries dated after {date} (the latest is dated {latest}). A back-dated entry would change every statement line since then — make this entry on the current date, or reverse the later entries first.',
      kn: 'ಈ ಖಾತೆಯಲ್ಲಿ {date} ನಂತರದ ನಮೂದುಗಳು ಈಗಾಗಲೇ ಇವೆ (ಕೊನೆಯದು {latest}). ಹಿಂದಿನ ದಿನಾಂಕದ ನಮೂದು ಆ ನಂತರದ ಎಲ್ಲ ವಿವರಗಳನ್ನು ಬದಲಿಸುತ್ತದೆ — ಇದನ್ನು ಇಂದಿನ ದಿನಾಂಕದಲ್ಲಿ ಮಾಡಿ, ಅಥವಾ ಮೊದಲು ನಂತರದ ನಮೂದುಗಳನ್ನು ಹಿಂಪಡೆಯಿರಿ.',
      hi: 'इस खाते में {date} के बाद की प्रविष्टियाँ पहले से हैं (अंतिम {latest} की है)। पिछली तारीख की प्रविष्टि उसके बाद की हर पंक्ति बदल देगी — इसे आज की तारीख पर करें, या पहले बाद की प्रविष्टियाँ उलटें।',
    } },
  { code: 'WORKING_DATE.ACCOUNT_OPENED_AFTER', category: 'WORKING_DATE',
    texts: {
      en: 'This account was opened on {openedOn}, after {date}.',
      kn: 'ಈ ಖಾತೆಯನ್ನು {date} ನಂತರ, {openedOn} ರಂದು ತೆರೆಯಲಾಗಿದೆ.',
      hi: 'यह खाता {date} के बाद, {openedOn} को खोला गया था।',
    } },
  { code: 'WORKING_DATE.DEPOSIT_RENEWED_AFTER', category: 'WORKING_DATE',
    texts: {
      en: 'This deposit was renewed on {renewedOn}, after {date}. Make this entry on the current date.',
      kn: 'ಈ ಠೇವಣಿಯನ್ನು {date} ನಂತರ, {renewedOn} ರಂದು ನವೀಕರಿಸಲಾಗಿದೆ. ಈ ನಮೂದನ್ನು ಇಂದಿನ ದಿನಾಂಕದಲ್ಲಿ ಮಾಡಿ.',
      hi: 'यह जमा {date} के बाद, {renewedOn} को नवीनीकृत हुई थी। यह प्रविष्टि आज की तारीख पर करें।',
    } },
  { code: 'WORKING_DATE.LOAN_DISBURSED_AFTER', category: 'WORKING_DATE',
    texts: {
      en: 'This loan was disbursed on {disbursedOn}, after {date}.',
      kn: 'ಈ ಸಾಲವನ್ನು {date} ನಂತರ, {disbursedOn} ರಂದು ವಿತರಿಸಲಾಗಿದೆ.',
      hi: 'यह ऋण {date} के बाद, {disbursedOn} को वितरित हुआ था।',
    } },
  { code: 'WORKING_DATE.REVERSAL_BEFORE_ORIGINAL', category: 'WORKING_DATE',
    texts: {
      en: 'This transaction is dated {originalDate}, after the working date {date}. Reverse it on its own date or later.',
      kn: 'ಈ ವಹಿವಾಟು {originalDate} ದಿನಾಂಕದ್ದು, ಕೆಲಸದ ದಿನಾಂಕ {date} ನಂತರದ್ದು. ಅದರ ದಿನಾಂಕದಲ್ಲಿ ಅಥವಾ ನಂತರ ಹಿಂಪಡೆಯಿರಿ.',
      hi: 'यह लेन-देन {originalDate} का है, कार्य तिथि {date} के बाद का। इसे उसी तारीख या बाद में उलटें।',
    } },
  { code: 'WORKING_DATE.LOAN_CLOSE_NEEDS_TODAY_AMOUNT', category: 'WORKING_DATE',
    description: 'A payment on a past working date that would clear the loan, but is less than what is owed as of today.',
    texts: {
      en: 'A loan can only be closed at what is owed as of today: ₹{closeToday}. On {date} ₹{owedOnDate} was owed — a payment recorded on that date must be less than that; the rest stays on the loan and carries interest up to today.',
      kn: 'ಸಾಲವನ್ನು ಇಂದಿನವರೆಗೆ ಬಾಕಿ ಇರುವ ಮೊತ್ತ ₹{closeToday} ಪಾವತಿಸಿದರೆ ಮಾತ್ರ ಮುಚ್ಚಬಹುದು. {date} ರಂದು ₹{owedOnDate} ಬಾಕಿ ಇತ್ತು — ಆ ದಿನಾಂಕದಲ್ಲಿ ದಾಖಲಿಸುವ ಪಾವತಿ ಅದಕ್ಕಿಂತ ಕಡಿಮೆ ಇರಬೇಕು; ಉಳಿದದ್ದು ಸಾಲದಲ್ಲೇ ಉಳಿದು ಇಂದಿನವರೆಗೆ ಬಡ್ಡಿ ಬೆಳೆಯುತ್ತದೆ.',
      hi: 'ऋण केवल आज तक बकाया राशि ₹{closeToday} चुकाने पर ही बंद हो सकता है। {date} को ₹{owedOnDate} बकाया था — उस तारीख पर दर्ज भुगतान इससे कम होना चाहिए; बाकी ऋण पर रहेगा और आज तक ब्याज लगेगा।',
    } },
  { code: 'WORKING_DATE.LOAN_PRINCIPAL_CLEAR_NEEDS_TODAY', category: 'WORKING_DATE',
    texts: {
      en: 'The whole principal cannot be repaid on a past date ({date}). Close the loan for ₹{closeToday} (what is owed today), or pay less than ₹{principal} now.',
      kn: 'ಹಿಂದಿನ ದಿನಾಂಕದಲ್ಲಿ ({date}) ಸಂಪೂರ್ಣ ಅಸಲು ಮರುಪಾವತಿಸಲು ಸಾಧ್ಯವಿಲ್ಲ. ₹{closeToday} (ಇಂದಿನ ಬಾಕಿ) ಪಾವತಿಸಿ ಸಾಲ ಮುಚ್ಚಿ, ಅಥವಾ ₹{principal} ಕ್ಕಿಂತ ಕಡಿಮೆ ಪಾವತಿಸಿ.',
      hi: 'पिछली तारीख ({date}) पर पूरा मूलधन नहीं चुकाया जा सकता। ₹{closeToday} (आज का बकाया) देकर ऋण बंद करें, या ₹{principal} से कम चुकाएँ।',
    } },
  { code: 'WORKING_DATE.DEPOSIT_EMPTY_NEEDS_TODAY', category: 'WORKING_DATE',
    texts: {
      en: 'This would empty the account on {date}. An account can only be emptied or closed at its value as of today — withdraw less on this date, or do it on the current date.',
      kn: 'ಇದು {date} ರಂದು ಖಾತೆಯನ್ನು ಖಾಲಿ ಮಾಡುತ್ತದೆ. ಖಾತೆಯನ್ನು ಇಂದಿನ ಮೌಲ್ಯದಲ್ಲಿ ಮಾತ್ರ ಖಾಲಿ ಅಥವಾ ಮುಚ್ಚಬಹುದು — ಈ ದಿನಾಂಕದಲ್ಲಿ ಕಡಿಮೆ ಹಿಂಪಡೆಯಿರಿ, ಅಥವಾ ಇಂದಿನ ದಿನಾಂಕದಲ್ಲಿ ಮಾಡಿ.',
      hi: 'इससे {date} को खाता खाली हो जाएगा। खाता केवल आज के मूल्य पर ही खाली या बंद हो सकता है — इस तारीख पर कम निकालें, या आज की तारीख पर करें।',
    } },
];

export async function seedSystemMessagesBatch24() {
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
    `✅ System messages batch 24 seeded (${created} new, ${MESSAGES.length - created} already present)`,
  );
}
