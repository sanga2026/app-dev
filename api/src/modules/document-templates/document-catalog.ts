/**
 * What a bank form can be about, and which values it may pull in.
 *
 * Every form ("document template") has one documentType. The type decides
 * which record the form is printed for (an account, a customer or a loan),
 * which value groups the designer offers, and which tables (rows) it can
 * repeat. Values are written into text as tokens, e.g.
 * `{{customer.fullName}}` or `{{account.balance | amount}}`.
 *
 * The same catalogue drives three things, so they can never disagree:
 *  - the designer's "Fields" panel (GET /document-templates/catalog),
 *  - the sample data the preview prints,
 *  - DocumentContextService, which fills the real values.
 */

export const DOCUMENT_TYPES = [
  'PASSBOOK',
  'ACCOUNT_STATEMENT',
  'LOAN_STATEMENT',
  'ACCOUNT_SUMMARY',
  'INTEREST_CERTIFICATE',
  'FD_CERTIFICATE',
  'LOAN_INTEREST_CERTIFICATE',
  'BALANCE_CONFIRMATION',
  'CUSTOMER_LETTER',
  // The society's own books, one per Ledger tab.
  'LEDGER_BALANCE_SHEET',
  'LEDGER_PROFIT_LOSS',
  'LEDGER_TRIAL_BALANCE',
  'LEDGER_DAY_BOOK',
  'LEDGER_CASH_BANK',
  'LEDGER_CHART',
  'LEDGER_ADJUSTMENTS',
  'LEDGER_SCHEDULES',
  'LEDGER_SCHEDULE_HEAD',
  'LEDGER_RECONCILIATION',
  'LEDGER_VOUCHERS',
  'LEDGER_PERIODS',
  // The platform's invoice to a bank, one per bill (platform-only form).
  'SUBSCRIPTION_INVOICE',
] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];

/** What the printed form is about — decides which id the print call needs. */
export type DocumentSubject = 'ACCOUNT' | 'CUSTOMER' | 'LOAN' | 'LEDGER' | 'BILL';

export type FieldKind = 'text' | 'amount' | 'number' | 'date' | 'percent';

export interface CatalogField {
  key: string;
  label: string;
  kind: FieldKind;
  sample: string | number;
}
export interface CatalogGroup {
  key: string;
  label: string;
  fields: CatalogField[];
}
export interface CatalogTable {
  key: string;
  label: string;
  fields: CatalogField[];
  sampleRows: Record<string, string | number>[];
}
export interface DocumentTypeInfo {
  type: DocumentType;
  label: string;
  subject: DocumentSubject;
  /** Asks for a date range (statements) or a financial year (certificates). */
  period: 'NONE' | 'RANGE' | 'FINANCIAL_YEAR' | 'AS_OF';
  groups: string[];
  tables: string[];
  /** Account types this form applies to (empty = any). */
  accountTypes?: string[];
  /** Only the platform designs and prints these (the platform's invoice to a bank); banks never see or copy them. */
  platformOnly?: boolean;
}

const f = (key: string, label: string, kind: FieldKind, sample: string | number): CatalogField => ({ key, label, kind, sample });

