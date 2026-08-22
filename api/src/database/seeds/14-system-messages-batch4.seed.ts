import { AppDataSource } from '../../config/data-source';
import { SystemMessageEntity } from '../../modules/system-messages/entities/system-message.entity';

/**
 * Fourth batch — support-access.service.ts and maker-checker.service.ts
 * (the loan maker/checker/disburser/repayment/settlement workflow, the
 * single largest remaining file in the sweep). Same idempotent seed pattern
 * as batches 1-3. LOANS.APPLICATION_APPROVED/REJECTED already exist from
 * batch 2 and are deliberately not repeated here.
 */
const MESSAGES: {
  code: string;
  category: string;
  texts: Record<string, string>;
  description?: string;
}[] = [
  { code: 'SUPPORT_ACCESS.PLATFORM_ONLY', category: 'SUPPORT_ACCESS',
    texts: { en: 'Access Denied: Support-access grants are only requestable by platform-tier accounts.', kn: 'ಪ್ರವೇಶ ನಿರಾಕರಿಸಲಾಗಿದೆ: ಸಪೋರ್ಟ್-ಪ್ರವೇಶ ಅನುದಾನಗಳನ್ನು ಪ್ಲಾಟ್‌ಫಾರ್ಮ್-ಶ್ರೇಣಿಯ ಖಾತೆಗಳು ಮಾತ್ರ ವಿನಂತಿಸಬಹುದು.' } },
  { code: 'SUPPORT_ACCESS.BANK_NOT_FOUND', category: 'SUPPORT_ACCESS',
    texts: { en: 'Bank not found.', kn: 'ಬ್ಯಾಂಕ್ ಕಂಡುಬಂದಿಲ್ಲ.' } },
  { code: 'SUPPORT_ACCESS.TICKET_NOT_FOUND', category: 'SUPPORT_ACCESS',
    texts: { en: 'Ticket not found.', kn: 'ಟಿಕೆಟ್ ಕಂಡುಬಂದಿಲ್ಲ.' } },
  { code: 'SUPPORT_ACCESS.TICKET_BANK_MISMATCH', category: 'SUPPORT_ACCESS',
    texts: { en: "The selected ticket doesn't belong to the requested bank.", kn: 'ಆಯ್ಕೆಮಾಡಿದ ಟಿಕೆಟ್ ವಿನಂತಿಸಿದ ಬ್ಯಾಂಕ್‌ಗೆ ಸೇರಿಲ್ಲ.' } },
  { code: 'SUPPORT_ACCESS.BRANCH_NOT_FOUND', category: 'SUPPORT_ACCESS',
    texts: { en: 'Branch not found.', kn: 'ಶಾಖೆ ಕಂಡುಬಂದಿಲ್ಲ.' } },
  { code: 'SUPPORT_ACCESS.BRANCH_BANK_MISMATCH', category: 'SUPPORT_ACCESS',
    texts: { en: "The selected branch doesn't belong to the requested bank.", kn: 'ಆಯ್ಕೆಮಾಡಿದ ಶಾಖೆ ವಿನಂತಿಸಿದ ಬ್ಯಾಂಕ್‌ಗೆ ಸೇರಿಲ್ಲ.' } },
  { code: 'SUPPORT_ACCESS.DUPLICATE_PENDING', category: 'SUPPORT_ACCESS',
    texts: { en: "You already have a pending request covering '{resources}' for {target} — wait for it to be decided before opening another, or revoke it from My Requests first.", kn: "'{resources}' ಅನ್ನು ಒಳಗೊಂಡ ಬಾಕಿ ಇರುವ ವಿನಂತಿ {target} ಗಾಗಿ ನಿಮ್ಮಲ್ಲಿ ಈಗಾಗಲೇ ಇದೆ — ಇನ್ನೊಂದನ್ನು ತೆರೆಯುವ ಮೊದಲು ಅದನ್ನು ನಿರ್ಧರಿಸಲು ಕಾಯಿರಿ, ಅಥವಾ ಮೊದಲು ನನ್ನ ವಿನಂತಿಗಳಿಂದ ಅದನ್ನು ಹಿಂಪಡೆಯಿರಿ." } },
  { code: 'SUPPORT_ACCESS.DUPLICATE_ACTIVE', category: 'SUPPORT_ACCESS',
    texts: { en: "You already have an active grant covering '{resources}' for {target}, active until {expiresAt} — no need to request it again.", kn: "'{resources}' ಅನ್ನು ಒಳಗೊಂಡ ಸಕ್ರಿಯ ಅನುದಾನ {target} ಗಾಗಿ ನಿಮ್ಮಲ್ಲಿ ಈಗಾಗಲೇ ಇದೆ, {expiresAt} ವರೆಗೆ ಸಕ್ರಿಯವಾಗಿದೆ — ಮತ್ತೆ ವಿನಂತಿಸುವ ಅಗತ್ಯವಿಲ್ಲ." } },
  { code: 'SUPPORT_ACCESS.GRANT_NOT_FOUND', category: 'SUPPORT_ACCESS',
    texts: { en: 'Grant not found.', kn: 'ಅನುದಾನ ಕಂಡುಬಂದಿಲ್ಲ.' } },
  { code: 'SUPPORT_ACCESS.NOT_AWAITING_APPROVAL', category: 'SUPPORT_ACCESS',
    texts: { en: 'This request is not awaiting approval.', kn: 'ಈ ವಿನಂತಿ ಅನುಮೋದನೆಗಾಗಿ ಕಾಯುತ್ತಿಲ್ಲ.' } },
  { code: 'SUPPORT_ACCESS.NOT_BRANCH_DECIDER', category: 'SUPPORT_ACCESS',
    texts: { en: "Access Denied: Only this branch's own manager-tier staff may approve or deny this request.", kn: 'ಪ್ರವೇಶ ನಿರಾಕರಿಸಲಾಗಿದೆ: ಈ ಶಾಖೆಯ ಸ್ವಂತ ಮ್ಯಾನೇಜರ್-ಶ್ರೇಣಿಯ ಸಿಬ್ಬಂದಿ ಮಾತ್ರ ಈ ವಿನಂತಿಯನ್ನು ಅನುಮೋದಿಸಬಹುದು ಅಥವಾ ನಿರಾಕರಿಸಬಹುದು.' } },
  { code: 'SUPPORT_ACCESS.NOT_BANK_DECIDER', category: 'SUPPORT_ACCESS',
    texts: { en: 'Access Denied: Only a bank-level user of the requested bank may approve or deny this request.', kn: 'ಪ್ರವೇಶ ನಿರಾಕರಿಸಲಾಗಿದೆ: ವಿನಂತಿಸಿದ ಬ್ಯಾಂಕ್‌ನ ಬ್ಯಾಂಕ್-ಮಟ್ಟದ ಬಳಕೆದಾರರು ಮಾತ್ರ ಈ ವಿನಂತಿಯನ್ನು ಅನುಮೋದಿಸಬಹುದು ಅಥವಾ ನಿರಾಕರಿಸಬಹುದು.' } },
  { code: 'SUPPORT_ACCESS.NOT_ACTIVE', category: 'SUPPORT_ACCESS',
    texts: { en: 'This grant is not currently active.', kn: 'ಈ ಅನುದಾನ ಪ್ರಸ್ತುತ ಸಕ್ರಿಯವಾಗಿಲ್ಲ.' } },
  { code: 'SUPPORT_ACCESS.CANNOT_REVOKE', category: 'SUPPORT_ACCESS',
    texts: { en: 'Access Denied: You cannot revoke this grant.', kn: 'ಪ್ರವೇಶ ನಿರಾಕರಿಸಲಾಗಿದೆ: ಈ ಅನುದಾನವನ್ನು ಹಿಂಪಡೆಯಲು ನಿಮಗೆ ಸಾಧ್ಯವಿಲ್ಲ.' } },

  { code: 'LOANS.BANK_BRANCH_REQUIRED', category: 'LOANS',
    texts: { en: 'Bank ID and Branch ID are mandatory for initiation.', kn: 'ಪ್ರಾರಂಭಕ್ಕೆ ಬ್ಯಾಂಕ್ ID ಮತ್ತು ಶಾಖೆ ID ಕಡ್ಡಾಯವಾಗಿದೆ.' } },
  { code: 'LOANS.CUSTOMER_NOT_FOUND', category: 'LOANS',
    texts: { en: 'Customer not found for this bank.', kn: 'ಈ ಬ್ಯಾಂಕ್‌ಗೆ ಗ್ರಾಹಕ ಕಂಡುಬಂದಿಲ್ಲ.' } },
  { code: 'LOANS.INLINE_CUSTOMER_FIELDS_REQUIRED', category: 'LOANS',
    texts: { en: 'customerId is required, or provide customerName, governmentId, and phoneNumber to onboard a new customer inline.', kn: 'customerId ಅಗತ್ಯವಿದೆ, ಅಥವಾ ಹೊಸ ಗ್ರಾಹಕರನ್ನು ನೇರವಾಗಿ ಆನ್‌ಬೋರ್ಡ್ ಮಾಡಲು customerName, governmentId, ಮತ್ತು phoneNumber ಒದಗಿಸಿ.' } },
  { code: 'LOANS.KYC_NOT_VERIFIED', category: 'LOANS',
    texts: { en: "Loan Blocked: Customer's KYC is {kycStatus}. A loan cannot be initiated until KYC is verified.", kn: 'ಸಾಲ ನಿರ್ಬಂಧಿಸಲಾಗಿದೆ: ಗ್ರಾಹಕರ KYC {kycStatus} ಆಗಿದೆ. KYC ಪರಿಶೀಲನೆಯಾಗುವವರೆಗೆ ಸಾಲವನ್ನು ಪ್ರಾರಂಭಿಸಲಾಗುವುದಿಲ್ಲ.' } },
  { code: 'LOANS.PRODUCT_NOT_FOUND', category: 'LOANS',
    texts: { en: 'Selected loan product was not found for this bank.', kn: 'ಆಯ್ಕೆಮಾಡಿದ ಸಾಲ ಉತ್ಪನ್ನ ಈ ಬ್ಯಾಂಕ್‌ಗೆ ಕಂಡುಬಂದಿಲ್ಲ.' } },
  { code: 'LOANS.PRODUCT_DISABLED', category: 'LOANS',
    texts: { en: 'Cannot initiate a loan under a disabled product ({productName}).', kn: 'ನಿಷ್ಕ್ರಿಯಗೊಂಡ ಉತ್ಪನ್ನ ({productName}) ಅಡಿಯಲ್ಲಿ ಸಾಲವನ್ನು ಪ್ರಾರಂಭಿಸಲಾಗುವುದಿಲ್ಲ.' } },
  { code: 'LOANS.AMOUNT_BELOW_MINIMUM', category: 'LOANS',
    texts: { en: "Requested amount is below this product's minimum of ₹{min}.", kn: 'ವಿನಂತಿಸಿದ ಮೊತ್ತ ಈ ಉತ್ಪನ್ನದ ಕನಿಷ್ಠ ₹{min} ಗಿಂತ ಕಡಿಮೆಯಾಗಿದೆ.' } },
  { code: 'LOANS.AMOUNT_ABOVE_MAXIMUM', category: 'LOANS',
    texts: { en: "Requested amount exceeds this product's maximum of ₹{max}.", kn: 'ವಿನಂತಿಸಿದ ಮೊತ್ತ ಈ ಉತ್ಪನ್ನದ ಗರಿಷ್ಠ ₹{max} ಅನ್ನು ಮೀರಿದೆ.' } },
  { code: 'LOANS.TERM_BELOW_MINIMUM', category: 'LOANS',
    texts: { en: "Requested term is below this product's minimum of {min} months.", kn: 'ವಿನಂತಿಸಿದ ಅವಧಿ ಈ ಉತ್ಪನ್ನದ ಕನಿಷ್ಠ {min} ತಿಂಗಳುಗಳಿಗಿಂತ ಕಡಿಮೆಯಾಗಿದೆ.' } },
  { code: 'LOANS.TERM_ABOVE_MAXIMUM', category: 'LOANS',
    texts: { en: "Requested term exceeds this product's maximum of {max} months.", kn: 'ವಿನಂತಿಸಿದ ಅವಧಿ ಈ ಉತ್ಪನ್ನದ ಗರಿಷ್ಠ {max} ತಿಂಗಳುಗಳನ್ನು ಮೀರಿದೆ.' } },
  { code: 'LOANS.SENIOR_CITIZEN_ONLY', category: 'LOANS',
    texts: { en: '{productName} is restricted to senior citizens (60+). This customer is {age}.', kn: '{productName} ಹಿರಿಯ ನಾಗರಿಕರಿಗೆ (60+) ಮಾತ್ರ ಸೀಮಿತವಾಗಿದೆ. ಈ ಗ್ರಾಹಕ {age} ವಯಸ್ಸಿನವರಾಗಿದ್ದಾರೆ.' } },
  { code: 'LOANS.NRI_ONLY', category: 'LOANS',
    texts: { en: '{productName} is restricted to NRI customers.', kn: '{productName} NRI ಗ್ರಾಹಕರಿಗೆ ಮಾತ್ರ ಸೀಮಿತವಾಗಿದೆ.' } },
  { code: 'LOANS.INITIATED_AUTO_APPROVED', category: 'LOANS',
    texts: { en: 'Loan {loanNumber} initiated and auto-approved.{autoApproveNote}', kn: 'ಸಾಲ {loanNumber} ಪ್ರಾರಂಭಿಸಲಾಗಿದೆ ಮತ್ತು ಸ್ವಯಂ-ಅನುಮೋದಿಸಲಾಗಿದೆ.{autoApproveNote}' } },
  { code: 'LOANS.INITIATED_PENDING_REVIEW', category: 'LOANS',
    texts: { en: 'Loan {loanNumber} initiated and pending approver review.', kn: 'ಸಾಲ {loanNumber} ಪ್ರಾರಂಭಿಸಲಾಗಿದೆ ಮತ್ತು ಅನುಮೋದಕರ ಪರಿಶೀಲನೆಗೆ ಬಾಕಿ ಇದೆ.' } },
  { code: 'LOANS.INITIATE_FAILED', category: 'LOANS',
    texts: { en: 'Failed to initiate the loan application.', kn: 'ಸಾಲ ಅರ್ಜಿಯನ್ನು ಪ್ರಾರಂಭಿಸಲು ವಿಫಲವಾಗಿದೆ.' } },
  { code: 'LOANS.WALLET_NOT_ACTIVE', category: 'LOANS',
    texts: { en: "Disbursement Blocked: Customer's SAVINGS wallet ({accountNumber}) is {status}, not ACTIVE. Reactivate it before disbursing.", kn: 'ವಿತರಣೆ ನಿರ್ಬಂಧಿಸಲಾಗಿದೆ: ಗ್ರಾಹಕರ SAVINGS ವಾಲೆಟ್ ({accountNumber}) {status} ಆಗಿದೆ, ACTIVE ಅಲ್ಲ. ವಿತರಿಸುವ ಮೊದಲು ಅದನ್ನು ಮರುಸಕ್ರಿಯಗೊಳಿಸಿ.' } },
  { code: 'LOANS.NO_WALLET', category: 'LOANS',
    texts: { en: 'Disbursement Blocked: Customer has no SAVINGS wallet in this bank.', kn: 'ವಿತರಣೆ ನಿರ್ಬಂಧಿಸಲಾಗಿದೆ: ಗ್ರಾಹಕರಿಗೆ ಈ ಬ್ಯಾಂಕ್‌ನಲ್ಲಿ SAVINGS ವಾಲೆಟ್ ಇಲ್ಲ.' } },
  { code: 'LOANS.DISBURSED_AMOUNT_INVALID', category: 'LOANS',
    texts: { en: 'disbursedAmount must be a positive number.', kn: 'disbursedAmount ಧನಾತ್ಮಕ ಸಂಖ್ಯೆಯಾಗಿರಬೇಕು.' } },
  { code: 'LOANS.FEE_OVERRIDE_INVALID', category: 'LOANS',
    texts: { en: 'processingFeeOverride and shareCreditOverride must be non-negative numbers.', kn: 'processingFeeOverride ಮತ್ತು shareCreditOverride ಋಣಾತ್ಮಕವಲ್ಲದ ಸಂಖ್ಯೆಗಳಾಗಿರಬೇಕು.' } },
  { code: 'LOANS.FEES_EXCEED_DISBURSED_AMOUNT', category: 'LOANS',
    texts: { en: "Disbursement Blocked: this product's processing fee + share-credit exceed the disbursed amount — check the product configuration.", kn: 'ವಿತರಣೆ ನಿರ್ಬಂಧಿಸಲಾಗಿದೆ: ಈ ಉತ್ಪನ್ನದ ಪ್ರಕ್ರಿಯೆ ಶುಲ್ಕ + ಷೇರು-ಕ್ರೆಡಿಟ್ ವಿತರಿಸಿದ ಮೊತ್ತವನ್ನು ಮೀರಿದೆ — ಉತ್ಪನ್ನ ಸಂರಚನೆಯನ್ನು ಪರಿಶೀಲಿಸಿ.' } },
  { code: 'LOANS.NO_SHARE_ACCOUNT', category: 'LOANS',
    texts: { en: 'Disbursement Blocked: this product credits a Share Account, but the customer has no active Share Account in this bank — open one first.', kn: 'ವಿತರಣೆ ನಿರ್ಬಂಧಿಸಲಾಗಿದೆ: ಈ ಉತ್ಪನ್ನ ಷೇರು ಖಾತೆಗೆ ಜಮಾ ಮಾಡುತ್ತದೆ, ಆದರೆ ಗ್ರಾಹಕರಿಗೆ ಈ ಬ್ಯಾಂಕ್‌ನಲ್ಲಿ ಸಕ್ರಿಯ ಷೇರು ಖಾತೆ ಇಲ್ಲ — ಮೊದಲು ಒಂದನ್ನು ತೆರೆಯಿರಿ.' } },
  { code: 'LOANS.LINKED_DEPOSIT_INACTIVE', category: 'LOANS',
    texts: { en: 'Disbursement Blocked: the linked deposit account is no longer active.', kn: 'ವಿತರಣೆ ನಿರ್ಬಂಧಿಸಲಾಗಿದೆ: ಲಿಂಕ್ ಮಾಡಲಾದ ಠೇವಣಿ ಖಾತೆ ಇನ್ನು ಸಕ್ರಿಯವಾಗಿಲ್ಲ.' } },
  { code: 'LOANS.EXCEEDS_DEPOSIT_LTV', category: 'LOANS',
    texts: { en: "Disbursement Blocked: disbursed amount exceeds 90% of the linked deposit's current balance (max: ₹{maxBorrowable}).", kn: 'ವಿತರಣೆ ನಿರ್ಬಂಧಿಸಲಾಗಿದೆ: ವಿತರಿಸಿದ ಮೊತ್ತ ಲಿಂಕ್ ಮಾಡಲಾದ ಠೇವಣಿಯ ಪ್ರಸ್ತುತ ಬ್ಯಾಲೆನ್ಸ್‌ನ 90% ಅನ್ನು ಮೀರಿದೆ (ಗರಿಷ್ಠ: ₹{maxBorrowable}).' } },
  { code: 'LOANS.NO_LOAN_ACCOUNT_TO_REPAY', category: 'LOANS',
    texts: { en: 'This loan has no associated loan account to repay against.', kn: 'ಈ ಸಾಲಕ್ಕೆ ಮರುಪಾವತಿಸಲು ಸಂಬಂಧಿಸಿದ ಸಾಲ ಖಾತೆ ಇಲ್ಲ.' } },
  { code: 'LOANS.ACCOUNT_NOT_FOUND', category: 'LOANS',
    texts: { en: 'Loan account not found.', kn: 'ಸಾಲ ಖಾತೆ ಕಂಡುಬಂದಿಲ್ಲ.' } },
  { code: 'LOANS.ACCOUNT_NOT_ACTIVE_FOR_REPAYMENT', category: 'LOANS',
    texts: { en: 'Cannot post a repayment against an account with status: {status}.', kn: 'ಸ್ಥಿತಿ: {status} ಹೊಂದಿರುವ ಖಾತೆಗೆ ಮರುಪಾವತಿಯನ್ನು ಪೋಸ್ಟ್ ಮಾಡಲಾಗುವುದಿಲ್ಲ.' } },
  { code: 'LOANS.REPAYMENT_AMOUNT_INVALID', category: 'LOANS',
    texts: { en: 'Repayment amount must be a positive number.', kn: 'ಮರುಪಾವತಿ ಮೊತ್ತ ಧನಾತ್ಮಕ ಸಂಖ್ಯೆಯಾಗಿರಬೇಕು.' } },
  { code: 'LOANS.OVERPAYMENT', category: 'LOANS',
    texts: { en: 'Payment of ₹{amount} exceeds total outstanding (₹{totalOutstanding}) — cannot overpay.', kn: '₹{amount} ಪಾವತಿ ಒಟ್ಟು ಬಾಕಿ (₹{totalOutstanding}) ಮೀರಿದೆ — ಹೆಚ್ಚು ಪಾವತಿಸಲಾಗುವುದಿಲ್ಲ.' } },
  { code: 'LOANS.INSUFFICIENT_PRINCIPAL_BALANCE', category: 'LOANS',
    texts: { en: 'Insufficient outstanding principal balance. Available: ₹{available}, Requested: ₹{requested}.', kn: 'ಸಾಕಷ್ಟು ಬಾಕಿ ಅಸಲು ಬ್ಯಾಲೆನ್ಸ್ ಇಲ್ಲ. ಲಭ್ಯ: ₹{available}, ವಿನಂತಿಸಲಾಗಿದೆ: ₹{requested}.' } },
  { code: 'LOANS.SETTLE_MODE_INVALID', category: 'LOANS',
    texts: { en: 'mode must be one of FULL, INTEREST_ONLY, PRINCIPAL_ONLY.', kn: 'mode FULL, INTEREST_ONLY, PRINCIPAL_ONLY ಗಳಲ್ಲಿ ಒಂದಾಗಿರಬೇಕು.' } },
  { code: 'LOANS.NO_LOAN_ACCOUNT_TO_SETTLE', category: 'LOANS',
    texts: { en: 'This loan has no associated loan account to settle.', kn: 'ಈ ಸಾಲಕ್ಕೆ ಇತ್ಯರ್ಥಗೊಳಿಸಲು ಸಂಬಂಧಿಸಿದ ಸಾಲ ಖಾತೆ ಇಲ್ಲ.' } },
  { code: 'LOANS.ACCOUNT_NOT_ACTIVE_FOR_SETTLEMENT', category: 'LOANS',
    texts: { en: 'Cannot settle a loan against an account with status: {status}.', kn: 'ಸ್ಥಿತಿ: {status} ಹೊಂದಿರುವ ಖಾತೆಗೆ ಸಾಲವನ್ನು ಇತ್ಯರ್ಥಗೊಳಿಸಲಾಗುವುದಿಲ್ಲ.' } },
  { code: 'LOANS.PREDATES_ACCRUAL_MODEL', category: 'LOANS',
    texts: { en: 'This loan predates the accrual model and cannot be settled through this action.', kn: 'ಈ ಸಾಲ ಆಕ್ರುಯಲ್ ಮಾದರಿಗಿಂತ ಹಳೆಯದು ಮತ್ತು ಈ ಕ್ರಿಯೆಯ ಮೂಲಕ ಇತ್ಯರ್ಥಗೊಳಿಸಲಾಗುವುದಿಲ್ಲ.' } },
  { code: 'LOANS.NO_ACCRUED_INTEREST', category: 'LOANS',
    texts: { en: 'There is no accrued interest to pay on this loan right now.', kn: 'ಈಗ ಈ ಸಾಲದ ಮೇಲೆ ಪಾವತಿಸಲು ಯಾವುದೇ ಸಂಚಿತ ಬಡ್ಡಿ ಇಲ್ಲ.' } },
  { code: 'LOANS.AMOUNT_MUST_BE_POSITIVE', category: 'LOANS',
    texts: { en: 'Enter a valid amount greater than ₹0.', kn: '₹0 ಗಿಂತ ಹೆಚ್ಚಿನ ಮಾನ್ಯ ಮೊತ್ತವನ್ನು ನಮೂದಿಸಿ.' } },
  { code: 'LOANS.AMOUNT_EXCEEDS_OUTSTANDING_INTEREST', category: 'LOANS',
    texts: { en: 'Amount cannot exceed the outstanding interest of ₹{outstanding}.', kn: 'ಮೊತ್ತ ಬಾಕಿ ಬಡ್ಡಿ ₹{outstanding} ಅನ್ನು ಮೀರುವಂತಿಲ್ಲ.' } },
  { code: 'LOANS.INSUFFICIENT_PRINCIPAL_BALANCE_SETTLE', category: 'LOANS',
    texts: { en: 'Insufficient outstanding principal balance. Available: ₹{available}, Required: ₹{required}.', kn: 'ಸಾಕಷ್ಟು ಬಾಕಿ ಅಸಲು ಬ್ಯಾಲೆನ್ಸ್ ಇಲ್ಲ. ಲಭ್ಯ: ₹{available}, ಅಗತ್ಯವಿದೆ: ₹{required}.' } },
  { code: 'LOANS.NOT_FOUND_OR_RESTRICTED', category: 'LOANS',
    texts: { en: 'Loan not found or access restricted.', kn: 'ಸಾಲ ಕಂಡುಬಂದಿಲ್ಲ ಅಥವಾ ಪ್ರವೇಶ ನಿರ್ಬಂಧಿಸಲಾಗಿದೆ.' } },
  { code: 'LOANS.NOT_FOUND', category: 'LOANS',
    texts: { en: 'Loan not found.', kn: 'ಸಾಲ ಕಂಡುಬಂದಿಲ್ಲ.' } },
  { code: 'LOANS.CLOSURE_PREVIEW_UNAVAILABLE', category: 'LOANS',
    texts: { en: 'Closure preview is only available for a disbursed loan tracked under the accrual model.', kn: 'ಮುಕ್ತಾಯ ಪೂರ್ವವೀಕ್ಷಣೆ ಆಕ್ರುಯಲ್ ಮಾದರಿಯಡಿ ಟ್ರ್ಯಾಕ್ ಮಾಡಲಾದ ವಿತರಿಸಿದ ಸಾಲಕ್ಕೆ ಮಾತ್ರ ಲಭ್ಯವಿದೆ.' } },
  { code: 'LOANS.VAULT_STATS_FAILED', category: 'LOANS',
    texts: { en: 'Could not retrieve vault statistics.', kn: 'ವಾಲ್ಟ್ ಅಂಕಿಅಂಶಗಳನ್ನು ಪಡೆಯಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.' } },
  { code: 'LOANS.RECORD_NOT_FOUND', category: 'LOANS',
    texts: { en: 'Loan record {id} not found.', kn: 'ಸಾಲ ದಾಖಲೆ {id} ಕಂಡುಬಂದಿಲ್ಲ.' } },
  { code: 'LOANS.WORKFLOW_VIOLATION', category: 'LOANS',
    texts: { en: 'Workflow Violation: Loan is in {status} status, but {requiredStatus} is required.', kn: 'ಕಾರ್ಯಹರಿವು ಉಲ್ಲಂಘನೆ: ಸಾಲ {status} ಸ್ಥಿತಿಯಲ್ಲಿದೆ, ಆದರೆ {requiredStatus} ಅಗತ್ಯವಿದೆ.' } },
  { code: 'LOANS.ROUTED_TO_DIFFERENT_APPROVER', category: 'LOANS',
    texts: { en: 'Access Denied: This loan is routed to a different approver.', kn: 'ಪ್ರವೇಶ ನಿರಾಕರಿಸಲಾಗಿದೆ: ಈ ಸಾಲ ಬೇರೆ ಅನುಮೋದಕರಿಗೆ ರೂಟ್ ಆಗಿದೆ.' } },
  { code: 'LOANS.REQUIRES_BANK_ADMIN_APPROVAL', category: 'LOANS',
    texts: { en: "Access Denied: This loan requires Bank Admin approval — it exceeds every configured branch approver's limit.", kn: 'ಪ್ರವೇಶ ನಿರಾಕರಿಸಲಾಗಿದೆ: ಈ ಸಾಲಕ್ಕೆ ಬ್ಯಾಂಕ್ ಅಡ್ಮಿನ್ ಅನುಮೋದನೆ ಅಗತ್ಯವಿದೆ — ಇದು ಪ್ರತಿ ಸಂರಚಿತ ಶಾಖೆ ಅನುಮೋದಕರ ಮಿತಿಯನ್ನು ಮೀರಿದೆ.' } },
  { code: 'LOANS.NOT_CONFIGURED_APPROVER', category: 'LOANS',
    texts: { en: 'Access Denied: You are not a configured approver for this branch.', kn: 'ಪ್ರವೇಶ ನಿರಾಕರಿಸಲಾಗಿದೆ: ನೀವು ಈ ಶಾಖೆಗೆ ಸಂರಚಿತ ಅನುಮೋದಕರಲ್ಲ.' } },
  { code: 'LOANS.APPROVAL_LIMIT_EXCEEDED', category: 'LOANS',
    texts: { en: 'Approval Limit Exceeded: Your approval limit is {maxApprovalAmount}, but this loan is {loanAmount}. Escalate to a Bank Admin for this bank.', kn: 'ಅನುಮೋದನೆ ಮಿತಿ ಮೀರಿದೆ: ನಿಮ್ಮ ಅನುಮೋದನೆ ಮಿತಿ {maxApprovalAmount}, ಆದರೆ ಈ ಸಾಲ {loanAmount}. ಈ ಬ್ಯಾಂಕ್‌ಗೆ ಬ್ಯಾಂಕ್ ಅಡ್ಮಿನ್‌ಗೆ ಉಲ್ಬಣಗೊಳಿಸಿ.' } },
];

export async function seedSystemMessagesBatch4() {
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
    `✅ System messages batch 4 seeded (${created} new, ${MESSAGES.length - created} already present)`,
  );
}
