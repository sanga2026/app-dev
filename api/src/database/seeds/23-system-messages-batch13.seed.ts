import { AppDataSource } from '../../config/data-source';
import { SystemMessageEntity } from '../../modules/system-messages/entities/system-message.entity';

/**
 * Thirteenth (final) batch of this sweep — the remaining controllers:
 * accounts.controller.ts, customers.controller.ts, maker-checker.controller.ts,
 * number-range.controller.ts, loan-onboarding.controller.ts,
 * users.controller.ts, auth.controller.ts, plus the two cron services
 * (deposit-renewal.service.ts, interest-crediting.service.ts). Same
 * idempotent seed pattern as batches 1-12. BILLING.HOUR_INVALID/
 * MINUTE_INVALID already exist and are reused, not repeated here.
 */
const MESSAGES: {
  code: string;
  category: string;
  texts: Record<string, string>;
  description?: string;
}[] = [
  { code: 'ACCOUNTS.PASSBOOK_NOT_AVAILABLE', category: 'ACCOUNTS',
    texts: { en: 'A passbook is only available for savings, current, RD, CC/OD accounts. Use a Statement for this account type.', kn: 'ಪಾಸ್‌ಬುಕ್ ಉಳಿತಾಯ, ಚಾಲ್ತಿ, RD, CC/OD ಖಾತೆಗಳಿಗೆ ಮಾತ್ರ ಲಭ್ಯವಿದೆ. ಈ ಖಾತೆ ಪ್ರಕಾರಕ್ಕೆ ಸ್ಟೇಟ್‌ಮೆಂಟ್ ಬಳಸಿ.' } },
  { code: 'ACCOUNTS.PLATFORM_ONLY_JOB_SCHEDULE', category: 'ACCOUNTS',
    texts: { en: 'Only platform staff can manage the platform-wide job schedule.', kn: 'ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಸಿಬ್ಬಂದಿ ಮಾತ್ರ ಪ್ಲಾಟ್‌ಫಾರ್ಮ್-ವ್ಯಾಪಿ ಕೆಲಸದ ವೇಳಾಪಟ್ಟಿಯನ್ನು ನಿರ್ವಹಿಸಬಹುದು.' } },
  { code: 'ACCOUNTS.RUN_NOT_FOUND', category: 'ACCOUNTS',
    texts: { en: 'Run not found.', kn: 'ರನ್ ಕಂಡುಬಂದಿಲ್ಲ.' } },

  { code: 'CUSTOMERS.KYC_MISSING_FIELDS', category: 'CUSTOMERS',
    texts: { en: 'KYC Violation: Missing mandatory fields: {fields}', kn: 'KYC ಉಲ್ಲಂಘನೆ: ಕಡ್ಡಾಯ ಕ್ಷೇತ್ರಗಳು ಕಾಣೆಯಾಗಿವೆ: {fields}' } },
  { code: 'CUSTOMERS.STATUS_FLAG_REQUIRED', category: 'CUSTOMERS',
    texts: { en: 'Provide at least one status flag.', kn: 'ಕನಿಷ್ಠ ಒಂದು ಸ್ಥಿತಿ ಫ್ಲ್ಯಾಗ್ ಒದಗಿಸಿ.' } },

  { code: 'LOANS.PENDING_REQUESTS_FETCH_FAILED', category: 'LOANS',
    texts: { en: 'Failed to fetch pending requests.', kn: 'ಬಾಕಿ ಇರುವ ವಿನಂತಿಗಳನ್ನು ಪಡೆಯಲು ವಿಫಲವಾಗಿದೆ.' } },
  { code: 'LOANS.BANK_ID_REQUIRED_LABEL', category: 'LOANS',
    texts: { en: 'Bank Identifier (bankId) is required.', kn: 'ಬ್ಯಾಂಕ್ ಗುರುತಿಸುವಿಕೆ (bankId) ಅಗತ್ಯವಿದೆ.' } },
  { code: 'LOANS.BANK_NOT_FOUND', category: 'LOANS',
    texts: { en: 'Parent bank was not found.', kn: 'ಮೂಲ ಬ್ಯಾಂಕ್ ಕಂಡುಬಂದಿಲ್ಲ.' } },
  { code: 'LOANS.BRANCH_NOT_FOUND', category: 'LOANS',
    texts: { en: 'Branch was not found.', kn: 'ಶಾಖೆ ಕಂಡುಬಂದಿಲ್ಲ.' } },
  { code: 'LOANS.PRODUCT_NOT_FOUND', category: 'LOANS',
    texts: { en: 'The selected loan product was not found for this bank.', kn: 'ಆಯ್ಕೆಮಾಡಿದ ಸಾಲ ಉತ್ಪನ್ನ ಈ ಬ್ಯಾಂಕ್‌ಗೆ ಕಂಡುಬಂದಿಲ್ಲ.' } },
  { code: 'LOANS.PRODUCT_NO_LONGER_ACTIVE', category: 'LOANS',
    texts: { en: 'The selected loan product is no longer active.', kn: 'ಆಯ್ಕೆಮಾಡಿದ ಸಾಲ ಉತ್ಪನ್ನ ಇನ್ನು ಸಕ್ರಿಯವಾಗಿಲ್ಲ.' } },
  { code: 'LOANS.AMOUNT_BELOW_MINIMUM', category: 'LOANS',
    texts: { en: "Requested amount is below this product's minimum of {min}.", kn: 'ವಿನಂತಿಸಿದ ಮೊತ್ತ ಈ ಉತ್ಪನ್ನದ ಕನಿಷ್ಠ {min} ಗಿಂತ ಕಡಿಮೆಯಾಗಿದೆ.' } },
  { code: 'LOANS.AMOUNT_ABOVE_MAXIMUM', category: 'LOANS',
    texts: { en: "Requested amount exceeds this product's maximum of {max}.", kn: 'ವಿನಂತಿಸಿದ ಮೊತ್ತ ಈ ಉತ್ಪನ್ನದ ಗರಿಷ್ಠ {max} ಅನ್ನು ಮೀರಿದೆ.' } },
  { code: 'LOANS.TERM_BELOW_MINIMUM_LABEL', category: 'LOANS',
    texts: { en: 'Term must be at least {min} months for this product.', kn: 'ಈ ಉತ್ಪನ್ನಕ್ಕೆ ಅವಧಿ ಕನಿಷ್ಠ {min} ತಿಂಗಳುಗಳಾಗಿರಬೇಕು.' } },
  { code: 'LOANS.TERM_ABOVE_MAXIMUM_LABEL', category: 'LOANS',
    texts: { en: 'Term cannot exceed {max} months for this product.', kn: 'ಈ ಉತ್ಪನ್ನಕ್ಕೆ ಅವಧಿ {max} ತಿಂಗಳುಗಳನ್ನು ಮೀರುವಂತಿಲ್ಲ.' } },
  { code: 'LOANS.DEPOSIT_NOT_FOUND', category: 'LOANS',
    texts: { en: 'The selected deposit account was not found for this bank.', kn: 'ಆಯ್ಕೆಮಾಡಿದ ಠೇವಣಿ ಖಾತೆ ಈ ಬ್ಯಾಂಕ್‌ಗೆ ಕಂಡುಬಂದಿಲ್ಲ.' } },
  { code: 'LOANS.DEPOSIT_WRONG_CUSTOMER', category: 'LOANS',
    texts: { en: 'The selected deposit account does not belong to this customer.', kn: 'ಆಯ್ಕೆಮಾಡಿದ ಠೇವಣಿ ಖಾತೆ ಈ ಗ್ರಾಹಕರಿಗೆ ಸೇರಿಲ್ಲ.' } },
  { code: 'LOANS.REQUIRES_FD_OR_RD', category: 'LOANS',
    texts: { en: 'Loan Against Deposit requires a Fixed or Recurring Deposit account.', kn: 'ಠೇವಣಿ ವಿರುದ್ಧ ಸಾಲಕ್ಕೆ ಸ್ಥಿರ ಅಥವಾ ಆವರ್ತಕ ಠೇವಣಿ ಖಾತೆ ಅಗತ್ಯವಿದೆ.' } },
  { code: 'LOANS.DEPOSIT_NOT_ACTIVE', category: 'LOANS',
    texts: { en: 'The selected deposit account is {status}, not ACTIVE.', kn: 'ಆಯ್ಕೆಮಾಡಿದ ಠೇವಣಿ ಖಾತೆ {status} ಆಗಿದೆ, ACTIVE ಅಲ್ಲ.' } },
  { code: 'LOANS.EXCEEDS_DEPOSIT_LTV_LABEL', category: 'LOANS',
    texts: { en: "Requested amount exceeds {ltvPercent}% of the linked deposit's balance (max borrowable: ₹{maxBorrowable}).", kn: 'ವಿನಂತಿಸಿದ ಮೊತ್ತ ಲಿಂಕ್ ಮಾಡಲಾದ ಠೇವಣಿಯ ಬ್ಯಾಲೆನ್ಸ್‌ನ {ltvPercent}% ಅನ್ನು ಮೀರಿದೆ (ಗರಿಷ್ಠ ಸಾಲ ಪಡೆಯಬಹುದಾದ: ₹{maxBorrowable}).' } },
  { code: 'LOANS.INITIATE_FAILED_GENERIC', category: 'LOANS',
    texts: { en: 'An error occurred while initiating the loan application.', kn: 'ಸಾಲ ಅರ್ಜಿಯನ್ನು ಪ್ರಾರಂಭಿಸುವಾಗ ದೋಷ ಸಂಭವಿಸಿದೆ.' } },

  { code: 'NUMBER_RANGES.TYPE_REQUIRED_LABEL', category: 'NUMBER_RANGES',
    texts: { en: 'Sequence type (CUSTOMER, LOAN, etc.) is required.', kn: 'ಅನುಕ್ರಮ ಪ್ರಕಾರ (CUSTOMER, LOAN, ಇತ್ಯಾದಿ) ಅಗತ್ಯವಿದೆ.' } },
  { code: 'NUMBER_RANGES.PLATFORM_BANK_ID_REQUIRED', category: 'NUMBER_RANGES',
    texts: { en: 'Platform Owner: provide ?bankId=... to target a specific bank.', kn: 'ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಓನರ್: ನಿರ್ದಿಷ್ಟ ಬ್ಯಾಂಕ್ ಅನ್ನು ಗುರಿಯಾಗಿಸಲು ?bankId=... ಒದಗಿಸಿ.' } },
  { code: 'NUMBER_RANGES.ACCOUNT_NOT_LINKED_TO_BANK', category: 'NUMBER_RANGES',
    texts: { en: 'Your account is not linked to a bank.', kn: 'ನಿಮ್ಮ ಖಾತೆ ಬ್ಯಾಂಕ್‌ಗೆ ಜೋಡಿಸಲ್ಪಟ್ಟಿಲ್ಲ.' } },
  { code: 'NUMBER_RANGES.BANK_ID_REQUIRED_CREATE', category: 'NUMBER_RANGES',
    texts: { en: 'bankId is required.', kn: 'bankId ಅಗತ್ಯವಿದೆ.' } },

  { code: 'USERS.ESCALATION_DENIED_ONBOARD', category: 'USERS',
    texts: { en: 'Escalation Denied: Insufficient authority to create a Platform Owner or Support account.', kn: 'ಎಸ್ಕಲೇಶನ್ ನಿರಾಕರಿಸಲಾಗಿದೆ: ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಓನರ್ ಅಥವಾ ಸಪೋರ್ಟ್ ಖಾತೆಯನ್ನು ರಚಿಸಲು ಸಾಕಷ್ಟು ಅಧಿಕಾರವಿಲ್ಲ.' } },
  { code: 'USERS.BANK_ID_MANDATORY', category: 'USERS',
    texts: { en: 'A bankId is mandatory for institutional users.', kn: 'ಸಾಂಸ್ಥಿಕ ಬಳಕೆದಾರರಿಗೆ bankId ಕಡ್ಡಾಯವಾಗಿದೆ.' } },
  { code: 'USERS.ROLE_IDENTIFIER_REQUIRED', category: 'USERS',
    texts: { en: 'roleIdentifier (UUID or Slug) is required in the request body.', kn: 'ವಿನಂತಿ ಬಾಡಿಯಲ್ಲಿ roleIdentifier (UUID ಅಥವಾ Slug) ಅಗತ್ಯವಿದೆ.' } },
  { code: 'USERS.INVALID_IDENTIFIER_LABEL', category: 'USERS',
    texts: { en: 'A valid user identifier must be provided.', kn: 'ಮಾನ್ಯ ಬಳಕೆದಾರ ಗುರುತಿಸುವಿಕೆಯನ್ನು ಒದಗಿಸಬೇಕು.' } },
  { code: 'USERS.CAN_ONLY_UPDATE_OWN_PROFILE', category: 'USERS',
    texts: { en: 'You can only update your own profile.', kn: 'ನಿಮ್ಮ ಸ್ವಂತ ಪ್ರೊಫೈಲ್ ಅನ್ನು ಮಾತ್ರ ನೀವು ನವೀಕರಿಸಬಹುದು.' } },
  { code: 'USERS.CAN_ONLY_CHANGE_OWN_PASSWORD', category: 'USERS',
    texts: { en: 'You can only change your own password.', kn: 'ನಿಮ್ಮ ಸ್ವಂತ ಪಾಸ್‌ವರ್ಡ್ ಅನ್ನು ಮಾತ್ರ ನೀವು ಬದಲಾಯಿಸಬಹುದು.' } },

  { code: 'SYSTEM_JOBS.BANK_SCHEDULING_DISABLED', category: 'SYSTEM_JOBS',
    texts: { en: 'Bank-level job scheduling has been disabled for your institution by the platform.', kn: 'ಬ್ಯಾಂಕ್-ಮಟ್ಟದ ಕೆಲಸ ವೇಳಾಪಟ್ಟಿಯನ್ನು ಪ್ಲಾಟ್‌ಫಾರ್ಮ್‌ನಿಂದ ನಿಮ್ಮ ಸಂಸ್ಥೆಗೆ ನಿಷ್ಕ್ರಿಯಗೊಳಿಸಲಾಗಿದೆ.' } },
  { code: 'SYSTEM_JOBS.NO_PLATFORM_SCHEDULE_TO_PAUSE', category: 'SYSTEM_JOBS',
    texts: { en: 'No platform schedule exists to pause/resume — schedule one first.', kn: 'ವಿರಾಮಗೊಳಿಸಲು/ಪುನರಾರಂಭಿಸಲು ಯಾವುದೇ ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ವೇಳಾಪಟ್ಟಿ ಇಲ್ಲ — ಮೊದಲು ಒಂದನ್ನು ವೇಳಾಪಟ್ಟಿ ಮಾಡಿ.' } },
  { code: 'SYSTEM_JOBS.NO_BANK_SCHEDULE_TO_PAUSE', category: 'SYSTEM_JOBS',
    texts: { en: 'No schedule exists for this bank to pause/resume — schedule one first.', kn: 'ಈ ಬ್ಯಾಂಕ್‌ಗೆ ವಿರಾಮಗೊಳಿಸಲು/ಪುನರಾರಂಭಿಸಲು ಯಾವುದೇ ವೇಳಾಪಟ್ಟಿ ಇಲ್ಲ — ಮೊದಲು ಒಂದನ್ನು ವೇಳಾಪಟ್ಟಿ ಮಾಡಿ.' } },

  { code: 'AUTH.IDENTIFIER_AND_PASSWORD_REQUIRED', category: 'AUTH',
    texts: { en: 'Email/Username and password are required.', kn: 'ಇಮೇಲ್/ಬಳಕೆದಾರಹೆಸರು ಮತ್ತು ಪಾಸ್‌ವರ್ಡ್ ಅಗತ್ಯವಿದೆ.' } },
];

export async function seedSystemMessagesBatch13() {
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
    `✅ System messages batch 13 seeded (${created} new, ${MESSAGES.length - created} already present)`,
  );
}