export const FIELD_GROUPS: Record<string, CatalogGroup> = {
  bank: {
    key: 'bank',
    label: 'Bank',
    fields: [
      f('bank.name', 'Bank name', 'text', 'Kittur Souharda Co-operative Bank'),
      f('bank.address', 'Head office address', 'text', 'Main Road, Kittur, Belagavi, Karnataka 591115'),
      f('bank.city', 'Head office city', 'text', 'Kittur'),
      f('bank.state', 'State', 'text', 'Karnataka'),
      f('bank.phone', 'Phone', 'text', '+91 83122 45678'),
      f('bank.email', 'Email', 'text', 'info@kitturbank.in'),
      f('bank.website', 'Website', 'text', 'www.kitturbank.in'),
      f('bank.registrationNumber', 'Registration number', 'text', 'KAR/SOU/2001/123'),
      f('bank.gstin', 'GSTIN', 'text', '29ABCDE1234F1Z5'),
      f('bank.currency', 'Currency', 'text', 'INR'),
    ],
  },
  branch: {
    key: 'branch',
    label: 'Branch',
    fields: [
      f('branch.name', 'Branch name', 'text', 'Kittur Main Branch'),
      f('branch.code', 'Branch code', 'text', '001'),
      f('branch.ifsc', 'IFSC', 'text', 'KSCB0000001'),
      f('branch.address', 'Branch address', 'text', 'Fort Road, Kittur, Belagavi 591115'),
      f('branch.phone', 'Branch phone', 'text', '+91 83122 45679'),
      f('branch.email', 'Branch email', 'text', 'main@kitturbank.in'),
      f('branch.managerName', 'Branch manager', 'text', 'S. R. Patil'),
    ],
  },
  customer: {
    key: 'customer',
    label: 'Customer',
    fields: [
      f('customer.fullName', 'Full name', 'text', 'Shri Shivanand Kulkarni'),
      f('customer.firstName', 'First name', 'text', 'Shivanand'),
      f('customer.lastName', 'Last name', 'text', 'Kulkarni'),
      f('customer.number', 'Customer number', 'text', 'CUS001004'),
      f('customer.phone', 'Mobile', 'text', '+91 98450 12345'),
      f('customer.email', 'Email', 'text', 'shivanand@example.com'),
      f('customer.address', 'Address', 'text', '12 Fort Road, Gurlapur, Mudalgi, Belagavi 591312'),
      f('customer.village', 'Village', 'text', 'Gurlapur'),
      f('customer.taluk', 'Taluk', 'text', 'Mudalgi'),
      f('customer.district', 'District', 'text', 'Belagavi'),
      f('customer.state', 'State', 'text', 'Karnataka'),
      f('customer.pinCode', 'PIN code', 'text', '591312'),
      f('customer.dateOfBirth', 'Date of birth', 'date', '1978-06-14'),
      f('customer.guardianName', 'Father / guardian', 'text', 'Basappa Kulkarni'),
      f('customer.pan', 'PAN', 'text', 'ABCPK1234D'),
      f('customer.kycStatus', 'KYC status', 'text', 'VERIFIED'),
    ],
  },
  account: {
    key: 'account',
    label: 'Account',
    fields: [
      f('account.number', 'Account number', 'text', 'SB001006'),
      f('account.type', 'Account type', 'text', 'Savings'),
      f('account.productName', 'Product', 'text', 'Standard Savings'),
      f('account.status', 'Status', 'text', 'ACTIVE'),
      f('account.openedOn', 'Opened on', 'date', '2021-04-01'),
      f('account.balance', 'Current balance', 'amount', 48250.5),
      f('account.availableBalance', 'Available balance', 'amount', 47750.5),
      f('account.interestRate', 'Interest rate', 'percent', 4),
      f('account.ifsc', 'IFSC', 'text', 'KSCB0000001'),
      f('account.nomineeName', 'Nominee', 'text', 'Savitri Kulkarni'),
      f('account.nomineeRelationship', 'Nominee relation', 'text', 'SPOUSE'),
      f('account.principal', 'Deposit amount (principal)', 'amount', 100000),
      f('account.maturityDate', 'Maturity date', 'date', '2027-04-01'),
      f('account.maturityAmount', 'Maturity amount', 'amount', 107500),
      f('account.tenureMonths', 'Term (months)', 'number', 12),
    ],
  },
  loan: {
    key: 'loan',
    label: 'Loan',
    fields: [
      f('loan.number', 'Loan number', 'text', 'LN001002'),
      f('loan.accountNumber', 'Loan account', 'text', 'LAC001002'),
      f('loan.type', 'Loan type', 'text', 'Gold Loan'),
      f('loan.sanctionedAmount', 'Sanctioned amount', 'amount', 150000),
      f('loan.disbursedAmount', 'Disbursed amount', 'amount', 150000),
      f('loan.disbursedOn', 'Disbursed on', 'date', '2026-01-10'),
      f('loan.interestRate', 'Interest rate', 'percent', 11.5),
      f('loan.emi', 'EMI', 'amount', 13250),
      f('loan.tenureMonths', 'Term (months)', 'number', 12),
      f('loan.dueDate', 'Due date', 'date', '2027-01-10'),
      f('loan.principalOutstanding', 'Principal outstanding', 'amount', 98000),
      f('loan.interestOutstanding', 'Interest outstanding', 'amount', 1250),
      f('loan.totalOutstanding', 'Total outstanding', 'amount', 99250),
      f('loan.status', 'Status', 'text', 'DISBURSED'),
    ],
  },
  period: {
    key: 'period',
    label: 'Period',
    fields: [
      f('period.from', 'From date', 'date', '2026-04-01'),
      f('period.to', 'To date', 'date', '2026-12-16'),
      f('period.label', 'Period', 'text', '01 Apr 2026 to 16 Dec 2026'),
      f('period.financialYear', 'Financial year', 'text', '2026-27'),
    ],
  },
  totals: {
    key: 'totals',
    label: 'Totals',
    fields: [
      f('totals.openingBalance', 'Opening balance', 'amount', 41000),
      f('totals.closingBalance', 'Closing balance', 'amount', 48250.5),
      f('totals.credits', 'Total credits', 'amount', 15250.5),
      f('totals.debits', 'Total debits', 'amount', 8000),
      f('totals.count', 'Number of entries', 'number', 6),
      f('totals.interestPaid', 'Interest paid / credited', 'amount', 1845),
      f('totals.principalPaid', 'Principal repaid', 'amount', 52000),
      f('totals.deposits', 'Total deposits', 'amount', 148250.5),
      f('totals.loans', 'Total loans outstanding', 'amount', 99250),
    ],
  },
  document: {
    key: 'document',
    label: 'This document',
    fields: [
      f('document.date', "Today's date", 'date', '2026-12-16'),
      f('document.generatedAt', 'Printed at', 'text', '16 Dec 2026, 10:30'),
      f('document.generatedBy', 'Printed by', 'text', 'Tara Teller'),
      f('document.place', 'Place', 'text', 'Kittur'),
      f('document.reference', 'Reference number', 'text', 'DOC-20261216-0001'),
      f('document.pageNumber', 'Page number', 'number', 1),
      f('document.pageCount', 'Page count', 'number', 1),
    ],
  },
};

