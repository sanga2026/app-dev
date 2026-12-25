import { AppDataSource } from '../../config/data-source';
import { SystemMessageEntity } from '../../modules/system-messages/entities/system-message.entity';
import { NumberSeriesService } from '../../modules/number-ranges/number-series.service';

const T = (en: string, kn: string, hi: string) => ({ en, kn, hi });

/** Messages for number ranges per branch (25 Dec 2026). */
const MESSAGES = [
  { code: 'NUMBER_RANGES.KIND_UNKNOWN', texts: T(
    "There is no number series called '{type}'.",
    "'{type}' ಎಂಬ ಸಂಖ್ಯೆ ಸರಣಿ ಇಲ್ಲ.",
    "'{type}' नाम की कोई संख्या श्रृंखला नहीं है।") },
  { code: 'NUMBER_RANGES.SERIES_OFF', texts: T(
    "The number series for {type} is switched off. Switch it on in Number Ranges.",
    '{type} ಸಂಖ್ಯೆ ಸರಣಿ ಆಫ್ ಆಗಿದೆ. ಸಂಖ್ಯೆ ಶ್ರೇಣಿಗಳು ಪುಟದಲ್ಲಿ ಅದನ್ನು ಆನ್ ಮಾಡಿ.',
    '{type} की संख्या श्रृंखला बंद है। संख्या श्रेणियाँ में उसे चालू करें।') },
  { code: 'NUMBER_RANGES.LIMIT_REACHED', texts: T(
    'The number series for {type} has reached its last number. Raise the last number in Number Ranges.',
    '{type} ಸಂಖ್ಯೆ ಸರಣಿ ತನ್ನ ಕೊನೆಯ ಸಂಖ್ಯೆಯನ್ನು ತಲುಪಿದೆ. ಸಂಖ್ಯೆ ಶ್ರೇಣಿಗಳು ಪುಟದಲ್ಲಿ ಕೊನೆಯ ಸಂಖ್ಯೆಯನ್ನು ಹೆಚ್ಚಿಸಿ.',
    '{type} की संख्या श्रृंखला अपनी अंतिम संख्या तक पहुँच गई है। संख्या श्रेणियाँ में अंतिम संख्या बढ़ाएँ।') },
  { code: 'NUMBER_RANGES.ALL_TAKEN', texts: T(
    'The next 200 numbers of {type} are already in use. Change the prefix or the next number in Number Ranges.',
    '{type} ನ ಮುಂದಿನ 200 ಸಂಖ್ಯೆಗಳು ಈಗಾಗಲೇ ಬಳಕೆಯಲ್ಲಿವೆ. ಸಂಖ್ಯೆ ಶ್ರೇಣಿಗಳು ಪುಟದಲ್ಲಿ ಪೂರ್ವಪ್ರತ್ಯಯ ಅಥವಾ ಮುಂದಿನ ಸಂಖ್ಯೆಯನ್ನು ಬದಲಿಸಿ.',
    '{type} की अगली 200 संख्याएँ पहले से उपयोग में हैं। संख्या श्रेणियाँ में उपसर्ग या अगली संख्या बदलें।') },
  { code: 'NUMBER_RANGES.BRANCH_NOT_FOUND', texts: T(
    'That branch was not found in this bank.',
    'ಆ ಶಾಖೆ ಈ ಬ್ಯಾಂಕಿನಲ್ಲಿ ಕಂಡುಬಂದಿಲ್ಲ.',
    'वह शाखा इस बैंक में नहीं मिली।') },
  { code: 'NUMBER_RANGES.HEAD_OFFICE_ONLY', texts: T(
    "Head office's number ranges are managed by head office.",
    'ಮುಖ್ಯ ಕಚೇರಿಯ ಸಂಖ್ಯೆ ಶ್ರೇಣಿಗಳನ್ನು ಮುಖ್ಯ ಕಚೇರಿಯೇ ನಿರ್ವಹಿಸುತ್ತದೆ.',
    'मुख्य कार्यालय की संख्या श्रेणियाँ मुख्य कार्यालय ही संभालता है।') },
  { code: 'NUMBER_RANGES.BRANCH_SET_UP', texts: T(
    '{count} number series created for this branch.',
    'ಈ ಶಾಖೆಗೆ {count} ಸಂಖ್ಯೆ ಸರಣಿಗಳನ್ನು ರಚಿಸಲಾಗಿದೆ.',
    'इस शाखा के लिए {count} संख्या श्रृंखलाएँ बनाई गईं।') },
  { code: 'NUMBER_RANGES.BRANCH_ALREADY_SET_UP', texts: T(
    'This branch already has all its number series.',
    'ಈ ಶಾಖೆಗೆ ಈಗಾಗಲೇ ಎಲ್ಲಾ ಸಂಖ್ಯೆ ಸರಣಿಗಳಿವೆ.',
    'इस शाखा की सभी संख्या श्रृंखलाएँ पहले से हैं।') },
  { code: 'NUMBER_RANGES.NEXT_TOO_LOW', texts: T(
    'The next number must be higher than the last one issued ({last}).',
    'ಮುಂದಿನ ಸಂಖ್ಯೆ ಕೊನೆಯದಾಗಿ ನೀಡಿದ ಸಂಖ್ಯೆಗಿಂತ ({last}) ಹೆಚ್ಚಿರಬೇಕು.',
    'अगली संख्या पिछली जारी संख्या ({last}) से बड़ी होनी चाहिए।') },
  { code: 'NUMBER_RANGES.END_TOO_LOW', texts: T(
    'The last number must be higher than the numbers already issued.',
    'ಕೊನೆಯ ಸಂಖ್ಯೆ ಈಗಾಗಲೇ ನೀಡಿದ ಸಂಖ್ಯೆಗಳಿಗಿಂತ ಹೆಚ್ಚಿರಬೇಕು.',
    'अंतिम संख्या पहले जारी संख्याओं से बड़ी होनी चाहिए।') },
  { code: 'NUMBER_RANGES.PREFIX_LETTERS', texts: T(
    'Use only letters and digits in the prefix.',
    'ಪೂರ್ವಪ್ರತ್ಯಯದಲ್ಲಿ ಅಕ್ಷರಗಳು ಮತ್ತು ಅಂಕಿಗಳನ್ನು ಮಾತ್ರ ಬಳಸಿ.',
    'उपसर्ग में केवल अक्षर और अंक लिखें।') },
  { code: 'NUMBER_RANGES.SEPARATOR_INVALID', texts: T(
    'The separator can be -, /, . or _ (or none).',
    'ವಿಭಾಜಕ -, /, . ಅಥವಾ _ ಆಗಿರಬಹುದು (ಅಥವಾ ಇಲ್ಲದೆ).',
    'विभाजक -, /, . या _ हो सकता है (या कोई नहीं)।') },
  { code: 'NUMBER_RANGES.OTHER_BRANCH', texts: T(
    "You can change only your own branch's number ranges.",
    'ನೀವು ನಿಮ್ಮ ಶಾಖೆಯ ಸಂಖ್ಯೆ ಶ್ರೇಣಿಗಳನ್ನು ಮಾತ್ರ ಬದಲಾಯಿಸಬಹುದು.',
    'आप केवल अपनी शाखा की संख्या श्रेणियाँ बदल सकते हैं।') },
  { code: 'NUMBER_RANGES.PREFIX_CLASH', texts: T(
    'Another branch uses the same prefix for this kind of number. Keep the branch code in the number, or choose a different prefix.',
    'ಇನ್ನೊಂದು ಶಾಖೆ ಈ ರೀತಿಯ ಸಂಖ್ಯೆಗೆ ಇದೇ ಪೂರ್ವಪ್ರತ್ಯಯ ಬಳಸುತ್ತದೆ. ಸಂಖ್ಯೆಯಲ್ಲಿ ಶಾಖೆ ಕೋಡ್ ಇರಿಸಿ, ಅಥವಾ ಬೇರೆ ಪೂರ್ವಪ್ರತ್ಯಯ ಆರಿಸಿ.',
    'दूसरी शाखा इस तरह की संख्या के लिए यही उपसर्ग उपयोग करती है। संख्या में शाखा कोड रखें, या दूसरा उपसर्ग चुनें।') },
].map(m => ({ ...m, category: 'NUMBER_RANGES' }));

