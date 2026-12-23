import { AppDataSource } from '../../config/data-source';
import { Block, DocumentLayout, PageSetup, DEFAULT_PAGE } from '../../modules/document-templates/document-layout';
import { FORM_LANGUAGES, STD_NAMES, translateLayout } from './42-standard-document-templates-languages';
import { LEDGER_TEMPLATES, LEDGER_NAMES, LEDGER_KN, LEDGER_HI } from './42-standard-ledger-forms';

/**
 * Standard forms delivered with the platform (bankId NULL). Banks print them
 * as they are, or copy one and change the copy. Inserted only when missing
 * (found by code), so the Platform Owner's later edits are kept.
 */

let n = 0;
const id = () => `b${++n}`;

const letterhead = (title: string): Block[] => [
  { id: id(), type: 'heading', text: '{{bank.name}}', level: 1, style: { align: 'center', fontSize: 17 } },
  { id: id(), type: 'text', text: '{{branch.name}} · IFSC {{branch.ifsc}}\n{{branch.address}} · {{branch.phone}}', style: { align: 'center', fontSize: 8.5, color: '#475569' } },
  { id: id(), type: 'divider', thickness: 1 },
  ...(title ? [{ id: id(), type: 'heading' as const, text: title, level: 2 as const, style: { align: 'center' as const, marginTop: 1, marginBottom: 2 } }] : []),
];

const holderFields = (extra: { label: string; value: string }[] = []): Block => ({
  id: id(),
  type: 'fields',
  columns: 2,
  items: [
    { label: 'Account holder', value: '{{customer.fullName}}' },
    { label: 'Account number', value: '{{account.number}}' },
    { label: 'Customer number', value: '{{customer.number}}' },
    { label: 'Account type', value: '{{account.productName}}' },
    { label: 'Address', value: '{{customer.address}}' },
    { label: 'Opened on', value: '{{account.openedOn | date}}' },
    ...extra,
  ],
});

const txnColumns = [
  { header: 'Date', value: '{{row.date | date}}', width: 13 },
  { header: 'Particulars', value: '{{row.narration}}' },
  { header: 'Reference', value: '{{row.reference}}', width: 14 },
  { header: 'Withdrawal', value: '{{row.debit}}', align: 'right' as const, width: 13 },
  { header: 'Deposit', value: '{{row.credit}}', align: 'right' as const, width: 13 },
  { header: 'Balance', value: '{{row.balance}}', align: 'right' as const, width: 14 },
];

const page = (p: Partial<PageSetup> = {}): PageSetup => ({ ...DEFAULT_PAGE, ...p, margins: { ...DEFAULT_PAGE.margins, ...(p.margins ?? {}) } });
const sign = (items: string[]): Block => ({ id: id(), type: 'signature', items, style: { marginTop: 10 } });
const certifyFooter = 'This is a computer-generated document issued by {{bank.name}}. Printed on {{document.generatedAt}} by {{document.generatedBy}}.';

const letterTop = (): Block[] => [
  { id: id(), type: 'columns', left: 'Ref: {{document.reference}}', right: 'Date: {{document.date | date}}', style: { fontSize: 9, color: '#475569' } },
  { id: id(), type: 'text', text: 'To,\n{{customer.fullName}}\n{{customer.address}}', style: { marginTop: 3 } },
];

