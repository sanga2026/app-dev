/**
 * Every message the platform can send outside the app — by email, SMS or
 * WhatsApp — and the values each one can use.
 *
 * Who receives it decides who controls it:
 *  - CUSTOMER  bank → its members (deposit alerts, loan reminders …)
 *  - STAFF     bank → its own staff and branches (logins, approvals …)
 *  - BANK      platform → the bank's admins (bills, suspension …)
 *
 * A bank can switch a CUSTOMER or STAFF message off per channel (each SMS
 * and WhatsApp costs money). A BANK message only the platform can switch
 * off. `required` messages (sign-in details) cannot be switched off at all —
 * without them a new user cannot sign in. See docs/messages.md.
 */

import { ALERT_VALUES, INAPP_ALERTS, INAPP_SECTIONS } from './inapp-catalog';

/** Channels that leave the app (and can cost money). */
export const MESSAGE_CHANNELS = ['EMAIL', 'SMS', 'WHATSAPP'] as const;
export type OutsideChannel = (typeof MESSAGE_CHANNELS)[number];
/** Every channel, including the bell inside the app. */
export const ALL_CHANNELS = ['EMAIL', 'SMS', 'WHATSAPP', 'IN_APP'] as const;
export type MessageChannel = (typeof ALL_CHANNELS)[number];

export const MESSAGE_LANGUAGES = ['en', 'kn', 'hi'] as const;
export type MessageLanguage = (typeof MESSAGE_LANGUAGES)[number];

export type MessageAudience = 'CUSTOMER' | 'STAFF' | 'BANK' | 'PLATFORM';

export interface MessageValue {
  key: string;
  label: string;
  sample: string;
}

export interface MessageValueGroup {
  key: string;
  label: string;
  values: MessageValue[];
}

