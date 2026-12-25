/**
 * In-app alerts — the bell messages people see inside Banking OS.
 *
 * Each alert says who sends it (from), who receives it (to), which page it
 * opens, and the permission needed to open that page. NotificationsService
 * only delivers an alert to someone whose role can open that page, so a bell
 * message never leads to "Access denied".
 *
 * Who controls it follows the audience, as for email/SMS/WhatsApp:
 *  - STAFF     bank staff and branches: the bank can switch it off
 *  - BANK      platform → bank admins (bills): only the platform can
 *  - PLATFORM  to platform staff: only the platform can
 * `required` alerts (support access to the bank's data) cannot be switched
 * off by anyone: the bank must always know when the platform looks at its data.
 *
 * The wording is a standard template per language (seed 49), which a bank can
 * copy and change on the Communication page like any other message.
 */
import type { MessageValue } from './message-catalog';

export type InAppAudience = 'STAFF' | 'BANK' | 'PLATFORM';

export interface InAppAlertInfo {
  /** Event key on the Communication page (INAPP_…). */
  key: string;
  /** The notification type stored on the bell message. */
  type: string;
  audience: InAppAudience;
  section: string;
  label: string;
  description: string;
  from: string;
  to: string;
  opens: string;
  /** The permission needed to open the page the alert links to. */
  requires?: { resource: string; action: string };
  required?: boolean;
  /** Values this alert can use (alert.*). */
  values: string[];
  /** Standard wording: title and text per language. */
  text: Record<'en' | 'kn' | 'hi', { title: string; body: string }>;
}

/** Every value an alert can use. */
export const ALERT_VALUES: Record<string, MessageValue> = {
  'alert.by': { key: 'alert.by', label: 'Who did it', sample: 'Mahesh Kulkarni' },
  'alert.ref': { key: 'alert.ref', label: 'Reference number', sample: 'LN-2026-00042' },
  'alert.name': { key: 'alert.name', label: 'Customer or item name', sample: 'Basavaraj Hosamani' },
  'alert.cif': { key: 'alert.cif', label: 'Customer number (CIF)', sample: 'CUS001004' },
  'alert.account': { key: 'alert.account', label: 'Account number', sample: 'SB001006' },
  'alert.amount': { key: 'alert.amount', label: 'Amount', sample: '₹25,000.00' },
  'alert.reason': { key: 'alert.reason', label: 'Reason or note', sample: 'Address proof is not clear' },
  'alert.fy': { key: 'alert.fy', label: 'Financial year', sample: '2025-26' },
  'alert.kind': { key: 'alert.kind', label: 'Kind of change', sample: 'change' },
  'alert.date': { key: 'alert.date', label: 'Date', sample: '31 Mar 2027' },
  'alert.time': { key: 'alert.time', label: 'Date and time', sample: '18 Dec 2026, 4:30 PM' },
  'alert.rate': { key: 'alert.rate', label: 'Interest rate', sample: '7.25%' },
  'alert.days': { key: 'alert.days', label: 'Days', sample: '45' },
  'alert.stage': { key: 'alert.stage', label: 'Overdue stage', sample: 'Special mention (SMA-1)' },
  'alert.action': { key: 'alert.action', label: 'What to do next', sample: 'Call the member and agree a repayment date.' },
  'alert.head': { key: 'alert.head', label: 'Ledger head', sample: 'Stationery and printing' },
  'alert.group': { key: 'alert.group', label: 'Ledger group', sample: 'Administrative expenses' },
  'alert.code': { key: 'alert.code', label: 'Ledger head code', sample: '5110' },
  'alert.entry': { key: 'alert.entry', label: 'Journal entry number', sample: 'JV-2026-000163' },
  'alert.bank': { key: 'alert.bank', label: 'Bank name', sample: 'Kittur Souharda Co-op' },
  'alert.branch': { key: 'alert.branch', label: 'Branch name', sample: 'Kittur Main Branch' },
  'alert.ticket': { key: 'alert.ticket', label: 'Ticket', sample: 'Passbook print is blank' },
  'alert.minutes': { key: 'alert.minutes', label: 'Minutes', sample: '120' },
  'alert.areas': { key: 'alert.areas', label: 'Areas', sample: 'Customers, Accounts' },
  'alert.views': { key: 'alert.views', label: 'Pages opened', sample: '14' },
  'alert.payout': { key: 'alert.payout', label: 'Payout', sample: '₹1,07,250.00' },
  'alert.how': { key: 'alert.how', label: 'How it closed', sample: 'at maturity' },
};

const T = (en: [string, string], kn: [string, string], hi: [string, string]) => ({
  en: { title: en[0], body: en[1] }, kn: { title: kn[0], body: kn[1] }, hi: { title: hi[0], body: hi[1] },
});

const CUSTOMERS = { resource: 'customers', action: 'read' };
const LOANS = { resource: 'loans', action: 'read' };
const LEDGER = { resource: 'general-ledger', action: 'read' };
const ACCOUNTS = { resource: 'accounting', action: 'read' };
const TICKETS = { resource: 'tickets', action: 'read' };
const SUPPORT = { resource: 'support-access', action: 'read' };
const BANKS = { resource: 'banks', action: 'read' };
const SYSLOGS = { resource: 'system-logs', action: 'read' };