export const STANDARD_TEMPLATES: { code: string; name: string; description: string; documentType: string; layout: DocumentLayout }[] = [
  {
    code: 'STD_PASSBOOK',
    name: 'Passbook',
    description: 'Passbook-size pages with every entry from account opening.',
    documentType: 'PASSBOOK',
    layout: {
      page: page({ size: 'PASSBOOK', margins: { top: 10, right: 10, bottom: 12, left: 10 }, fontSize: 9, repeatHeader: '{{bank.name}} · Passbook {{account.number}} · {{customer.fullName}}' }),
      blocks: [
        ...letterhead('Passbook'),
        holderFields([{ label: 'Nominee', value: '{{account.nomineeName}}' }, { label: 'IFSC', value: '{{account.ifsc}}' }]),
        {
          id: id(), type: 'table', source: 'transactions', zebra: true,
          columns: [
            { header: 'Date', value: '{{row.date | date}}', width: 17 },
            { header: 'Particulars', value: '{{row.narration}}' },
            { header: 'Withdrawal', value: '{{row.debit}}', align: 'right', width: 17 },
            { header: 'Deposit', value: '{{row.credit}}', align: 'right', width: 17 },
            { header: 'Balance', value: '{{row.balance}}', align: 'right', width: 18 },
          ],
          totals: ['', 'Total', '{{totals.debits}}', '{{totals.credits}}', '{{totals.closingBalance}}'],
          emptyText: 'No entries yet.',
        },
        sign(['Branch Manager']),
      ],
    },
  },
  {
    code: 'STD_ACCOUNT_STATEMENT',
    name: 'Account statement',
    description: 'A4 statement for a chosen period with opening and closing balance.',
    documentType: 'ACCOUNT_STATEMENT',
    layout: {
      page: page({ repeatHeader: '{{bank.name}} · Statement of account {{account.number}} · {{period.label}}' }),
      blocks: [
        ...letterhead('Statement of Account'),
        { id: id(), type: 'text', text: 'Period: {{period.label}}', style: { align: 'center', color: '#475569', fontSize: 9 } },
        holderFields([{ label: 'Interest rate', value: '{{account.interestRate | percent}}' }, { label: 'IFSC', value: '{{account.ifsc}}' }]),
        {
          id: id(), type: 'fields', columns: 2, style: { background: '#f1f5f9' },
          items: [
            { label: 'Opening balance', value: '{{totals.openingBalance | money}}' },
            { label: 'Closing balance', value: '{{totals.closingBalance | money}}' },
            { label: 'Total deposits', value: '{{totals.credits | money}}' },
            { label: 'Total withdrawals', value: '{{totals.debits | money}}' },
          ],
        },
        { id: id(), type: 'table', source: 'transactions', zebra: true, columns: txnColumns, totals: ['', 'Total', '', '{{totals.debits}}', '{{totals.credits}}', '{{totals.closingBalance}}'] },
        { id: id(), type: 'text', text: 'Please check this statement and tell the branch within 15 days if anything is wrong. Otherwise it will be taken as correct.', style: { fontSize: 8, color: '#64748b', italic: true } },
      ],
    },
  },
  {
    code: 'STD_LOAN_STATEMENT',
    name: 'Loan statement',
    description: 'Loan details with every repayment, split into interest and principal.',
    documentType: 'LOAN_STATEMENT',
    layout: {
      page: page({ repeatHeader: '{{bank.name}} · Loan statement {{account.number}} · {{period.label}}' }),
      blocks: [
        ...letterhead('Loan Account Statement'),
        { id: id(), type: 'text', text: 'Period: {{period.label}}', style: { align: 'center', color: '#475569', fontSize: 9 } },
        {
          id: id(), type: 'fields', columns: 2,
          items: [
            { label: 'Borrower', value: '{{customer.fullName}}' },
            { label: 'Loan account', value: '{{account.number}}' },
            { label: 'Loan number', value: '{{loan.number}}' },
            { label: 'Loan type', value: '{{loan.type}}' },
            { label: 'Sanctioned', value: '{{loan.sanctionedAmount | money}}' },
            { label: 'Disbursed on', value: '{{loan.disbursedOn | date}}' },
            { label: 'Interest rate', value: '{{loan.interestRate | percent}}' },
            { label: 'Due date', value: '{{loan.dueDate | date}}' },
          ],
        },
        {
          id: id(), type: 'fields', columns: 3, style: { background: '#f1f5f9' },
          items: [
            { label: 'Principal due', value: '{{loan.principalOutstanding | money}}' },
            { label: 'Interest due', value: '{{loan.interestOutstanding | money}}' },
            { label: 'Total due', value: '{{loan.totalOutstanding | money}}' },
          ],
        },
        {
          id: id(), type: 'table', source: 'transactions', zebra: true,
          columns: [
            { header: 'Date', value: '{{row.date | date}}', width: 13 },
            { header: 'Particulars', value: '{{row.narration}}' },
            { header: 'Debit', value: '{{row.debit}}', align: 'right', width: 13 },
            { header: 'Credit', value: '{{row.credit}}', align: 'right', width: 13 },
            { header: 'Interest', value: '{{row.interest}}', align: 'right', width: 12 },
            { header: 'Principal', value: '{{row.principal}}', align: 'right', width: 12 },
            { header: 'Balance', value: '{{row.balance}}', align: 'right', width: 14 },
          ],
          totals: ['', 'Total', '{{totals.debits}}', '{{totals.credits}}', '{{totals.interestPaid}}', '{{totals.principalPaid}}', ''],
        },
      ],
    },
  },
  {
    code: 'STD_ACCOUNT_SUMMARY',
    name: 'Account summary',
    description: "All of a customer's accounts and balances on one page.",
    documentType: 'ACCOUNT_SUMMARY',
    layout: {
      page: page(),
      blocks: [
        ...letterhead('Account Summary'),
        { id: id(), type: 'text', text: '{{period.label}}', style: { align: 'center', color: '#475569', fontSize: 9 } },
        {
          id: id(), type: 'fields', columns: 2,
          items: [
            { label: 'Customer', value: '{{customer.fullName}}' },
            { label: 'Customer number', value: '{{customer.number}}' },
            { label: 'Mobile', value: '{{customer.phone}}' },
            { label: 'Address', value: '{{customer.address}}' },
          ],
        },
        {
          id: id(), type: 'table', source: 'accounts', zebra: true,
          columns: [
            { header: '#', value: '{{row.serial}}', width: 5 },
            { header: 'Account', value: '{{row.number}}', width: 15 },
            { header: 'Product', value: '{{row.productName}}' },
            { header: 'Opened', value: '{{row.openedOn | date}}', width: 13 },
            { header: 'Rate', value: '{{row.interestRate | percent}}', align: 'right', width: 9 },
            { header: 'Status', value: '{{row.status}}', width: 11 },
            { header: 'Balance', value: '{{row.balance}}', align: 'right', width: 15 },
          ],
          emptyText: 'No accounts.',
        },
        {
          id: id(), type: 'fields', columns: 2, style: { background: '#f1f5f9' },
          items: [
            { label: 'Total deposits', value: '{{totals.deposits | money}}' },
            { label: 'Total loans outstanding', value: '{{totals.loans | money}}' },
          ],
        },
        sign(['Branch Manager']),
      ],
    },
  },
  {
    code: 'STD_INTEREST_CERTIFICATE',
    name: 'Interest certificate',
    description: 'Interest earned on a deposit in a financial year (for income tax).',
    documentType: 'INTEREST_CERTIFICATE',
    layout: {
      page: page({ footer: certifyFooter }),
      blocks: [
        ...letterhead('Interest Certificate'),
        ...letterTop(),
        { id: id(), type: 'text', text: 'Dear Sir / Madam,', style: { marginTop: 3 } },
        { id: id(), type: 'text', text: 'This is to certify that {{customer.fullName}} (customer number {{customer.number}}) holds {{account.productName}} account number {{account.number}} with our {{branch.name}}.\n\nThe interest credited to this account during the financial year {{period.financialYear}} ({{period.label}}) is {{totals.interestPaid | money}} ({{totals.interestPaid | words}}).', style: { align: 'justify', marginTop: 2 } },
        {
          id: id(), type: 'fields', columns: 2, style: { background: '#f1f5f9', marginTop: 3 },
          items: [
            { label: 'Account number', value: '{{account.number}}' },
            { label: 'Financial year', value: '{{period.financialYear}}' },
            { label: 'Interest credited', value: '{{totals.interestPaid | money}}' },
            { label: 'PAN', value: '{{customer.pan}}' },
          ],
        },
        { id: id(), type: 'text', text: 'This certificate is issued at the request of the account holder.', style: { marginTop: 3 } },
        sign(['For {{bank.name}}\nBranch Manager']),
      ],
    },
  },
  {
    code: 'STD_FD_CERTIFICATE',
    name: 'Fixed deposit receipt',
    description: 'Deposit receipt with amount in words, rate, term and maturity value.',
    documentType: 'FD_CERTIFICATE',
    layout: {
      page: page({ footer: 'This receipt is not transferable. Please bring it when the deposit is renewed or closed.' }),
      blocks: [
        ...letterhead('Fixed Deposit Receipt'),
        { id: id(), type: 'columns', left: 'Receipt no: {{account.number}}', right: 'Date: {{account.openedOn | date}}', style: { fontSize: 9, color: '#475569' } },
        { id: id(), type: 'box', text: 'Received with thanks from {{customer.fullName}} (customer number {{customer.number}}) the sum of {{account.principal | money}} ({{account.principal | words}}) as a deposit for {{account.tenureMonths}} months at {{account.interestRate | percent}} a year, on the terms below.', style: { borderColor: '#1e3a8a', background: '#f8fafc', marginTop: 2 } },
        {
          id: id(), type: 'fields', columns: 2, style: { marginTop: 2 },
          items: [
            { label: 'Depositor', value: '{{customer.fullName}}' },
            { label: 'Deposit number', value: '{{account.number}}' },
            { label: 'Deposit amount', value: '{{account.principal | money}}' },
            { label: 'Interest rate', value: '{{account.interestRate | percent}}' },
            { label: 'Date of deposit', value: '{{account.openedOn | date}}' },
            { label: 'Term', value: '{{account.tenureMonths}} months' },
            { label: 'Maturity date', value: '{{account.maturityDate | date}}' },
            { label: 'Maturity value', value: '{{account.maturityAmount | money}}' },
            { label: 'Nominee', value: '{{account.nomineeName}}' },
            { label: 'Relationship', value: '{{account.nomineeRelationship}}' },
          ],
        },
        sign(['Accountant', 'Branch Manager']),
      ],
    },
  },
  {
    code: 'STD_LOAN_INTEREST_CERTIFICATE',
    name: 'Loan interest certificate',
    description: 'Interest and principal paid on a loan in a financial year.',
    documentType: 'LOAN_INTEREST_CERTIFICATE',
    layout: {
      page: page({ footer: certifyFooter }),
      blocks: [
        ...letterhead('Loan Interest Certificate'),
        ...letterTop(),
        { id: id(), type: 'text', text: 'This is to certify that {{customer.fullName}} has a {{loan.type}} with our {{branch.name}}, loan account number {{account.number}}.\n\nDuring the financial year {{period.financialYear}} ({{period.label}}) the borrower paid {{totals.interestPaid | money}} as interest and {{totals.principalPaid | money}} towards the principal.', style: { align: 'justify', marginTop: 3 } },
        {
          id: id(), type: 'fields', columns: 2, style: { background: '#f1f5f9', marginTop: 3 },
          items: [
            { label: 'Loan account', value: '{{account.number}}' },
            { label: 'Sanctioned', value: '{{loan.sanctionedAmount | money}}' },
            { label: 'Interest paid', value: '{{totals.interestPaid | money}}' },
            { label: 'Principal paid', value: '{{totals.principalPaid | money}}' },
            { label: 'Outstanding today', value: '{{loan.totalOutstanding | money}}' },
            { label: 'Financial year', value: '{{period.financialYear}}' },
          ],
        },
        sign(['For {{bank.name}}\nBranch Manager']),
      ],
    },
  },
  {
    code: 'STD_BALANCE_CONFIRMATION',
    name: 'Balance confirmation',
    description: 'Letter confirming the balance of an account on a date.',
    documentType: 'BALANCE_CONFIRMATION',
    layout: {
      page: page({ footer: certifyFooter }),
      blocks: [
        ...letterhead('Balance Confirmation'),
        ...letterTop(),
        { id: id(), type: 'text', text: 'This is to confirm that the balance in {{account.productName}} account number {{account.number}} held by {{customer.fullName}} with our {{branch.name}} is {{account.balance | money}} ({{account.balance | words}}) {{period.label}}.', style: { align: 'justify', marginTop: 3 } },
        { id: id(), type: 'text', text: 'This letter is issued at the request of the account holder, without any responsibility on the part of the bank.', style: { marginTop: 2 } },
        sign(['For {{bank.name}}\nBranch Manager']),
      ],
    },
  },
  {
    code: 'STD_CUSTOMER_LETTER',
    name: 'Letter to a customer',
    description: 'A plain letter on the bank letterhead — a starting point for your own letters.',
    documentType: 'CUSTOMER_LETTER',
    layout: {
      page: page({ footer: '{{bank.name}} · {{bank.address}}' }),
      blocks: [
        ...letterhead(''),
        ...letterTop(),
        { id: id(), type: 'text', text: 'Dear {{customer.fullName}},', style: { marginTop: 3 } },
        { id: id(), type: 'text', text: 'Write your letter here. Use the Fields list to add values such as the customer number {{customer.number}} or today’s date {{document.date | date}}.', style: { align: 'justify' } },
        { id: id(), type: 'text', text: 'Thanking you,\nYours faithfully,', style: { marginTop: 4 } },
        sign(['For {{bank.name}}\nBranch Manager']),
      ],
    },
  },
];