/** Messages, then every existing branch gets its own number series (only
 *  the missing ones; never changes a series that exists). */
export async function seedBranchNumberRanges() {
  const repo = AppDataSource.getRepository(SystemMessageEntity);
  for (const m of MESSAGES) {
    const old = await repo.findOne({ where: { code: m.code } });
    if (old) { await repo.update(old.id, { texts: m.texts } as any); continue; }
    const row = await repo.createQueryBuilder('m').select('MAX(m.messageNumber)', 'max')
      .where('m.category = :category', { category: m.category }).getRawOne<{ max: number | null }>();
    await repo.save(repo.create({ ...m, messageNumber: (row?.max ?? 0) + 1, isSystem: false }));
  }

  const series = new NumberSeriesService(AppDataSource);
  const branches: { id: string; bankId: string }[] = await AppDataSource.query(
    `SELECT b.id, b."bankId" FROM branches b JOIN banks k ON k.id = b."bankId"
      WHERE b.deleted_at IS NULL AND k.deleted_at IS NULL`,
  );
  let made = 0, touched = 0;
  for (const b of branches) {
    const n = (await series.setupBranch(b.bankId, b.id, null, AppDataSource.manager)).length;
    made += n;
    if (n) touched++;
  }
  console.log(`   Number ranges: ${made} series made for ${touched} of ${branches.length} branches.`);
}