/** The platform's invoice to a bank (SUBSCRIPTION_INVOICE). Added to FIELD_GROUPS below. */
const INVOICE_GROUPS: CatalogGroup[] = [
  {
    key: 'seller',
    label: 'Platform (who bills)',
    fields: [
      f('seller.name', 'Platform name', 'text', 'Banking OS'),
      f('seller.address', 'Platform address', 'text', 'Belagavi, Karnataka'),
      f('seller.gstin', 'Platform GSTIN', 'text', '29ABCDE1234F1Z5'),
      f('seller.email', 'Billing email', 'text', 'billing@example.com'),
      f('seller.phone', 'Billing phone', 'text', '+91 90000 00000'),
      f('seller.note', 'Note on every invoice', 'text', 'Thank you for your business.'),
    ],
  },
  {
    key: 'invoice',
    label: 'Invoice',
    fields: [
      f('invoice.number', 'Invoice (bill) number', 'text', 'BILL-2026-000046'),
      f('invoice.billedTo', 'Billed to (bank, and branch for a branch bill)', 'text', 'Kittur Souharda Bank — Mudalgi (BR001)'),
      f('invoice.branch', 'Branch (or Head office)', 'text', 'Mudalgi (BR001)'),
      f('invoice.date', 'Invoice date', 'date', '2026-12-15'),
      f('invoice.periodFrom', 'Period from', 'date', '2026-09-15'),
      f('invoice.periodTo', 'Period to', 'date', '2026-12-15'),
      f('invoice.payBy', 'Pay by', 'date', '2026-12-15'),
      f('invoice.plan', 'Plan', 'text', 'Silver'),
      f('invoice.frequency', 'Billing frequency', 'text', 'Every 3 months'),
      f('invoice.planFee', 'Plan fee', 'amount', 4500),
      f('invoice.extras', 'Above the plan', 'amount', 285),
      f('invoice.discount', 'Discount', 'amount', 0),
      f('invoice.total', 'Total', 'amount', 4785),
      f('invoice.totalInWords', 'Total in words', 'text', 'Rupees four thousand seven hundred eighty-five only'),
      f('invoice.paid', 'Paid', 'amount', 4785),
      f('invoice.balance', 'Still to pay', 'amount', 0),
      f('invoice.status', 'Status', 'text', 'Paid'),
      f('invoice.paidOn', 'Paid on', 'date', '2026-12-16'),
    ],
  },
];