export const INAPP_ALERTS: InAppAlertInfo[] = [
  // ── Customers and KYC ──────────────────────────────────────────────────
  {
    key: 'INAPP_KYC_PENDING', type: 'KYC_PENDING', audience: 'STAFF', section: 'inapp_customers',
    label: 'Customer waiting for KYC', description: 'A new customer was registered and needs KYC verification.',
    from: 'Branch staff who registered the customer', to: 'KYC approvers of that branch', opens: 'My Tasks', requires: CUSTOMERS,
    values: ['alert.name', 'alert.cif', 'alert.by'],
    text: T(
      ['Customer waiting for KYC', '{{alert.name}} (CIF {{alert.cif}}) was registered by {{alert.by}} and is waiting for your KYC check.'],
      ['ಕೆವೈಸಿಗಾಗಿ ಕಾಯುತ್ತಿರುವ ಗ್ರಾಹಕ', '{{alert.name}} (CIF {{alert.cif}}) ಅವರನ್ನು {{alert.by}} ನೋಂದಾಯಿಸಿದ್ದಾರೆ. ನಿಮ್ಮ ಕೆವೈಸಿ ಪರಿಶೀಲನೆಗಾಗಿ ಕಾಯುತ್ತಿದೆ.'],
      ['केवाईसी के लिए प्रतीक्षारत ग्राहक', '{{alert.name}} (CIF {{alert.cif}}) को {{alert.by}} ने पंजीकृत किया है और यह आपकी केवाईसी जाँच की प्रतीक्षा में है।'],
    ),
  },
  {
    key: 'INAPP_KYC_RESUBMITTED', type: 'KYC_RESUBMITTED', audience: 'STAFF', section: 'inapp_customers',
    label: 'Corrected customer sent back for KYC', description: 'A customer whose KYC was rejected was corrected and sent for another check.',
    from: 'Branch staff who corrected the customer', to: 'KYC approvers of that branch', opens: 'My Tasks', requires: CUSTOMERS,
    values: ['alert.name', 'alert.cif', 'alert.by', 'alert.reason'],
    text: T(
      ['Corrected customer back for KYC', '{{alert.name}} (CIF {{alert.cif}}) was corrected by {{alert.by}} and is waiting for your KYC check again. Earlier reason: {{alert.reason}}'],
      ['ತಿದ್ದಿದ ಗ್ರಾಹಕ ಮತ್ತೆ ಕೆವೈಸಿಗೆ', '{{alert.name}} (CIF {{alert.cif}}) ಅವರನ್ನು {{alert.by}} ತಿದ್ದಿದ್ದಾರೆ. ಮತ್ತೆ ನಿಮ್ಮ ಕೆವೈಸಿ ಪರಿಶೀಲನೆಗಾಗಿ ಕಾಯುತ್ತಿದೆ. ಹಿಂದಿನ ಕಾರಣ: {{alert.reason}}'],
      ['सुधारा गया ग्राहक फिर से केवाईसी के लिए', '{{alert.name}} (CIF {{alert.cif}}) को {{alert.by}} ने सुधारा है और यह फिर से आपकी केवाईसी जाँच की प्रतीक्षा में है। पिछला कारण: {{alert.reason}}'],
    ),
  },
  {
    key: 'INAPP_KYC_VERIFIED', type: 'KYC_VERIFIED', audience: 'STAFF', section: 'inapp_customers',
    label: 'KYC verified', description: 'The KYC approver verified a customer.',
    from: 'The KYC approver', to: 'The person who registered the customer', opens: 'The customer page', requires: CUSTOMERS,
    values: ['alert.name', 'alert.cif', 'alert.by'],
    text: T(
      ['KYC verified', 'KYC for {{alert.name}} (CIF {{alert.cif}}) was verified by {{alert.by}}. The customer can now open accounts.'],
      ['ಕೆವೈಸಿ ಪರಿಶೀಲಿಸಲಾಗಿದೆ', '{{alert.name}} (CIF {{alert.cif}}) ಅವರ ಕೆವೈಸಿಯನ್ನು {{alert.by}} ಪರಿಶೀಲಿಸಿದ್ದಾರೆ. ಗ್ರಾಹಕರು ಈಗ ಖಾತೆ ತೆರೆಯಬಹುದು.'],
      ['केवाईसी सत्यापित', '{{alert.name}} (CIF {{alert.cif}}) की केवाईसी {{alert.by}} ने सत्यापित की है। ग्राहक अब खाते खोल सकते हैं।'],
    ),
  },
  {
    key: 'INAPP_KYC_REJECTED', type: 'KYC_REJECTED', audience: 'STAFF', section: 'inapp_customers',
    label: 'KYC sent back', description: 'The KYC approver rejected a customer, with a reason.',
    from: 'The KYC approver', to: 'The person who registered the customer', opens: 'The customer page', requires: CUSTOMERS,
    values: ['alert.name', 'alert.cif', 'alert.by', 'alert.reason'],
    text: T(
      ['KYC sent back', 'KYC for {{alert.name}} (CIF {{alert.cif}}) was sent back by {{alert.by}}: {{alert.reason}}'],
      ['ಕೆವೈಸಿ ಹಿಂತಿರುಗಿಸಲಾಗಿದೆ', '{{alert.name}} (CIF {{alert.cif}}) ಅವರ ಕೆವೈಸಿಯನ್ನು {{alert.by}} ಹಿಂತಿರುಗಿಸಿದ್ದಾರೆ: {{alert.reason}}'],
      ['केवाईसी लौटाई गई', '{{alert.name}} (CIF {{alert.cif}}) की केवाईसी {{alert.by}} ने लौटा दी है: {{alert.reason}}'],
    ),
  },

  // ── Loans ──────────────────────────────────────────────────────────────
  {
    key: 'INAPP_LOAN_PENDING', type: 'LOAN_PENDING_APPROVAL', audience: 'STAFF', section: 'inapp_loans',
    label: 'Loan waiting for approval', description: 'A loan application is waiting for the approver whose limit covers it.',
    from: 'The loan officer who raised it', to: 'The branch approver whose limit covers the amount', opens: 'My Tasks', requires: LOANS,
    values: ['alert.ref', 'alert.amount', 'alert.by'],
    text: T(
      ['Loan waiting for your approval', 'Loan application {{alert.ref}} for {{alert.amount}} was raised by {{alert.by}} and is waiting for your approval.'],
      ['ನಿಮ್ಮ ಅನುಮೋದನೆಗಾಗಿ ಸಾಲ', '{{alert.amount}} ಮೊತ್ತದ ಸಾಲ ಅರ್ಜಿ {{alert.ref}} ಅನ್ನು {{alert.by}} ಸಲ್ಲಿಸಿದ್ದಾರೆ. ನಿಮ್ಮ ಅನುಮೋದನೆಗಾಗಿ ಕಾಯುತ್ತಿದೆ.'],
      ['आपकी स्वीकृति के लिए ऋण', '{{alert.amount}} का ऋण आवेदन {{alert.ref}} {{alert.by}} ने दर्ज किया है और आपकी स्वीकृति की प्रतीक्षा में है।'],
    ),
  },
  {
    key: 'INAPP_LOAN_ESCALATED', type: 'LOAN_PENDING_APPROVAL', audience: 'STAFF', section: 'inapp_loans',
    label: 'Loan above every branch limit', description: 'A loan is larger than any branch approver may approve, so it goes to the bank.',
    from: 'The loan officer who raised it', to: 'Bank-wide loan approvers (bank admin)', opens: 'My Tasks', requires: LOANS,
    values: ['alert.ref', 'alert.amount', 'alert.by', 'alert.branch'],
    text: T(
      ['Loan above branch limits', 'Loan application {{alert.ref}} for {{alert.amount}} from {{alert.branch}} is above every branch approver\'s limit and needs your approval.'],
      ['ಶಾಖೆಯ ಮಿತಿಗಿಂತ ಹೆಚ್ಚಿನ ಸಾಲ', '{{alert.branch}} ಶಾಖೆಯ {{alert.amount}} ಮೊತ್ತದ ಸಾಲ ಅರ್ಜಿ {{alert.ref}} ಎಲ್ಲಾ ಶಾಖಾ ಅನುಮೋದಕರ ಮಿತಿಗಿಂತ ಹೆಚ್ಚಿದೆ. ನಿಮ್ಮ ಅನುಮೋದನೆ ಬೇಕು.'],
      ['शाखा सीमा से अधिक ऋण', '{{alert.branch}} का {{alert.amount}} का ऋण आवेदन {{alert.ref}} हर शाखा अनुमोदक की सीमा से अधिक है और आपकी स्वीकृति चाहिए।'],
    ),
  },
  {
    key: 'INAPP_LOAN_RESUBMITTED', type: 'LOAN_RESUBMITTED', audience: 'STAFF', section: 'inapp_loans',
    label: 'Loan sent back for review', description: 'A rejected or withdrawn loan application was corrected and sent again.',
    from: 'The loan officer', to: 'The approver who will review it', opens: 'My Tasks', requires: LOANS,
    values: ['alert.ref', 'alert.by', 'alert.reason'],
    text: T(
      ['Loan back for review', 'Loan application {{alert.ref}} was corrected by {{alert.by}} and is back for your review. Earlier: {{alert.reason}}'],
      ['ಸಾಲ ಮತ್ತೆ ಪರಿಶೀಲನೆಗೆ', 'ಸಾಲ ಅರ್ಜಿ {{alert.ref}} ಅನ್ನು {{alert.by}} ತಿದ್ದಿದ್ದಾರೆ. ಮತ್ತೆ ನಿಮ್ಮ ಪರಿಶೀಲನೆಗೆ ಬಂದಿದೆ. ಹಿಂದೆ: {{alert.reason}}'],
      ['ऋण फिर से समीक्षा के लिए', 'ऋण आवेदन {{alert.ref}} को {{alert.by}} ने सुधारा है और यह फिर से आपकी समीक्षा के लिए है। पहले: {{alert.reason}}'],
    ),
  },
  {
    key: 'INAPP_LOAN_WITHDRAWN', type: 'LOAN_WITHDRAWN', audience: 'STAFF', section: 'inapp_loans',
    label: 'Loan application withdrawn', description: 'The branch took a loan application back before anyone decided.',
    from: 'The loan officer', to: 'The approver it was waiting for', opens: 'My Tasks', requires: LOANS,
    values: ['alert.ref', 'alert.by', 'alert.reason'],
    text: T(
      ['Loan application withdrawn', 'Loan application {{alert.ref}} was withdrawn by {{alert.by}}. No action is needed from you. Reason: {{alert.reason}}'],
      ['ಸಾಲ ಅರ್ಜಿ ಹಿಂಪಡೆಯಲಾಗಿದೆ', 'ಸಾಲ ಅರ್ಜಿ {{alert.ref}} ಅನ್ನು {{alert.by}} ಹಿಂಪಡೆದಿದ್ದಾರೆ. ನೀವು ಏನೂ ಮಾಡಬೇಕಿಲ್ಲ. ಕಾರಣ: {{alert.reason}}'],
      ['ऋण आवेदन वापस लिया गया', 'ऋण आवेदन {{alert.ref}} {{alert.by}} ने वापस ले लिया है। आपको कुछ नहीं करना है। कारण: {{alert.reason}}'],
    ),
  },
  {
    key: 'INAPP_LOAN_APPROVED', type: 'LOAN_APPROVED', audience: 'STAFF', section: 'inapp_loans',
    label: 'Loan approved', description: 'The approver approved a loan application.',
    from: 'The loan approver', to: 'The loan officer who raised it', opens: 'My Tasks', requires: LOANS,
    values: ['alert.ref', 'alert.by'],
    text: T(
      ['Loan approved', 'Loan application {{alert.ref}} was approved by {{alert.by}}. It can now be disbursed.'],
      ['ಸಾಲ ಅನುಮೋದನೆಯಾಗಿದೆ', 'ಸಾಲ ಅರ್ಜಿ {{alert.ref}} ಅನ್ನು {{alert.by}} ಅನುಮೋದಿಸಿದ್ದಾರೆ. ಈಗ ವಿತರಿಸಬಹುದು.'],
      ['ऋण स्वीकृत', 'ऋण आवेदन {{alert.ref}} {{alert.by}} ने स्वीकृत किया है। अब इसका वितरण किया जा सकता है।'],
    ),
  },
  {
    key: 'INAPP_LOAN_REJECTED', type: 'LOAN_REJECTED', audience: 'STAFF', section: 'inapp_loans',
    label: 'Loan rejected', description: 'The approver rejected a loan application, with a reason.',
    from: 'The loan approver', to: 'The loan officer who raised it', opens: 'My Tasks', requires: LOANS,
    values: ['alert.ref', 'alert.by', 'alert.reason'],
    text: T(
      ['Loan rejected', 'Loan application {{alert.ref}} was rejected by {{alert.by}}: {{alert.reason}}'],
      ['ಸಾಲ ತಿರಸ್ಕರಿಸಲಾಗಿದೆ', 'ಸಾಲ ಅರ್ಜಿ {{alert.ref}} ಅನ್ನು {{alert.by}} ತಿರಸ್ಕರಿಸಿದ್ದಾರೆ: {{alert.reason}}'],
      ['ऋण अस्वीकृत', 'ऋण आवेदन {{alert.ref}} {{alert.by}} ने अस्वीकार किया है: {{alert.reason}}'],
    ),
  },
  {
    key: 'INAPP_LOAN_DISBURSED', type: 'LOAN_DISBURSED', audience: 'STAFF', section: 'inapp_loans',
    label: 'Loan disbursed', description: 'The loan amount was paid out to the member.',
    from: 'The person who disbursed it', to: 'The loan officer who raised it', opens: 'My Tasks', requires: LOANS,
    values: ['alert.ref', 'alert.by'],
    text: T(
      ['Loan disbursed', 'Loan application {{alert.ref}} was disbursed by {{alert.by}}.'],
      ['ಸಾಲ ವಿತರಿಸಲಾಗಿದೆ', 'ಸಾಲ ಅರ್ಜಿ {{alert.ref}} ಅನ್ನು {{alert.by}} ವಿತರಿಸಿದ್ದಾರೆ.'],
      ['ऋण वितरित', 'ऋण आवेदन {{alert.ref}} का वितरण {{alert.by}} ने किया है।'],
    ),
  },
  {
    key: 'INAPP_LOAN_OVERDUE', type: 'LOAN_OVERDUE_REMINDER', audience: 'STAFF', section: 'inapp_loans',
    label: 'Loan overdue — follow up', description: 'A member\'s loan moved into an overdue stage (sent by the daily overdue run).',
    from: 'The daily overdue run', to: 'The loan officer who made the loan, the branch managers and the bank admin', opens: 'The loan account', requires: ACCOUNTS,
    values: ['alert.name', 'alert.account', 'alert.days', 'alert.amount', 'alert.stage', 'alert.action'],
    text: T(
      ['Loan overdue — {{alert.stage}}', '{{alert.name}}\'s loan {{alert.account}} is {{alert.days}} day(s) overdue ({{alert.amount}} outstanding). {{alert.action}}'],
      ['ಸಾಲ ಬಾಕಿ — {{alert.stage}}', '{{alert.name}} ಅವರ ಸಾಲ {{alert.account}} {{alert.days}} ದಿನ ಬಾಕಿಯಾಗಿದೆ ({{alert.amount}} ಬಾಕಿ). {{alert.action}}'],
      ['ऋण बकाया — {{alert.stage}}', '{{alert.name}} का ऋण {{alert.account}} {{alert.days}} दिन से बकाया है ({{alert.amount}} बकाया)। {{alert.action}}'],
    ),
  },

  // ── Deposits and interest ──────────────────────────────────────────────
  {
    key: 'INAPP_DEPOSIT_RENEWED', type: 'DEPOSIT_RENEWED', audience: 'STAFF', section: 'inapp_accounts',
    label: 'Deposit renewed', description: 'A fixed deposit was renewed at the counter.',
    from: 'The staff member who renewed it', to: 'The person who opened the deposit', opens: 'The deposit account', requires: ACCOUNTS,
    values: ['alert.account', 'alert.rate', 'alert.date', 'alert.by'],
    text: T(
      ['Deposit renewed', '{{alert.account}} was renewed by {{alert.by}} at {{alert.rate}} until {{alert.date}}.'],
      ['ಠೇವಣಿ ನವೀಕರಿಸಲಾಗಿದೆ', '{{alert.account}} ಅನ್ನು {{alert.by}} {{alert.rate}} ದರದಲ್ಲಿ {{alert.date}} ವರೆಗೆ ನವೀಕರಿಸಿದ್ದಾರೆ.'],
      ['जमा नवीनीकृत', '{{alert.account}} को {{alert.by}} ने {{alert.rate}} पर {{alert.date}} तक नवीनीकृत किया है।'],
    ),
  },
  {
    key: 'INAPP_DEPOSIT_AUTO_RENEWED', type: 'DEPOSIT_RENEWED', audience: 'STAFF', section: 'inapp_accounts',
    label: 'Deposit renewed automatically', description: 'A matured fixed deposit was renewed by the nightly run.',
    from: 'The nightly deposit run', to: 'The person who opened the deposit', opens: 'The deposit account', requires: ACCOUNTS,
    values: ['alert.account', 'alert.rate', 'alert.date'],
    text: T(
      ['Deposit renewed automatically', '{{alert.account}} matured and was renewed automatically at {{alert.rate}} until {{alert.date}}.'],
      ['ಠೇವಣಿ ಸ್ವಯಂ ನವೀಕರಣ', '{{alert.account}} ಪಕ್ವವಾಗಿ {{alert.rate}} ದರದಲ್ಲಿ {{alert.date}} ವರೆಗೆ ಸ್ವಯಂ ನವೀಕರಣಗೊಂಡಿದೆ.'],
      ['जमा स्वतः नवीनीकृत', '{{alert.account}} परिपक्व हुई और {{alert.rate}} पर {{alert.date}} तक स्वतः नवीनीकृत हो गई।'],
    ),
  },
  {
    key: 'INAPP_DEPOSIT_CLOSED', type: 'DEPOSIT_CLOSED', audience: 'STAFF', section: 'inapp_accounts',
    label: 'Deposit closed', description: 'A fixed deposit was closed and paid out.',
    from: 'The staff member who closed it', to: 'The person who opened the deposit', opens: 'The deposit account', requires: ACCOUNTS,
    values: ['alert.account', 'alert.how', 'alert.payout', 'alert.by'],
    text: T(
      ['Deposit closed', '{{alert.account}} was closed {{alert.how}} by {{alert.by}}. Payout: {{alert.payout}}.'],
      ['ಠೇವಣಿ ಮುಚ್ಚಲಾಗಿದೆ', '{{alert.account}} ಅನ್ನು {{alert.by}} {{alert.how}} ಮುಚ್ಚಿದ್ದಾರೆ. ಪಾವತಿ: {{alert.payout}}.'],
      ['जमा बंद', '{{alert.account}} को {{alert.by}} ने {{alert.how}} बंद किया है। भुगतान: {{alert.payout}}।'],
    ),
  },
  {
    key: 'INAPP_INTEREST_CREDITED', type: 'INTEREST_CREDITED', audience: 'STAFF', section: 'inapp_accounts',
    label: 'Interest credited', description: 'Interest was credited to an account by the interest run.',
    from: 'The interest run', to: 'The person who opened the account', opens: 'The account', requires: ACCOUNTS,
    values: ['alert.account', 'alert.amount'],
    text: T(
      ['Interest credited', '{{alert.amount}} interest was credited to {{alert.account}}.'],
      ['ಬಡ್ಡಿ ಜಮಾ', '{{alert.account}} ಖಾತೆಗೆ {{alert.amount}} ಬಡ್ಡಿ ಜಮಾ ಆಗಿದೆ.'],
      ['ब्याज जमा', '{{alert.account}} में {{alert.amount}} ब्याज जमा किया गया है।'],
    ),
  },

  // ── Ledger ─────────────────────────────────────────────────────────────
  {
    key: 'INAPP_VOUCHER_PENDING', type: 'VOUCHER_PENDING_APPROVAL', audience: 'STAFF', section: 'inapp_ledger',
    label: 'Voucher waiting for approval', description: 'A hand-entered voucher needs a second person to approve it.',
    from: 'The person who entered the voucher', to: 'The branch\'s voucher approvers', opens: 'My Tasks', requires: LEDGER,
    values: ['alert.ref', 'alert.amount', 'alert.by'],
    text: T(
      ['Voucher waiting for your approval', 'Voucher {{alert.ref}} for {{alert.amount}} was entered by {{alert.by}} and needs your approval.'],
      ['ನಿಮ್ಮ ಅನುಮೋದನೆಗಾಗಿ ವೋಚರ್', '{{alert.amount}} ಮೊತ್ತದ ವೋಚರ್ {{alert.ref}} ಅನ್ನು {{alert.by}} ನಮೂದಿಸಿದ್ದಾರೆ. ನಿಮ್ಮ ಅನುಮೋದನೆ ಬೇಕು.'],
      ['आपकी स्वीकृति के लिए वाउचर', '{{alert.amount}} का वाउचर {{alert.ref}} {{alert.by}} ने दर्ज किया है और आपकी स्वीकृति चाहिए।'],
    ),
  },
  {
    key: 'INAPP_VOUCHER_APPROVED', type: 'VOUCHER_APPROVED', audience: 'STAFF', section: 'inapp_ledger',
    label: 'Voucher approved', description: 'A voucher was approved and posted to the books.',
    from: 'The voucher approver', to: 'The person who entered it', opens: 'Ledger', requires: LEDGER,
    values: ['alert.ref', 'alert.amount', 'alert.by', 'alert.entry'],
    text: T(
      ['Voucher approved', 'Voucher {{alert.ref}} for {{alert.amount}} was approved by {{alert.by}} and posted as {{alert.entry}}.'],
      ['ವೋಚರ್ ಅನುಮೋದನೆಯಾಗಿದೆ', '{{alert.amount}} ಮೊತ್ತದ ವೋಚರ್ {{alert.ref}} ಅನ್ನು {{alert.by}} ಅನುಮೋದಿಸಿದ್ದಾರೆ. {{alert.entry}} ಆಗಿ ದಾಖಲಾಗಿದೆ.'],
      ['वाउचर स्वीकृत', '{{alert.amount}} का वाउचर {{alert.ref}} {{alert.by}} ने स्वीकृत किया है और {{alert.entry}} के रूप में दर्ज हुआ है।'],
    ),
  },
  {
    key: 'INAPP_VOUCHER_REJECTED', type: 'VOUCHER_REJECTED', audience: 'STAFF', section: 'inapp_ledger',
    label: 'Voucher sent back', description: 'A voucher was rejected, with a reason.',
    from: 'The voucher approver', to: 'The person who entered it', opens: 'Ledger', requires: LEDGER,
    values: ['alert.ref', 'alert.amount', 'alert.by', 'alert.reason'],
    text: T(
      ['Voucher sent back', 'Voucher {{alert.ref}} for {{alert.amount}} was sent back by {{alert.by}}: {{alert.reason}}'],
      ['ವೋಚರ್ ಹಿಂತಿರುಗಿಸಲಾಗಿದೆ', '{{alert.amount}} ಮೊತ್ತದ ವೋಚರ್ {{alert.ref}} ಅನ್ನು {{alert.by}} ಹಿಂತಿರುಗಿಸಿದ್ದಾರೆ: {{alert.reason}}'],
      ['वाउचर लौटाया गया', '{{alert.amount}} का वाउचर {{alert.ref}} {{alert.by}} ने लौटा दिया है: {{alert.reason}}'],
    ),
  },
  {
    key: 'INAPP_ADJUSTMENT_PENDING', type: 'LEDGER_ADJUSTMENT_PENDING', audience: 'STAFF', section: 'inapp_ledger',
    label: 'Ledger adjustment waiting for approval', description: 'A year-end ledger adjustment is above the raiser\'s own limit and needs an approver.',
    from: 'The person who raised the adjustment', to: 'Adjustment approvers whose limit covers it', opens: 'Ledger — adjustments', requires: LEDGER,
    values: ['alert.ref', 'alert.kind', 'alert.fy', 'alert.by', 'alert.reason'],
    text: T(
      ['Ledger adjustment waiting for your approval', '{{alert.ref}} ({{alert.kind}}) for FY {{alert.fy}} was raised by {{alert.by}}: {{alert.reason}}'],
      ['ನಿಮ್ಮ ಅನುಮೋದನೆಗಾಗಿ ಲೆಡ್ಜರ್ ಹೊಂದಾಣಿಕೆ', 'ಆರ್ಥಿಕ ವರ್ಷ {{alert.fy}} ರ {{alert.ref}} ({{alert.kind}}) ಅನ್ನು {{alert.by}} ಸಲ್ಲಿಸಿದ್ದಾರೆ: {{alert.reason}}'],
      ['आपकी स्वीकृति के लिए खाता-बही समायोजन', 'वित्त वर्ष {{alert.fy}} का {{alert.ref}} ({{alert.kind}}) {{alert.by}} ने दर्ज किया है: {{alert.reason}}'],
    ),
  },
  {
    key: 'INAPP_ADJUSTMENT_APPROVED', type: 'LEDGER_ADJUSTMENT_APPROVED', audience: 'STAFF', section: 'inapp_ledger',
    label: 'Ledger adjustment approved', description: 'A ledger adjustment was approved and is now in the books.',
    from: 'The adjustment approver', to: 'The person who raised it', opens: 'Ledger — adjustments', requires: LEDGER,
    values: ['alert.ref', 'alert.fy', 'alert.by'],
    text: T(
      ['Ledger adjustment approved', '{{alert.ref}} for FY {{alert.fy}} was approved by {{alert.by}} and is now in the books.'],
      ['ಲೆಡ್ಜರ್ ಹೊಂದಾಣಿಕೆ ಅನುಮೋದನೆಯಾಗಿದೆ', 'ಆರ್ಥಿಕ ವರ್ಷ {{alert.fy}} ರ {{alert.ref}} ಅನ್ನು {{alert.by}} ಅನುಮೋದಿಸಿದ್ದಾರೆ. ಈಗ ಪುಸ್ತಕಗಳಲ್ಲಿ ದಾಖಲಾಗಿದೆ.'],
      ['खाता-बही समायोजन स्वीकृत', 'वित्त वर्ष {{alert.fy}} का {{alert.ref}} {{alert.by}} ने स्वीकृत किया है और अब बही में दर्ज है।'],
    ),
  },
  {
    key: 'INAPP_ADJUSTMENT_REJECTED', type: 'LEDGER_ADJUSTMENT_REJECTED', audience: 'STAFF', section: 'inapp_ledger',
    label: 'Ledger adjustment sent back', description: 'A ledger adjustment was rejected, with a note.',
    from: 'The adjustment approver', to: 'The person who raised it', opens: 'Ledger — adjustments', requires: LEDGER,
    values: ['alert.ref', 'alert.by', 'alert.reason'],
    text: T(
      ['Ledger adjustment sent back', '{{alert.ref}} was sent back by {{alert.by}}: {{alert.reason}}'],
      ['ಲೆಡ್ಜರ್ ಹೊಂದಾಣಿಕೆ ಹಿಂತಿರುಗಿಸಲಾಗಿದೆ', '{{alert.ref}} ಅನ್ನು {{alert.by}} ಹಿಂತಿರುಗಿಸಿದ್ದಾರೆ: {{alert.reason}}'],
      ['खाता-बही समायोजन लौटाया गया', '{{alert.ref}} {{alert.by}} ने लौटा दिया है: {{alert.reason}}'],
    ),
  },
  {
    key: 'INAPP_HEAD_REQUEST_PENDING', type: 'GL_HEAD_REQUEST_PENDING', audience: 'STAFF', section: 'inapp_ledger',
    label: 'Branch asked for a ledger head', description: 'A branch asked the bank to add a ledger head.',
    from: 'Branch staff', to: 'Bank-level staff who keep the chart of accounts', opens: 'My Tasks', requires: LEDGER,
    values: ['alert.ref', 'alert.by', 'alert.head', 'alert.group'],
    text: T(
      ['A branch asked for a ledger head', '{{alert.ref}}: {{alert.by}} needs "{{alert.head}}" under {{alert.group}}.'],
      ['ಶಾಖೆಯಿಂದ ಲೆಡ್ಜರ್ ಶೀರ್ಷಿಕೆಗೆ ವಿನಂತಿ', '{{alert.ref}}: {{alert.by}} ಅವರಿಗೆ {{alert.group}} ಅಡಿಯಲ್ಲಿ "{{alert.head}}" ಬೇಕಾಗಿದೆ.'],
      ['शाखा ने खाता-शीर्ष माँगा', '{{alert.ref}}: {{alert.by}} को {{alert.group}} के अंतर्गत "{{alert.head}}" चाहिए।'],
    ),
  },
  {
    key: 'INAPP_HEAD_REQUEST_APPROVED', type: 'GL_HEAD_REQUEST_APPROVED', audience: 'STAFF', section: 'inapp_ledger',
    label: 'Ledger head created', description: 'The bank created the ledger head a branch asked for.',
    from: 'Bank-level staff', to: 'The branch person who asked', opens: 'Ledger', requires: LEDGER,
    values: ['alert.ref', 'alert.head', 'alert.code'],
    text: T(
      ['Your ledger head was created', '{{alert.ref}}: "{{alert.head}}" is now head {{alert.code}}.'],
      ['ನಿಮ್ಮ ಲೆಡ್ಜರ್ ಶೀರ್ಷಿಕೆ ರಚಿಸಲಾಗಿದೆ', '{{alert.ref}}: "{{alert.head}}" ಈಗ ಶೀರ್ಷಿಕೆ {{alert.code}} ಆಗಿದೆ.'],
      ['आपका खाता-शीर्ष बनाया गया', '{{alert.ref}}: "{{alert.head}}" अब शीर्ष {{alert.code}} है।'],
    ),
  },
  {
    key: 'INAPP_HEAD_REQUEST_REJECTED', type: 'GL_HEAD_REQUEST_REJECTED', audience: 'STAFF', section: 'inapp_ledger',
    label: 'Ledger head request sent back', description: 'The bank sent back a branch\'s ledger head request.',
    from: 'Bank-level staff', to: 'The branch person who asked', opens: 'Ledger', requires: LEDGER,
    values: ['alert.ref', 'alert.head', 'alert.reason'],
    text: T(
      ['Your ledger head request was sent back', '{{alert.ref}} ("{{alert.head}}"): {{alert.reason}}'],
      ['ನಿಮ್ಮ ಲೆಡ್ಜರ್ ಶೀರ್ಷಿಕೆ ವಿನಂತಿ ಹಿಂತಿರುಗಿದೆ', '{{alert.ref}} ("{{alert.head}}"): {{alert.reason}}'],
      ['आपका खाता-शीर्ष अनुरोध लौटाया गया', '{{alert.ref}} ("{{alert.head}}"): {{alert.reason}}'],
    ),
  },

  // ── Support tickets ────────────────────────────────────────────────────
  {
    key: 'INAPP_TICKET_REPLY', type: 'TICKET_REPLY', audience: 'STAFF', section: 'inapp_support',
    label: 'Reply on a support ticket', description: 'Someone replied on a ticket you raised.',
    from: 'Platform support or bank staff', to: 'The person who raised the ticket', opens: 'The ticket', requires: TICKETS,
    values: ['alert.by', 'alert.ticket'],
    text: T(
      ['New reply on your ticket', '{{alert.by}} replied on "{{alert.ticket}}".'],
      ['ನಿಮ್ಮ ಟಿಕೆಟ್‌ಗೆ ಹೊಸ ಉತ್ತರ', '"{{alert.ticket}}" ಟಿಕೆಟ್‌ಗೆ {{alert.by}} ಉತ್ತರಿಸಿದ್ದಾರೆ.'],
      ['आपके टिकट पर नया उत्तर', '{{alert.by}} ने "{{alert.ticket}}" पर उत्तर दिया है।'],
    ),
  },

  {
    key: 'INAPP_TICKET_STATUS', type: 'TICKET_STATUS', audience: 'STAFF', section: 'inapp_support',
    label: 'Support ticket status changed', description: 'Platform support moved a ticket you raised (for example to Resolved or Waiting for your reply).',
    from: 'Platform support', to: 'The person who raised the ticket', opens: 'The ticket', requires: TICKETS,
    values: ['alert.by', 'alert.ticket', 'alert.status'],
    text: T(
      ['Your ticket is now {{alert.status}}', '"{{alert.ticket}}" was updated by {{alert.by}}: {{alert.status}}.'],
      ['ನಿಮ್ಮ ಟಿಕೆಟ್ ಈಗ {{alert.status}}', '"{{alert.ticket}}" ಅನ್ನು {{alert.by}} ಬದಲಿಸಿದ್ದಾರೆ: {{alert.status}}.'],
      ['आपका टिकट अब {{alert.status}}', '"{{alert.ticket}}" को {{alert.by}} ने बदला: {{alert.status}}।'],
    ),
  },

  // ── Platform support access (bank must always know) ────────────────────
  {
    key: 'INAPP_SUPPORT_REQUESTED', type: 'SUPPORT_ACCESS_REQUESTED', audience: 'STAFF', section: 'inapp_support', required: true,
    label: 'Platform asks to see your data', description: 'Platform support asked for view access to the bank or a branch.',
    from: 'Platform support', to: 'Bank admins (whole bank) or the branch managers (one branch)', opens: 'Access Requests', requires: SUPPORT,
    values: ['alert.by', 'alert.branch', 'alert.minutes', 'alert.areas', 'alert.ticket', 'alert.reason'],
    text: T(
      ['Platform support asks to see {{alert.branch}}', '{{alert.by}} asks for {{alert.minutes}} minutes of view access to {{alert.areas}} — ticket "{{alert.ticket}}". Reason: {{alert.reason}}'],
      ['{{alert.branch}} ನೋಡಲು ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಬೆಂಬಲ ವಿನಂತಿ', '{{alert.by}} ಅವರು {{alert.areas}} ನೋಡಲು {{alert.minutes}} ನಿಮಿಷಗಳ ಅನುಮತಿ ಕೇಳಿದ್ದಾರೆ — ಟಿಕೆಟ್ "{{alert.ticket}}". ಕಾರಣ: {{alert.reason}}'],
      ['प्लेटफ़ॉर्म सहायता {{alert.branch}} देखना चाहती है', '{{alert.by}} ने {{alert.areas}} देखने के लिए {{alert.minutes}} मिनट की अनुमति माँगी है — टिकट "{{alert.ticket}}"। कारण: {{alert.reason}}'],
    ),
  },
  {
    key: 'INAPP_SUPPORT_ENTERED', type: 'SUPPORT_ACCESS_ENTERED', audience: 'STAFF', section: 'inapp_support', required: true,
    label: 'Platform support opened your data', description: 'Platform support started viewing under the request the bank approved.',
    from: 'Platform support', to: 'The people who could approve the request', opens: 'Access Requests', requires: SUPPORT,
    values: ['alert.by', 'alert.ticket', 'alert.time'],
    text: T(
      ['Platform support is viewing your data', '{{alert.by}} opened your screens under the request you approved ("{{alert.ticket}}"). Access ends at {{alert.time}}.'],
      ['ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಬೆಂಬಲ ನಿಮ್ಮ ಮಾಹಿತಿ ನೋಡುತ್ತಿದೆ', 'ನೀವು ಅನುಮೋದಿಸಿದ ವಿನಂತಿಯಂತೆ ("{{alert.ticket}}") {{alert.by}} ನಿಮ್ಮ ಪರದೆಗಳನ್ನು ತೆರೆದಿದ್ದಾರೆ. ಅನುಮತಿ {{alert.time}} ಕ್ಕೆ ಮುಗಿಯುತ್ತದೆ.'],
      ['प्लेटफ़ॉर्म सहायता आपका डेटा देख रही है', 'आपके स्वीकृत अनुरोध ("{{alert.ticket}}") के तहत {{alert.by}} ने आपकी स्क्रीन खोली हैं। अनुमति {{alert.time}} पर समाप्त होगी।'],
    ),
  },
  {
    key: 'INAPP_SUPPORT_ENDED', type: 'SUPPORT_ACCESS_ENDED', audience: 'STAFF', section: 'inapp_support', required: true,
    label: 'Platform support finished', description: 'Platform support ended its access early.',
    from: 'Platform support', to: 'The people who could approve the request', opens: 'Access Requests', requires: SUPPORT,
    values: ['alert.by', 'alert.ticket', 'alert.views'],
    text: T(
      ['Platform support access ended', '{{alert.by}} ended their access for "{{alert.ticket}}". Pages opened: {{alert.views}}.'],
      ['ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಬೆಂಬಲ ಅನುಮತಿ ಮುಗಿದಿದೆ', '"{{alert.ticket}}" ಗಾಗಿ {{alert.by}} ತಮ್ಮ ಅನುಮತಿಯನ್ನು ಮುಗಿಸಿದ್ದಾರೆ. ತೆರೆದ ಪುಟಗಳು: {{alert.views}}.'],
      ['प्लेटफ़ॉर्म सहायता की अनुमति समाप्त', '{{alert.by}} ने "{{alert.ticket}}" के लिए अपनी अनुमति समाप्त कर दी है। खोले गए पृष्ठ: {{alert.views}}।'],
    ),
  },
  {
    key: 'INAPP_SYSTEM_LOG_ASSIGNED', type: 'SYSTEM_LOG_ASSIGNED', audience: 'PLATFORM', section: 'inapp_platform_staff',
    label: 'A system log was assigned to you', description: 'A platform team member gave you a System Logs entry to work on.',
    from: 'Platform team', to: 'The platform team member it was assigned to', opens: 'That System Logs entry', requires: SYSLOGS,
    values: ['alert.by', 'alert.ref', 'alert.reason'],
    text: T(
      ['System log assigned to you', '{{alert.by}} assigned you a {{alert.ref}} entry: {{alert.reason}}'],
      ['ನಿಮಗೆ ಸಿಸ್ಟಂ ಲಾಗ್ ನಿಯೋಜಿಸಲಾಗಿದೆ', '{{alert.by}} ಅವರು ನಿಮಗೆ {{alert.ref}} ನಮೂದನ್ನು ನಿಯೋಜಿಸಿದ್ದಾರೆ: {{alert.reason}}'],
      ['आपको सिस्टम लॉग सौंपा गया', '{{alert.by}} ने आपको {{alert.ref}} प्रविष्टि सौंपी है: {{alert.reason}}'],
    ),
  },
  {
    key: 'INAPP_TICKET_ASSIGNED', type: 'TICKET_ASSIGNED', audience: 'PLATFORM', section: 'inapp_platform_staff',
    label: 'A support ticket was assigned to you', description: 'A ticket was given to you to work on, by a colleague or by auto-assignment.',
    from: 'Platform team or auto-assignment', to: 'The support agent it was assigned to', opens: 'The ticket', requires: TICKETS,
    values: ['alert.by', 'alert.ref', 'alert.ticket', 'alert.bank'],
    text: T(
      ['Ticket {{alert.ref}} assigned to you', '{{alert.by}}: "{{alert.ticket}}" from {{alert.bank}}.'],
      ['ಟಿಕೆಟ್ {{alert.ref}} ನಿಮಗೆ ನಿಯೋಜಿಸಲಾಗಿದೆ', '{{alert.by}}: {{alert.bank}} ನಿಂದ "{{alert.ticket}}".'],
      ['टिकट {{alert.ref}} आपको सौंपा गया', '{{alert.by}}: {{alert.bank}} से "{{alert.ticket}}"।'],
    ),
  },
  {
    key: 'INAPP_TICKET_CUSTOMER_UPDATE', type: 'TICKET_CUSTOMER_UPDATE', audience: 'PLATFORM', section: 'inapp_platform_staff',
    label: 'The bank answered a ticket you work on', description: 'The bank or branch replied, reopened or closed a ticket assigned to you.',
    from: 'Bank or branch staff', to: 'The support agent the ticket is assigned to', opens: 'The ticket', requires: TICKETS,
    values: ['alert.by', 'alert.action', 'alert.ref', 'alert.ticket', 'alert.bank'],
    text: T(
      ['Update on ticket {{alert.ref}}', '{{alert.by}} ({{alert.bank}}) {{alert.action}} "{{alert.ticket}}".'],
      ['ಟಿಕೆಟ್ {{alert.ref}} ಕುರಿತು ಹೊಸದು', '{{alert.by}} ({{alert.bank}}) "{{alert.ticket}}" ಗೆ {{alert.action}}.'],
      ['टिकट {{alert.ref}} पर अपडेट', '{{alert.by}} ({{alert.bank}}) {{alert.action}} "{{alert.ticket}}"।'],
    ),
  },
  {
    key: 'INAPP_SUPPORT_APPROVED', type: 'SUPPORT_ACCESS_APPROVED', audience: 'PLATFORM', section: 'inapp_platform_staff',
    label: 'Your access request was approved', description: 'The bank approved a support access request.',
    from: 'The bank admin or branch manager', to: 'The platform person who asked', opens: 'My Requests', requires: SUPPORT,
    values: ['alert.bank', 'alert.time', 'alert.by'],
    text: T(
      ['Access request approved', '{{alert.by}} at {{alert.bank}} approved your request. It is active until {{alert.time}}.'],
      ['ಪ್ರವೇಶ ವಿನಂತಿ ಅನುಮೋದನೆಯಾಗಿದೆ', '{{alert.bank}} ನ {{alert.by}} ನಿಮ್ಮ ವಿನಂತಿಯನ್ನು ಅನುಮೋದಿಸಿದ್ದಾರೆ. {{alert.time}} ವರೆಗೆ ಸಕ್ರಿಯ.'],
      ['पहुँच अनुरोध स्वीकृत', '{{alert.bank}} के {{alert.by}} ने आपका अनुरोध स्वीकृत किया है। यह {{alert.time}} तक सक्रिय है।'],
    ),
  },
  {
    key: 'INAPP_SUPPORT_DENIED', type: 'SUPPORT_ACCESS_DENIED', audience: 'PLATFORM', section: 'inapp_platform_staff',
    label: 'Your access request was refused', description: 'The bank refused a support access request.',
    from: 'The bank admin or branch manager', to: 'The platform person who asked', opens: 'My Requests', requires: SUPPORT,
    values: ['alert.bank', 'alert.by', 'alert.reason'],
    text: T(
      ['Access request refused', '{{alert.by}} at {{alert.bank}} refused your request: {{alert.reason}}'],
      ['ಪ್ರವೇಶ ವಿನಂತಿ ನಿರಾಕರಿಸಲಾಗಿದೆ', '{{alert.bank}} ನ {{alert.by}} ನಿಮ್ಮ ವಿನಂತಿಯನ್ನು ನಿರಾಕರಿಸಿದ್ದಾರೆ: {{alert.reason}}'],
      ['पहुँच अनुरोध अस्वीकृत', '{{alert.bank}} के {{alert.by}} ने आपका अनुरोध अस्वीकार किया है: {{alert.reason}}'],
    ),
  },
  {
    key: 'INAPP_SUPPORT_REVOKED', type: 'SUPPORT_ACCESS_REVOKED', audience: 'PLATFORM', section: 'inapp_platform_staff',
    label: 'The bank ended your access', description: 'The bank ended a support access early.',
    from: 'The bank admin or branch manager', to: 'The platform person who had access', opens: 'My Requests', requires: SUPPORT,
    values: ['alert.bank', 'alert.by', 'alert.ticket'],
    text: T(
      ['Support access ended by the bank', '{{alert.by}} at {{alert.bank}} ended your access for "{{alert.ticket}}".'],
      ['ಬ್ಯಾಂಕ್ ನಿಮ್ಮ ಅನುಮತಿ ಮುಗಿಸಿದೆ', '{{alert.bank}} ನ {{alert.by}} "{{alert.ticket}}" ಗಾಗಿ ನಿಮ್ಮ ಅನುಮತಿಯನ್ನು ಮುಗಿಸಿದ್ದಾರೆ.'],
      ['बैंक ने आपकी पहुँच समाप्त की', '{{alert.bank}} के {{alert.by}} ने "{{alert.ticket}}" के लिए आपकी पहुँच समाप्त कर दी है।'],
    ),
  },

  // ── From the platform to banks (bills) ────────────────────────────────
  {
    key: 'INAPP_BILL_REMINDER', type: 'BILLING_REMINDER', audience: 'BANK', section: 'inapp_platform',
    label: 'Bill reminder', description: 'The platform subscription payment is due soon, today or overdue.',
    from: 'The platform billing run', to: 'Bank admins (bank bill) or the branch managers (branch bill)', opens: 'Billing & Usage', requires: BANKS,
    values: ['alert.name', 'alert.date', 'alert.amount'],
    text: T(
      ['Subscription payment — {{alert.name}}', 'The subscription payment for {{alert.name}} is due on {{alert.date}}. Amount to pay: {{alert.amount}}. Please pay on time to avoid suspension.'],
      ['ಚಂದಾ ಪಾವತಿ — {{alert.name}}', '{{alert.name}} ಚಂದಾ ಪಾವತಿಯ ಕೊನೆಯ ದಿನಾಂಕ {{alert.date}}. ಪಾವತಿಸಬೇಕಾದ ಮೊತ್ತ: {{alert.amount}}. ಸ್ಥಗಿತ ತಪ್ಪಿಸಲು ಸಮಯಕ್ಕೆ ಪಾವತಿಸಿ.'],
      ['सदस्यता भुगतान — {{alert.name}}', '{{alert.name}} के सदस्यता भुगतान की अंतिम तिथि {{alert.date}} है। देय राशि: {{alert.amount}}। निलंबन से बचने के लिए समय पर भुगतान करें।'],
    ),
  },
  {
    key: 'INAPP_SERVICE_SUSPENDED', type: 'BILLING_REMINDER', audience: 'BANK', section: 'inapp_platform',
    label: 'Service suspended for non-payment', description: 'A bank or branch was suspended because its payment is overdue.',
    from: 'The platform billing run', to: 'Bank admins (bank) or the branch managers (branch)', opens: 'Billing & Usage', requires: BANKS,
    values: ['alert.name', 'alert.amount'],
    text: T(
      ['{{alert.name}} suspended — payment overdue', '{{alert.name}} was suspended because its subscription payment is overdue. Amount outstanding: {{alert.amount}}. Contact the platform team to arrange payment.'],
      ['{{alert.name}} ಸ್ಥಗಿತ — ಪಾವತಿ ಬಾಕಿ', 'ಚಂದಾ ಪಾವತಿ ಬಾಕಿ ಇರುವುದರಿಂದ {{alert.name}} ಸ್ಥಗಿತಗೊಂಡಿದೆ. ಬಾಕಿ ಮೊತ್ತ: {{alert.amount}}. ಪಾವತಿಗಾಗಿ ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ತಂಡವನ್ನು ಸಂಪರ್ಕಿಸಿ.'],
      ['{{alert.name}} निलंबित — भुगतान बकाया', 'सदस्यता भुगतान बकाया होने के कारण {{alert.name}} निलंबित कर दिया गया है। बकाया राशि: {{alert.amount}}। भुगतान के लिए प्लेटफ़ॉर्म टीम से संपर्क करें।'],
    ),
  },
  {
    key: 'INAPP_DEPOSIT_REMINDER', type: 'BILLING_REMINDER', audience: 'BANK', section: 'inapp_platform',
    label: 'Onboarding deposit reminder', description: 'A running branch has not paid its onboarding deposit; it is due soon, today or overdue.',
    from: 'The platform billing run', to: 'The branch managers and the bank admins', opens: 'Billing & Usage', requires: BANKS,
    values: ['alert.name', 'alert.date', 'alert.amount'],
    text: T(
      ['Onboarding deposit due — {{alert.name}}', 'The onboarding deposit for {{alert.name}} is not paid. Amount to pay: {{alert.amount}}, by {{alert.date}}. If it is still unpaid after that, the branch stops until it is paid.'],
      ['ಆರಂಭಿಕ ಠೇವಣಿ ಬಾಕಿ — {{alert.name}}', '{{alert.name}} ಆರಂಭಿಕ ಠೇವಣಿ ಪಾವತಿಯಾಗಿಲ್ಲ. ಪಾವತಿಸಬೇಕಾದ ಮೊತ್ತ: {{alert.amount}}, {{alert.date}} ರೊಳಗೆ. ಆಗಲೂ ಪಾವತಿಯಾಗದಿದ್ದರೆ, ಪಾವತಿಸುವವರೆಗೆ ಶಾಖೆ ನಿಲ್ಲುತ್ತದೆ.'],
      ['शुरुआती जमा बाकी — {{alert.name}}', '{{alert.name}} की शुरुआती जमा नहीं भरी गई है। देय राशि: {{alert.amount}}, {{alert.date}} तक। उसके बाद भी न भरी गई तो भरने तक शाखा रुक जाएगी।'],
    ),
  },
  {
    key: 'INAPP_DEPOSIT_SUSPENDED', type: 'BILLING_REMINDER', audience: 'BANK', section: 'inapp_platform',
    label: 'Branch stopped: deposit unpaid', description: 'A branch was stopped because its onboarding deposit is unpaid past its pay-by date.',
    from: 'The platform billing run', to: 'The branch managers and the bank admins', opens: 'Billing & Usage', requires: BANKS,
    values: ['alert.name', 'alert.amount'],
    text: T(
      ['{{alert.name}} stopped — deposit unpaid', '{{alert.name}} has stopped because its onboarding deposit is unpaid. Amount to pay: {{alert.amount}}. Paying it starts the branch again.'],
      ['{{alert.name}} ನಿಂತಿದೆ — ಠೇವಣಿ ಬಾಕಿ', 'ಆರಂಭಿಕ ಠೇವಣಿ ಪಾವತಿಯಾಗದ ಕಾರಣ {{alert.name}} ನಿಂತಿದೆ. ಪಾವತಿಸಬೇಕಾದ ಮೊತ್ತ: {{alert.amount}}. ಪಾವತಿಸಿದರೆ ಶಾಖೆ ಮತ್ತೆ ಆರಂಭವಾಗುತ್ತದೆ.'],
      ['{{alert.name}} रुकी — जमा बाकी', 'शुरुआती जमा न भरने के कारण {{alert.name}} रुक गई है। देय राशि: {{alert.amount}}। भरते ही शाखा फिर शुरू हो जाएगी।'],
    ),
  },
  {
    key: 'INAPP_PLAN_SWITCH_PLANNED', type: 'BILLING_REMINDER', audience: 'BANK', section: 'inapp_platform',
    label: 'Plan change planned', description: 'The bank, or the platform for it, planned a move to another plan at the end of the current period.',
    from: 'The bank admin or the platform team', to: 'Bank admins', opens: 'Billing & Usage', requires: BANKS,
    values: ['alert.name', 'alert.plan', 'alert.date'],
    text: T(
      ['Plan change planned: {{alert.plan}} from {{alert.date}}', '{{alert.name}} moves to the {{alert.plan}} plan on {{alert.date}}, when the current period ends. Until then nothing changes.'],
      ['ಪ್ಲಾನ್ ಬದಲಾವಣೆ ಯೋಜಿತ: {{alert.date}} ರಿಂದ {{alert.plan}}', 'ಪ್ರಸ್ತುತ ಅವಧಿ ಮುಗಿದಾಗ, {{alert.date}} ರಂದು {{alert.name}} {{alert.plan}} ಪ್ಲಾನ್‌ಗೆ ಬದಲಾಗುತ್ತದೆ. ಅಲ್ಲಿಯವರೆಗೆ ಏನೂ ಬದಲಾಗುವುದಿಲ್ಲ.'],
      ['प्लान बदलाव तय: {{alert.date}} से {{alert.plan}}', 'वर्तमान अवधि खत्म होने पर {{alert.date}} को {{alert.name}} {{alert.plan}} प्लान पर चला जाएगा। तब तक कुछ नहीं बदलेगा।'],
    ),
  },
  {
    key: 'INAPP_PLAN_SWITCHED', type: 'BILLING_REMINDER', audience: 'BANK', section: 'inapp_platform',
    label: 'Plan changed', description: "The bank's new plan is now active.",
    from: 'The bank admin, the platform team or the billing run', to: 'Bank admins', opens: 'Billing & Usage', requires: BANKS,
    values: ['alert.name', 'alert.plan', 'alert.date'],
    text: T(
      ['{{alert.name}} is now on {{alert.plan}}', '{{alert.name}} is now on the {{alert.plan}} plan, from {{alert.date}}. See Billing & Usage for what it includes and your next bill.'],
      ['{{alert.name}} ಈಗ {{alert.plan}} ಪ್ಲಾನ್‌ನಲ್ಲಿದೆ', '{{alert.date}} ರಿಂದ {{alert.name}} {{alert.plan}} ಪ್ಲಾನ್‌ನಲ್ಲಿದೆ. ಇದರಲ್ಲಿ ಏನಿದೆ ಮತ್ತು ಮುಂದಿನ ಬಿಲ್ ಅನ್ನು ಬಿಲ್ಲಿಂಗ್ ಮತ್ತು ಬಳಕೆಯಲ್ಲಿ ನೋಡಿ.'],
      ['{{alert.name}} अब {{alert.plan}} प्लान पर है', '{{alert.date}} से {{alert.name}} {{alert.plan}} प्लान पर है। इसमें क्या शामिल है और आपका अगला बिल बिलिंग और उपयोग में देखें।'],
    ),
  },
  {
    key: 'INAPP_BRANCH_PLANS_STARTED', type: 'BILLING_REMINDER', audience: 'BANK', section: 'inapp_platform',
    label: 'Branches on their own plans', description: "The bank-level plan ended; every branch carries on with the same plan as its own.",
    from: 'The billing run', to: 'Bank admins', opens: 'Billing & Usage', requires: BANKS,
    values: ['alert.name', 'alert.plan', 'alert.date'],
    text: T(
      ['Each branch now has its own plan', 'From {{alert.date}} every branch of {{alert.name}} is on its own {{alert.plan}} plan and gets its own bills. The bank itself pays nothing more; any bank bill still open stays payable.'],
      ['ಪ್ರತಿ ಶಾಖೆಗೆ ಈಗ ತನ್ನದೇ ಪ್ಲಾನ್', '{{alert.date}} ರಿಂದ {{alert.name}} ನ ಪ್ರತಿ ಶಾಖೆಯು ತನ್ನದೇ {{alert.plan}} ಪ್ಲಾನ್‌ನಲ್ಲಿದ್ದು ತನ್ನದೇ ಬಿಲ್‌ಗಳನ್ನು ಪಡೆಯುತ್ತದೆ. ಬ್ಯಾಂಕ್ ಸ್ವತಃ ಇನ್ನೇನೂ ಪಾವತಿಸಬೇಕಿಲ್ಲ; ಬಾಕಿ ಇರುವ ಬ್ಯಾಂಕ್ ಬಿಲ್ ಪಾವತಿಸಬಹುದು.'],
      ['अब हर शाखा का अपना प्लान है', '{{alert.date}} से {{alert.name}} की हर शाखा अपने {{alert.plan}} प्लान पर है और उसके अपने बिल बनेंगे। बैंक को खुद अब कुछ नहीं देना; बैंक का कोई खुला बिल अब भी चुकाया जा सकता है।'],
    ),
  },
  {
    key: 'INAPP_PAYMENT_RECEIVED', type: 'BILLING_REMINDER', audience: 'BANK', section: 'inapp_platform',
    label: 'Payment received', description: 'A payment the bank made online was received and applied to its bills.',
    from: 'The payment gateway', to: 'Bank admins', opens: 'Billing & Usage', requires: BANKS,
    values: ['alert.amount', 'alert.reference'],
    text: T(
      ['Payment received: {{alert.amount}}', 'We received your payment of {{alert.amount}} (reference {{alert.reference}}). It has been applied to your bills; the invoice is on Billing & Usage.'],
      ['ಪಾವತಿ ಸ್ವೀಕರಿಸಲಾಗಿದೆ: {{alert.amount}}', 'ನಿಮ್ಮ {{alert.amount}} ಪಾವತಿ (ಉಲ್ಲೇಖ {{alert.reference}}) ಸ್ವೀಕರಿಸಲಾಗಿದೆ. ಇದನ್ನು ನಿಮ್ಮ ಬಿಲ್‌ಗಳಿಗೆ ಹೊಂದಿಸಲಾಗಿದೆ; ಇನ್‌ವಾಯ್ಸ್ ಬಿಲ್ಲಿಂಗ್ ಮತ್ತು ಬಳಕೆಯಲ್ಲಿದೆ.'],
      ['भुगतान प्राप्त: {{alert.amount}}', 'आपका {{alert.amount}} का भुगतान (संदर्भ {{alert.reference}}) प्राप्त हुआ। इसे आपके बिलों में लगा दिया गया है; इनवॉइस बिलिंग और उपयोग में है।'],
    ),
  },
  {
    key: 'INAPP_REFUND_DONE', type: 'BILLING_REMINDER', audience: 'BANK', section: 'inapp_platform',
    label: 'Refund', description: 'The platform refunded money to the bank (unused credit or the deposit).',
    from: 'The platform team', to: 'Bank admins', opens: 'Billing & Usage', requires: BANKS,
    values: ['alert.amount', 'alert.reason'],
    text: T(
      ['Refund of {{alert.amount}}', 'The platform refunded {{alert.amount}} to your bank. Reason: {{alert.reason}}'],
      ['{{alert.amount}} ಮರುಪಾವತಿ', 'ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ನಿಮ್ಮ ಬ್ಯಾಂಕ್‌ಗೆ {{alert.amount}} ಮರುಪಾವತಿಸಿದೆ. ಕಾರಣ: {{alert.reason}}'],
      ['{{alert.amount}} की वापसी', 'प्लेटफ़ॉर्म ने आपके बैंक को {{alert.amount}} वापस किए। कारण: {{alert.reason}}'],
    ),
  },
  {
    key: 'INAPP_PAY_BY_CHANGED', type: 'BILLING_REMINDER', audience: 'BANK', section: 'inapp_platform',
    label: 'More time to pay', description: 'The platform changed the date the bank has to pay its bill by (payment terms or extra time). Service carries on meanwhile.',
    from: 'The platform team', to: 'Bank admins', opens: 'Billing & Usage', requires: BANKS,
    values: ['alert.name', 'alert.date', 'alert.reason'],
    text: T(
      ['New pay-by date for {{alert.name}}: {{alert.date}}', 'You can now pay the bill for {{alert.name}} by {{alert.date}}. Your service carries on as usual until then. Reason: {{alert.reason}}'],
      ['{{alert.name}} ಹೊಸ ಪಾವತಿ ದಿನಾಂಕ: {{alert.date}}', '{{alert.name}} ಬಿಲ್ ಅನ್ನು ಈಗ {{alert.date}} ರೊಳಗೆ ಪಾವತಿಸಬಹುದು. ಅಲ್ಲಿಯವರೆಗೆ ನಿಮ್ಮ ಸೇವೆ ಎಂದಿನಂತೆ ಮುಂದುವರಿಯುತ್ತದೆ. ಕಾರಣ: {{alert.reason}}'],
      ['{{alert.name}} के लिए नई भुगतान तिथि: {{alert.date}}', '{{alert.name}} का बिल अब {{alert.date}} तक चुकाया जा सकता है। तब तक आपकी सेवा सामान्य रूप से चलती रहेगी। कारण: {{alert.reason}}'],
    ),
  },
];

