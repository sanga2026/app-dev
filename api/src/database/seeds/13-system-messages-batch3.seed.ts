import { AppDataSource } from '../../config/data-source';
import { SystemMessageEntity } from '../../modules/system-messages/entities/system-message.entity';

/**
 * Third batch — the full users.service.ts sweep (the file with the most
 * remaining hardcoded messages in the app). Same idempotent seed pattern as
 * batches 1 and 2. Codes already seeded in batch 2 (USERS.PROFILE_UPDATED,
 * PROFILE_UPDATE_FAILED, PROFILE_RETRIEVED, DELETED, PASSWORD_UPDATED,
 * NOT_FOUND, CANNOT_DELETE_SELF, CANNOT_DELETE_PLATFORM_ACCOUNT) are
 * deliberately NOT repeated here.
 */
const MESSAGES: {
  code: string;
  category: string;
  texts: Record<string, string>;
  description?: string;
}[] = [
  { code: 'USERS.INVALID_LANGUAGE_CODE', category: 'USERS',
    texts: { en: "'{code}' is not a currently active platform language.", kn: "'{code}' ಪ್ರಸ್ತುತ ಸಕ್ರಿಯ ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಭಾಷೆಯಲ್ಲ." } },
  { code: 'USERS.LAST_PLATFORM_OWNER', category: 'USERS',
    texts: { en: 'Cannot {action} the last remaining active Platform Owner — at least one must always exist to administer the platform.', kn: 'ಕೊನೆಯ ಉಳಿದಿರುವ ಸಕ್ರಿಯ ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಓನರ್ ಅನ್ನು {action} ಮಾಡಲಾಗುವುದಿಲ್ಲ — ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಅನ್ನು ನಿರ್ವಹಿಸಲು ಕನಿಷ್ಠ ಒಬ್ಬರಾದರೂ ಯಾವಾಗಲೂ ಇರಬೇಕು.' } },
  { code: 'USERS.EMAIL_EXISTS', category: 'USERS',
    texts: { en: 'A user with this email already exists.', kn: 'ಈ ಇಮೇಲ್‌ ಹೊಂದಿರುವ ಬಳಕೆದಾರರು ಈಗಾಗಲೇ ಅಸ್ತಿತ್ವದಲ್ಲಿದ್ದಾರೆ.' } },
  { code: 'USERS.ROLE_REQUIRED', category: 'USERS',
    texts: { en: 'Role identifier (Slug) is required.', kn: 'ಪಾತ್ರ ಗುರುತಿಸುವಿಕೆ (Slug) ಅಗತ್ಯವಿದೆ.' } },
  { code: 'USERS.DEFAULT_LANGUAGE_REQUIRED', category: 'USERS',
    texts: { en: 'A default language is required (preferences.language).', kn: 'ಡೀಫಾಲ್ಟ್ ಭಾಷೆ ಅಗತ್ಯವಿದೆ (preferences.language).' } },
  { code: 'USERS.ROLE_NOT_AVAILABLE', category: 'USERS',
    texts: { en: "Role '{role}' is invalid or not available for your institution.", kn: "ಪಾತ್ರ '{role}' ಅಮಾನ್ಯವಾಗಿದೆ ಅಥವಾ ನಿಮ್ಮ ಸಂಸ್ಥೆಗೆ ಲಭ್ಯವಿಲ್ಲ." } },
  { code: 'USERS.ROLE_DISABLED', category: 'USERS',
    texts: { en: "Role '{role}' is disabled and cannot be assigned.", kn: "ಪಾತ್ರ '{role}' ನಿಷ್ಕ್ರಿಯಗೊಂಡಿದೆ ಮತ್ತು ನಿಯೋಜಿಸಲಾಗುವುದಿಲ್ಲ." } },
  { code: 'USERS.ONLY_PLATFORM_OWNER_CAN_ONBOARD_PLATFORM_OWNER', category: 'USERS',
    texts: { en: 'Security Policy: Only Platform Owners can onboard Platform Owners.', kn: 'ಭದ್ರತಾ ನೀತಿ: ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಓನರ್‌ಗಳು ಮಾತ್ರ ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಓನರ್‌ಗಳನ್ನು ಆನ್‌ಬೋರ್ಡ್ ಮಾಡಬಹುದು.' } },
  { code: 'USERS.ONLY_PLATFORM_OWNER_CAN_ONBOARD_SUPPORT', category: 'USERS',
    texts: { en: 'Security Policy: Only Platform Owners can onboard Support staff.', kn: 'ಭದ್ರತಾ ನೀತಿ: ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಓನರ್‌ಗಳು ಮಾತ್ರ ಸಪೋರ್ಟ್ ಸಿಬ್ಬಂದಿಯನ್ನು ಆನ್‌ಬೋರ್ಡ್ ಮಾಡಬಹುದು.' } },
  { code: 'USERS.INVALID_UUID_FIELD', category: 'USERS',
    texts: { en: "Validation Failed: The field '{field}' must be a valid UUID.", kn: "ಪರಿಶೀಲನೆ ವಿಫಲವಾಗಿದೆ: ಕ್ಷೇತ್ರ '{field}' ಮಾನ್ಯ UUID ಆಗಿರಬೇಕು." } },
  { code: 'USERS.AUDITOR_NEEDS_BRANCH', category: 'USERS',
    texts: { en: 'Branch is mandatory for the Auditor role.', kn: 'ಆಡಿಟರ್ ಪಾತ್ರಕ್ಕೆ ಶಾಖೆ ಕಡ್ಡಾಯವಾಗಿದೆ.' } },
  { code: 'USERS.BRANCH_NOT_FOUND', category: 'USERS',
    texts: { en: 'Selected branch was not found for this bank.', kn: 'ಆಯ್ಕೆಮಾಡಿದ ಶಾಖೆ ಈ ಬ್ಯಾಂಕ್‌ಗೆ ಕಂಡುಬಂದಿಲ್ಲ.' } },
  { code: 'USERS.BRANCH_SUSPENDED', category: 'USERS',
    texts: { en: "Cannot assign a user to suspended branch '{name}'.", kn: "ಅಮಾನತುಗೊಂಡ ಶಾಖೆ '{name}' ಗೆ ಬಳಕೆದಾರರನ್ನು ನಿಯೋಜಿಸಲಾಗುವುದಿಲ್ಲ." } },
  { code: 'USERS.ONBOARDED', category: 'USERS',
    texts: { en: 'User {firstName} successfully onboarded.', kn: 'ಬಳಕೆದಾರ {firstName} ಯಶಸ್ವಿಯಾಗಿ ಆನ್‌ಬೋರ್ಡ್ ಆಗಿದ್ದಾರೆ.' } },
  { code: 'USERS.ONBOARD_FAILED', category: 'USERS',
    texts: { en: 'User onboarding failed.', kn: 'ಬಳಕೆದಾರ ಆನ್‌ಬೋರ್ಡಿಂಗ್ ವಿಫಲವಾಗಿದೆ.' } },
  { code: 'USERS.ROLE_ASSIGN_INVALID', category: 'USERS',
    texts: { en: "Role assignment failed: '{role}' is not a valid role.", kn: "ಪಾತ್ರ ನಿಯೋಜನೆ ವಿಫಲವಾಗಿದೆ: '{role}' ಮಾನ್ಯ ಪಾತ್ರವಲ್ಲ." } },
  { code: 'USERS.CANNOT_ASSIGN_GLOBAL_ROLE', category: 'USERS',
    texts: { en: 'Escalation Denied: You do not have the authority to assign a Global Role.', kn: 'ಎಸ್ಕಲೇಶನ್ ನಿರಾಕರಿಸಲಾಗಿದೆ: ಜಾಗತಿಕ ಪಾತ್ರವನ್ನು ನಿಯೋಜಿಸಲು ನಿಮಗೆ ಅಧಿಕಾರವಿಲ್ಲ.' } },
  { code: 'USERS.ROLE_BELONGS_TO_ANOTHER_BANK', category: 'USERS',
    texts: { en: 'Access Denied: This role belongs to another institution.', kn: 'ಪ್ರವೇಶ ನಿರಾಕರಿಸಲಾಗಿದೆ: ಈ ಪಾತ್ರ ಇನ್ನೊಂದು ಸಂಸ್ಥೆಗೆ ಸೇರಿದೆ.' } },
  { code: 'USERS.AUDITOR_NEEDS_BRANCH_ASSIGN_FIRST', category: 'USERS',
    texts: { en: 'Branch is mandatory for the Auditor role — assign a branch to this user first.', kn: 'ಆಡಿಟರ್ ಪಾತ್ರಕ್ಕೆ ಶಾಖೆ ಕಡ್ಡಾಯವಾಗಿದೆ — ಮೊದಲು ಈ ಬಳಕೆದಾರರಿಗೆ ಶಾಖೆಯನ್ನು ನಿಯೋಜಿಸಿ.' } },
  { code: 'USERS.ROLE_ASSIGNED', category: 'USERS',
    texts: { en: "Role '{role}' assigned successfully to {firstName}.", kn: "ಪಾತ್ರ '{role}' ಅನ್ನು {firstName} ಗೆ ಯಶಸ್ವಿಯಾಗಿ ನಿಯೋಜಿಸಲಾಗಿದೆ." } },
  { code: 'USERS.ROLE_ASSIGN_FAILED', category: 'USERS',
    texts: { en: 'Failed to update user role.', kn: 'ಬಳಕೆದಾರ ಪಾತ್ರವನ್ನು ನವೀಕರಿಸಲು ವಿಫಲವಾಗಿದೆ.' } },
  { code: 'USERS.REQUESTER_CONTEXT_MISSING', category: 'USERS',
    texts: { en: 'Access Denied: Requester context is missing.', kn: 'ಪ್ರವೇಶ ನಿರಾಕರಿಸಲಾಗಿದೆ: ವಿನಂತಿಸುವವರ ಸಂದರ್ಭ ಕಾಣೆಯಾಗಿದೆ.' } },
  { code: 'USERS.NOT_LINKED_TO_INSTITUTION', category: 'USERS',
    texts: { en: 'Access Denied: Your account is not linked to an institution.', kn: 'ಪ್ರವೇಶ ನಿರಾಕರಿಸಲಾಗಿದೆ: ನಿಮ್ಮ ಖಾತೆ ಯಾವುದೇ ಸಂಸ್ಥೆಗೆ ಜೋಡಿಸಲ್ಪಟ್ಟಿಲ್ಲ.' } },
  { code: 'USERS.INVALID_BRANCH_UUID', category: 'USERS',
    texts: { en: "Invalid Format: '{branchId}' is not a valid Branch UUID.", kn: "ಅಮಾನ್ಯ ಸ್ವರೂಪ: '{branchId}' ಮಾನ್ಯ ಶಾಖೆ UUID ಅಲ್ಲ." } },
  { code: 'USERS.LIST_RETRIEVED', category: 'USERS',
    texts: { en: 'Successfully retrieved {count} user(s).', kn: '{count} ಬಳಕೆದಾರ(ರು) ಅನ್ನು ಯಶಸ್ವಿಯಾಗಿ ಪಡೆಯಲಾಗಿದೆ.' } },
  { code: 'USERS.INVALID_IDENTIFIER_FORMAT', category: 'USERS',
    texts: { en: 'Database Error: One of the provided identifiers is in an invalid format.', kn: 'ಡೇಟಾಬೇಸ್ ದೋಷ: ಒದಗಿಸಿದ ಗುರುತಿಸುವಿಕೆಗಳಲ್ಲಿ ಒಂದು ಅಮಾನ್ಯ ಸ್ವರೂಪದಲ್ಲಿದೆ.' } },
  { code: 'USERS.LIST_RETRIEVE_FAILED', category: 'USERS',
    texts: { en: 'Failed to retrieve user list.', kn: 'ಬಳಕೆದಾರ ಪಟ್ಟಿಯನ್ನು ಪಡೆಯಲು ವಿಫಲವಾಗಿದೆ.' } },
  { code: 'USERS.PROFILE_NOT_FOUND', category: 'USERS',
    texts: { en: "User profile '{identifier}' could not be located.", kn: "ಬಳಕೆದಾರ ಪ್ರೊಫೈಲ್ '{identifier}' ಪತ್ತೆಯಾಗಲಿಲ್ಲ." } },
  { code: 'USERS.FETCH_FAILED', category: 'USERS',
    texts: { en: 'Error retrieving user details.', kn: 'ಬಳಕೆದಾರ ವಿವರಗಳನ್ನು ಪಡೆಯುವಲ್ಲಿ ದೋಷ.' } },
  { code: 'USERS.CANNOT_VIEW_OTHER_INSTITUTION', category: 'USERS',
    texts: { en: 'Access Denied: You do not have permission to view users for this institution.', kn: 'ಪ್ರವೇಶ ನಿರಾಕರಿಸಲಾಗಿದೆ: ಈ ಸಂಸ್ಥೆಯ ಬಳಕೆದಾರರನ್ನು ವೀಕ್ಷಿಸಲು ನಿಮಗೆ ಅನುಮತಿ ಇಲ್ಲ.' } },
  { code: 'USERS.ADMIN_PROFILE_NOT_FOUND', category: 'USERS',
    texts: { en: 'Administrator profile not found within this institution.', kn: 'ಈ ಸಂಸ್ಥೆಯೊಳಗೆ ನಿರ್ವಾಹಕರ ಪ್ರೊಫೈಲ್ ಕಂಡುಬಂದಿಲ್ಲ.' } },
  { code: 'USERS.PROFILE_FETCH_UNEXPECTED_ERROR', category: 'USERS',
    texts: { en: 'An unexpected error occurred while retrieving the user profile.', kn: 'ಬಳಕೆದಾರ ಪ್ರೊಫೈಲ್ ಅನ್ನು ಪಡೆಯುವಾಗ ಅನಿರೀಕ್ಷಿತ ದೋಷ ಸಂಭವಿಸಿದೆ.' } },
  { code: 'USERS.BANK_USERS_FETCH_FAILED', category: 'USERS',
    texts: { en: 'Failed to retrieve bank administrators.', kn: 'ಬ್ಯಾಂಕ್ ನಿರ್ವಾಹಕರನ್ನು ಪಡೆಯಲು ವಿಫಲವಾಗಿದೆ.' } },
  { code: 'USERS.REPORTS_TO_REQUIRED', category: 'USERS',
    texts: { en: 'Reports To is mandatory for this hierarchy level — select who this user reports to.', kn: 'ಈ ಶ್ರೇಣಿ ಮಟ್ಟಕ್ಕೆ "ಇವರಿಗೆ ವರದಿ ಮಾಡುತ್ತಾರೆ" ಕಡ್ಡಾಯವಾಗಿದೆ — ಈ ಬಳಕೆದಾರರು ಯಾರಿಗೆ ವರದಿ ಮಾಡುತ್ತಾರೆ ಎಂಬುದನ್ನು ಆಯ್ಕೆಮಾಡಿ.' } },
  { code: 'USERS.CANNOT_REPORT_TO_SELF', category: 'USERS',
    texts: { en: 'A user cannot report to themself.', kn: 'ಒಬ್ಬ ಬಳಕೆದಾರರು ತಮಗೆ ತಾವೇ ವರದಿ ಮಾಡಲು ಸಾಧ್ಯವಿಲ್ಲ.' } },
  { code: 'USERS.MANAGER_INVALID_OR_INACTIVE', category: 'USERS',
    texts: { en: 'The selected manager is invalid or inactive.', kn: 'ಆಯ್ಕೆಮಾಡಿದ ಮ್ಯಾನೇಜರ್ ಅಮಾನ್ಯ ಅಥವಾ ನಿಷ್ಕ್ರಿಯವಾಗಿದ್ದಾರೆ.' } },
  { code: 'USERS.MANAGER_NOT_FLAGGED', category: 'USERS',
    texts: { en: '{firstName} {lastName} is not flagged as a manager — enable "Manager" on their profile first, or pick someone else.', kn: '{firstName} {lastName} ಅವರನ್ನು ಮ್ಯಾನೇಜರ್ ಎಂದು ಗುರುತಿಸಲಾಗಿಲ್ಲ — ಮೊದಲು ಅವರ ಪ್ರೊಫೈಲ್‌ನಲ್ಲಿ "ಮ್ಯಾನೇಜರ್" ಅನ್ನು ಸಕ್ರಿಯಗೊಳಿಸಿ, ಅಥವಾ ಬೇರೊಬ್ಬರನ್ನು ಆಯ್ಕೆಮಾಡಿ.' } },
  { code: 'USERS.MANAGER_DIFFERENT_INSTITUTION', category: 'USERS',
    texts: { en: 'The selected manager must belong to the same institution.', kn: 'ಆಯ್ಕೆಮಾಡಿದ ಮ್ಯಾನೇಜರ್ ಅದೇ ಸಂಸ್ಥೆಗೆ ಸೇರಿರಬೇಕು.' } },
  { code: 'USERS.MANAGER_WRONG_HIERARCHY_LEVEL', category: 'USERS',
    texts: { en: 'The selected manager must be at hierarchy level {requiredLevel} (one tier senior) — {firstName} {lastName} is at {actualLevel}.', kn: 'ಆಯ್ಕೆಮಾಡಿದ ಮ್ಯಾನೇಜರ್ ಶ್ರೇಣಿ ಮಟ್ಟ {requiredLevel} ನಲ್ಲಿರಬೇಕು (ಒಂದು ಹಂತ ಹಿರಿಯ) — {firstName} {lastName} {actualLevel} ನಲ್ಲಿದ್ದಾರೆ.' } },
  { code: 'USERS.REPORTING_CHAIN_LOOP', category: 'USERS',
    texts: { en: 'This selection would create a reporting-chain loop.', kn: 'ಈ ಆಯ್ಕೆ ವರದಿ-ಸರಪಳಿ ಲೂಪ್ ಅನ್ನು ಸೃಷ್ಟಿಸುತ್ತದೆ.' } },
  { code: 'USERS.IMMUTABLE_FIELDS', category: 'USERS',
    texts: { en: 'Security Violation: Immutable fields: {fields}', kn: 'ಭದ್ರತಾ ಉಲ್ಲಂಘನೆ: ಬದಲಾಯಿಸಲಾಗದ ಕ್ಷೇತ್ರಗಳು: {fields}' } },
  { code: 'USERS.ROLE_ID_NOT_AVAILABLE', category: 'USERS',
    texts: { en: "The role with ID '{roleId}' is invalid or not available for this institution.", kn: "ID '{roleId}' ಹೊಂದಿರುವ ಪಾತ್ರ ಅಮಾನ್ಯವಾಗಿದೆ ಅಥವಾ ಈ ಸಂಸ್ಥೆಗೆ ಲಭ್ಯವಿಲ್ಲ." } },
  { code: 'USERS.CANNOT_ASSIGN_PLATFORM_ROLE', category: 'USERS',
    texts: { en: 'Security Policy: You do not have clearance to assign Platform Owner or Support roles.', kn: 'ಭದ್ರತಾ ನೀತಿ: ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಓನರ್ ಅಥವಾ ಸಪೋರ್ಟ್ ಪಾತ್ರಗಳನ್ನು ನಿಯೋಜಿಸಲು ನಿಮಗೆ ಅನುಮತಿ ಇಲ್ಲ.' } },
  { code: 'USERS.ROLE_SLUG_NOT_AVAILABLE', category: 'USERS',
    texts: { en: "The role '{role}' is invalid or not available for this institution.", kn: "ಪಾತ್ರ '{role}' ಅಮಾನ್ಯವಾಗಿದೆ ಅಥವಾ ಈ ಸಂಸ್ಥೆಗೆ ಲಭ್ಯವಿಲ್ಲ." } },
  { code: 'USERS.ASSIGN_BRANCH_SUSPENDED', category: 'USERS',
    texts: { en: "Cannot assign this user to suspended branch '{name}'.", kn: "ಅಮಾನತುಗೊಂಡ ಶಾಖೆ '{name}' ಗೆ ಈ ಬಳಕೆದಾರರನ್ನು ನಿಯೋಜಿಸಲಾಗುವುದಿಲ್ಲ." } },
  { code: 'USERS.IS_LOAN_APPROVER', category: 'USERS',
    texts: { en: 'Cannot delete this user — they are configured as a loan approver for {count} branch(es). Remove them from Loan Approval Limits first.', kn: 'ಈ ಬಳಕೆದಾರರನ್ನು ಅಳಿಸಲಾಗುವುದಿಲ್ಲ — ಅವರು {count} ಶಾಖೆ(ಗಳಿಗೆ) ಸಾಲ ಅನುಮೋದಕರಾಗಿ ಸಂರಚಿಸಲಾಗಿದೆ. ಮೊದಲು ಅವರನ್ನು ಸಾಲ ಅನುಮೋದನೆ ಮಿತಿಗಳಿಂದ ತೆಗೆದುಹಾಕಿ.' } },
  { code: 'USERS.DELETE_FAILED', category: 'USERS',
    texts: { en: 'Failed to delete user due to a system error.', kn: 'ಸಿಸ್ಟಂ ದೋಷದಿಂದಾಗಿ ಬಳಕೆದಾರರನ್ನು ಅಳಿಸಲು ವಿಫಲವಾಗಿದೆ.' } },
  { code: 'USERS.NOT_FOUND_ACCOUNT', category: 'USERS',
    texts: { en: 'User account not found.', kn: 'ಬಳಕೆದಾರ ಖಾತೆ ಕಂಡುಬಂದಿಲ್ಲ.' } },
  { code: 'USERS.CANNOT_RESET_OWN_PASSWORD', category: 'USERS',
    texts: { en: 'You cannot reset your own password using this flow.', kn: 'ಈ ಪ್ರಕ್ರಿಯೆಯನ್ನು ಬಳಸಿಕೊಂಡು ನಿಮ್ಮ ಸ್ವಂತ ಪಾಸ್‌ವರ್ಡ್ ಅನ್ನು ಮರುಹೊಂದಿಸಲು ಸಾಧ್ಯವಿಲ್ಲ.' } },
  { code: 'USERS.CANNOT_RESET_PLATFORM_PASSWORD', category: 'USERS',
    texts: { en: 'Security Policy: You do not have clearance to reset Platform Owner or Support passwords.', kn: 'ಭದ್ರತಾ ನೀತಿ: ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಓನರ್ ಅಥವಾ ಸಪೋರ್ಟ್ ಪಾಸ್‌ವರ್ಡ್‌ಗಳನ್ನು ಮರುಹೊಂದಿಸಲು ನಿಮಗೆ ಅನುಮತಿ ಇಲ್ಲ.' } },
  { code: 'USERS.PASSWORD_RESET_UNLOCKED_EMAILED', category: 'USERS',
    texts: { en: 'Account unlocked; a new temporary password was generated and emailed to the account owner.', kn: 'ಖಾತೆ ಅನ್‌ಲಾಕ್ ಆಗಿದೆ; ಹೊಸ ತಾತ್ಕಾಲಿಕ ಪಾಸ್‌ವರ್ಡ್ ಅನ್ನು ರಚಿಸಿ ಖಾತೆ ಮಾಲೀಕರಿಗೆ ಇಮೇಲ್ ಮಾಡಲಾಗಿದೆ.' } },
  { code: 'USERS.PASSWORD_RESET_EMAILED', category: 'USERS',
    texts: { en: 'Temporary password generated and emailed to the account owner.', kn: 'ತಾತ್ಕಾಲಿಕ ಪಾಸ್‌ವರ್ಡ್ ಅನ್ನು ರಚಿಸಿ ಖಾತೆ ಮಾಲೀಕರಿಗೆ ಇಮೇಲ್ ಮಾಡಲಾಗಿದೆ.' } },
  { code: 'USERS.PASSWORD_RESET_EMAIL_UNCONFIRMED', category: 'USERS',
    texts: { en: 'Temporary password generated, but delivery could not be confirmed — see System Logs.', kn: 'ತಾತ್ಕಾಲಿಕ ಪಾಸ್‌ವರ್ಡ್ ರಚಿಸಲಾಗಿದೆ, ಆದರೆ ವಿತರಣೆ ದೃಢೀಕರಿಸಲಾಗಲಿಲ್ಲ — ಸಿಸ್ಟಂ ಲಾಗ್‌ಗಳನ್ನು ನೋಡಿ.' } },
  { code: 'USERS.PASSWORD_RESET_UNLOCKED', category: 'USERS',
    texts: { en: 'Account unlocked and a new temporary password was generated.', kn: 'ಖಾತೆ ಅನ್‌ಲಾಕ್ ಆಗಿದೆ ಮತ್ತು ಹೊಸ ತಾತ್ಕಾಲಿಕ ಪಾಸ್‌ವರ್ಡ್ ಅನ್ನು ರಚಿಸಲಾಗಿದೆ.' } },
  { code: 'USERS.PASSWORD_RESET_GENERATED', category: 'USERS',
    texts: { en: 'Temporary password generated successfully.', kn: 'ತಾತ್ಕಾಲಿಕ ಪಾಸ್‌ವರ್ಡ್ ಅನ್ನು ಯಶಸ್ವಿಯಾಗಿ ರಚಿಸಲಾಗಿದೆ.' } },
  { code: 'USERS.INCORRECT_CURRENT_PASSWORD', category: 'USERS',
    texts: { en: 'Incorrect current password.', kn: 'ಪ್ರಸ್ತುತ ಪಾಸ್‌ವರ್ಡ್ ತಪ್ಪಾಗಿದೆ.' } },
  { code: 'USERS.CANNOT_DEACTIVATE_SELF', category: 'USERS',
    texts: { en: 'Security Policy: You cannot deactivate your own account. Please contact another administrator.', kn: 'ಭದ್ರತಾ ನೀತಿ: ನಿಮ್ಮ ಸ್ವಂತ ಖಾತೆಯನ್ನು ನಿಷ್ಕ್ರಿಯಗೊಳಿಸಲು ಸಾಧ್ಯವಿಲ್ಲ. ದಯವಿಟ್ಟು ಇನ್ನೊಬ್ಬ ನಿರ್ವಾಹಕರನ್ನು ಸಂಪರ್ಕಿಸಿ.' } },
  { code: 'USERS.CANNOT_SUSPEND_PLATFORM_ACCOUNT', category: 'USERS',
    texts: { en: 'Access Denied: You do not have authority to suspend a Platform Owner or Support account.', kn: 'ಪ್ರವೇಶ ನಿರಾಕರಿಸಲಾಗಿದೆ: ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಓನರ್ ಅಥವಾ ಸಪೋರ್ಟ್ ಖಾತೆಯನ್ನು ಅಮಾನತುಗೊಳಿಸಲು ನಿಮಗೆ ಅಧಿಕಾರವಿಲ್ಲ.' } },
  { code: 'USERS.STATUS_ACTIVATED', category: 'USERS',
    texts: { en: 'User account has been activated successfully.', kn: 'ಬಳಕೆದಾರ ಖಾತೆಯನ್ನು ಯಶಸ್ವಿಯಾಗಿ ಸಕ್ರಿಯಗೊಳಿಸಲಾಗಿದೆ.' } },
  { code: 'USERS.STATUS_SUSPENDED', category: 'USERS',
    texts: { en: 'User account has been suspended successfully.', kn: 'ಬಳಕೆದಾರ ಖಾತೆಯನ್ನು ಯಶಸ್ವಿಯಾಗಿ ಅಮಾನತುಗೊಳಿಸಲಾಗಿದೆ.' } },
  { code: 'USERS.STATUS_UPDATE_FAILED', category: 'USERS',
    texts: { en: 'Failed to update user status.', kn: 'ಬಳಕೆದಾರ ಸ್ಥಿತಿಯನ್ನು ನವೀಕರಿಸಲು ವಿಫಲವಾಗಿದೆ.' } },
  { code: 'USERS.BRANCH_STAFF_FETCH_FAILED', category: 'USERS',
    texts: { en: 'Failed to retrieve branch personnel.', kn: 'ಶಾಖೆ ಸಿಬ್ಬಂದಿಯನ್ನು ಪಡೆಯಲು ವಿಫಲವಾಗಿದೆ.' } },

  { code: 'AUTH.LOGIN_LOOKUP_FAILED', category: 'AUTH',
    texts: { en: 'An error occurred while processing your login. Please try again later.', kn: 'ನಿಮ್ಮ ಲಾಗಿನ್ ಅನ್ನು ಪ್ರಕ್ರಿಯೆಗೊಳಿಸುವಾಗ ದೋಷ ಸಂಭವಿಸಿದೆ. ದಯವಿಟ್ಟು ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.' } },
  { code: 'AUTH.CREDENTIAL_LOOKUP_FAILED', category: 'AUTH',
    texts: { en: 'A database error occurred while verifying user credentials.', kn: 'ಬಳಕೆದಾರ ರುಜುವಾತುಗಳನ್ನು ಪರಿಶೀಲಿಸುವಾಗ ಡೇಟಾಬೇಸ್ ದೋಷ ಸಂಭವಿಸಿದೆ.' } },
];

export async function seedSystemMessagesBatch3() {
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
    `✅ System messages batch 3 seeded (${created} new, ${MESSAGES.length - created} already present)`,
  );
}