/** The ledger reports' figures. Added to FIELD_GROUPS below. */
const LEDGER_GROUP: CatalogGroup = {
  key: 'ledger',
  label: 'Ledger report',
  fields: [
    f('ledger.scope', 'Branch (or "All branches")', 'text', 'Kittur Main Branch'),
    f('ledger.financialYear', 'Financial year', 'text', '2026-27'),
    f('ledger.asOn', 'As on date', 'date', '2026-12-17'),
    f('ledger.from', 'From date', 'date', '2026-04-01'),
    f('ledger.to', 'To date', 'date', '2026-12-17'),
    f('ledger.totalDebit', 'Total debit', 'amount', 563936.78),
    f('ledger.totalCredit', 'Total credit', 'amount', 563936.78),
    f('ledger.difference', 'Difference', 'amount', 0),
    f('ledger.assetsTotal', 'Total assets', 'amount', 1949933.01),
    f('ledger.liabilitiesTotal', 'Total liabilities', 'amount', 1949933.01),
    f('ledger.incomeTotal', 'Total income', 'amount', 300),
    f('ledger.expenditureTotal', 'Total expenditure', 'amount', 7.57),
    f('ledger.netProfit', 'Net profit (loss is negative)', 'amount', 292.43),
    f('ledger.cashOpening', 'Opening cash', 'amount', 1398811.01),
    f('ledger.cashReceipts', 'Cash received', 'amount', 569.1),
    f('ledger.cashPayments', 'Cash paid', 'amount', 547.1),
    f('ledger.cashClosing', 'Closing cash', 'amount', 1398833.01),
    f('ledger.bankBalance', 'Balance in banks', 'amount', 512000),
    f('ledger.count', 'Number of rows', 'number', 12),
    f('ledger.head', 'Ledger head (schedule of one head)', 'text', '16 Savings Bank A/c'),
    f('ledger.memberTotal', 'Total of member accounts', 'amount', 512000),
    f('ledger.ledgerBalance', 'Ledger balance of the head(s)', 'amount', 512000),
    f('ledger.breaks', 'Heads that do not agree', 'number', 0),
    f('ledger.status', 'Status shown (all, waiting…)', 'text', 'All'),
    f('ledger.lockedUpTo', 'Books closed up to', 'date', '2026-03-31'),
  ],
};