export const VALUE_GROUPS: Record<string, MessageValueGroup> = {
  bank: {
    key: 'bank',
    label: 'Bank',
    values: [
      { key: 'bank.name', label: 'Bank name', sample: 'Kittur Souharda Co-op Bank' },
      { key: 'bank.phone', label: 'Bank phone', sample: '08288-240123' },
      { key: 'bank.email', label: 'Bank email', sample: 'info@kitturbank.in' },
      { key: 'bank.website', label: 'Bank website', sample: 'www.kitturbank.in' },
    ],
  },
  branch: {
    key: 'branch',
    label: 'Branch',
    values: [
      { key: 'branch.name', label: 'Branch name', sample: 'Main Branch' },
      { key: 'branch.code', label: 'Branch code', sample: 'KSB001' },
      { key: 'branch.ifsc', label: 'IFSC', sample: 'KSCB0000001' },
      { key: 'branch.phone', label: 'Branch phone', sample: '08288-240124' },
      { key: 'branch.city', label: 'Branch town', sample: 'Mudalgi' },
    ],
  },
  customer: {
    key: 'customer',
    label: 'Customer',
    values: [
      { key: 'customer.name', label: 'Customer name', sample: 'Shivanand Kulkarni' },
      { key: 'customer.firstName', label: 'First name', sample: 'Shivanand' },
      { key: 'customer.cif', label: 'Customer number (CIF)', sample: 'CUS001004' },
    ],
  },
  account: {
    key: 'account',
    label: 'Account',
    values: [
      { key: 'account.number', label: 'Account number', sample: 'SB001006' },
      { key: 'account.masked', label: 'Account number (last 4 only)', sample: 'XX1006' },
      { key: 'account.type', label: 'Account type', sample: 'Savings' },
      { key: 'account.balance', label: 'Balance', sample: '12,450.00' },
    ],
  },
  txn: {
    key: 'txn',
    label: 'Transaction',
    values: [
      { key: 'txn.amount', label: 'Amount', sample: '1,500.00' },
      { key: 'txn.date', label: 'Date', sample: '17-12-2026' },
      { key: 'txn.time', label: 'Time', sample: '11:42' },
      { key: 'txn.reference', label: 'Reference', sample: 'TXN8F3K2' },
      { key: 'txn.narration', label: 'Narration', sample: 'Cash deposit' },
      { key: 'txn.mode', label: 'Mode', sample: 'Cash at branch' },
    ],
  },
  loan: {
    key: 'loan',
    label: 'Loan',
    values: [
      { key: 'loan.number', label: 'Loan account', sample: 'LAC001002' },
      { key: 'loan.amount', label: 'Loan amount', sample: '50,000.00' },
      { key: 'loan.outstanding', label: 'Amount outstanding', sample: '32,400.00' },
      { key: 'loan.principal', label: 'Principal outstanding', sample: '30,000.00' },
      { key: 'loan.interest', label: 'Interest outstanding', sample: '2,400.00' },
      { key: 'loan.emi', label: 'Instalment', sample: '2,250.00' },
      { key: 'loan.dueDate', label: 'Due date', sample: '05-01-2027' },
      { key: 'loan.overdueDays', label: 'Days overdue', sample: '12' },
    ],
  },
  deposit: {
    key: 'deposit',
    label: 'Fixed / recurring deposit',
    values: [
      { key: 'deposit.number', label: 'Deposit account', sample: 'FD000214' },
      { key: 'deposit.amount', label: 'Deposit amount', sample: '1,00,000.00' },
      { key: 'deposit.rate', label: 'Interest rate', sample: '7.25%' },
      { key: 'deposit.maturityAmount', label: 'Maturity amount', sample: '1,07,450.00' },
      { key: 'deposit.maturityDate', label: 'Maturity date', sample: '17-12-2027' },
    ],
  },
  interest: {
    key: 'interest',
    label: 'Interest',
    values: [
      { key: 'interest.amount', label: 'Interest amount', sample: '312.50' },
      { key: 'interest.period', label: 'Period', sample: 'Oct–Dec 2026' },
    ],
  },
  staff: {
    key: 'staff',
    label: 'Staff user',
    values: [
      { key: 'staff.name', label: 'Name', sample: 'Savita Patil' },
      { key: 'staff.loginId', label: 'Login ID', sample: 'ST02919563' },
      { key: 'staff.password', label: 'Temporary password', sample: 'Xk7#pQ2m' },
      { key: 'staff.setupLink', label: 'Set-password link', sample: 'https://app.example.in/set-password?token=…' },
    ],
  },
  approval: {
    key: 'approval',
    label: 'Approval',
    values: [
      { key: 'approval.title', label: 'What needs approval', sample: 'Loan sanction LAC001009' },
      { key: 'approval.requestedBy', label: 'Requested by', sample: 'Ravi Hosamani' },
      { key: 'approval.detail', label: 'Details', sample: '₹75,000 personal loan for Basavaraj H.' },
    ],
  },
  bill: {
    key: 'bill',
    label: 'Platform bill',
    values: [
      { key: 'bill.for', label: 'Bank or branch name', sample: 'Kittur Souharda Co-op Bank' },
      { key: 'bill.plan', label: 'Plan', sample: 'Gold' },
      { key: 'bill.amount', label: 'Amount outstanding', sample: '4,500.00' },
      { key: 'bill.dueDate', label: 'Due date', sample: '01-01-2027' },
      { key: 'bill.daysLeft', label: 'Days until due', sample: '7' },
    ],
  },
  app: {
    key: 'app',
    label: 'Links',
    values: [
      { key: 'app.link', label: 'Link to the page in the app', sample: 'https://app.example.in/…' },
      { key: 'app.signIn', label: 'Sign-in page', sample: 'https://app.example.in/login' },
    ],
  },
};

