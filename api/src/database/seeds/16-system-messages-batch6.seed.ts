import { AppDataSource } from '../../config/data-source';
import { SystemMessageEntity } from '../../modules/system-messages/entities/system-message.entity';

/**
 * Sixth batch — accounts.service.ts, role.service.ts, and banks.service.ts.
 * Same idempotent seed pattern as batches 1-5. Codes already seeded earlier
 * (ACCOUNTS.DELETED; BANKS.PROVISIONED/UPDATED/DEPLOYED/ALREADY_DRAFT/
 * UNDEPLOYED/DELETED; ROLES.SYSTEM_TEMPLATE_UNDELETABLE/IN_USE/DELETED) are
 * deliberately not repeated here.
 */
const MESSAGES: {
  code: string;
  category: string;
  texts: Record<string, string>;
  description?: string;
}[] = [
  { code: 'ACCOUNTS.INVALID_DATE', category: 'ACCOUNTS',
    texts: { en: '{fieldName} must be a valid date.', kn: '{fieldName} ಮಾನ್ಯ ದಿನಾಂಕವಾಗಿರಬೇಕು.' } },
  { code: 'ACCOUNTS.CUSTOMER_NOT_FOUND_IN_BRANCH', category: 'ACCOUNTS',
    texts: { en: 'Customer not found in this branch.', kn: 'ಈ ಶಾಖೆಯಲ್ಲಿ ಗ್ರಾಹಕ ಕಂಡುಬಂದಿಲ್ಲ.' } },
  { code: 'ACCOUNTS.NOT_FOUND', category: 'ACCOUNTS',
    texts: { en: 'Account not found.', kn: 'ಖಾತೆ ಕಂಡುಬಂದಿಲ್ಲ.' } },
  { code: 'ACCOUNTS.KYC_NOT_VERIFIED', category: 'ACCOUNTS',
    texts: { en: "Account Opening Blocked: Customer's KYC is {kycStatus}. An account cannot be opened until KYC is verified.", kn: 'ಖಾತೆ ತೆರೆಯುವಿಕೆ ನಿರ್ಬಂಧಿಸಲಾಗಿದೆ: ಗ್ರಾಹಕರ KYC {kycStatus} ಆಗಿದೆ. KYC ಪರಿಶೀಲನೆಯಾಗುವವರೆಗೆ ಖಾತೆ ತೆರೆಯಲಾಗುವುದಿಲ್ಲ.' } },
  { code: 'ACCOUNTS.BANK_NOT_FOUND', category: 'ACCOUNTS',
    texts: { en: 'Parent bank was not found.', kn: 'ಮೂಲ ಬ್ಯಾಂಕ್ ಕಂಡುಬಂದಿಲ್ಲ.' } },
  { code: 'ACCOUNTS.BRANCH_NOT_FOUND', category: 'ACCOUNTS',
    texts: { en: 'Branch was not found.', kn: 'ಶಾಖೆ ಕಂಡುಬಂದಿಲ್ಲ.' } },
  { code: 'ACCOUNTS.PRODUCT_NOT_FOUND', category: 'ACCOUNTS',
    texts: { en: 'Selected account product was not found for this bank.', kn: 'ಆಯ್ಕೆಮಾಡಿದ ಖಾತೆ ಉತ್ಪನ್ನ ಈ ಬ್ಯಾಂಕ್‌ಗೆ ಕಂಡುಬಂದಿಲ್ಲ.' } },
  { code: 'ACCOUNTS.PRODUCT_DISABLED', category: 'ACCOUNTS',
    texts: { en: 'Cannot open an account under a disabled product ({productName}).', kn: 'ನಿಷ್ಕ್ರಿಯಗೊಂಡ ಉತ್ಪನ್ನ ({productName}) ಅಡಿಯಲ್ಲಿ ಖಾತೆ ತೆರೆಯಲಾಗುವುದಿಲ್ಲ.' } },
  { code: 'ACCOUNTS.DUPLICATE_ACTIVE_PRODUCT', category: 'ACCOUNTS',
    texts: { en: 'This customer already has an active account under this product ({accountNumber}). Close or freeze it first if you need to open another one against the same product.', kn: 'ಈ ಗ್ರಾಹಕರಿಗೆ ಈ ಉತ್ಪನ್ನದ ಅಡಿಯಲ್ಲಿ ಈಗಾಗಲೇ ಸಕ್ರಿಯ ಖಾತೆ ಇದೆ ({accountNumber}). ಅದೇ ಉತ್ಪನ್ನದ ವಿರುದ್ಧ ಇನ್ನೊಂದನ್ನು ತೆರೆಯಬೇಕಾದರೆ ಮೊದಲು ಅದನ್ನು ಮುಚ್ಚಿ ಅಥವಾ ಫ್ರೀಜ್ ಮಾಡಿ.' } },
  { code: 'ACCOUNTS.SENIOR_CITIZEN_ONLY', category: 'ACCOUNTS',
    texts: { en: '{productName} is restricted to senior citizens (60+). This customer is {age}.', kn: '{productName} ಹಿರಿಯ ನಾಗರಿಕರಿಗೆ (60+) ಮಾತ್ರ ಸೀಮಿತವಾಗಿದೆ. ಈ ಗ್ರಾಹಕ {age} ವಯಸ್ಸಿನವರಾಗಿದ್ದಾರೆ.' } },
  { code: 'ACCOUNTS.NRI_ONLY', category: 'ACCOUNTS',
    texts: { en: '{productName} is restricted to NRI customers.', kn: '{productName} NRI ಗ್ರಾಹಕರಿಗೆ ಮಾತ್ರ ಸೀಮಿತವಾಗಿದೆ.' } },
  { code: 'ACCOUNTS.TENURE_BELOW_MINIMUM', category: 'ACCOUNTS',
    texts: { en: '{productName} requires a minimum tenure of {min} months. Requested: {requested}.', kn: '{productName} ಗೆ ಕನಿಷ್ಠ {min} ತಿಂಗಳ ಅವಧಿ ಅಗತ್ಯವಿದೆ. ವಿನಂತಿಸಲಾಗಿದೆ: {requested}.' } },
  { code: 'ACCOUNTS.TENURE_ABOVE_MAXIMUM', category: 'ACCOUNTS',
    texts: { en: '{productName} allows a maximum tenure of {max} months. Requested: {requested}.', kn: '{productName} ಗರಿಷ್ಠ {max} ತಿಂಗಳ ಅವಧಿಯನ್ನು ಅನುಮತಿಸುತ್ತದೆ. ವಿನಂತಿಸಲಾಗಿದೆ: {requested}.' } },
  { code: 'ACCOUNTS.OPENING_DEPOSIT_REQUIRED', category: 'ACCOUNTS',
    texts: { en: '{productName} requires an opening deposit amount to be provided — a Fixed/Recurring Deposit cannot be opened without its principal.', kn: '{productName} ಗೆ ಆರಂಭಿಕ ಠೇವಣಿ ಮೊತ್ತವನ್ನು ಒದಗಿಸುವುದು ಅಗತ್ಯವಿದೆ — ಅಸಲು ಇಲ್ಲದೆ ಸ್ಥಿರ/ಆವರ್ತಕ ಠೇವಣಿಯನ್ನು ತೆರೆಯಲಾಗುವುದಿಲ್ಲ.' } },
  { code: 'ACCOUNTS.OPENING_DEPOSIT_BELOW_MINIMUM', category: 'ACCOUNTS',
    texts: { en: "This account's product requires a minimum opening deposit of ₹{min}. Requested: ₹{requested}.", kn: 'ಈ ಖಾತೆಯ ಉತ್ಪನ್ನಕ್ಕೆ ಕನಿಷ್ಠ ₹{min} ಆರಂಭಿಕ ಠೇವಣಿ ಅಗತ್ಯವಿದೆ. ವಿನಂತಿಸಲಾಗಿದೆ: ₹{requested}.' } },
  { code: 'ACCOUNTS.OPENING_DEPOSIT_ABOVE_MAXIMUM', category: 'ACCOUNTS',
    texts: { en: "This account's product caps the balance at ₹{max}. Requested opening deposit: ₹{requested}.", kn: 'ಈ ಖಾತೆಯ ಉತ್ಪನ್ನ ಬ್ಯಾಲೆನ್ಸ್ ಅನ್ನು ₹{max} ಗೆ ಮಿತಿಗೊಳಿಸುತ್ತದೆ. ವಿನಂತಿಸಿದ ಆರಂಭಿಕ ಠೇವಣಿ: ₹{requested}.' } },
  { code: 'ACCOUNTS.CANNOT_MODIFY_CLOSED', category: 'ACCOUNTS',
    texts: { en: 'Cannot modify a closed account.', kn: 'ಮುಚ್ಚಿದ ಖಾತೆಯನ್ನು ಮಾರ್ಪಡಿಸಲಾಗುವುದಿಲ್ಲ.' } },
  { code: 'ACCOUNTS.CANNOT_REOPEN_CLOSED', category: 'ACCOUNTS',
    texts: { en: 'Cannot reopen a closed account.', kn: 'ಮುಚ್ಚಿದ ಖಾತೆಯನ್ನು ಮತ್ತೆ ತೆರೆಯಲಾಗುವುದಿಲ್ಲ.' } },
  { code: 'ACCOUNTS.CANNOT_CLOSE_WITH_BALANCE', category: 'ACCOUNTS',
    texts: { en: 'Cannot close this account — it still has an available balance of ₹{availableBalance}. Debit or transfer out the remaining balance first, then close it.', kn: 'ಈ ಖಾತೆಯನ್ನು ಮುಚ್ಚಲಾಗುವುದಿಲ್ಲ — ಇನ್ನೂ ₹{availableBalance} ಲಭ್ಯ ಬ್ಯಾಲೆನ್ಸ್ ಇದೆ. ಮೊದಲು ಉಳಿದ ಬ್ಯಾಲೆನ್ಸ್ ಅನ್ನು ಡೆಬಿಟ್ ಅಥವಾ ವರ್ಗಾಯಿಸಿ, ನಂತರ ಮುಚ್ಚಿ.' } },
  { code: 'ACCOUNTS.NOT_RENEWABLE_TYPE', category: 'ACCOUNTS',
    texts: { en: 'Only Fixed/Recurring Deposit accounts can be renewed (this is a {accountType} account).', kn: 'ಸ್ಥಿರ/ಆವರ್ತಕ ಠೇವಣಿ ಖಾತೆಗಳನ್ನು ಮಾತ್ರ ನವೀಕರಿಸಬಹುದು (ಇದು {accountType} ಖಾತೆಯಾಗಿದೆ).' } },
  { code: 'ACCOUNTS.CANNOT_RENEW_STATUS', category: 'ACCOUNTS',
    texts: { en: 'Cannot renew an account with status: {status}.', kn: 'ಸ್ಥಿತಿ: {status} ಹೊಂದಿರುವ ಖಾತೆಯನ್ನು ನವೀಕರಿಸಲಾಗುವುದಿಲ್ಲ.' } },
  { code: 'ACCOUNTS.NOT_YET_MATURED', category: 'ACCOUNTS',
    texts: { en: 'This account has not matured yet (maturity date: {maturityDate}). It can only be renewed on or after maturity.', kn: 'ಈ ಖಾತೆ ಇನ್ನೂ ಪಕ್ವವಾಗಿಲ್ಲ (ಪಕ್ವತೆ ದಿನಾಂಕ: {maturityDate}). ಪಕ್ವತೆಯ ದಿನ ಅಥವಾ ನಂತರ ಮಾತ್ರ ನವೀಕರಿಸಬಹುದು.' } },
  { code: 'ACCOUNTS.CANNOT_DELETE_NONZERO_BALANCE', category: 'ACCOUNTS',
    texts: { en: 'Cannot delete an account with non-zero balance. Close it first.', kn: 'ಶೂನ್ಯವಲ್ಲದ ಬ್ಯಾಲೆನ್ಸ್ ಹೊಂದಿರುವ ಖಾತೆಯನ್ನು ಅಳಿಸಲಾಗುವುದಿಲ್ಲ. ಮೊದಲು ಅದನ್ನು ಮುಚ್ಚಿ.' } },
  { code: 'ACCOUNTS.MUST_BE_CLOSED_BEFORE_DELETE', category: 'ACCOUNTS',
    texts: { en: 'Account must be CLOSED before deletion.', kn: 'ಅಳಿಸುವ ಮೊದಲು ಖಾತೆ CLOSED ಆಗಿರಬೇಕು.' } },
  { code: 'ACCOUNTS.HAS_TRANSACTIONS', category: 'ACCOUNTS',
    texts: { en: 'Cannot delete this account — it has {count} transaction(s) on record, which must be retained. Leave it CLOSED instead of deleting it.', kn: 'ಈ ಖಾತೆಯನ್ನು ಅಳಿಸಲಾಗುವುದಿಲ್ಲ — ಇದಕ್ಕೆ {count} ವಹಿವಾಟು(ಗಳು) ದಾಖಲಾಗಿವೆ, ಅವುಗಳನ್ನು ಉಳಿಸಿಕೊಳ್ಳಬೇಕು. ಅಳಿಸುವ ಬದಲು ಅದನ್ನು CLOSED ಆಗಿ ಬಿಡಿ.' } },
  { code: 'ACCOUNTS.REFERENCED_BY_OTHER_RECORDS', category: 'ACCOUNTS',
    texts: { en: 'Cannot delete this account — other records still reference it.', kn: 'ಈ ಖಾತೆಯನ್ನು ಅಳಿಸಲಾಗುವುದಿಲ್ಲ — ಇತರ ದಾಖಲೆಗಳು ಇನ್ನೂ ಇದನ್ನು ಉಲ್ಲೇಖಿಸುತ್ತವೆ.' } },
  { code: 'ACCOUNTS.CANNOT_TRANSACT_STATUS', category: 'ACCOUNTS',
    texts: { en: 'Cannot transact on an account with status: {status}.', kn: 'ಸ್ಥಿತಿ: {status} ಹೊಂದಿರುವ ಖಾತೆಯಲ್ಲಿ ವಹಿವಾಟು ಮಾಡಲಾಗುವುದಿಲ್ಲ.' } },
  { code: 'ACCOUNTS.INSUFFICIENT_BALANCE_WITH_OVERDRAFT', category: 'ACCOUNTS',
    texts: { en: 'Insufficient balance. Available: ₹{available} + ₹{overdraftLimit} overdraft = ₹{drawingPower} drawing power, Requested: ₹{requested}.', kn: 'ಸಾಕಷ್ಟು ಬ್ಯಾಲೆನ್ಸ್ ಇಲ್ಲ. ಲಭ್ಯ: ₹{available} + ₹{overdraftLimit} ಓವರ್‌ಡ್ರಾಫ್ಟ್ = ₹{drawingPower} ಡ್ರಾಯಿಂಗ್ ಪವರ್, ವಿನಂತಿಸಲಾಗಿದೆ: ₹{requested}.' } },
  { code: 'ACCOUNTS.INSUFFICIENT_BALANCE', category: 'ACCOUNTS',
    texts: { en: 'Insufficient balance. Available: ₹{available}, Requested: ₹{requested}.', kn: 'ಸಾಕಷ್ಟು ಬ್ಯಾಲೆನ್ಸ್ ಇಲ್ಲ. ಲಭ್ಯ: ₹{available}, ವಿನಂತಿಸಲಾಗಿದೆ: ₹{requested}.' } },
  { code: 'ACCOUNTS.DAILY_WITHDRAWAL_LIMIT_EXCEEDED', category: 'ACCOUNTS',
    texts: { en: 'Daily withdrawal limit exceeded. Limit: ₹{limit}, already withdrawn today: ₹{withdrawnToday}, requested: ₹{requested}.', kn: 'ದೈನಂದಿನ ಹಿಂಪಡೆಯುವಿಕೆ ಮಿತಿ ಮೀರಿದೆ. ಮಿತಿ: ₹{limit}, ಈಗಾಗಲೇ ಇಂದು ಹಿಂಪಡೆಯಲಾಗಿದೆ: ₹{withdrawnToday}, ವಿನಂತಿಸಲಾಗಿದೆ: ₹{requested}.' } },
  { code: 'ACCOUNTS.DAILY_CHANNEL_LIMIT_EXCEEDED', category: 'ACCOUNTS',
    texts: { en: 'Daily {channel} limit exceeded. Limit: ₹{limit}, already used today: ₹{usedToday}, requested: ₹{requested}.', kn: 'ದೈನಂದಿನ {channel} ಮಿತಿ ಮೀರಿದೆ. ಮಿತಿ: ₹{limit}, ಈಗಾಗಲೇ ಇಂದು ಬಳಸಲಾಗಿದೆ: ₹{usedToday}, ವಿನಂತಿಸಲಾಗಿದೆ: ₹{requested}.' } },
  { code: 'ACCOUNTS.BALANCE_CAP_EXCEEDED', category: 'ACCOUNTS',
    texts: { en: "This account's product caps the balance at ₹{max}. Current: ₹{current}, deposit would exceed the cap by ₹{excessBy}.", kn: 'ಈ ಖಾತೆಯ ಉತ್ಪನ್ನ ಬ್ಯಾಲೆನ್ಸ್ ಅನ್ನು ₹{max} ಗೆ ಮಿತಿಗೊಳಿಸುತ್ತದೆ. ಪ್ರಸ್ತುತ: ₹{current}, ಠೇವಣಿ ಮಿತಿಯನ್ನು ₹{excessBy} ಮೀರುತ್ತದೆ.' } },
  { code: 'ACCOUNTS.MINIMUM_OPENING_DEPOSIT_NOT_MET', category: 'ACCOUNTS',
    texts: { en: "This account's product requires a minimum opening deposit of ₹{min}. Requested: ₹{requested}.", kn: 'ಈ ಖಾತೆಯ ಉತ್ಪನ್ನಕ್ಕೆ ಕನಿಷ್ಠ ₹{min} ಆರಂಭಿಕ ಠೇವಣಿ ಅಗತ್ಯವಿದೆ. ವಿನಂತಿಸಲಾಗಿದೆ: ₹{requested}.' } },
  { code: 'ACCOUNTS.CANNOT_APPLY_INTEREST_STATUS', category: 'ACCOUNTS',
    texts: { en: 'Cannot apply interest to an account with status: {status}.', kn: 'ಸ್ಥಿತಿ: {status} ಹೊಂದಿರುವ ಖಾತೆಗೆ ಬಡ್ಡಿ ಅನ್ವಯಿಸಲಾಗುವುದಿಲ್ಲ.' } },

  { code: 'ROLES.GLOBAL_TEMPLATE_EXISTS', category: 'ROLES',
    texts: { en: "A Global Template role with the identifier '{slug}' already exists.", kn: "'{slug}' ಗುರುತಿಸುವಿಕೆ ಹೊಂದಿರುವ ಜಾಗತಿಕ ಟೆಂಪ್ಲೇಟ್ ಪಾತ್ರ ಈಗಾಗಲೇ ಅಸ್ತಿತ್ವದಲ್ಲಿದೆ." } },
  { code: 'ROLES.SLUG_ALREADY_EXISTS', category: 'ROLES',
    texts: { en: "Your institution already has a role identified by '{slug}'. Please choose a unique identifier.", kn: "ನಿಮ್ಮ ಸಂಸ್ಥೆಗೆ ಈಗಾಗಲೇ '{slug}' ಗುರುತಿಸುವಿಕೆ ಹೊಂದಿರುವ ಪಾತ್ರ ಇದೆ. ದಯವಿಟ್ಟು ವಿಶಿಷ್ಟ ಗುರುತಿಸುವಿಕೆಯನ್ನು ಆಯ್ಕೆಮಾಡಿ." } },
  { code: 'ROLES.NOT_FOUND_OR_ACCESS_DENIED', category: 'ROLES',
    texts: { en: 'Role not found or access denied.', kn: 'ಪಾತ್ರ ಕಂಡುಬಂದಿಲ್ಲ ಅಥವಾ ಪ್ರವೇಶ ನಿರಾಕರಿಸಲಾಗಿದೆ.' } },
  { code: 'ROLES.NOT_FOUND', category: 'ROLES',
    texts: { en: 'Role not found.', kn: 'ಪಾತ್ರ ಕಂಡುಬಂದಿಲ್ಲ.' } },
  { code: 'ROLES.SYSTEM_ROLE_IMMUTABLE', category: 'ROLES',
    texts: { en: 'System roles cannot be directly modified. Please duplicate this role instead.', kn: 'ಸಿಸ್ಟಂ ಪಾತ್ರಗಳನ್ನು ನೇರವಾಗಿ ಮಾರ್ಪಡಿಸಲಾಗುವುದಿಲ್ಲ. ದಯವಿಟ್ಟು ಬದಲಿಗೆ ಈ ಪಾತ್ರವನ್ನು ನಕಲಿಸಿ.' } },
  { code: 'ROLES.CUSTOM_VERSION_ALREADY_EXISTS', category: 'ROLES',
    texts: { en: "You already have a customized role identified by '{slug}'. Please edit your custom version instead of the Global Template.", kn: "'{slug}' ಗುರುತಿಸುವಿಕೆ ಹೊಂದಿರುವ ಕಸ್ಟಮ್ ಪಾತ್ರ ನಿಮ್ಮಲ್ಲಿ ಈಗಾಗಲೇ ಇದೆ. ಜಾಗತಿಕ ಟೆಂಪ್ಲೇಟ್ ಬದಲಿಗೆ ನಿಮ್ಮ ಕಸ್ಟಮ್ ಆವೃತ್ತಿಯನ್ನು ಸಂಪಾದಿಸಿ." } },
  { code: 'ROLES.RENAME_COLLISION', category: 'ROLES',
    texts: { en: "Cannot rename. A role identified by '{slug}' already exists in your institution.", kn: "ಮರುಹೆಸರಿಸಲಾಗುವುದಿಲ್ಲ. '{slug}' ಗುರುತಿಸುವಿಕೆ ಹೊಂದಿರುವ ಪಾತ್ರ ನಿಮ್ಮ ಸಂಸ್ಥೆಯಲ್ಲಿ ಈಗಾಗಲೇ ಇದೆ." } },
  { code: 'ROLES.DUPLICATE_NAV_SEQUENCE', category: 'ROLES',
    texts: { en: 'Sidebar sequence numbers must be unique. Duplicate number(s): {numbers}.', kn: 'ಸೈಡ್‌ಬಾರ್ ಅನುಕ್ರಮ ಸಂಖ್ಯೆಗಳು ಅನನ್ಯವಾಗಿರಬೇಕು. ನಕಲಿ ಸಂಖ್ಯೆ(ಗಳು): {numbers}.' } },
  { code: 'ROLES.GLOBAL_TEMPLATE_UNDELETABLE', category: 'ROLES',
    texts: { en: 'Global and System templates cannot be deleted.', kn: 'ಜಾಗತಿಕ ಮತ್ತು ಸಿಸ್ಟಂ ಟೆಂಪ್ಲೇಟ್‌ಗಳನ್ನು ಅಳಿಸಲಾಗುವುದಿಲ್ಲ.' } },
  { code: 'ROLES.PRIVILEGE_ESCALATION_DETECTED', category: 'ROLES',
    texts: { en: "Privilege Escalation Detected: You cannot grant '{action}' access to '{resource}'.", kn: "ಸವಲತ್ತು ಎಸ್ಕಲೇಶನ್ ಪತ್ತೆಯಾಗಿದೆ: '{resource}' ಗೆ '{action}' ಪ್ರವೇಶವನ್ನು ನೀವು ನೀಡಲು ಸಾಧ್ಯವಿಲ್ಲ." } },
  { code: 'ROLES.SYSTEM_ROLE_CANNOT_DEACTIVATE', category: 'ROLES',
    texts: { en: 'System roles cannot be deactivated. Please duplicate this role and modify the custom version instead.', kn: 'ಸಿಸ್ಟಂ ಪಾತ್ರಗಳನ್ನು ನಿಷ್ಕ್ರಿಯಗೊಳಿಸಲಾಗುವುದಿಲ್ಲ. ದಯವಿಟ್ಟು ಈ ಪಾತ್ರವನ್ನು ನಕಲಿಸಿ ಮತ್ತು ಬದಲಿಗೆ ಕಸ್ಟಮ್ ಆವೃತ್ತಿಯನ್ನು ಮಾರ್ಪಡಿಸಿ.' } },

  { code: 'BANKS.DUPLICATE_TAX_ID', category: 'BANKS',
    texts: { en: "Tax ID (GSTIN) '{value}' is already linked to another institution.", kn: "ತೆರಿಗೆ ID (GSTIN) '{value}' ಈಗಾಗಲೇ ಇನ್ನೊಂದು ಸಂಸ್ಥೆಗೆ ಲಿಂಕ್ ಆಗಿದೆ." } },
  { code: 'BANKS.DUPLICATE_IFSC_PREFIX', category: 'BANKS',
    texts: { en: "IFSC Prefix '{value}' is already in use by another bank.", kn: "IFSC ಪೂರ್ವಪ್ರತ್ಯಯ '{value}' ಈಗಾಗಲೇ ಇನ್ನೊಂದು ಬ್ಯಾಂಕ್‌ನಿಂದ ಬಳಕೆಯಲ್ಲಿದೆ." } },
  { code: 'BANKS.DUPLICATE_RBI_LICENSE', category: 'BANKS',
    texts: { en: "RBI License Number '{value}' is already linked to another institution.", kn: "RBI ಪರವಾನಗಿ ಸಂಖ್ಯೆ '{value}' ಈಗಾಗಲೇ ಇನ್ನೊಂದು ಸಂಸ್ಥೆಗೆ ಲಿಂಕ್ ಆಗಿದೆ." } },
  { code: 'BANKS.DUPLICATE_SWIFT_CODE', category: 'BANKS',
    texts: { en: "SWIFT Code '{value}' is already in use by another bank.", kn: "SWIFT ಕೋಡ್ '{value}' ಈಗಾಗಲೇ ಇನ್ನೊಂದು ಬ್ಯಾಂಕ್‌ನಿಂದ ಬಳಕೆಯಲ್ಲಿದೆ." } },
  { code: 'BANKS.DUPLICATE_PAN', category: 'BANKS',
    texts: { en: "PAN '{value}' is already linked to another institution.", kn: "PAN '{value}' ಈಗಾಗಲೇ ಇನ್ನೊಂದು ಸಂಸ್ಥೆಗೆ ಲಿಂಕ್ ಆಗಿದೆ." } },
  { code: 'BANKS.DUPLICATE_PROFILE', category: 'BANKS',
    texts: { en: "Bank name '{name}' is already registered with a similar profile.", kn: "ಬ್ಯಾಂಕ್ ಹೆಸರು '{name}' ಈಗಾಗಲೇ ಇದೇ ರೀತಿಯ ಪ್ರೊಫೈಲ್‌ನೊಂದಿಗೆ ನೋಂದಾಯಿಸಲಾಗಿದೆ." } },
  { code: 'BANKS.DUPLICATE_KEY', category: 'BANKS',
    texts: { en: 'A duplicate entry was detected. Please verify that the Bank Name, IFSC Prefix, Registration Number, Tax ID, RBI License Number and PAN are all unique.', kn: 'ನಕಲಿ ನಮೂದು ಪತ್ತೆಯಾಗಿದೆ. ಬ್ಯಾಂಕ್ ಹೆಸರು, IFSC ಪೂರ್ವಪ್ರತ್ಯಯ, ನೋಂದಣಿ ಸಂಖ್ಯೆ, ತೆರಿಗೆ ID, RBI ಪರವಾನಗಿ ಸಂಖ್ಯೆ ಮತ್ತು PAN ಎಲ್ಲಾ ವಿಶಿಷ್ಟವಾಗಿವೆಯೇ ಎಂದು ದಯವಿಟ್ಟು ಪರಿಶೀಲಿಸಿ.' } },
  { code: 'BANKS.PROVISION_FAILED', category: 'BANKS',
    texts: { en: 'A system error occurred during bank provisioning. Please try again or contact support.', kn: 'ಬ್ಯಾಂಕ್ ಒದಗಿಸುವಿಕೆಯಲ್ಲಿ ಸಿಸ್ಟಂ ದೋಷ ಸಂಭವಿಸಿದೆ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ ಅಥವಾ ಬೆಂಬಲವನ್ನು ಸಂಪರ್ಕಿಸಿ.' } },
  { code: 'BANKS.REGISTRY_FETCH_FAILED', category: 'BANKS',
    texts: { en: 'Failed to retrieve the bank registry.', kn: 'ಬ್ಯಾಂಕ್ ರಿಜಿಸ್ಟ್ರಿಯನ್ನು ಪಡೆಯಲು ವಿಫಲವಾಗಿದೆ.' } },
  { code: 'BANKS.IDENTIFIER_REQUIRED', category: 'BANKS',
    texts: { en: 'Valid Bank Identifier is required.', kn: 'ಮಾನ್ಯ ಬ್ಯಾಂಕ್ ಗುರುತಿಸುವಿಕೆ ಅಗತ್ಯವಿದೆ.' } },
  { code: 'BANKS.NOT_FOUND', category: 'BANKS',
    texts: { en: "Bank '{identifier}' not found.", kn: "ಬ್ಯಾಂಕ್ '{identifier}' ಕಂಡುಬಂದಿಲ್ಲ." } },
  { code: 'BANKS.CROSS_TENANT_ACCESS_DENIED', category: 'BANKS',
    texts: { en: 'Access Denied: This institution belongs to another tenant.', kn: 'ಪ್ರವೇಶ ನಿರಾಕರಿಸಲಾಗಿದೆ: ಈ ಸಂಸ್ಥೆ ಇನ್ನೊಂದು ಟೆನೆಂಟ್‌ಗೆ ಸೇರಿದೆ.' } },
  { code: 'BANKS.FETCH_FAILED', category: 'BANKS',
    texts: { en: 'Error fetching bank details.', kn: 'ಬ್ಯಾಂಕ್ ವಿವರಗಳನ್ನು ಪಡೆಯುವಲ್ಲಿ ದೋಷ.' } },
  { code: 'BANKS.IMMUTABLE_FIELDS', category: 'BANKS',
    texts: { en: '{fields} cannot be changed after the bank is onboarded — these are regulatory identifiers locked in at registration. Contact platform support if one was entered incorrectly.', kn: '{fields} ಬ್ಯಾಂಕ್ ಆನ್‌ಬೋರ್ಡ್ ಆದ ನಂತರ ಬದಲಾಯಿಸಲಾಗುವುದಿಲ್ಲ — ಇವು ನೋಂದಣಿಯಲ್ಲಿ ಲಾಕ್ ಆಗಿರುವ ನಿಯಂತ್ರಕ ಗುರುತಿಸುವಿಕೆಗಳಾಗಿವೆ. ಒಂದನ್ನು ತಪ್ಪಾಗಿ ನಮೂದಿಸಿದ್ದರೆ ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಬೆಂಬಲವನ್ನು ಸಂಪರ್ಕಿಸಿ.' } },
  { code: 'BANKS.UPDATE_FAILED', category: 'BANKS',
    texts: { en: 'System error during profile update.', kn: 'ಪ್ರೊಫೈಲ್ ನವೀಕರಣದ ಸಮಯದಲ್ಲಿ ಸಿಸ್ಟಂ ದೋಷ.' } },
  { code: 'BANKS.STATUS_ACTIVATED', category: 'BANKS',
    texts: { en: "Bank '{name}' is now Active.", kn: "ಬ್ಯಾಂಕ್ '{name}' ಈಗ ಸಕ್ರಿಯವಾಗಿದೆ." } },
  { code: 'BANKS.STATUS_DEACTIVATED', category: 'BANKS',
    texts: { en: "Bank '{name}' is now Inactive.", kn: "ಬ್ಯಾಂಕ್ '{name}' ಈಗ ನಿಷ್ಕ್ರಿಯವಾಗಿದೆ." } },
  { code: 'BANKS.STATUS_UPDATE_FAILED', category: 'BANKS',
    texts: { en: 'Failed to change bank operational status.', kn: 'ಬ್ಯಾಂಕ್ ಕಾರ್ಯಾಚರಣೆ ಸ್ಥಿತಿಯನ್ನು ಬದಲಾಯಿಸಲು ವಿಫಲವಾಗಿದೆ.' } },
  { code: 'BANKS.BRANCH_BILLING_MODE_BANK_AND_BRANCH', category: 'BANKS',
    texts: { en: "'{name}' now requires each new branch to have its own plan and deposit before it can operate.", kn: "'{name}' ಈಗ ಪ್ರತಿ ಹೊಸ ಶಾಖೆ ಕಾರ್ಯನಿರ್ವಹಿಸುವ ಮೊದಲು ಸ್ವಂತ ಯೋಜನೆ ಮತ್ತು ಠೇವಣಿಯನ್ನು ಹೊಂದಬೇಕೆಂದು ಅಗತ್ಯಪಡಿಸುತ್ತದೆ." } },
  { code: 'BANKS.BRANCH_BILLING_MODE_BANK_ONLY', category: 'BANKS',
    texts: { en: "'{name}' now bills at the bank level only — new branches operate freely once staffed, no per-branch plan required.", kn: "'{name}' ಈಗ ಬ್ಯಾಂಕ್ ಮಟ್ಟದಲ್ಲಿ ಮಾತ್ರ ಬಿಲ್ ಮಾಡುತ್ತದೆ — ಹೊಸ ಶಾಖೆಗಳು ಸಿಬ್ಬಂದಿ ಇರಿಸಿದ ನಂತರ ಮುಕ್ತವಾಗಿ ಕಾರ್ಯನಿರ್ವಹಿಸುತ್ತವೆ, ಶಾಖೆ-ಪ್ರತಿ ಯೋಜನೆ ಅಗತ್ಯವಿಲ್ಲ." } },
  { code: 'BANKS.CANNOT_DELETE_DEPLOYED', category: 'BANKS',
    texts: { en: "'{name}' has been deployed and may have real banking activity under it. Deployed institutions cannot be deleted — use Suspend instead to block further activity.", kn: "'{name}' ಅನ್ನು ನಿಯೋಜಿಸಲಾಗಿದೆ ಮತ್ತು ಅದರ ಅಡಿಯಲ್ಲಿ ನೈಜ ಬ್ಯಾಂಕಿಂಗ್ ಚಟುವಟಿಕೆ ಇರಬಹುದು. ನಿಯೋಜಿತ ಸಂಸ್ಥೆಗಳನ್ನು ಅಳಿಸಲಾಗುವುದಿಲ್ಲ — ಮತ್ತಷ್ಟು ಚಟುವಟಿಕೆಯನ್ನು ನಿರ್ಬಂಧಿಸಲು ಬದಲಿಗೆ ಅಮಾನತು ಬಳಸಿ." } },
  { code: 'BANKS.HAS_BRANCHES', category: 'BANKS',
    texts: { en: "Cannot delete '{name}': {count} branch(es) still exist under this institution. Remove them first.", kn: "'{name}' ಅನ್ನು ಅಳಿಸಲಾಗುವುದಿಲ್ಲ: ಈ ಸಂಸ್ಥೆಯಡಿ {count} ಶಾಖೆ(ಗಳು) ಇನ್ನೂ ಅಸ್ತಿತ್ವದಲ್ಲಿವೆ. ಮೊದಲು ಅವುಗಳನ್ನು ತೆಗೆದುಹಾಕಿ." } },
  { code: 'BANKS.HAS_USERS', category: 'BANKS',
    texts: { en: "Cannot delete '{name}': {count} user(s) still assigned to this institution. Remove them first.", kn: "'{name}' ಅನ್ನು ಅಳಿಸಲಾಗುವುದಿಲ್ಲ: {count} ಬಳಕೆದಾರ(ರು) ಇನ್ನೂ ಈ ಸಂಸ್ಥೆಗೆ ನಿಯೋಜಿಸಲಾಗಿದೆ. ಮೊದಲು ಅವರನ್ನು ತೆಗೆದುಹಾಕಿ." } },
  { code: 'BANKS.REFERENCED_BY_OTHER_RECORDS', category: 'BANKS',
    texts: { en: 'Cannot delete this bank: related records still reference it.', kn: 'ಈ ಬ್ಯಾಂಕ್ ಅನ್ನು ಅಳಿಸಲಾಗುವುದಿಲ್ಲ: ಸಂಬಂಧಿತ ದಾಖಲೆಗಳು ಇನ್ನೂ ಇದನ್ನು ಉಲ್ಲೇಖಿಸುತ್ತವೆ.' } },
  { code: 'BANKS.DELETE_FAILED', category: 'BANKS',
    texts: { en: 'Failed to delete bank.', kn: 'ಬ್ಯಾಂಕ್ ಅನ್ನು ಅಳಿಸಲು ವಿಫಲವಾಗಿದೆ.' } },
];

export async function seedSystemMessagesBatch6() {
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
    `✅ System messages batch 6 seeded (${created} new, ${MESSAGES.length - created} already present)`,
  );
}