export const TABLES: Record<string, CatalogTable> = {
  invoiceLines: {
    key: 'invoiceLines',
    label: 'Invoice lines',
    fields: [
      f('row.serial', 'Serial number', 'number', ''),
      f('row.description', 'Item', 'text', ''),
      f('row.detail', 'Detail', 'text', ''),
      f('row.quantity', 'Quantity', 'number', ''),
      f('row.unitPrice', 'Unit price', 'amount', ''),
      f('row.amount', 'Amount', 'amount', ''),
    ],
    sampleRows: [
      { serial: 1, description: 'Plan fee', detail: 'Silver, every 3 months', quantity: 1, unitPrice: 4500, amount: 4500 },
      { serial: 2, description: 'SMS above the free amount', detail: '950 messages', quantity: 950, unitPrice: 0.3, amount: 285 },
    ],
  },
  invoicePayments: {
    key: 'invoicePayments',
    label: 'Payments on this invoice',
    fields: [
      f('row.date', 'Date', 'date', ''),
      f('row.method', 'How paid', 'text', ''),
      f('row.reference', 'Reference', 'text', ''),
      f('row.amount', 'Amount', 'amount', ''),
    ],
    sampleRows: [{ date: '2026-12-16', method: 'UPI', reference: 'UPI-4521', amount: 4785 }],
  },
  ledgerRows: {
    key: 'ledgerRows',
    label: 'Ledger rows',
    fields: [
      f('row.serial', 'Serial number', 'number', ''),
      f('row.section', 'Section', 'text', ''),
      f('row.group', 'Group', 'text', ''),
      f('row.code', 'Head code', 'text', ''),
      f('row.head', 'Head name', 'text', ''),
      f('row.date', 'Date', 'date', ''),
      f('row.reference', 'Entry / reference', 'text', ''),
      f('row.narration', 'Particulars', 'text', ''),
      f('row.debit', 'Debit', 'amount', ''),
      f('row.credit', 'Credit', 'amount', ''),
      f('row.amount', 'Amount', 'amount', ''),
      f('row.balance', 'Balance', 'amount', ''),
      f('row.status', 'Status', 'text', ''),
      f('row.by', 'By', 'text', ''),
      f('row.count', 'Number of accounts', 'number', ''),
      f('row.difference', 'Difference', 'amount', ''),
    ],
    sampleRows: [
      { serial: 1, section: 'Liabilities', group: 'Share Capital', code: 1, head: 'Member Share A/c', date: '2026-12-17', reference: 'JV-2026-000135', narration: 'Share money', debit: '', credit: 2000, amount: 2000, balance: 2000, status: '', by: '' },
      { serial: 2, section: 'Liabilities', group: 'Deposits', code: 16, head: 'Savings Bank A/c', date: '2026-12-17', reference: 'JV-2026-000136', narration: 'Cash deposit', debit: '', credit: 5000, amount: 5000, balance: 7000, status: '', by: '' },
      { serial: 3, section: 'Assets', group: 'Cash in Hand', code: 30, head: 'Cash in Hand', date: '2026-12-17', reference: 'JV-2026-000137', narration: 'Cash paid out', debit: 7000, credit: '', amount: 7000, balance: 7000, status: '', by: '' },
    ],
  },
  transactions: {
    key: 'transactions',
    label: 'Transactions',
    fields: [
      f('row.date', 'Date', 'date', ''),
      f('row.valueDate', 'Value date', 'date', ''),
      f('row.reference', 'Reference', 'text', ''),
      f('row.narration', 'Particulars', 'text', ''),
      f('row.channel', 'Channel', 'text', ''),
      f('row.debit', 'Withdrawal (Dr)', 'amount', ''),
      f('row.credit', 'Deposit (Cr)', 'amount', ''),
      f('row.balance', 'Balance', 'amount', ''),
      f('row.interest', 'Interest part', 'amount', ''),
      f('row.principal', 'Principal part', 'amount', ''),
      f('row.serial', 'Serial number', 'number', ''),
    ],
    sampleRows: [
      { serial: 1, date: '2026-04-01', valueDate: '2026-04-01', reference: 'OPEN', narration: 'Opening balance brought forward', channel: 'BRANCH', debit: '', credit: 41000, balance: 41000, interest: '', principal: '' },
      { serial: 2, date: '2026-05-03', valueDate: '2026-05-03', reference: 'TXN0102', narration: 'Cash deposit', channel: 'BRANCH', debit: '', credit: 5000, balance: 46000, interest: '', principal: '' },
      { serial: 3, date: '2026-06-11', valueDate: '2026-06-11', reference: 'TXN0177', narration: 'Cash withdrawal', channel: 'BRANCH', debit: 3000, credit: '', balance: 43000, interest: '', principal: '' },
      { serial: 4, date: '2026-06-30', valueDate: '2026-06-30', reference: 'INT0630', narration: 'Interest credited', channel: 'SYSTEM', debit: '', credit: 405.5, balance: 43405.5, interest: 405.5, principal: '' },
      { serial: 5, date: '2026-09-14', valueDate: '2026-09-14', reference: 'TXN0311', narration: 'Pigmy collection', channel: 'AGENT', debit: '', credit: 9845, balance: 53250.5, interest: '', principal: '' },
      { serial: 6, date: '2026-11-02', valueDate: '2026-11-02', reference: 'TXN0420', narration: 'Transfer to loan LAC001002', channel: 'TRANSFER', debit: 5000, credit: '', balance: 48250.5, interest: '', principal: '' },
    ],
  },
  accounts: {
    key: 'accounts',
    label: "Customer's accounts",
    fields: [
      f('row.serial', 'Serial number', 'number', ''),
      f('row.number', 'Account number', 'text', ''),
      f('row.type', 'Account type', 'text', ''),
      f('row.productName', 'Product', 'text', ''),
      f('row.openedOn', 'Opened on', 'date', ''),
      f('row.status', 'Status', 'text', ''),
      f('row.interestRate', 'Interest rate', 'percent', ''),
      f('row.balance', 'Balance', 'amount', ''),
      f('row.maturityDate', 'Maturity date', 'date', ''),
    ],
    sampleRows: [
      { serial: 1, number: 'SB001006', type: 'Savings', productName: 'Standard Savings', openedOn: '2021-04-01', status: 'ACTIVE', interestRate: 4, balance: 48250.5, maturityDate: '' },
      { serial: 2, number: 'FD001003', type: 'Fixed Deposit', productName: '1 Year FD', openedOn: '2026-04-01', status: 'ACTIVE', interestRate: 7.5, balance: 100000, maturityDate: '2027-04-01' },
      { serial: 3, number: 'LAC001002', type: 'Loan', productName: 'Gold Loan', openedOn: '2026-01-10', status: 'ACTIVE', interestRate: 11.5, balance: -99250, maturityDate: '2027-01-10' },
    ],
  },
};