/** Kannada and Hindi versions of every standard form (same layout, translated wording). */
// The ledger reports' forms join the member forms here, so seeding,
// translation and "copy to change" work for them in exactly the same way.
STANDARD_TEMPLATES.push(...LEDGER_TEMPLATES);
const NAMES = { ...STD_NAMES, ...LEDGER_NAMES };

export const LANGUAGE_TEMPLATES = STANDARD_TEMPLATES.flatMap((t) =>
  FORM_LANGUAGES.map((l) => {
    const names = NAMES[t.code][l.suffix === '_KN' ? 'kn' : 'hi'];
    return {
      code: t.code + l.suffix,
      name: `${names[0]} (${l.label})`,
      description: names[1],
      documentType: t.documentType,
      layout: (() => {
        const extra = t.code.startsWith('STD_LEDGER_') ? (l.suffix === '_KN' ? LEDGER_KN : LEDGER_HI) : {};
        const layout = translateLayout(t.layout, { ...l.phrases, ...extra }, t.code + l.suffix);
        return { ...layout, page: { ...layout.page, pageNumberText: l.pageNumberText } };
      })(),
    };
  }),
);

/**
 * The platform's invoice to a bank, one per bill. English only (a tax
 * invoice); only the platform can change it, banks just print it.
 */
