import { AppDataSource } from '../../config/data-source';
import { SystemMessageEntity } from '../../modules/system-messages/entities/system-message.entity';

/**
 * Tenth batch — audit.service.ts, system-logs.service.ts, auth.service.ts.
 * Same idempotent seed pattern as batches 1-9. Codes already seeded earlier
 * (AUTH.INVALID_CREDENTIALS, ACCOUNT_DEACTIVATED, BANK_SUSPENDED,
 * ACCOUNT_LOCKED) are deliberately not repeated here.
 */
const MESSAGES: {
  code: string;
  category: string;
  texts: Record<string, string>;
  description?: string;
}[] = [
  { code: 'AUDIT.USER_ID_AND_EVENT_REQUIRED', category: 'AUDIT',
    texts: { en: 'User ID and Event description are required to create an audit log.', kn: 'ಆಡಿಟ್ ಲಾಗ್ ರಚಿಸಲು ಬಳಕೆದಾರ ID ಮತ್ತು ಈವೆಂಟ್ ವಿವರಣೆ ಅಗತ್ಯವಿದೆ.' } },
  { code: 'AUDIT.LOG_USER_NOT_EXIST', category: 'AUDIT',
    texts: { en: 'Cannot create access log: User does not exist.', kn: 'ಪ್ರವೇಶ ಲಾಗ್ ರಚಿಸಲಾಗುವುದಿಲ್ಲ: ಬಳಕೆದಾರರು ಅಸ್ತಿತ್ವದಲ್ಲಿಲ್ಲ.' } },
  { code: 'AUDIT.LOG_SAVE_FAILED', category: 'AUDIT',
    texts: { en: 'A critical error occurred while saving the audit log.', kn: 'ಆಡಿಟ್ ಲಾಗ್ ಉಳಿಸುವಾಗ ನಿರ್ಣಾಯಕ ದೋಷ ಸಂಭವಿಸಿದೆ.' } },
  { code: 'AUDIT.USER_ID_REQUIRED', category: 'AUDIT',
    texts: { en: 'User ID is required to fetch user logs', kn: 'ಬಳಕೆದಾರ ಲಾಗ್‌ಗಳನ್ನು ಪಡೆಯಲು ಬಳಕೆದಾರ ID ಅಗತ್ಯವಿದೆ' } },
  { code: 'AUDIT.PROFILE_NOT_VERIFIED', category: 'AUDIT',
    texts: { en: 'User profile could not be verified. Access logs unavailable.', kn: 'ಬಳಕೆದಾರ ಪ್ರೊಫೈಲ್ ಪರಿಶೀಲಿಸಲಾಗಲಿಲ್ಲ. ಪ್ರವೇಶ ಲಾಗ್‌ಗಳು ಲಭ್ಯವಿಲ್ಲ.' } },
  { code: 'AUDIT.SYNC_ERROR', category: 'AUDIT',
    texts: { en: 'System Synchronization Error: Unable to communicate with the audit database.', kn: 'ಸಿಸ್ಟಂ ಸಿಂಕ್ರೊನೈಸೇಶನ್ ದೋಷ: ಆಡಿಟ್ ಡೇಟಾಬೇಸ್‌ನೊಂದಿಗೆ ಸಂವಹನ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.' } },

  { code: 'SYSTEM_LOGS.INVALID_DATE', category: 'SYSTEM_LOGS',
    texts: { en: '{fieldName} must be a valid date.', kn: '{fieldName} ಮಾನ್ಯ ದಿನಾಂಕವಾಗಿರಬೇಕು.' } },
  { code: 'SYSTEM_LOGS.ENTRY_NOT_FOUND', category: 'SYSTEM_LOGS',
    texts: { en: 'Log entry not found.', kn: 'ಲಾಗ್ ನಮೂದು ಕಂಡುಬಂದಿಲ್ಲ.' } },

  { code: 'AUTH.UNEXPECTED_ERROR', category: 'AUTH',
    texts: { en: 'An unexpected error occurred.', kn: 'ಅನಿರೀಕ್ಷಿತ ದೋಷ ಸಂಭವಿಸಿದೆ.' } },
  { code: 'AUTH.PENDING_LOGIN_NOT_FOUND', category: 'AUTH',
    texts: { en: 'This sign-in request could not be found or has expired.', kn: 'ಈ ಸೈನ್-ಇನ್ ವಿನಂತಿ ಕಂಡುಬಂದಿಲ್ಲ ಅಥವಾ ಅವಧಿ ಮುಗಿದಿದೆ.' } },
  { code: 'AUTH.PENDING_LOGIN_NOT_WAITING', category: 'AUTH',
    texts: { en: 'This sign-in request is no longer waiting for a response.', kn: 'ಈ ಸೈನ್-ಇನ್ ವಿನಂತಿ ಇನ್ನು ಪ್ರತಿಕ್ರಿಯೆಗಾಗಿ ಕಾಯುತ್ತಿಲ್ಲ.' } },
  { code: 'AUTH.NOT_AUTHORIZED_TO_RESPOND', category: 'AUTH',
    texts: { en: 'You are not authorized to respond to this sign-in request.', kn: 'ಈ ಸೈನ್-ಇನ್ ವಿನಂತಿಗೆ ಪ್ರತಿಕ್ರಿಯಿಸಲು ನಿಮಗೆ ಅಧಿಕಾರವಿಲ್ಲ.' } },
  { code: 'AUTH.USER_NOT_FOUND_OR_DEACTIVATED', category: 'AUTH',
    texts: { en: 'User not found or deactivated.', kn: 'ಬಳಕೆದಾರರು ಕಂಡುಬಂದಿಲ್ಲ ಅಥವಾ ನಿಷ್ಕ್ರಿಯಗೊಂಡಿದ್ದಾರೆ.' } },
  { code: 'AUTH.SESSION_EXPIRED', category: 'AUTH',
    texts: { en: 'Session expired. Please log in again.', kn: 'ಸೆಶನ್ ಅವಧಿ ಮುಗಿದಿದೆ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಲಾಗಿನ್ ಮಾಡಿ.' } },
  { code: 'AUTH.SESSION_EXPIRED_POLICY', category: 'AUTH',
    texts: { en: 'Your session has expired. Please log in again.', kn: 'ನಿಮ್ಮ ಸೆಶನ್ ಅವಧಿ ಮುಗಿದಿದೆ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಲಾಗಿನ್ ಮಾಡಿ.' } },
];

export async function seedSystemMessagesBatch10() {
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
    `✅ System messages batch 10 seeded (${created} new, ${MESSAGES.length - created} already present)`,
  );
}