FIELD_GROUPS['ledger'] = LEDGER_GROUP;

const LEDGER_GROUPS = ['bank', 'branch', 'ledger', 'document'];
export const DOCUMENT_TYPE_INFO: Record<DocumentType, DocumentTypeInfo> = {
  LEDGER_BALANCE_SHEET: { type: 'LEDGER_BALANCE_SHEET', label: 'Balance sheet', subject: 'LEDGER', period: 'AS_OF', groups: LEDGER_GROUPS, tables: ['ledgerRows'] },
  LEDGER_PROFIT_LOSS: { type: 'LEDGER_PROFIT_LOSS', label: 'Profit & loss', subject: 'LEDGER', period: 'RANGE', groups: LEDGER_GROUPS, tables: ['ledgerRows'] },
  LEDGER_TRIAL_BALANCE: { type: 'LEDGER_TRIAL_BALANCE', label: 'Trial balance', subject: 'LEDGER', period: 'AS_OF', groups: LEDGER_GROUPS, tables: ['ledgerRows'] },
  LEDGER_DAY_BOOK: { type: 'LEDGER_DAY_BOOK', label: 'Day book', subject: 'LEDGER', period: 'AS_OF', groups: LEDGER_GROUPS, tables: ['ledgerRows'] },
  LEDGER_CASH_BANK: { type: 'LEDGER_CASH_BANK', label: 'Cash & bank position', subject: 'LEDGER', period: 'NONE', groups: LEDGER_GROUPS, tables: ['ledgerRows'] },
  LEDGER_CHART: { type: 'LEDGER_CHART', label: 'Chart of accounts', subject: 'LEDGER', period: 'NONE', groups: LEDGER_GROUPS, tables: ['ledgerRows'] },
  LEDGER_ADJUSTMENTS: { type: 'LEDGER_ADJUSTMENTS', label: 'Adjustment register', subject: 'LEDGER', period: 'FINANCIAL_YEAR', groups: LEDGER_GROUPS, tables: ['ledgerRows'] },
  LEDGER_SCHEDULES: { type: 'LEDGER_SCHEDULES', label: 'Schedule summary', subject: 'LEDGER', period: 'NONE', groups: LEDGER_GROUPS, tables: ['ledgerRows'] },
  LEDGER_SCHEDULE_HEAD: { type: 'LEDGER_SCHEDULE_HEAD', label: 'Schedule of one head', subject: 'LEDGER', period: 'NONE', groups: LEDGER_GROUPS, tables: ['ledgerRows'] },
  LEDGER_RECONCILIATION: { type: 'LEDGER_RECONCILIATION', label: 'Reconciliation', subject: 'LEDGER', period: 'NONE', groups: LEDGER_GROUPS, tables: ['ledgerRows'] },
  LEDGER_VOUCHERS: { type: 'LEDGER_VOUCHERS', label: 'Voucher approvals', subject: 'LEDGER', period: 'NONE', groups: LEDGER_GROUPS, tables: ['ledgerRows'] },
  SUBSCRIPTION_INVOICE: { type: 'SUBSCRIPTION_INVOICE', label: 'Invoice to a bank', subject: 'BILL', period: 'NONE', groups: ['seller', 'invoice', 'bank', 'document'], tables: ['invoiceLines', 'invoicePayments'], platformOnly: true },
  LEDGER_PERIODS: { type: 'LEDGER_PERIODS', label: 'Closing register', subject: 'LEDGER', period: 'NONE', groups: LEDGER_GROUPS, tables: ['ledgerRows'] },
  PASSBOOK: { type: 'PASSBOOK', label: 'Passbook', subject: 'ACCOUNT', period: 'NONE', groups: ['bank', 'branch', 'customer', 'account', 'totals', 'document'], tables: ['transactions'] },
  ACCOUNT_STATEMENT: { type: 'ACCOUNT_STATEMENT', label: 'Account statement', subject: 'ACCOUNT', period: 'RANGE', groups: ['bank', 'branch', 'customer', 'account', 'period', 'totals', 'document'], tables: ['transactions'] },
  LOAN_STATEMENT: { type: 'LOAN_STATEMENT', label: 'Loan statement', subject: 'ACCOUNT', period: 'RANGE', groups: ['bank', 'branch', 'customer', 'account', 'loan', 'period', 'totals', 'document'], tables: ['transactions'], accountTypes: ['LOAN'] },
  ACCOUNT_SUMMARY: { type: 'ACCOUNT_SUMMARY', label: 'Account summary', subject: 'CUSTOMER', period: 'AS_OF', groups: ['bank', 'branch', 'customer', 'totals', 'document'], tables: ['accounts'] },
  INTEREST_CERTIFICATE: { type: 'INTEREST_CERTIFICATE', label: 'Interest certificate', subject: 'ACCOUNT', period: 'FINANCIAL_YEAR', groups: ['bank', 'branch', 'customer', 'account', 'period', 'totals', 'document'], tables: ['transactions'] },
  FD_CERTIFICATE: { type: 'FD_CERTIFICATE', label: 'Fixed deposit certificate', subject: 'ACCOUNT', period: 'NONE', groups: ['bank', 'branch', 'customer', 'account', 'document'], tables: [], accountTypes: ['FIXED_DEPOSIT', 'RECURRING_DEPOSIT'] },
  LOAN_INTEREST_CERTIFICATE: { type: 'LOAN_INTEREST_CERTIFICATE', label: 'Loan interest certificate', subject: 'ACCOUNT', period: 'FINANCIAL_YEAR', groups: ['bank', 'branch', 'customer', 'account', 'loan', 'period', 'totals', 'document'], tables: ['transactions'], accountTypes: ['LOAN'] },
  BALANCE_CONFIRMATION: { type: 'BALANCE_CONFIRMATION', label: 'Balance confirmation', subject: 'ACCOUNT', period: 'AS_OF', groups: ['bank', 'branch', 'customer', 'account', 'period', 'document'], tables: [] },
  CUSTOMER_LETTER: { type: 'CUSTOMER_LETTER', label: 'Letter to a customer', subject: 'CUSTOMER', period: 'NONE', groups: ['bank', 'branch', 'customer', 'totals', 'document'], tables: ['accounts'] },
};

