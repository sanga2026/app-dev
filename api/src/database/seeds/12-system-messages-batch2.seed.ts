import { AppDataSource } from '../../config/data-source';
import { SystemMessageEntity } from '../../modules/system-messages/entities/system-message.entity';

/**
 * Second batch — the success-message translation gap (see
 * MessageTranslationInterceptor's own doc comment for why these needed a
 * SEPARATE mechanism from the exception-only first batch) plus the
 * business exceptions found alongside them while sweeping each module.
 * Same idempotent seed pattern as 11-system-messages.seed.ts.
 */
const MESSAGES: {
  code: string;
  category: string;
  texts: Record<string, string>;
  description?: string;
}[] = [
  { code: 'ACCOUNT_PRODUCTS.DELETED', category: 'ACCOUNT_PRODUCTS',
    texts: { en: "Product '{name}' deleted.", kn: "ಉತ್ಪನ್ನ '{name}' ಅಳಿಸಲಾಗಿದೆ." } },
  { code: 'ACCOUNTS.DELETED', category: 'ACCOUNTS',
    texts: { en: 'Account {accountNumber} deleted.', kn: 'ಖಾತೆ {accountNumber} ಅಳಿಸಲಾಗಿದೆ.' } },
  { code: 'BANKS.PROVISIONED', category: 'BANKS',
    texts: { en: "Institution '{name}' has been successfully provisioned.", kn: "ಸಂಸ್ಥೆ '{name}' ಅನ್ನು ಯಶಸ್ವಿಯಾಗಿ ಒದಗಿಸಲಾಗಿದೆ." } },
  { code: 'BANKS.UPDATED', category: 'BANKS',
    texts: { en: "Institution profile for '{name}' updated successfully.", kn: "'{name}' ಗಾಗಿ ಸಂಸ್ಥೆ ಪ್ರೊಫೈಲ್ ಯಶಸ್ವಿಯಾಗಿ ನವೀಕರಿಸಲಾಗಿದೆ." } },
  { code: 'BANKS.DEPLOYED', category: 'BANKS',
    texts: { en: "'{name}' has been deployed. Tenants can now start banking activities.", kn: "'{name}' ಅನ್ನು ನಿಯೋಜಿಸಲಾಗಿದೆ. ಟೆನೆಂಟ್‌ಗಳು ಈಗ ಬ್ಯಾಂಕಿಂಗ್ ಚಟುವಟಿಕೆಗಳನ್ನು ಪ್ರಾರಂಭಿಸಬಹುದು." } },
  { code: 'BANKS.ALREADY_DRAFT', category: 'BANKS',
    texts: { en: "'{name}' is already in Draft.", kn: "'{name}' ಈಗಾಗಲೇ ಡ್ರಾಫ್ಟ್‌ನಲ್ಲಿದೆ." } },
  { code: 'BANKS.UNDEPLOYED', category: 'BANKS',
    texts: { en: "'{name}' has been moved back to Draft. New customer, account, and loan activity is blocked until it's deployed again.", kn: "'{name}' ಅನ್ನು ಮತ್ತೆ ಡ್ರಾಫ್ಟ್‌ಗೆ ಸರಿಸಲಾಗಿದೆ. ಇದನ್ನು ಮತ್ತೆ ನಿಯೋಜಿಸುವವರೆಗೆ ಹೊಸ ಗ್ರಾಹಕ, ಖಾತೆ ಮತ್ತು ಸಾಲ ಚಟುವಟಿಕೆಯನ್ನು ನಿರ್ಬಂಧಿಸಲಾಗಿದೆ." } },
  { code: 'BANKS.PLATFORM_ONLY_DEPLOY', category: 'BANKS',
    texts: { en: 'Only platform staff can deploy a bank.', kn: 'ವೇದಿಕೆ ಸಿಬ್ಬಂದಿ ಮಾತ್ರ ಬ್ಯಾಂಕ್ ಅನ್ನು ನಿಯೋಜಿಸಬಹುದು.' } },
  { code: 'BANKS.PLATFORM_ONLY_UNDEPLOY', category: 'BANKS',
    texts: { en: 'Only platform staff can undeploy a bank.', kn: 'ವೇದಿಕೆ ಸಿಬ್ಬಂದಿ ಮಾತ್ರ ಬ್ಯಾಂಕ್ ಅನ್ನು ಡಿಪ್ಲಾಯ್ ರದ್ದುಗೊಳಿಸಬಹುದು.' } },
  { code: 'BANKS.DELETED', category: 'BANKS',
    texts: { en: "'{name}' has been deleted.", kn: "'{name}' ಅನ್ನು ಅಳಿಸಲಾಗಿದೆ." } },

  { code: 'USERS.PROFILE_UPDATED', category: 'USERS',
    texts: { en: 'User profile updated successfully.', kn: 'ಬಳಕೆದಾರ ಪ್ರೊಫೈಲ್ ಯಶಸ್ವಿಯಾಗಿ ನವೀಕರಿಸಲಾಗಿದೆ.' } },
  { code: 'USERS.PROFILE_UPDATE_FAILED', category: 'USERS',
    texts: { en: 'Failed to update user profile.', kn: 'ಬಳಕೆದಾರ ಪ್ರೊಫೈಲ್ ನವೀಕರಿಸಲು ವಿಫಲವಾಗಿದೆ.' } },
  { code: 'USERS.PROFILE_RETRIEVED', category: 'USERS',
    texts: { en: 'User profile retrieved successfully.', kn: 'ಬಳಕೆದಾರ ಪ್ರೊಫೈಲ್ ಯಶಸ್ವಿಯಾಗಿ ಪಡೆಯಲಾಗಿದೆ.' } },
  { code: 'USERS.DELETED', category: 'USERS',
    texts: { en: 'User successfully deleted.', kn: 'ಬಳಕೆದಾರರನ್ನು ಯಶಸ್ವಿಯಾಗಿ ಅಳಿಸಲಾಗಿದೆ.' } },
  { code: 'USERS.PASSWORD_UPDATED', category: 'USERS',
    texts: { en: 'Password updated successfully.', kn: 'ಪಾಸ್‌ವರ್ಡ್ ಯಶಸ್ವಿಯಾಗಿ ನವೀಕರಿಸಲಾಗಿದೆ.' } },
  { code: 'USERS.NOT_FOUND', category: 'USERS',
    texts: { en: 'User not found in the system.', kn: 'ಬಳಕೆದಾರರು ಸಿಸ್ಟಂನಲ್ಲಿ ಕಂಡುಬಂದಿಲ್ಲ.' } },
  { code: 'USERS.CANNOT_DELETE_SELF', category: 'USERS',
    texts: { en: 'You cannot delete your own active session. Ask another administrator to remove your account.', kn: 'ನಿಮ್ಮ ಸ್ವಂತ ಸಕ್ರಿಯ ಸೆಶನ್ ಅನ್ನು ಅಳಿಸಲು ಸಾಧ್ಯವಿಲ್ಲ. ನಿಮ್ಮ ಖಾತೆಯನ್ನು ತೆಗೆದುಹಾಕಲು ಇನ್ನೊಬ್ಬ ನಿರ್ವಾಹಕರನ್ನು ಕೇಳಿ.' } },
  { code: 'USERS.CANNOT_DELETE_PLATFORM_ACCOUNT', category: 'USERS',
    texts: { en: 'Security Policy: You do not have clearance to delete Platform Owner or Support accounts.', kn: 'ಭದ್ರತಾ ನೀತಿ: ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಓನರ್ ಅಥವಾ ಸಪೋರ್ಟ್ ಖಾತೆಗಳನ್ನು ಅಳಿಸಲು ನಿಮಗೆ ಅನುಮತಿ ಇಲ್ಲ.' } },

  { code: 'PROMOTIONS.CREATED', category: 'PROMOTIONS',
    texts: { en: "Promotion '{name}' created.", kn: "ಪ್ರಚಾರ '{name}' ರಚಿಸಲಾಗಿದೆ." } },
  { code: 'PROMOTIONS.UPDATED', category: 'PROMOTIONS',
    texts: { en: "Promotion '{name}' updated. Banks already subscribed under it keep their snapshotted discount.", kn: "ಪ್ರಚಾರ '{name}' ನವೀಕರಿಸಲಾಗಿದೆ. ಈಗಾಗಲೇ ಚಂದಾದಾರರಾಗಿರುವ ಬ್ಯಾಂಕುಗಳು ತಮ್ಮ ಸ್ನ್ಯಾಪ್‌ಶಾಟ್ ಮಾಡಿದ ರಿಯಾಯಿತಿಯನ್ನು ಉಳಿಸಿಕೊಳ್ಳುತ್ತವೆ." } },

  { code: 'SUBSCRIPTION_PLANS.CREATED', category: 'SUBSCRIPTION_PLANS',
    texts: { en: "Plan '{name}' created.", kn: "ಯೋಜನೆ '{name}' ರಚಿಸಲಾಗಿದೆ." } },
  { code: 'SUBSCRIPTION_PLANS.UPDATED', category: 'SUBSCRIPTION_PLANS',
    texts: { en: "Plan '{name}' updated. Existing subscribers keep their previously-snapshotted terms until moved to this plan again.", kn: "ಯೋಜನೆ '{name}' ನವೀಕರಿಸಲಾಗಿದೆ. ಅಸ್ತಿತ್ವದಲ್ಲಿರುವ ಚಂದಾದಾರರು ಈ ಯೋಜನೆಗೆ ಮತ್ತೆ ಸ್ಥಳಾಂತರಿಸುವವರೆಗೆ ಹಿಂದೆ ಸ್ನ್ಯಾಪ್‌ಶಾಟ್ ಮಾಡಿದ ನಿಯಮಗಳನ್ನು ಉಳಿಸಿಕೊಳ್ಳುತ್ತಾರೆ." } },

  { code: 'BILLING.PLAN_CHANGED', category: 'BILLING',
    texts: { en: 'Subscription plan updated to {planName}.', kn: 'ಚಂದಾದಾರಿಕೆ ಯೋಜನೆಯನ್ನು {planName} ಗೆ ನವೀಕರಿಸಲಾಗಿದೆ.' } },
  { code: 'BILLING.REMINDER_SCHEDULE_CANCELLED', category: 'BILLING',
    texts: { en: 'Billing-reminder schedule cancelled.', kn: 'ಬಿಲ್ಲಿಂಗ್-ಜ್ಞಾಪನೆ ವೇಳಾಪಟ್ಟಿಯನ್ನು ರದ್ದುಗೊಳಿಸಲಾಗಿದೆ.' } },

  { code: 'BRANCHES.UPDATED', category: 'BRANCHES',
    texts: { en: 'Branch updated successfully.', kn: 'ಶಾಖೆ ಯಶಸ್ವಿಯಾಗಿ ನವೀಕರಿಸಲಾಗಿದೆ.' } },
  { code: 'BRANCHES.UPDATE_FAILED', category: 'BRANCHES',
    texts: { en: 'Failed to save branch updates.', kn: 'ಶಾಖೆ ನವೀಕರಣಗಳನ್ನು ಉಳಿಸಲು ವಿಫಲವಾಗಿದೆ.' } },
  { code: 'BRANCHES.NOT_YET_ACTIVATED', category: 'BRANCHES',
    texts: { en: "'{name}' has never been activated — complete its deploy checklist (subscription plan + initial deposit) and deploy it first, rather than toggling status directly.", kn: "'{name}' ಎಂದಿಗೂ ಸಕ್ರಿಯಗೊಂಡಿಲ್ಲ — ನೇರವಾಗಿ ಸ್ಥಿತಿಯನ್ನು ಬದಲಾಯಿಸುವ ಬದಲು ಅದರ ನಿಯೋಜನೆ ಪರಿಶೀಲನಾಪಟ್ಟಿಯನ್ನು (ಚಂದಾದಾರಿಕೆ ಯೋಜನೆ + ಆರಂಭಿಕ ಠೇವಣಿ) ಪೂರ್ಣಗೊಳಿಸಿ ಮತ್ತು ಮೊದಲು ನಿಯೋಜಿಸಿ." } },
  { code: 'BRANCHES.STATUS_UPDATED', category: 'BRANCHES',
    texts: { en: 'Branch status updated.', kn: 'ಶಾಖೆ ಸ್ಥಿತಿ ನವೀಕರಿಸಲಾಗಿದೆ.' } },
  { code: 'BRANCHES.ACTIVATED', category: 'BRANCHES',
    texts: { en: "'{name}' is now active.", kn: "'{name}' ಈಗ ಸಕ್ರಿಯವಾಗಿದೆ." } },

  { code: 'CURRENCIES.DELETED', category: 'CURRENCIES',
    texts: { en: "Currency '{code}' deleted.", kn: "ಕರೆನ್ಸಿ '{code}' ಅಳಿಸಲಾಗಿದೆ." } },

  { code: 'CUSTOM_FIELDS.DELETED', category: 'CUSTOM_FIELDS',
    texts: { en: "Custom field '{key}' deleted.", kn: "ಕಸ್ಟಮ್ ಕ್ಷೇತ್ರ '{key}' ಅಳಿಸಲಾಗಿದೆ." } },

  { code: 'CUSTOMERS.PROFILE_UPDATED', category: 'CUSTOMERS',
    texts: { en: 'Profile {customerNumber} updated successfully.', kn: 'ಪ್ರೊಫೈಲ್ {customerNumber} ಯಶಸ್ವಿಯಾಗಿ ನವೀಕರಿಸಲಾಗಿದೆ.' } },
  { code: 'CUSTOMERS.SECURITY_MATRIX_UPDATED', category: 'CUSTOMERS',
    texts: { en: 'Security matrix matrices updated for Customer profile {customerNumber}.', kn: 'ಗ್ರಾಹಕ ಪ್ರೊಫೈಲ್ {customerNumber} ಗಾಗಿ ಭದ್ರತಾ ಮ್ಯಾಟ್ರಿಕ್ಸ್ ನವೀಕರಿಸಲಾಗಿದೆ.' } },
  { code: 'CUSTOMERS.KYC_VERIFIED', category: 'CUSTOMERS',
    texts: { en: 'KYC verified for customer {customerNumber}.', kn: 'ಗ್ರಾಹಕ {customerNumber} ಗಾಗಿ KYC ಪರಿಶೀಲಿಸಲಾಗಿದೆ.' } },
  { code: 'CUSTOMERS.KYC_VERIFY_FAILED', category: 'CUSTOMERS',
    texts: { en: 'Failed to verify customer KYC.', kn: 'ಗ್ರಾಹಕ KYC ಪರಿಶೀಲಿಸಲು ವಿಫಲವಾಗಿದೆ.' } },
  { code: 'CUSTOMERS.KYC_REJECTED', category: 'CUSTOMERS',
    texts: { en: 'KYC rejected for customer {customerNumber}.', kn: 'ಗ್ರಾಹಕ {customerNumber} ಗಾಗಿ KYC ತಿರಸ್ಕರಿಸಲಾಗಿದೆ.' } },
  { code: 'CUSTOMERS.KYC_REJECT_FAILED', category: 'CUSTOMERS',
    texts: { en: 'Failed to reject customer KYC.', kn: 'ಗ್ರಾಹಕ KYC ತಿರಸ್ಕರಿಸಲು ವಿಫಲವಾಗಿದೆ.' } },

  { code: 'GEOGRAPHY.COUNTRY_DELETED', category: 'GEOGRAPHY',
    texts: { en: "Country '{code}' deleted.", kn: "ದೇಶ '{code}' ಅಳಿಸಲಾಗಿದೆ." } },
  { code: 'GEOGRAPHY.STATE_DELETED', category: 'GEOGRAPHY',
    texts: { en: "State '{id}' deleted.", kn: "ರಾಜ್ಯ '{id}' ಅಳಿಸಲಾಗಿದೆ." } },
  { code: 'GEOGRAPHY.TOWN_DELETED', category: 'GEOGRAPHY',
    texts: { en: "Town '{id}' deleted.", kn: "ಪಟ್ಟಣ '{id}' ಅಳಿಸಲಾಗಿದೆ." } },
  { code: 'GEOGRAPHY.VILLAGE_DELETED', category: 'GEOGRAPHY',
    texts: { en: "Village '{id}' deleted.", kn: "ಗ್ರಾಮ '{id}' ಅಳಿಸಲಾಗಿದೆ." } },

  { code: 'GLOBAL_SETTINGS.RETRIEVED', category: 'GLOBAL_SETTINGS',
    texts: { en: 'Global settings retrieved successfully.', kn: 'ಜಾಗತಿಕ ಸೆಟ್ಟಿಂಗ್‌ಗಳನ್ನು ಯಶಸ್ವಿಯಾಗಿ ಪಡೆಯಲಾಗಿದೆ.' } },
  { code: 'GLOBAL_SETTINGS.CREATED', category: 'GLOBAL_SETTINGS',
    texts: { en: "Setting '{key}' created successfully.", kn: "ಸೆಟ್ಟಿಂಗ್ '{key}' ಯಶಸ್ವಿಯಾಗಿ ರಚಿಸಲಾಗಿದೆ." } },
  { code: 'GLOBAL_SETTINGS.UPDATED', category: 'GLOBAL_SETTINGS',
    texts: { en: "Setting '{key}' updated successfully.", kn: "ಸೆಟ್ಟಿಂಗ್ '{key}' ಯಶಸ್ವಿಯಾಗಿ ನವೀಕರಿಸಲಾಗಿದೆ." } },

  { code: 'MASTER_DATA.DOCUMENT_TYPE_CREATED', category: 'MASTER_DATA',
    texts: { en: "Global Document '{docId}' established successfully by {email}.", kn: "ಜಾಗತಿಕ ದಾಖಲೆ '{docId}' ಅನ್ನು {email} ಅವರಿಂದ ಯಶಸ್ವಿಯಾಗಿ ಸ್ಥಾಪಿಸಲಾಗಿದೆ." } },
  { code: 'MASTER_DATA.DOCUMENT_TYPE_UPDATED', category: 'MASTER_DATA',
    texts: { en: "Master Data updated for '{docId}'.", kn: "'{docId}' ಗಾಗಿ ಮಾಸ್ಟರ್ ಡೇಟಾ ನವೀಕರಿಸಲಾಗಿದೆ." } },
  { code: 'MASTER_DATA.DOCUMENT_TYPE_DELETED', category: 'MASTER_DATA',
    texts: { en: "Document Type '{docId}' deleted.", kn: "ದಾಖಲೆ ಪ್ರಕಾರ '{docId}' ಅಳಿಸಲಾಗಿದೆ." } },

  { code: 'NUMBER_RANGES.INITIALIZED', category: 'NUMBER_RANGES',
    texts: { en: "Sequence '{type}' initialized successfully.", kn: "ಅನುಕ್ರಮ '{type}' ಯಶಸ್ವಿಯಾಗಿ ಪ್ರಾರಂಭಿಸಲಾಗಿದೆ." } },

  { code: 'SYSTEM.LANGUAGE_REMOVED', category: 'SYSTEM',
    texts: { en: "'{name}' removed.", kn: "'{name}' ಅನ್ನು ತೆಗೆದುಹಾಕಲಾಗಿದೆ." } },
  { code: 'SYSTEM.MESSAGE_DELETED', category: 'SYSTEM',
    texts: { en: "'{code}' deleted.", kn: "'{code}' ಅನ್ನು ಅಳಿಸಲಾಗಿದೆ." } },

  { code: 'REFERENCE_DATA.DELETED', category: 'REFERENCE_DATA',
    texts: { en: "'{label}' deleted.", kn: "'{label}' ಅನ್ನು ಅಳಿಸಲಾಗಿದೆ." } },

  { code: 'TICKETS.ONLY_PLATFORM_CAN_DELETE', category: 'TICKETS',
    texts: { en: 'Only the platform team can delete a ticket.', kn: 'ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ತಂಡ ಮಾತ್ರ ಟಿಕೆಟ್ ಅನ್ನು ಅಳಿಸಬಹುದು.' } },
  { code: 'TICKETS.DELETED', category: 'TICKETS',
    texts: { en: "Ticket '{title}' deleted.", kn: "ಟಿಕೆಟ್ '{title}' ಅಳಿಸಲಾಗಿದೆ." } },

  { code: 'LOANS.APPLICATION_APPROVED', category: 'LOANS',
    texts: { en: 'Loan application approved.', kn: 'ಸಾಲದ ಅರ್ಜಿ ಅನುಮೋದಿಸಲಾಗಿದೆ.' } },
  { code: 'LOANS.APPLICATION_REJECTED', category: 'LOANS',
    texts: { en: 'Loan rejected.', kn: 'ಸಾಲ ತಿರಸ್ಕರಿಸಲಾಗಿದೆ.' } },

  { code: 'ROLES.SYSTEM_TEMPLATE_UNDELETABLE', category: 'ROLES',
    texts: { en: 'Global and System templates cannot be deleted.', kn: 'ಜಾಗತಿಕ ಮತ್ತು ಸಿಸ್ಟಂ ಟೆಂಪ್ಲೇಟ್‌ಗಳನ್ನು ಅಳಿಸಲಾಗುವುದಿಲ್ಲ.' } },
  { code: 'ROLES.IN_USE', category: 'ROLES',
    texts: { en: 'Cannot delete role. {count} users are currently assigned to it.', kn: 'ಪಾತ್ರವನ್ನು ಅಳಿಸಲಾಗುವುದಿಲ್ಲ. ಪ್ರಸ್ತುತ {count} ಬಳಕೆದಾರರನ್ನು ಇದಕ್ಕೆ ನಿಯೋಜಿಸಲಾಗಿದೆ.' } },
  { code: 'ROLES.DELETED', category: 'ROLES',
    texts: { en: 'Role deleted successfully.', kn: 'ಪಾತ್ರವನ್ನು ಯಶಸ್ವಿಯಾಗಿ ಅಳಿಸಲಾಗಿದೆ.' } },

  { code: 'SYSTEM_JOBS.PLATFORM_SCHEDULE_CANCELLED', category: 'SYSTEM_JOBS',
    texts: { en: 'Platform-wide schedule cancelled.', kn: 'ಪ್ಲಾಟ್‌ಫಾರ್ಮ್-ವ್ಯಾಪ್ತಿಯ ವೇಳಾಪಟ್ಟಿಯನ್ನು ರದ್ದುಗೊಳಿಸಲಾಗಿದೆ.' } },
  { code: 'SYSTEM_JOBS.BANK_SCHEDULE_CANCELLED', category: 'SYSTEM_JOBS',
    texts: { en: 'Bank schedule cancelled.', kn: 'ಬ್ಯಾಂಕ್ ವೇಳಾಪಟ್ಟಿಯನ್ನು ರದ್ದುಗೊಳಿಸಲಾಗಿದೆ.' } },

  { code: 'NOTIFICATIONS.DELETED', category: 'NOTIFICATIONS',
    texts: { en: 'Notification deleted.', kn: 'ಅಧಿಸೂಚನೆ ಅಳಿಸಲಾಗಿದೆ.' } },
];

export async function seedSystemMessagesBatch2() {
  const repo = AppDataSource.getRepository(SystemMessageEntity);
  let created = 0;

  for (const m of MESSAGES) {
    const exists = await repo.findOne({ where: { code: m.code } });
    if (!exists) {
      // messageNumber assigned the same way SystemMessageService.create()
      // does (next sequential number within the category) — the seed
      // bypasses the service layer, so it replicates that logic here.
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
    `✅ System messages batch 2 seeded (${created} new, ${MESSAGES.length - created} already present)`,
  );
}