let iv = 0;
const ivId = () => `inv${++iv}`;
export const INVOICE_TEMPLATE: { code: string; name: string; description: string; documentType: string; layout: DocumentLayout } = {
  code: 'STD_SUBSCRIPTION_INVOICE',
  name: 'Invoice to a bank',
  description: 'The platform\'s invoice for one bill: period, plan, every charge, payments and what is still to pay.',
  documentType: 'SUBSCRIPTION_INVOICE',
  layout: {
    page: page({ repeatHeader: '{{seller.name}} · Invoice {{invoice.number}}', footer: '{{seller.name}} · {{seller.email}} · {{seller.phone}} · This is a computer-generated invoice and needs no signature.' }),
    blocks: [
      { id: ivId(), type: 'heading', text: '{{seller.name}}', level: 1, style: { align: 'left', fontSize: 16 } },
      { id: ivId(), type: 'text', text: '{{seller.address}}\nGSTIN: {{seller.gstin}}', style: { fontSize: 9, color: '#475569' } },
      { id: ivId(), type: 'divider', thickness: 1 },
      { id: ivId(), type: 'heading', text: 'INVOICE', level: 2, style: { align: 'center', marginTop: 1, marginBottom: 1 } },
      { id: ivId(), type: 'fields', columns: 2, items: [
        { label: 'Invoice number', value: '{{invoice.number}}' }, { label: 'Invoice date', value: '{{invoice.date | date}}' },
        { label: 'Billed to', value: '{{invoice.billedTo}}' }, { label: 'Bank GSTIN', value: '{{bank.gstin}}' },
        { label: 'Address', value: '{{bank.address}}' }, { label: 'Plan', value: '{{invoice.plan}} ({{invoice.frequency}})' },
        { label: 'Period', value: '{{invoice.periodFrom | date}} to {{invoice.periodTo | date}}' }, { label: 'Pay by', value: '{{invoice.payBy | date}}' },
      ] },
      { id: ivId(), type: 'table', source: 'invoiceLines', zebra: true, columns: [
        { header: '#', value: '{{row.serial}}', width: 6 },
        { header: 'Item', value: '{{row.description}}' },
        { header: 'Detail', value: '{{row.detail}}', width: 28 },
        { header: 'Qty', value: '{{row.quantity}}', align: 'right', width: 9 },
        { header: 'Rate', value: '{{row.unitPrice}}', align: 'right', width: 12 },
        { header: 'Amount', value: '{{row.amount}}', align: 'right', width: 15 },
      ], totals: ['', 'Total', '', '', '', '{{invoice.total}}'] },
      { id: ivId(), type: 'fields', columns: 3, style: { background: '#f1f5f9' }, items: [
        { label: 'Plan fee', value: '{{invoice.planFee | money}}' }, { label: 'Above the plan', value: '{{invoice.extras | money}}' },
        { label: 'Discount', value: '{{invoice.discount | money}}' },
        { label: 'Total', value: '{{invoice.total | money}}' }, { label: 'Paid', value: '{{invoice.paid | money}}' },
        { label: 'Still to pay', value: '{{invoice.balance | money}}' },
      ] },
      { id: ivId(), type: 'text', text: 'Amount in words: {{invoice.totalInWords}}', style: { marginTop: 2, fontSize: 9 } },
      { id: ivId(), type: 'text', text: 'Status: {{invoice.status}}', style: { marginTop: 1, fontSize: 9 } },
      { id: ivId(), type: 'heading', text: 'Payments on this invoice', level: 3, style: { marginTop: 3 } },
      { id: ivId(), type: 'table', source: 'invoicePayments', zebra: true, columns: [
        { header: 'Date', value: '{{row.date}}', width: 16 },
        { header: 'How paid', value: '{{row.method}}', width: 18 },
        { header: 'Reference', value: '{{row.reference}}' },
        { header: 'Amount', value: '{{row.amount}}', align: 'right', width: 16 },
      ] },
      { id: ivId(), type: 'text', text: '{{seller.note}}', style: { marginTop: 3, fontSize: 9, color: '#475569' } },
    ],
  },
};