/** Sample values for the preview, keyed like the real context. */
export function sampleContext(type: DocumentType): DocumentContext {
  const info = DOCUMENT_TYPE_INFO[type];
  const ctx: DocumentContext = { values: {}, tables: {} };
  for (const g of Object.keys(FIELD_GROUPS)) {
    for (const fld of FIELD_GROUPS[g].fields) ctx.values[fld.key] = fld.sample;
  }
  for (const t of info.tables.length ? info.tables : Object.keys(TABLES)) {
    ctx.tables[t] = TABLES[t].sampleRows;
  }
  return ctx;
}

/** Flat values (`customer.fullName` → 'Shri …') plus repeating rows. */
export interface DocumentContext {
  values: Record<string, string | number | null | undefined>;
  tables: Record<string, Record<string, string | number | null | undefined>[]>;
  /** The form's own calculations ({{calc.<key>}}), set when it is printed. */
  calcs?: Record<string, { formula: string; format?: string | null }>;
}

export function fieldKind(key: string): FieldKind | undefined {
  for (const g of Object.values(FIELD_GROUPS)) {
    const hit = g.fields.find((x) => x.key === key);
    if (hit) return hit.kind;
  }
  for (const t of Object.values(TABLES)) {
    const hit = t.fields.find((x) => x.key === key);
    if (hit) return hit.kind;
  }
  return undefined;
}