export interface MessageEventInfo {
  key: string;
  audience: MessageAudience;
  /** Section on the Messages page. */
  section: string;
  label: string;
  description: string;
  /** Value groups this message can use. */
  groups: string[];
  /** Cannot be switched off (sign-in details). */
  required?: boolean;
  /** Old per-purpose SMS/WhatsApp setting this message falls back to. */
  legacyPurpose?: 'WELCOME_PASSWORD' | 'WELCOME_LINK' | 'BILLING';
  /** Channels this message goes out on (default: email, SMS, WhatsApp). */
  channels?: MessageChannel[];
  /** In-app alerts: who sends it, who gets it, what it opens. */
  inApp?: { type: string; from: string; to: string; opens: string; requires?: { resource: string; action: string } };
  /** Values of its own (in-app alerts), instead of value groups. */
  values?: MessageValue[];
}

const C = ['bank', 'branch', 'customer', 'app'];

const OUTSIDE_EVENTS: MessageEventInfo[] = [
  // ── To customers ───────────────────────────────────────────────────────
  { key: 'CUSTOMER_WELCOME', audience: 'CUSTOMER', section: 'customers', label: 'New customer registered', description: 'Sent when a customer is registered and their customer number (CIF) is ready.', groups: C },
  { key: 'ACCOUNT_OPENED', audience: 'CUSTOMER', section: 'customers', label: 'Account opened', description: 'Sent when a new deposit or savings account is opened for the customer.', groups: [...C, 'account'] },
  { key: 'ACCOUNT_CLOSED', audience: 'CUSTOMER', section: 'customers', label: 'Account closed', description: 'Sent when an account is closed.', groups: [...C, 'account'] },
  { key: 'AMOUNT_CREDITED', audience: 'CUSTOMER', section: 'transactions', label: 'Money credited', description: 'Sent for every deposit or credit into the customer\'s account.', groups: [...C, 'account', 'txn'] },
  { key: 'AMOUNT_DEBITED', audience: 'CUSTOMER', section: 'transactions', label: 'Money debited', description: 'Sent for every withdrawal or debit from the customer\'s account.', groups: [...C, 'account', 'txn'] },
  { key: 'PIGMY_COLLECTED', audience: 'CUSTOMER', section: 'transactions', label: 'Pigmy collection received', description: 'Sent when the agent\'s daily collection is posted to the pigmy account.', groups: [...C, 'account', 'txn'] },
  { key: 'INTEREST_CREDITED', audience: 'CUSTOMER', section: 'transactions', label: 'Interest credited', description: 'Sent when interest is credited to the customer\'s account.', groups: [...C, 'account', 'interest'] },
  { key: 'LOAN_DISBURSED', audience: 'CUSTOMER', section: 'loans', label: 'Loan disbursed', description: 'Sent when the loan amount is paid out.', groups: [...C, 'loan', 'txn'] },
  { key: 'LOAN_REPAYMENT', audience: 'CUSTOMER', section: 'loans', label: 'Loan repayment received', description: 'Sent for every repayment received on a loan.', groups: [...C, 'loan', 'txn'] },
  { key: 'LOAN_OVERDUE', audience: 'CUSTOMER', section: 'loans', label: 'Loan overdue reminder', description: 'Sent by the overdue reminder run and the "Send reminder" button.', groups: [...C, 'loan'] },
  { key: 'DEPOSIT_RENEWED', audience: 'CUSTOMER', section: 'deposits', label: 'Deposit renewed', description: 'Sent when a matured fixed deposit is renewed automatically.', groups: [...C, 'deposit'] },
  { key: 'DEPOSIT_MATURED', audience: 'CUSTOMER', section: 'deposits', label: 'Deposit matured', description: 'Sent when a deposit matures and is paid out or closed.', groups: [...C, 'deposit'] },

  // ── To bank staff and branches ─────────────────────────────────────────
  { key: 'STAFF_WELCOME_LINK', audience: 'STAFF', section: 'staff', label: 'New user — set your password', description: 'Sent to a new user (or one whose password was reset) with a link to set their password.', groups: ['bank', 'staff', 'app'], required: true, legacyPurpose: 'WELCOME_LINK' },
  { key: 'STAFF_WELCOME_PASSWORD', audience: 'STAFF', section: 'staff', label: 'New user — temporary password', description: 'Sent by SMS/WhatsApp with a temporary password when the bank chose that way of signing in.', groups: ['bank', 'staff', 'app'], required: true, legacyPurpose: 'WELCOME_PASSWORD' },
  { key: 'APPROVAL_REQUESTED', audience: 'STAFF', section: 'staff', label: 'Approval waiting', description: 'Sent to the approver when something waits for their approval.', groups: ['bank', 'branch', 'staff', 'approval', 'app'] },
  { key: 'LOAN_OVERDUE_STAFF', audience: 'STAFF', section: 'staff', label: 'Loan overdue — follow up', description: 'Sent to branch staff when a member\'s loan becomes overdue.', groups: ['bank', 'branch', 'customer', 'loan', 'app'] },

  // ── Platform to banks ──────────────────────────────────────────────────
  { key: 'BILL_DUE_SOON', audience: 'BANK', section: 'platform', label: 'Bill due soon', description: 'Sent 7 days and 1 day before the platform subscription payment is due.', groups: ['bill', 'app'], legacyPurpose: 'BILLING' },
  { key: 'BILL_DUE_TODAY', audience: 'BANK', section: 'platform', label: 'Bill due today', description: 'Sent on the day the platform subscription payment is due.', groups: ['bill', 'app'], legacyPurpose: 'BILLING' },
  { key: 'BILL_OVERDUE', audience: 'BANK', section: 'platform', label: 'Bill overdue', description: 'Sent while the platform subscription payment is overdue.', groups: ['bill', 'app'], legacyPurpose: 'BILLING' },
  { key: 'SERVICE_SUSPENDED', audience: 'BANK', section: 'platform', label: 'Service suspended', description: 'Sent when a bank or branch is suspended because payment is overdue.', groups: ['bill', 'app'], legacyPurpose: 'BILLING' },
];

