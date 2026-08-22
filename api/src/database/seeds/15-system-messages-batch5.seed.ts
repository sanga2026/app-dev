import { AppDataSource } from '../../config/data-source';
import { SystemMessageEntity } from '../../modules/system-messages/entities/system-message.entity';

/**
 * Fifth batch — customers.service.ts, branches.service.ts, and
 * billing-reminder.service.ts. Same idempotent seed pattern as batches 1-4.
 * Codes already seeded in batch 2 (CUSTOMERS.PROFILE_UPDATED,
 * SECURITY_MATRIX_UPDATED, KYC_VERIFIED, KYC_VERIFY_FAILED, KYC_REJECTED,
 * KYC_REJECT_FAILED; BRANCHES.UPDATED, UPDATE_FAILED, NOT_YET_ACTIVATED,
 * STATUS_UPDATED, ACTIVATED) are deliberately not repeated here.
 */
const MESSAGES: {
  code: string;
  category: string;
  texts: Record<string, string>;
  description?: string;
}[] = [
  { code: 'CUSTOMERS.BANK_ID_REQUIRED', category: 'CUSTOMERS',
    texts: { en: 'Institutional Error: Target Bank ID is required.', kn: 'ಸಾಂಸ್ಥಿಕ ದೋಷ: ಗುರಿ ಬ್ಯಾಂಕ್ ID ಅಗತ್ಯವಿದೆ.' } },
  { code: 'CUSTOMERS.BANK_INACTIVE', category: 'CUSTOMERS',
    texts: { en: "Onboarding Blocked: Parent Bank '{name}' is currently Inactive.", kn: "ಆನ್‌ಬೋರ್ಡಿಂಗ್ ನಿರ್ಬಂಧಿಸಲಾಗಿದೆ: ಮೂಲ ಬ್ಯಾಂಕ್ '{name}' ಪ್ರಸ್ತುತ ನಿಷ್ಕ್ರಿಯವಾಗಿದೆ." } },
  { code: 'CUSTOMERS.BRANCH_REQUIRED', category: 'CUSTOMERS',
    texts: { en: 'Operational Error: A Home Branch must be assigned.', kn: 'ಕಾರ್ಯಾಚರಣೆ ದೋಷ: ಮೂಲ ಶಾಖೆಯನ್ನು ನಿಯೋಜಿಸಬೇಕು.' } },
  { code: 'CUSTOMERS.BRANCH_SUSPENDED', category: 'CUSTOMERS',
    texts: { en: "Onboarding Blocked: Branch '{name}' is suspended.", kn: "ಆನ್‌ಬೋರ್ಡಿಂಗ್ ನಿರ್ಬಂಧಿಸಲಾಗಿದೆ: ಶಾಖೆ '{name}' ಅಮಾನತುಗೊಂಡಿದೆ." } },
  { code: 'CUSTOMERS.BRANCH_BANK_MISMATCH', category: 'CUSTOMERS',
    texts: { en: 'Security Violation: Selected branch does not belong to the verified Bank.', kn: 'ಭದ್ರತಾ ಉಲ್ಲಂಘನೆ: ಆಯ್ಕೆಮಾಡಿದ ಶಾಖೆ ಪರಿಶೀಲಿಸಿದ ಬ್ಯಾಂಕ್‌ಗೆ ಸೇರಿಲ್ಲ.' } },
  { code: 'CUSTOMERS.DOCUMENT_TYPE_UNSUPPORTED', category: 'CUSTOMERS',
    texts: { en: "Compliance Error: Government ID type '{type}' is not supported.", kn: "ಅನುಸರಣೆ ದೋಷ: ಸರ್ಕಾರಿ ID ಪ್ರಕಾರ '{type}' ಬೆಂಬಲಿತವಾಗಿಲ್ಲ." } },
  { code: 'CUSTOMERS.GOVERNMENT_ID_REQUIRED', category: 'CUSTOMERS',
    texts: { en: 'Compliance Error: Government ID identifier value is mandatory.', kn: 'ಅನುಸರಣೆ ದೋಷ: ಸರ್ಕಾರಿ ID ಗುರುತಿಸುವಿಕೆ ಮೌಲ್ಯ ಕಡ್ಡಾಯವಾಗಿದೆ.' } },
  { code: 'CUSTOMERS.GOVERNMENT_ID_FORMAT_INVALID', category: 'CUSTOMERS',
    texts: { en: "Compliance Error: Government ID does not match the expected format for '{name}'.", kn: "ಅನುಸರಣೆ ದೋಷ: ಸರ್ಕಾರಿ ID '{name}' ಗಾಗಿ ನಿರೀಕ್ಷಿತ ಸ್ವರೂಪಕ್ಕೆ ಹೊಂದಿಕೆಯಾಗುವುದಿಲ್ಲ." } },
  { code: 'CUSTOMERS.DUPLICATE_GOVERNMENT_ID', category: 'CUSTOMERS',
    texts: { en: 'Identity Conflict: Customer with this ID is already registered at {name}.', kn: 'ಗುರುತು ಸಂಘರ್ಷ: ಈ ID ಹೊಂದಿರುವ ಗ್ರಾಹಕ ಈಗಾಗಲೇ {name} ನಲ್ಲಿ ನೋಂದಾಯಿಸಲಾಗಿದೆ.' } },
  { code: 'CUSTOMERS.ONBOARDED_AUTO_VERIFIED', category: 'CUSTOMERS',
    texts: { en: 'Customer {firstName} onboarded and KYC auto-verified (no approver configured for this branch). CIF: {customerNumber}', kn: 'ಗ್ರಾಹಕ {firstName} ಆನ್‌ಬೋರ್ಡ್ ಆಗಿದ್ದಾರೆ ಮತ್ತು KYC ಸ್ವಯಂ-ಪರಿಶೀಲಿಸಲಾಗಿದೆ (ಈ ಶಾಖೆಗೆ ಅನುಮೋದಕ ಸಂರಚಿಸಲಾಗಿಲ್ಲ). CIF: {customerNumber}' } },
  { code: 'CUSTOMERS.ONBOARDED_PENDING_KYC', category: 'CUSTOMERS',
    texts: { en: 'Customer {firstName} onboarded and pending KYC verification. CIF: {customerNumber}', kn: 'ಗ್ರಾಹಕ {firstName} ಆನ್‌ಬೋರ್ಡ್ ಆಗಿದ್ದಾರೆ ಮತ್ತು KYC ಪರಿಶೀಲನೆ ಬಾಕಿ ಇದೆ. CIF: {customerNumber}' } },
  { code: 'CUSTOMERS.ONBOARD_FAILED', category: 'CUSTOMERS',
    texts: { en: 'Critical failure during customer onboarding process.', kn: 'ಗ್ರಾಹಕ ಆನ್‌ಬೋರ್ಡಿಂಗ್ ಪ್ರಕ್ರಿಯೆಯಲ್ಲಿ ನಿರ್ಣಾಯಕ ವಿಫಲತೆ.' } },
  { code: 'CUSTOMERS.RECORD_NOT_FOUND', category: 'CUSTOMERS',
    texts: { en: "Customer record '{identifier}' not found.", kn: "ಗ್ರಾಹಕ ದಾಖಲೆ '{identifier}' ಕಂಡುಬಂದಿಲ್ಲ." } },
  { code: 'CUSTOMERS.FETCH_FAILED', category: 'CUSTOMERS',
    texts: { en: 'An error occurred while retrieving customer details.', kn: 'ಗ್ರಾಹಕ ವಿವರಗಳನ್ನು ಪಡೆಯುವಾಗ ದೋಷ ಸಂಭವಿಸಿದೆ.' } },
  { code: 'CUSTOMERS.UPDATE_DENIED_STATUS', category: 'CUSTOMERS',
    texts: { en: 'Update Denied: Account status is marked as {reason}. Profile modifications frozen.', kn: 'ನವೀಕರಣ ನಿರಾಕರಿಸಲಾಗಿದೆ: ಖಾತೆ ಸ್ಥಿತಿಯನ್ನು {reason} ಎಂದು ಗುರುತಿಸಲಾಗಿದೆ. ಪ್ರೊಫೈಲ್ ಮಾರ್ಪಾಡುಗಳನ್ನು ಸ್ಥಗಿತಗೊಳಿಸಲಾಗಿದೆ.' } },
  { code: 'CUSTOMERS.IMMUTABLE_FIELDS', category: 'CUSTOMERS',
    texts: { en: 'Security Policy: Permanent operational keys ({fields}) cannot be altered.', kn: 'ಭದ್ರತಾ ನೀತಿ: ಶಾಶ್ವತ ಕಾರ್ಯಾಚರಣೆ ಕೀಗಳನ್ನು ({fields}) ಬದಲಾಯಿಸಲಾಗುವುದಿಲ್ಲ.' } },
  { code: 'CUSTOMERS.UPDATE_FAILED', category: 'CUSTOMERS',
    texts: { en: 'Technical failure during profile update execution.', kn: 'ಪ್ರೊಫೈಲ್ ನವೀಕರಣ ಕಾರ್ಯಗತಗೊಳಿಸುವಿಕೆಯಲ್ಲಿ ತಾಂತ್ರಿಕ ವಿಫಲತೆ.' } },
  { code: 'CUSTOMERS.LIST_RETRIEVED', category: 'CUSTOMERS',
    texts: { en: 'Successfully indexed {count} records.', kn: '{count} ದಾಖಲೆಗಳನ್ನು ಯಶಸ್ವಿಯಾಗಿ ಸೂಚಿಕೆಗೊಳಿಸಲಾಗಿದೆ.' } },
  { code: 'CUSTOMERS.LIST_RETRIEVE_FAILED', category: 'CUSTOMERS',
    texts: { en: 'Failed to compile customer master records directory.', kn: 'ಗ್ರಾಹಕ ಮಾಸ್ಟರ್ ದಾಖಲೆಗಳ ಡೈರೆಕ್ಟರಿಯನ್ನು ಸಂಗ್ರಹಿಸಲು ವಿಫಲವಾಗಿದೆ.' } },
  { code: 'CUSTOMERS.STATUS_UPDATE_FAILED', category: 'CUSTOMERS',
    texts: { en: 'Failed to resolve profile status modification request.', kn: 'ಪ್ರೊಫೈಲ್ ಸ್ಥಿತಿ ಮಾರ್ಪಾಡು ವಿನಂತಿಯನ್ನು ಪರಿಹರಿಸಲು ವಿಫಲವಾಗಿದೆ.' } },
  { code: 'CUSTOMERS.NOT_KYC_APPROVER', category: 'CUSTOMERS',
    texts: { en: 'Access Denied: You are not a configured KYC approver for this branch.', kn: 'ಪ್ರವೇಶ ನಿರಾಕರಿಸಲಾಗಿದೆ: ನೀವು ಈ ಶಾಖೆಗೆ ಸಂರಚಿತ KYC ಅನುಮೋದಕರಲ್ಲ.' } },
  { code: 'CUSTOMERS.KYC_ACCESS_DENIED', category: 'CUSTOMERS',
    texts: { en: 'Access Denied: You do not have permission to access this customer record.', kn: 'ಪ್ರವೇಶ ನಿರಾಕರಿಸಲಾಗಿದೆ: ಈ ಗ್ರಾಹಕ ದಾಖಲೆಯನ್ನು ಪ್ರವೇಶಿಸಲು ನಿಮಗೆ ಅನುಮತಿ ಇಲ್ಲ.' } },
  { code: 'CUSTOMERS.KYC_NOT_PENDING', category: 'CUSTOMERS',
    texts: { en: 'Workflow Violation: Customer KYC is {kycStatus}, but PENDING is required.', kn: 'ಕಾರ್ಯಹರಿವು ಉಲ್ಲಂಘನೆ: ಗ್ರಾಹಕ KYC {kycStatus} ಆಗಿದೆ, ಆದರೆ PENDING ಅಗತ್ಯವಿದೆ.' } },

  { code: 'BRANCHES.PARENT_BANK_NOT_FOUND', category: 'BRANCHES',
    texts: { en: 'Parent Bank not found.', kn: 'ಮೂಲ ಬ್ಯಾಂಕ್ ಕಂಡುಬಂದಿಲ್ಲ.' } },
  { code: 'BRANCHES.PARENT_BANK_INACTIVE', category: 'BRANCHES',
    texts: { en: "Operational Block: Parent Bank '{name}' is currently inactive.", kn: "ಕಾರ್ಯಾಚರಣೆ ನಿರ್ಬಂಧ: ಮೂಲ ಬ್ಯಾಂಕ್ '{name}' ಪ್ರಸ್ತುತ ನಿಷ್ಕ್ರಿಯವಾಗಿದೆ." } },
  { code: 'BRANCHES.PLAN_REQUIRED', category: 'BRANCHES',
    texts: { en: "A subscription plan is mandatory — '{name}' requires each new branch to have its own plan before onboarding.", kn: "ಚಂದಾದಾರಿಕೆ ಯೋಜನೆ ಕಡ್ಡಾಯವಾಗಿದೆ — '{name}' ಪ್ರತಿ ಹೊಸ ಶಾಖೆಗೆ ಆನ್‌ಬೋರ್ಡಿಂಗ್ ಮೊದಲು ಸ್ವಂತ ಯೋಜನೆಯನ್ನು ಹೊಂದಬೇಕೆಂದು ಅಗತ್ಯಪಡಿಸುತ್ತದೆ." } },
  { code: 'BRANCHES.BILLING_CYCLE_REQUIRED', category: 'BRANCHES',
    texts: { en: "A billing cycle is mandatory — '{name}' requires each new branch to have its own billing cycle before onboarding.", kn: "ಬಿಲ್ಲಿಂಗ್ ಚಕ್ರ ಕಡ್ಡಾಯವಾಗಿದೆ — '{name}' ಪ್ರತಿ ಹೊಸ ಶಾಖೆಗೆ ಆನ್‌ಬೋರ್ಡಿಂಗ್ ಮೊದಲು ಸ್ವಂತ ಬಿಲ್ಲಿಂಗ್ ಚಕ್ರವನ್ನು ಹೊಂದಬೇಕೆಂದು ಅಗತ್ಯಪಡಿಸುತ್ತದೆ." } },
  { code: 'BRANCHES.IFSC_PREFIX_MISMATCH', category: 'BRANCHES',
    texts: { en: 'IFSC Prefix Mismatch: Must start with {bankPrefix}.', kn: 'IFSC ಪೂರ್ವಪ್ರತ್ಯಯ ಹೊಂದಿಕೆಯಾಗುತ್ತಿಲ್ಲ: {bankPrefix} ನೊಂದಿಗೆ ಪ್ರಾರಂಭವಾಗಬೇಕು.' } },
  { code: 'BRANCHES.PARENT_BRANCH_NOT_FOUND', category: 'BRANCHES',
    texts: { en: 'The selected parent branch was not found.', kn: 'ಆಯ್ಕೆಮಾಡಿದ ಮೂಲ ಶಾಖೆ ಕಂಡುಬಂದಿಲ್ಲ.' } },
  { code: 'BRANCHES.PARENT_BRANCH_DIFFERENT_BANK', category: 'BRANCHES',
    texts: { en: 'Parent branch must belong to the same bank.', kn: 'ಮೂಲ ಶಾಖೆ ಅದೇ ಬ್ಯಾಂಕ್‌ಗೆ ಸೇರಿರಬೇಕು.' } },
  { code: 'BRANCHES.PARENT_BRANCH_SUSPENDED', category: 'BRANCHES',
    texts: { en: "Parent branch '{name}' is suspended and cannot be used in the reporting hierarchy.", kn: "ಮೂಲ ಶಾಖೆ '{name}' ಅಮಾನತುಗೊಂಡಿದೆ ಮತ್ತು ವರದಿ ಶ್ರೇಣಿಯಲ್ಲಿ ಬಳಸಲಾಗುವುದಿಲ್ಲ." } },
  { code: 'BRANCHES.SUBSCRIPTION_ASSIGN_FAILED', category: 'BRANCHES',
    texts: { en: 'Failed to assign a subscription plan to this branch — onboarding was not completed.', kn: 'ಈ ಶಾಖೆಗೆ ಚಂದಾದಾರಿಕೆ ಯೋಜನೆಯನ್ನು ನಿಯೋಜಿಸಲು ವಿಫಲವಾಗಿದೆ — ಆನ್‌ಬೋರ್ಡಿಂಗ್ ಪೂರ್ಣಗೊಂಡಿಲ್ಲ.' } },
  { code: 'BRANCHES.ONBOARDED_ACTIVATION_PENDING', category: 'BRANCHES',
    texts: { en: "Branch '{name}' onboarded successfully with code {branchCode}. It will become operational once its deploy checklist is complete and it is deployed.", kn: "ಶಾಖೆ '{name}' ಕೋಡ್ {branchCode} ನೊಂದಿಗೆ ಯಶಸ್ವಿಯಾಗಿ ಆನ್‌ಬೋರ್ಡ್ ಆಗಿದೆ. ಇದರ ನಿಯೋಜನಾ ಪರಿಶೀಲನಾಪಟ್ಟಿ ಪೂರ್ಣಗೊಂಡ ನಂತರ ಮತ್ತು ಅದು ನಿಯೋಜಿಸಲ್ಪಟ್ಟ ನಂತರ ಇದು ಕಾರ್ಯಾಚರಣೆಗೆ ಬರುತ್ತದೆ." } },
  { code: 'BRANCHES.ONBOARDED', category: 'BRANCHES',
    texts: { en: "Branch '{name}' onboarded successfully with code {branchCode}.", kn: "ಶಾಖೆ '{name}' ಕೋಡ್ {branchCode} ನೊಂದಿಗೆ ಯಶಸ್ವಿಯಾಗಿ ಆನ್‌ಬೋರ್ಡ್ ಆಗಿದೆ." } },
  { code: 'BRANCHES.DUPLICATE_KEY', category: 'BRANCHES',
    texts: { en: 'Identity Conflict: A branch with this Name, IFSC or Branch Code already exists.', kn: 'ಗುರುತು ಸಂಘರ್ಷ: ಈ ಹೆಸರು, IFSC ಅಥವಾ ಶಾಖೆ ಕೋಡ್ ಹೊಂದಿರುವ ಶಾಖೆ ಈಗಾಗಲೇ ಅಸ್ತಿತ್ವದಲ್ಲಿದೆ.' } },
  { code: 'BRANCHES.CREATE_FAILED', category: 'BRANCHES',
    texts: { en: 'Critical technical error during branch creation.', kn: 'ಶಾಖೆ ರಚನೆಯಲ್ಲಿ ನಿರ್ಣಾಯಕ ತಾಂತ್ರಿಕ ದೋಷ.' } },
  { code: 'BRANCHES.LOOKUP_FAILED', category: 'BRANCHES',
    texts: { en: 'Branch lookup failed or access restricted.', kn: 'ಶಾಖೆ ಹುಡುಕಾಟ ವಿಫಲವಾಗಿದೆ ಅಥವಾ ಪ್ರವೇಶ ನಿರ್ಬಂಧಿಸಲಾಗಿದೆ.' } },
  { code: 'BRANCHES.FETCH_FAILED', category: 'BRANCHES',
    texts: { en: 'An error occurred while retrieving branch details.', kn: 'ಶಾಖೆ ವಿವರಗಳನ್ನು ಪಡೆಯುವಾಗ ದೋಷ ಸಂಭವಿಸಿದೆ.' } },
  { code: 'BRANCHES.LIST_RETRIEVED', category: 'BRANCHES',
    texts: { en: 'Successfully retrieved branches.', kn: 'ಶಾಖೆಗಳನ್ನು ಯಶಸ್ವಿಯಾಗಿ ಪಡೆಯಲಾಗಿದೆ.' } },
  { code: 'BRANCHES.LIST_LOAD_FAILED', category: 'BRANCHES',
    texts: { en: 'Could not load branches.', kn: 'ಶಾಖೆಗಳನ್ನು ಲೋಡ್ ಮಾಡಲಾಗಲಿಲ್ಲ.' } },
  { code: 'BRANCHES.IMMUTABLE_FIELDS', category: 'BRANCHES',
    texts: { en: 'Security Violation: Core identifiers ({fields}) are immutable.', kn: 'ಭದ್ರತಾ ಉಲ್ಲಂಘನೆ: ಪ್ರಮುಖ ಗುರುತಿಸುವಿಕೆಗಳು ({fields}) ಬದಲಾಯಿಸಲಾಗುವುದಿಲ್ಲ.' } },
  { code: 'BRANCHES.CANNOT_REPORT_TO_SELF', category: 'BRANCHES',
    texts: { en: 'A branch cannot report to itself.', kn: 'ಒಂದು ಶಾಖೆ ತನಗೆ ತಾನೇ ವರದಿ ಮಾಡಲು ಸಾಧ್ಯವಿಲ್ಲ.' } },
  { code: 'BRANCHES.CIRCULAR_REPORTING_CHAIN', category: 'BRANCHES',
    texts: { en: 'This would create a circular reporting chain.', kn: 'ಇದು ವೃತ್ತಾಕಾರದ ವರದಿ ಸರಪಳಿಯನ್ನು ಸೃಷ್ಟಿಸುತ್ತದೆ.' } },
  { code: 'BRANCHES.NOT_READY_TO_ACTIVATE', category: 'BRANCHES',
    texts: { en: 'This branch is not ready to activate yet — resolve the items below first.', kn: 'ಈ ಶಾಖೆ ಇನ್ನೂ ಸಕ್ರಿಯಗೊಳಿಸಲು ಸಿದ್ಧವಾಗಿಲ್ಲ — ಮೊದಲು ಕೆಳಗಿನ ಐಟಂಗಳನ್ನು ಪರಿಹರಿಸಿ.' } },
  { code: 'BRANCHES.HAS_CUSTOMERS', category: 'BRANCHES',
    texts: { en: 'Cannot delete this branch — {count} customer(s) are registered here. Transfer or close them first.', kn: 'ಈ ಶಾಖೆಯನ್ನು ಅಳಿಸಲಾಗುವುದಿಲ್ಲ — ಇಲ್ಲಿ {count} ಗ್ರಾಹಕ(ರು) ನೋಂದಾಯಿಸಲಾಗಿದೆ. ಮೊದಲು ಅವರನ್ನು ವರ್ಗಾಯಿಸಿ ಅಥವಾ ಮುಚ್ಚಿ.' } },
  { code: 'BRANCHES.HAS_ACCOUNTS', category: 'BRANCHES',
    texts: { en: 'Cannot delete this branch — {count} account(s) are held here. Transfer or close them first.', kn: 'ಈ ಶಾಖೆಯನ್ನು ಅಳಿಸಲಾಗುವುದಿಲ್ಲ — ಇಲ್ಲಿ {count} ಖಾತೆ(ಗಳು) ಇವೆ. ಮೊದಲು ಅವುಗಳನ್ನು ವರ್ಗಾಯಿಸಿ ಅಥವಾ ಮುಚ್ಚಿ.' } },
  { code: 'BRANCHES.HAS_STAFF', category: 'BRANCHES',
    texts: { en: 'Cannot delete this branch — {count} staff member(s) are assigned here. Reassign or deactivate them first.', kn: 'ಈ ಶಾಖೆಯನ್ನು ಅಳಿಸಲಾಗುವುದಿಲ್ಲ — ಇಲ್ಲಿ {count} ಸಿಬ್ಬಂದಿ ಸದಸ್ಯ(ರು) ನಿಯೋಜಿಸಲಾಗಿದೆ. ಮೊದಲು ಅವರನ್ನು ಮರುನಿಯೋಜಿಸಿ ಅಥವಾ ನಿಷ್ಕ್ರಿಯಗೊಳಿಸಿ.' } },
  { code: 'BRANCHES.HAS_CHILD_BRANCHES', category: 'BRANCHES',
    texts: { en: 'Cannot delete this branch — {count} branch(es) report to it as their parent. Reassign them first.', kn: 'ಈ ಶಾಖೆಯನ್ನು ಅಳಿಸಲಾಗುವುದಿಲ್ಲ — {count} ಶಾಖೆ(ಗಳು) ಇದನ್ನು ತಮ್ಮ ಮೂಲವಾಗಿ ವರದಿ ಮಾಡುತ್ತವೆ. ಮೊದಲು ಅವುಗಳನ್ನು ಮರುನಿಯೋಜಿಸಿ.' } },
  { code: 'BRANCHES.HAS_LOANS', category: 'BRANCHES',
    texts: { en: 'Cannot delete this branch — {count} loan application(s) are on record here. Transfer or close them first.', kn: 'ಈ ಶಾಖೆಯನ್ನು ಅಳಿಸಲಾಗುವುದಿಲ್ಲ — ಇಲ್ಲಿ {count} ಸಾಲ ಅರ್ಜಿ(ಗಳು) ದಾಖಲಾಗಿವೆ. ಮೊದಲು ಅವುಗಳನ್ನು ವರ್ಗಾಯಿಸಿ ಅಥವಾ ಮುಚ್ಚಿ.' } },
  { code: 'BRANCHES.DELETED', category: 'BRANCHES',
    texts: { en: 'Branch deleted successfully.', kn: 'ಶಾಖೆಯನ್ನು ಯಶಸ್ವಿಯಾಗಿ ಅಳಿಸಲಾಗಿದೆ.' } },
  { code: 'BRANCHES.DELETE_FAILED', category: 'BRANCHES',
    texts: { en: 'Failed to delete branch.', kn: 'ಶಾಖೆಯನ್ನು ಅಳಿಸಲು ವಿಫಲವಾಗಿದೆ.' } },

  { code: 'BILLING.HOUR_INVALID', category: 'BILLING',
    texts: { en: 'hour must be 0-23.', kn: 'ಗಂಟೆ 0-23 ಆಗಿರಬೇಕು.' } },
  { code: 'BILLING.MINUTE_INVALID', category: 'BILLING',
    texts: { en: 'minute must be 0-59.', kn: 'ನಿಮಿಷ 0-59 ಆಗಿರಬೇಕು.' } },
  { code: 'BILLING.NO_SCHEDULE_TO_PAUSE', category: 'BILLING',
    texts: { en: 'No schedule exists to pause/resume — schedule one first.', kn: 'ವಿರಾಮಗೊಳಿಸಲು/ಪುನರಾರಂಭಿಸಲು ಯಾವುದೇ ವೇಳಾಪಟ್ಟಿ ಇಲ್ಲ — ಮೊದಲು ಒಂದನ್ನು ವೇಳಾಪಟ್ಟಿ ಮಾಡಿ.' } },
];

export async function seedSystemMessagesBatch5() {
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
    `✅ System messages batch 5 seeded (${created} new, ${MESSAGES.length - created} already present)`,
  );
}