export async function seedStandardDocumentTemplates() {
  await AppDataSource.query(`SELECT set_config('app.platform_scope', 'on', false)`);
  let added = 0;
  for (const t of [...STANDARD_TEMPLATES, ...LANGUAGE_TEMPLATES, INVOICE_TEMPLATE]) {
    const [found] = await AppDataSource.query(`SELECT id FROM document_templates WHERE code = $1 AND "bankId" IS NULL`, [t.code]);
    if (found) continue;
    const [hasDefault] = await AppDataSource.query(
      `SELECT 1 FROM document_templates WHERE "bankId" IS NULL AND "documentType" = $1 AND "isDefault"`,
      [t.documentType],
    );
    await AppDataSource.query(
      `INSERT INTO document_templates ("bankId", code, name, description, "documentType", "isDefault", "isActive", layout)
       VALUES (NULL, $1, $2, $3, $4, $5, true, $6)`,
      [t.code, t.name, t.description, t.documentType, !hasDefault, JSON.stringify(t.layout)],
    );
    added++;
  }
  // Branch bills have invoices too: name the branch on the standard invoice
  // (only the platform's own copy; a changed copy is left as it is).
  await AppDataSource.query(
    `UPDATE document_templates
        SET layout = replace(layout::text, '{"label": "Billed to", "value": "{{bank.name}}"}', '{"label": "Billed to", "value": "{{invoice.billedTo}}"}')::jsonb
      WHERE code = 'STD_SUBSCRIPTION_INVOICE' AND "bankId" IS NULL
        AND layout::text LIKE '%"label": "Billed to", "value": "{{bank.name}}"%'`,
  );
  console.log(`✅ Standard forms: ${added} added, ${STANDARD_TEMPLATES.length + LANGUAGE_TEMPLATES.length + 1 - added} already there`);
}