export const MESSAGE_EVENTS: MessageEventInfo[] = [
  ...OUTSIDE_EVENTS,
  ...INAPP_ALERTS.map((a): MessageEventInfo => ({
    key: a.key, audience: a.audience, section: a.section, label: a.label, description: a.description,
    groups: [], required: a.required, channels: ['IN_APP'],
    inApp: { type: a.type, from: a.from, to: a.to, opens: a.opens, requires: a.requires },
    values: a.values.map((k) => ALERT_VALUES[k]).filter(Boolean),
  })),
];

/** The channels one message goes out on. */
export function channelsOf(e: MessageEventInfo): MessageChannel[] {
  return e.channels ?? [...MESSAGE_CHANNELS];
}

export const EVENT_BY_KEY: Record<string, MessageEventInfo> = Object.fromEntries(MESSAGE_EVENTS.map((e) => [e.key, e]));

export const MESSAGE_SECTIONS: { key: string; label: string; audience: MessageAudience }[] = [
  { key: 'transactions', label: 'Transactions', audience: 'CUSTOMER' },
  { key: 'customers', label: 'Customers and accounts', audience: 'CUSTOMER' },
  { key: 'loans', label: 'Loans', audience: 'CUSTOMER' },
  { key: 'deposits', label: 'Fixed deposits', audience: 'CUSTOMER' },
  { key: 'staff', label: 'Bank staff and branches', audience: 'STAFF' },
  { key: 'platform', label: 'From the platform to banks', audience: 'BANK' },
  ...INAPP_SECTIONS,
];

/** Values an event may use, by key. */
export function valuesFor(eventKey: string): MessageValue[] {
  const e = EVENT_BY_KEY[eventKey];
  if (!e) return [];
  if (e.values) return e.values;
  return e.groups.flatMap((g) => VALUE_GROUPS[g]?.values ?? []);
}

/** Sample values for previews. */
export function sampleValues(eventKey: string): Record<string, string> {
  return Object.fromEntries(valuesFor(eventKey).map((v) => [v.key, v.sample]));
}

/** Length limits per channel. */
export const LIMITS = { subject: 200, emailBody: 5000, smsBody: 640, whatsappBody: 1024, inAppTitle: 200, inAppBody: 600 } as const;