export const INAPP_BY_KEY: Record<string, InAppAlertInfo> = Object.fromEntries(INAPP_ALERTS.map((a) => [a.key, a]));

/** The first alert for a notification type (used when a caller names only the type). */
export const INAPP_BY_TYPE: Record<string, InAppAlertInfo> = INAPP_ALERTS.reduce((m, a) => {
  if (!m[a.type]) m[a.type] = a;
  return m;
}, {} as Record<string, InAppAlertInfo>);

export const INAPP_SECTIONS: { key: string; label: string; audience: InAppAudience }[] = [
  { key: 'inapp_customers', label: 'Customers and KYC', audience: 'STAFF' },
  { key: 'inapp_loans', label: 'Loans', audience: 'STAFF' },
  { key: 'inapp_accounts', label: 'Deposits and interest', audience: 'STAFF' },
  { key: 'inapp_ledger', label: 'Ledger and vouchers', audience: 'STAFF' },
  { key: 'inapp_support', label: 'Support tickets and platform access', audience: 'STAFF' },
  { key: 'inapp_platform', label: 'From the platform to banks', audience: 'BANK' },
  { key: 'inapp_platform_staff', label: 'To platform staff', audience: 'PLATFORM' },
];

/** Length limits for in-app alerts. */
export const INAPP_LIMITS = { title: 200, body: 600 } as const;
