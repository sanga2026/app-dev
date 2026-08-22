import { AppDataSource } from '../../config/data-source';
import { SystemMessageEntity } from '../../modules/system-messages/entities/system-message.entity';

/**
 * Seventh batch — reports.service.ts, document-type.service.ts (master
 * data), system-message.service.ts (the message catalog's own admin CRUD),
 * and platform-language.service.ts. Same idempotent seed pattern as batches
 * 1-6. Codes already seeded earlier (MASTER_DATA.DOCUMENT_TYPE_CREATED/
 * UPDATED/DELETED; SYSTEM.LANGUAGE_REMOVED, SYSTEM.MESSAGE_DELETED) are
 * deliberately not repeated here.
 */
const MESSAGES: {
  code: string;
  category: string;
  texts: Record<string, string>;
  description?: string;
}[] = [
  { code: 'REPORTS.FIELD_REQUIRED', category: 'REPORTS',
    texts: { en: '{fieldName} is required.', kn: '{fieldName} ಅಗತ್ಯವಿದೆ.' } },
  { code: 'REPORTS.INVALID_DATE', category: 'REPORTS',
    texts: { en: '{fieldName} must be a valid date.', kn: '{fieldName} ಮಾನ್ಯ ದಿನಾಂಕವಾಗಿರಬೇಕು.' } },
  { code: 'REPORTS.LOAN_NOT_FOUND', category: 'REPORTS',
    texts: { en: 'Loan not found.', kn: 'ಸಾಲ ಕಂಡುಬಂದಿಲ್ಲ.' } },
  { code: 'REPORTS.LOAN_NO_ACCOUNT', category: 'REPORTS',
    texts: { en: 'This loan has no associated loan account.', kn: 'ಈ ಸಾಲಕ್ಕೆ ಸಂಬಂಧಿಸಿದ ಸಾಲ ಖಾತೆ ಇಲ್ಲ.' } },
  { code: 'REPORTS.LOAN_ACCOUNT_NOT_FOUND', category: 'REPORTS',
    texts: { en: 'Loan account not found.', kn: 'ಸಾಲ ಖಾತೆ ಕಂಡುಬಂದಿಲ್ಲ.' } },
  { code: 'REPORTS.ACCOUNT_NOT_FOUND', category: 'REPORTS',
    texts: { en: 'Account not found.', kn: 'ಖಾತೆ ಕಂಡುಬಂದಿಲ್ಲ.' } },

  { code: 'MASTER_DATA.REGEX_INVALID', category: 'MASTER_DATA',
    texts: { en: "Pattern Error: The provided regex '{regex}' is not a valid regular expression ({error}).", kn: "ಪ್ಯಾಟರ್ನ್ ದೋಷ: ಒದಗಿಸಿದ regex '{regex}' ಮಾನ್ಯ ರೆಗ್ಯುಲರ್ ಎಕ್ಸ್‌ಪ್ರೆಶನ್ ಅಲ್ಲ ({error})." } },
  { code: 'MASTER_DATA.DOCUMENT_TYPE_DUPLICATE', category: 'MASTER_DATA',
    texts: { en: "Duplicate Error: Document code '{docId}' is already registered in the master data.", kn: "ನಕಲಿ ದೋಷ: ದಾಖಲೆ ಕೋಡ್ '{docId}' ಈಗಾಗಲೇ ಮಾಸ್ಟರ್ ಡೇಟಾದಲ್ಲಿ ನೋಂದಾಯಿಸಲಾಗಿದೆ." } },
  { code: 'MASTER_DATA.DOCUMENT_TYPE_CREATE_FAILED', category: 'MASTER_DATA',
    texts: { en: 'Technical failure during Master Data registration.', kn: 'ಮಾಸ್ಟರ್ ಡೇಟಾ ನೋಂದಣಿಯಲ್ಲಿ ತಾಂತ್ರಿಕ ವಿಫಲತೆ.' } },
  { code: 'MASTER_DATA.DOCUMENT_ID_REQUIRED_FOR_UPDATE', category: 'MASTER_DATA',
    texts: { en: 'Identifier Error: Document ID is required for update.', kn: 'ಗುರುತಿಸುವಿಕೆ ದೋಷ: ನವೀಕರಣಕ್ಕೆ ದಾಖಲೆ ID ಅಗತ್ಯವಿದೆ.' } },
  { code: 'MASTER_DATA.DOCUMENT_TYPE_NOT_FOUND', category: 'MASTER_DATA',
    texts: { en: "Lookup Error: Document type '{docId}' does not exist.", kn: "ಹುಡುಕಾಟ ದೋಷ: ದಾಖಲೆ ಪ್ರಕಾರ '{docId}' ಅಸ್ತಿತ್ವದಲ್ಲಿಲ್ಲ." } },
  { code: 'MASTER_DATA.DOCUMENT_ID_IMMUTABLE', category: 'MASTER_DATA',
    texts: { en: 'Security Policy: The document type ID cannot be changed after creation.', kn: 'ಭದ್ರತಾ ನೀತಿ: ರಚನೆಯ ನಂತರ ದಾಖಲೆ ಪ್ರಕಾರದ ID ಅನ್ನು ಬದಲಾಯಿಸಲಾಗುವುದಿಲ್ಲ.' } },
  { code: 'MASTER_DATA.REGEX_INVALID_UPDATE', category: 'MASTER_DATA',
    texts: { en: "Pattern Error: The updated regex '{regex}' is invalid ({error}).", kn: "ಪ್ಯಾಟರ್ನ್ ದೋಷ: ನವೀಕರಿಸಿದ regex '{regex}' ಅಮಾನ್ಯವಾಗಿದೆ ({error})." } },
  { code: 'MASTER_DATA.DOCUMENT_TYPE_UPDATE_FAILED', category: 'MASTER_DATA',
    texts: { en: 'Failed to update Master Data metadata.', kn: 'ಮಾಸ್ಟರ್ ಡೇಟಾ ಮೆಟಾಡೇಟಾವನ್ನು ನವೀಕರಿಸಲು ವಿಫಲವಾಗಿದೆ.' } },
  { code: 'MASTER_DATA.ID_REQUIRED', category: 'MASTER_DATA',
    texts: { en: 'Identifier Error: ID is required.', kn: 'ಗುರುತಿಸುವಿಕೆ ದೋಷ: ID ಅಗತ್ಯವಿದೆ.' } },
  { code: 'MASTER_DATA.DOCUMENT_TYPE_LOOKUP_NOT_FOUND', category: 'MASTER_DATA',
    texts: { en: "Lookup Error: Document '{docId}' not found.", kn: "ಹುಡುಕಾಟ ದೋಷ: ದಾಖಲೆ '{docId}' ಕಂಡುಬಂದಿಲ್ಲ." } },
  { code: 'MASTER_DATA.DOCUMENT_TYPE_ALREADY_ENABLED', category: 'MASTER_DATA',
    texts: { en: "Document '{docId}' is already ENABLED.", kn: "ದಾಖಲೆ '{docId}' ಈಗಾಗಲೇ ಸಕ್ರಿಯಗೊಂಡಿದೆ." } },
  { code: 'MASTER_DATA.DOCUMENT_TYPE_ALREADY_DISABLED', category: 'MASTER_DATA',
    texts: { en: "Document '{docId}' is already DISABLED.", kn: "ದಾಖಲೆ '{docId}' ಈಗಾಗಲೇ ನಿಷ್ಕ್ರಿಯಗೊಂಡಿದೆ." } },
  { code: 'MASTER_DATA.DOCUMENT_TYPE_ENABLED', category: 'MASTER_DATA',
    texts: { en: "Support for '{docId}' has been ENABLED.", kn: "'{docId}' ಗಾಗಿ ಬೆಂಬಲವನ್ನು ಸಕ್ರಿಯಗೊಳಿಸಲಾಗಿದೆ." } },
  { code: 'MASTER_DATA.DOCUMENT_TYPE_DISABLED', category: 'MASTER_DATA',
    texts: { en: "Support for '{docId}' has been DISABLED.", kn: "'{docId}' ಗಾಗಿ ಬೆಂಬಲವನ್ನು ನಿಷ್ಕ್ರಿಯಗೊಳಿಸಲಾಗಿದೆ." } },
  { code: 'MASTER_DATA.STATUS_TRANSITION_FAILED', category: 'MASTER_DATA',
    texts: { en: 'Critical error during status transition.', kn: 'ಸ್ಥಿತಿ ಪರಿವರ್ತನೆಯ ಸಮಯದಲ್ಲಿ ನಿರ್ಣಾಯಕ ದೋಷ.' } },
  { code: 'MASTER_DATA.DOCUMENT_TYPES_RETRIEVED', category: 'MASTER_DATA',
    texts: { en: 'Successfully retrieved {count} document types.', kn: '{count} ದಾಖಲೆ ಪ್ರಕಾರಗಳನ್ನು ಯಶಸ್ವಿಯಾಗಿ ಪಡೆಯಲಾಗಿದೆ.' } },
  { code: 'MASTER_DATA.DOCUMENT_TYPES_LOAD_FAILED', category: 'MASTER_DATA',
    texts: { en: 'Unable to load document requirements.', kn: 'ದಾಖಲೆ ಅವಶ್ಯಕತೆಗಳನ್ನು ಲೋಡ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.' } },
  { code: 'MASTER_DATA.DOCUMENT_ID_REQUIRED', category: 'MASTER_DATA',
    texts: { en: 'Identifier Error: Document ID is required.', kn: 'ಗುರುತಿಸುವಿಕೆ ದೋಷ: ದಾಖಲೆ ID ಅಗತ್ಯವಿದೆ.' } },
  { code: 'MASTER_DATA.DOCUMENT_TYPE_FETCH_FAILED', category: 'MASTER_DATA',
    texts: { en: "Could not retrieve details for '{id}'.", kn: "'{id}' ಗಾಗಿ ವಿವರಗಳನ್ನು ಪಡೆಯಲಾಗಲಿಲ್ಲ." } },
  { code: 'MASTER_DATA.DOCUMENT_TYPE_IN_USE', category: 'MASTER_DATA',
    texts: { en: "Cannot delete document type '{docId}' — {count} customer(s) are KYC'd against it. Deactivate it instead if it shouldn't be accepted for new customers.", kn: "ದಾಖಲೆ ಪ್ರಕಾರ '{docId}' ಅನ್ನು ಅಳಿಸಲಾಗುವುದಿಲ್ಲ — {count} ಗ್ರಾಹಕ(ರು) ಇದರ ವಿರುದ್ಧ KYC ಮಾಡಲಾಗಿದೆ. ಹೊಸ ಗ್ರಾಹಕರಿಗೆ ಸ್ವೀಕರಿಸಬಾರದಿದ್ದರೆ ಬದಲಿಗೆ ಅದನ್ನು ನಿಷ್ಕ್ರಿಯಗೊಳಿಸಿ." } },

  { code: 'SYSTEM.MESSAGE_DEFAULT_LANGUAGE_TEXT_REQUIRED', category: 'SYSTEM',
    texts: { en: "A text for the platform's default language ({name}) is required.", kn: "ಪ್ಲಾಟ್‌ಫಾರ್ಮ್‌ನ ಡೀಫಾಲ್ಟ್ ಭಾಷೆಗೆ ({name}) ಪಠ್ಯ ಅಗತ್ಯವಿದೆ." } },
  { code: 'SYSTEM.MESSAGE_CODE_EXISTS', category: 'SYSTEM',
    texts: { en: "Message code '{code}' already exists.", kn: "ಸಂದೇಶ ಕೋಡ್ '{code}' ಈಗಾಗಲೇ ಅಸ್ತಿತ್ವದಲ್ಲಿದೆ." } },
  { code: 'SYSTEM.MESSAGE_NOT_FOUND', category: 'SYSTEM',
    texts: { en: 'Message not found.', kn: 'ಸಂದೇಶ ಕಂಡುಬಂದಿಲ್ಲ.' } },
  { code: 'SYSTEM.MESSAGE_CODE_IMMUTABLE', category: 'SYSTEM',
    texts: { en: 'The message code cannot be changed once created.', kn: 'ರಚಿಸಿದ ನಂತರ ಸಂದೇಶ ಕೋಡ್ ಅನ್ನು ಬದಲಾಯಿಸಲಾಗುವುದಿಲ್ಲ.' } },
  { code: 'SYSTEM.MESSAGE_CANNOT_REMOVE_DEFAULT_LANGUAGE', category: 'SYSTEM',
    texts: { en: "Cannot remove the platform's default language ({name}) — every message must keep at least this one text.", kn: 'ಪ್ಲಾಟ್‌ಫಾರ್ಮ್‌ನ ಡೀಫಾಲ್ಟ್ ಭಾಷೆಯನ್ನು ({name}) ತೆಗೆದುಹಾಕಲಾಗುವುದಿಲ್ಲ — ಪ್ರತಿ ಸಂದೇಶ ಕನಿಷ್ಠ ಈ ಒಂದು ಪಠ್ಯವನ್ನು ಉಳಿಸಿಕೊಳ್ಳಬೇಕು.' } },
  { code: 'SYSTEM.MESSAGE_TEXT_NOT_FOUND', category: 'SYSTEM',
    texts: { en: "This message has no text for language '{code}'.", kn: "ಈ ಸಂದೇಶಕ್ಕೆ ಭಾಷೆ '{code}' ಗಾಗಿ ಪಠ್ಯವಿಲ್ಲ." } },
  { code: 'SYSTEM.MESSAGE_SYSTEM_SEEDED_UNDELETABLE', category: 'SYSTEM',
    texts: { en: "'{code}' is a platform-seeded message relied on across the app and cannot be deleted. Deactivate it instead if it shouldn't be used anymore.", kn: "'{code}' ಅಪ್ಲಿಕೇಶನ್‌ನಾದ್ಯಂತ ಅವಲಂಬಿಸಿರುವ ಪ್ಲಾಟ್‌ಫಾರ್ಮ್-ಬೀಜಿತ ಸಂದೇಶವಾಗಿದೆ ಮತ್ತು ಅದನ್ನು ಅಳಿಸಲಾಗುವುದಿಲ್ಲ. ಇನ್ನು ಬಳಸಬಾರದಿದ್ದರೆ ಬದಲಿಗೆ ಅದನ್ನು ನಿಷ್ಕ್ರಿಯಗೊಳಿಸಿ." } },
  { code: 'SYSTEM.NO_DEFAULT_LANGUAGE', category: 'SYSTEM',
    texts: { en: 'No default platform language configured.', kn: 'ಯಾವುದೇ ಡೀಫಾಲ್ಟ್ ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಭಾಷೆ ಸಂರಚಿಸಲಾಗಿಲ್ಲ.' } },
  { code: 'SYSTEM.LANGUAGE_CODE_EXISTS', category: 'SYSTEM',
    texts: { en: "Language code '{code}' already exists.", kn: "ಭಾಷೆ ಕೋಡ್ '{code}' ಈಗಾಗಲೇ ಅಸ್ತಿತ್ವದಲ್ಲಿದೆ." } },
  { code: 'SYSTEM.LANGUAGE_NOT_FOUND', category: 'SYSTEM',
    texts: { en: 'Language not found.', kn: 'ಭಾಷೆ ಕಂಡುಬಂದಿಲ್ಲ.' } },
  { code: 'SYSTEM.LANGUAGE_DEFAULT_CANNOT_DEACTIVATE', category: 'SYSTEM',
    texts: { en: "'{name}' is the platform's default language and cannot be deactivated. Set a different default first.", kn: "'{name}' ಪ್ಲಾಟ್‌ಫಾರ್ಮ್‌ನ ಡೀಫಾಲ್ಟ್ ಭಾಷೆಯಾಗಿದೆ ಮತ್ತು ಅದನ್ನು ನಿಷ್ಕ್ರಿಯಗೊಳಿಸಲಾಗುವುದಿಲ್ಲ. ಮೊದಲು ಬೇರೆ ಡೀಫಾಲ್ಟ್ ಹೊಂದಿಸಿ." } },
  { code: 'SYSTEM.LANGUAGE_CANNOT_DEACTIVATE_LAST', category: 'SYSTEM',
    texts: { en: 'Cannot deactivate the last active language — the platform needs at least one.', kn: 'ಕೊನೆಯ ಸಕ್ರಿಯ ಭಾಷೆಯನ್ನು ನಿಷ್ಕ್ರಿಯಗೊಳಿಸಲಾಗುವುದಿಲ್ಲ — ಪ್ಲಾಟ್‌ಫಾರ್ಮ್‌ಗೆ ಕನಿಷ್ಠ ಒಂದು ಅಗತ್ಯವಿದೆ.' } },
  { code: 'SYSTEM.LANGUAGE_INACTIVE_CANNOT_BE_DEFAULT', category: 'SYSTEM',
    texts: { en: 'Cannot make an inactive language the default. Activate it first.', kn: 'ನಿಷ್ಕ್ರಿಯ ಭಾಷೆಯನ್ನು ಡೀಫಾಲ್ಟ್ ಮಾಡಲಾಗುವುದಿಲ್ಲ. ಮೊದಲು ಅದನ್ನು ಸಕ್ರಿಯಗೊಳಿಸಿ.' } },
  { code: 'SYSTEM.LANGUAGE_DEFAULT_UNDELETABLE', category: 'SYSTEM',
    texts: { en: "'{name}' is the platform's default language and cannot be deleted. Set a different default first.", kn: "'{name}' ಪ್ಲಾಟ್‌ಫಾರ್ಮ್‌ನ ಡೀಫಾಲ್ಟ್ ಭಾಷೆಯಾಗಿದೆ ಮತ್ತು ಅದನ್ನು ಅಳಿಸಲಾಗುವುದಿಲ್ಲ. ಮೊದಲು ಬೇರೆ ಡೀಫಾಲ್ಟ್ ಹೊಂದಿಸಿ." } },
];

export async function seedSystemMessagesBatch7() {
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
    `✅ System messages batch 7 seeded (${created} new, ${MESSAGES.length - created} already present)`,
  );
}