// ── More fields: every stored column of the main records ─────────────────
//
// The groups above are the hand-picked, ready-to-print values. Banks also
// asked for anything else the screens show, so each record's remaining
// columns are offered as "<Record> – more fields", read from the database
// model at start-up. Secrets, internal ids and nested data are never offered.

export interface MoreFieldColumn { prop: string; type: string; enumValues?: unknown[] }
/** Which stored property fills each extra key, per record. */
export const MORE_FIELD_PROPS: Record<string, Record<string, string>> = {};

const HIDDEN_PROP = /(^id$|Id$|^uuid$|password|hash|secret|token|otp|salt|^pin$|Pin$|aadhaar|deletedAt|^version$|signature|photo|image|url$|Url$|^documents$)/i;
const MONEY_PROP = /amount|balance|principal|limit|fee|charge|emi|outstanding|payout|price|value|deposit|withdrawal|penalty|overdue|accrued|paid|due(?!Date)/i;
const RATE_PROP = /rate|percent/i;

const humanize = (prop: string) => {
  const words = prop.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/_/g, ' ').toLowerCase().trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

function kindOf(c: MoreFieldColumn): FieldKind | null {
  const t = c.type.toLowerCase();
  if (/json|array|bytea|tsvector|geometry/.test(t)) return null;
  if (/date|time/.test(t)) return 'date';
  if (/numeric|decimal|float|double|real|money/.test(t)) return RATE_PROP.test(c.prop) ? 'percent' : MONEY_PROP.test(c.prop) ? 'amount' : 'number';
  if (/int|number/.test(t)) return RATE_PROP.test(c.prop) ? 'percent' : MONEY_PROP.test(c.prop) ? 'amount' : 'number';
  return 'text';
}

const MORE_LABEL: Record<string, string> = {
  bank: 'Bank – more fields',
  branch: 'Branch – more fields',
  customer: 'Customer – more fields',
  account: 'Account – more fields',
  loan: 'Loan – more fields',
};

/** Adds "<record> – more fields" from the database model (idempotent). */
export function registerMoreFields(record: keyof typeof MORE_LABEL, columns: MoreFieldColumn[]) {
  const groupKey = record + 'More';
  const taken = new Set(FIELD_GROUPS[record]?.fields.map((x) => x.key));
  const fields: CatalogField[] = [];
  const props: Record<string, string> = {};
  for (const c of columns) {
    if (HIDDEN_PROP.test(c.prop)) continue;
    const kind = kindOf(c);
    if (!kind) continue;
    const key = `${record}.${c.prop}`;
    if (taken.has(key)) continue;
    const label = humanize(c.prop);
    const sample = kind === 'amount' ? 12345.67 : kind === 'number' ? 12 : kind === 'percent' ? 7.5 : kind === 'date' ? '2026-04-01' : c.enumValues?.length ? String(c.enumValues[0]) : `(${label})`;
    fields.push(f(key, label, kind, sample));
    props[key] = c.prop;
  }
  fields.sort((a, b) => a.label.localeCompare(b.label));
  FIELD_GROUPS[groupKey] = { key: groupKey, label: MORE_LABEL[record], fields };
  MORE_FIELD_PROPS[record] = props;
  for (const info of Object.values(DOCUMENT_TYPE_INFO)) {
    if (info.groups.includes(record) && !info.groups.includes(groupKey)) info.groups.push(groupKey);
  }
}

/** The bank's own customer fields (Custom Fields page), as {{customer.custom.<key>}}. */
export const CUSTOM_GROUP = 'customerCustom';
export function customFieldKey(fieldKey: string) {
  return `customer.custom.${fieldKey}`;
}

for (const g of INVOICE_GROUPS) FIELD_GROUPS[g.key] = g;

/** Types a bank user may see, copy and print (the platform's own forms are hidden). */
export const BANK_DOCUMENT_TYPES = DOCUMENT_TYPES.filter((t) => !DOCUMENT_TYPE_INFO[t].platformOnly);
export const isPlatformOnlyType = (t: string) => !!DOCUMENT_TYPE_INFO[t as DocumentType]?.platformOnly;
