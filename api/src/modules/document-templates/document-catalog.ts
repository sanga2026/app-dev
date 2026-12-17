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
] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];

/** What the printed form is about — decides which id the print call needs. */
export type DocumentSubject = 'ACCOUNT' | 'CUSTOMER' | 'LOAN';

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
      f('period.financialYear', 'Financial year', 'text', '2025-26'),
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

export const TABLES: Record<string, CatalogTable> = {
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

export const DOCUMENT_TYPE_INFO: Record<DocumentType, DocumentTypeInfo> = {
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
