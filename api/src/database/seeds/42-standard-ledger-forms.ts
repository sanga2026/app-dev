import { Block, DocumentLayout, PageSetup, DEFAULT_PAGE } from '../../modules/document-templates/document-layout';

/**
 * Standard forms for the Ledger tabs (balance sheet, P&L, trial balance, day
 * book, cash & bank, chart, adjustment register). Same rules as the member
 * forms in 42-standard-document-templates.seed.ts: delivered read-only,
 * banks copy and change them, Kannada and Hindi versions are built from the
 * phrases below.
 */
let n = 1000;
const id = () => `l${++n}`;
const page = (p: Partial<PageSetup> = {}): PageSetup => ({ ...DEFAULT_PAGE, ...p, margins: { ...DEFAULT_PAGE.margins, ...(p.margins ?? {}) } });

const head = (title: string, sub: string): Block[] => [
  { id: id(), type: 'heading', text: '{{bank.name}}', level: 1, style: { align: 'center', fontSize: 16 } },
  { id: id(), type: 'text', text: '{{ledger.scope}}', style: { align: 'center', fontSize: 9, color: '#475569' } },
  { id: id(), type: 'divider', thickness: 1 },
  { id: id(), type: 'heading', text: title, level: 2, style: { align: 'center', marginTop: 1, marginBottom: 1 } },
  { id: id(), type: 'text', text: sub, style: { align: 'center', fontSize: 9, color: '#475569', marginBottom: 2 } },
];
const footer = 'Printed on {{document.generatedAt}} by {{document.generatedBy}}. This is a computer-generated statement.';
const sign = (): Block => ({ id: id(), type: 'signature', items: ['Accountant', 'Branch Manager', 'Auditor'], style: { marginTop: 12 } });
const amt = (header: string, value: string, width = 15) => ({ header, value, align: 'right' as const, width });

export const LEDGER_TEMPLATES: { code: string; name: string; description: string; documentType: string; layout: DocumentLayout }[] = [
  {
    code: 'STD_LEDGER_BALANCE_SHEET', name: 'Balance sheet', documentType: 'LEDGER_BALANCE_SHEET',
    description: 'Liabilities and assets head by head, with the year’s profit, as on a date.',
    layout: {
      page: page({ repeatHeader: '{{bank.name}} · Balance sheet as on {{ledger.asOn | date}}', footer }),
      blocks: [
        ...head('Balance Sheet', 'As on {{ledger.asOn | date}} · FY {{ledger.financialYear}}'),
        { id: id(), type: 'table', source: 'ledgerRows', zebra: true, columns: [
          { header: 'Side', value: '{{row.section}}', width: 14 }, { header: 'Group', value: '{{row.group}}', width: 24 },
          { header: 'Code', value: '{{row.code}}', width: 8 }, { header: 'Head', value: '{{row.head}}' }, amt('Amount', '{{row.amount}}', 18)] },
        { id: id(), type: 'fields', columns: 2, style: { background: '#f1f5f9' }, items: [
          { label: 'Total liabilities', value: '{{ledger.liabilitiesTotal | money}}' }, { label: 'Total assets', value: '{{ledger.assetsTotal | money}}' },
          { label: 'Net profit for the year', value: '{{ledger.netProfit | money}}' }, { label: 'Difference', value: '{{ledger.difference | money}}' }] },
        sign(),
      ],
    },
  },
  {
    code: 'STD_LEDGER_PROFIT_LOSS', name: 'Profit & loss', documentType: 'LEDGER_PROFIT_LOSS',
    description: 'Income and expenditure head by head for a period, with the net profit.',
    layout: {
      page: page({ repeatHeader: '{{bank.name}} · Profit & loss {{ledger.from | date}} to {{ledger.to | date}}', footer }),
      blocks: [
        ...head('Profit & Loss Account', 'From {{ledger.from | date}} to {{ledger.to | date}}'),
        { id: id(), type: 'table', source: 'ledgerRows', zebra: true, columns: [
          { header: 'Side', value: '{{row.section}}', width: 14 }, { header: 'Group', value: '{{row.group}}', width: 24 },
          { header: 'Code', value: '{{row.code}}', width: 8 }, { header: 'Head', value: '{{row.head}}' }, amt('Amount', '{{row.amount}}', 18)] },
        { id: id(), type: 'fields', columns: 3, style: { background: '#f1f5f9' }, items: [
          { label: 'Total income', value: '{{ledger.incomeTotal | money}}' }, { label: 'Total expenditure', value: '{{ledger.expenditureTotal | money}}' },
          { label: 'Net profit for the year', value: '{{ledger.netProfit | money}}' }] },
        sign(),
      ],
    },
  },
  {
    code: 'STD_LEDGER_TRIAL_BALANCE', name: 'Trial balance', documentType: 'LEDGER_TRIAL_BALANCE',
    description: 'Debit and credit of every head, with totals that must agree.',
    layout: {
      page: page({ repeatHeader: '{{bank.name}} · Trial balance as on {{ledger.asOn | date}}', footer }),
      blocks: [
        ...head('Trial Balance', 'From {{ledger.from | date}} to {{ledger.asOn | date}}'),
        { id: id(), type: 'table', source: 'ledgerRows', zebra: true, columns: [
          { header: 'Code', value: '{{row.code}}', width: 8 }, { header: 'Head', value: '{{row.head}}' }, { header: 'Group', value: '{{row.group}}', width: 24 },
          amt('Debit', '{{row.debit}}'), amt('Credit', '{{row.credit}}')],
          totals: ['', 'Total', '', '{{ledger.totalDebit}}', '{{ledger.totalCredit}}'] },
        { id: id(), type: 'text', text: 'Difference: {{ledger.difference | money}}', style: { fontSize: 9, color: '#475569' } },
        sign(),
      ],
    },
  },
  {
    code: 'STD_LEDGER_DAY_BOOK', name: 'Day book', documentType: 'LEDGER_DAY_BOOK',
    description: 'Every entry of one day by ledger head, with the cash position.',
    layout: {
      page: page({ repeatHeader: '{{bank.name}} · Day book {{ledger.asOn | date}}', footer }),
      blocks: [
        ...head('Day Book', 'Date {{ledger.asOn | date}}'),
        { id: id(), type: 'fields', columns: 2, style: { background: '#f1f5f9' }, items: [
          { label: 'Opening cash', value: '{{ledger.cashOpening | money}}' }, { label: 'Cash received', value: '{{ledger.cashReceipts | money}}' },
          { label: 'Cash paid', value: '{{ledger.cashPayments | money}}' }, { label: 'Closing cash', value: '{{ledger.cashClosing | money}}' }] },
        { id: id(), type: 'table', source: 'ledgerRows', zebra: true, columns: [
          { header: 'Head', value: '{{row.group}}', width: 26 }, { header: 'Entry', value: '{{row.reference}}', width: 18 },
          { header: 'Particulars', value: '{{row.narration}}' }, amt('Debit', '{{row.debit}}'), amt('Credit', '{{row.credit}}')],
          totals: ['Total', '', '', '{{ledger.totalDebit}}', '{{ledger.totalCredit}}'], emptyText: 'Nothing was posted on this day.' },
        sign(),
      ],
    },
  },
  {
    code: 'STD_LEDGER_CASH_BANK', name: 'Cash & bank position', documentType: 'LEDGER_CASH_BANK',
    description: 'Cash in hand and the balance in each bank account.',
    layout: {
      page: page({ footer }),
      blocks: [
        ...head('Cash & Bank Position', 'As on {{ledger.asOn | date}}'),
        { id: id(), type: 'table', source: 'ledgerRows', zebra: true, columns: [
          { header: 'Kind', value: '{{row.section}}', width: 14 }, { header: 'Code', value: '{{row.code}}', width: 10 },
          { header: 'Head', value: '{{row.head}}' }, amt('Balance', '{{row.balance}}', 20)] },
        { id: id(), type: 'fields', columns: 2, style: { background: '#f1f5f9' }, items: [
          { label: 'Cash in hand', value: '{{ledger.cashClosing | money}}' }, { label: 'Balance in banks', value: '{{ledger.bankBalance | money}}' }] },
        sign(),
      ],
    },
  },
  {
    code: 'STD_LEDGER_CHART', name: 'Chart of accounts', documentType: 'LEDGER_CHART',
    description: 'Every ledger group and head with its code.',
    layout: {
      page: page({ repeatHeader: '{{bank.name}} · Chart of accounts', footer }),
      blocks: [
        ...head('Chart of Accounts', 'As on {{ledger.asOn | date}} · {{ledger.count}} heads'),
        { id: id(), type: 'table', source: 'ledgerRows', zebra: true, columns: [
          { header: 'Type', value: '{{row.section}}', width: 16 }, { header: 'Group', value: '{{row.group}}', width: 28 },
          { header: 'Code', value: '{{row.code}}', width: 8 }, { header: 'Head', value: '{{row.head}}' }, { header: 'Note', value: '{{row.status}}', width: 16 }] },
      ],
    },
  },
  {
    code: 'STD_LEDGER_ADJUSTMENTS', name: 'Adjustment register', documentType: 'LEDGER_ADJUSTMENTS',
    description: 'Every year-end adjustment of a financial year with its reason and decision.',
    layout: {
      page: page({ orientation: 'landscape', repeatHeader: '{{bank.name}} · Adjustment register FY {{ledger.financialYear}}', footer }),
      blocks: [
        ...head('Adjustment Register', 'FY {{ledger.financialYear}} · {{ledger.count}} adjustments'),
        { id: id(), type: 'table', source: 'ledgerRows', zebra: true, columns: [
          { header: 'No.', value: '{{row.reference}}', width: 15 }, { header: 'What', value: '{{row.section}}', width: 9 },
          { header: 'Date', value: '{{row.date | date}}', width: 11 }, { header: 'Particulars', value: '{{row.narration}}' },
          amt('Amount', '{{row.amount}}', 13), { header: 'Status', value: '{{row.status}}', width: 11 }, { header: 'By', value: '{{row.by}}', width: 14 }],
          emptyText: 'No adjustments in this year.' },
        sign(),
      ],
    },
  },
  {
    code: 'STD_LEDGER_SCHEDULES', name: 'Schedule summary', documentType: 'LEDGER_SCHEDULES',
    description: 'Every control head: member accounts, their total, the ledger balance and whether they agree.',
    layout: {
      page: page({ repeatHeader: '{{bank.name}} · Schedule summary', footer }),
      blocks: [
        ...head('Schedule Summary', 'As on {{ledger.asOn | date}} · {{ledger.count}} heads'),
        { id: id(), type: 'table', source: 'ledgerRows', zebra: true, columns: [
          { header: 'Code', value: '{{row.code}}', width: 7 }, { header: 'Head', value: '{{row.head}}' },
          { header: 'Accounts', value: '{{row.count}}', align: 'right', width: 9 },
          amt('Member total', '{{row.amount}}', 15), amt('Ledger', '{{row.balance}}', 15), amt('Difference', '{{row.difference}}', 12),
          { header: 'Status', value: '{{row.status}}', width: 12 }],
          emptyText: 'No control head has member accounts yet.' },
        { id: id(), type: 'fields', columns: 2, style: { background: '#f1f5f9' }, items: [
          { label: 'Total of member accounts', value: '{{ledger.memberTotal | money}}' }, { label: 'Ledger balance', value: '{{ledger.ledgerBalance | money}}' },
          { label: 'Heads that do not agree', value: '{{ledger.breaks}}' }] },
        sign(),
      ],
    },
  },
  {
    code: 'STD_LEDGER_SCHEDULE_HEAD', name: 'Schedule of one head', documentType: 'LEDGER_SCHEDULE_HEAD',
    description: 'Every member account under one ledger head with its balance, proving the head’s balance.',
    layout: {
      page: page({ repeatHeader: '{{bank.name}} · Schedule of {{ledger.head}}', footer }),
      blocks: [
        ...head('Schedule of {{ledger.head}}', 'As on {{ledger.asOn | date}} · {{ledger.count}} accounts'),
        { id: id(), type: 'table', source: 'ledgerRows', zebra: true, columns: [
          { header: 'No.', value: '{{row.serial}}', width: 6 }, { header: 'Account', value: '{{row.reference}}', width: 15 },
          { header: 'Member', value: '{{row.narration}}' }, { header: 'Branch', value: '{{row.group}}', width: 16 },
          amt('Balance', '{{row.amount}}', 16)],
          totals: ['', '', 'Total', '', '{{ledger.memberTotal}}'],
          emptyText: 'No member account has a balance under this head.' },
        { id: id(), type: 'fields', columns: 2, style: { background: '#f1f5f9' }, items: [
          { label: 'Ledger balance', value: '{{ledger.ledgerBalance | money}}' }, { label: 'Difference', value: '{{ledger.difference | money}}' }] },
        sign(),
      ],
    },
  },
  {
    code: 'STD_LEDGER_RECONCILIATION', name: 'Reconciliation', documentType: 'LEDGER_RECONCILIATION',
    description: 'Each control head’s ledger balance against the member accounts beneath it, and where they disagree.',
    layout: {
      page: page({ repeatHeader: '{{bank.name}} · Reconciliation', footer }),
      blocks: [
        ...head('Reconciliation', 'As on {{ledger.asOn | date}} · {{ledger.breaks}} heads do not agree'),
        { id: id(), type: 'table', source: 'ledgerRows', zebra: true, columns: [
          { header: 'Code', value: '{{row.code}}', width: 7 }, { header: 'Head', value: '{{row.head}}' },
          { header: 'Accounts', value: '{{row.count}}', align: 'right', width: 9 },
          amt('Ledger', '{{row.balance}}', 15), amt('Member accounts', '{{row.amount}}', 15), amt('Difference', '{{row.difference}}', 12),
          { header: 'Status', value: '{{row.status}}', width: 12 }],
          emptyText: 'There are no control heads to check.' },
        { id: id(), type: 'fields', columns: 2, style: { background: '#f1f5f9' }, items: [
          { label: 'Ledger balance', value: '{{ledger.ledgerBalance | money}}' }, { label: 'Total of member accounts', value: '{{ledger.memberTotal | money}}' },
          { label: 'Heads that do not agree', value: '{{ledger.breaks}}' }, { label: 'Total difference', value: '{{ledger.difference | money}}' }] },
        sign(),
      ],
    },
  },
  {
    code: 'STD_LEDGER_VOUCHERS', name: 'Voucher approvals', documentType: 'LEDGER_VOUCHERS',
    description: 'Hand-entered vouchers by approval status, with who raised and who decided them.',
    layout: {
      page: page({ orientation: 'landscape', repeatHeader: '{{bank.name}} · Voucher approvals · {{ledger.status}}', footer }),
      blocks: [
        ...head('Voucher Approvals', '{{ledger.status}} · {{ledger.count}} vouchers · as on {{ledger.asOn | date}}'),
        { id: id(), type: 'table', source: 'ledgerRows', zebra: true, columns: [
          { header: 'No.', value: '{{row.reference}}', width: 14 }, { header: 'Date', value: '{{row.date | date}}', width: 10 },
          { header: 'Type', value: '{{row.section}}', width: 9 }, { header: 'Particulars', value: '{{row.narration}}' },
          amt('Amount', '{{row.amount}}', 12), { header: 'Status', value: '{{row.status}}', width: 12 },
          { header: 'Raised by', value: '{{row.by}}', width: 12 }, { header: 'Decided by', value: '{{row.head}}', width: 12 }],
          totals: ['', '', '', 'Total', '{{ledger.totalDebit}}', '', '', ''],
          emptyText: 'No vouchers with this status.' },
        sign(),
      ],
    },
  },
  {
    code: 'STD_LEDGER_PERIODS', name: 'Closing register', documentType: 'LEDGER_PERIODS',
    description: 'Every day, month and year the books were closed or reopened, with the result and who did it.',
    layout: {
      page: page({ repeatHeader: '{{bank.name}} · Closing register', footer }),
      blocks: [
        ...head('Closing Register', 'Books closed up to {{ledger.lockedUpTo | date}}'),
        { id: id(), type: 'table', source: 'ledgerRows', zebra: true, columns: [
          { header: 'Period', value: '{{row.section}}', width: 9 }, { header: 'From – to', value: '{{row.reference}}', width: 24 },
          amt('Net profit', '{{row.amount}}', 14), { header: 'Status', value: '{{row.status}}', width: 12 },
          { header: 'By', value: '{{row.by}}', width: 14 }, { header: 'Note', value: '{{row.narration}}' }],
          emptyText: 'The books have not been closed yet.' },
        sign(),
      ],
    },
  },
];

export const LEDGER_NAMES: Record<string, { kn: [string, string]; hi: [string, string] }> = {
  STD_LEDGER_BALANCE_SHEET: { kn: ['ಆಸ್ತಿ-ಜವಾಬ್ದಾರಿ ಪಟ್ಟಿ', 'ಒಂದು ದಿನಾಂಕದಂದು ಶೀರ್ಷಿಕೆವಾರು ಜವಾಬ್ದಾರಿಗಳು ಮತ್ತು ಆಸ್ತಿಗಳು, ವರ್ಷದ ಲಾಭದೊಂದಿಗೆ.'], hi: ['तुलन पत्र', 'किसी तारीख को शीर्षवार देनदारियाँ और परिसंपत्तियाँ, वर्ष के लाभ सहित।'] },
  STD_LEDGER_PROFIT_LOSS: { kn: ['ಲಾಭ-ನಷ್ಟ', 'ಒಂದು ಅವಧಿಯ ಶೀರ್ಷಿಕೆವಾರು ಆದಾಯ ಮತ್ತು ವೆಚ್ಚ, ನಿವ್ವಳ ಲಾಭದೊಂದಿಗೆ.'], hi: ['लाभ-हानि', 'किसी अवधि की शीर्षवार आय और व्यय, शुद्ध लाभ सहित।'] },
  STD_LEDGER_TRIAL_BALANCE: { kn: ['ತಾಳೆ ಪಟ್ಟಿ', 'ಪ್ರತಿ ಶೀರ್ಷಿಕೆಯ ಡೆಬಿಟ್ ಮತ್ತು ಕ್ರೆಡಿಟ್, ತಾಳೆಯಾಗಬೇಕಾದ ಒಟ್ಟುಗಳೊಂದಿಗೆ.'], hi: ['तलपट', 'हर शीर्ष का नामे और जमा, मिलने वाले योग सहित।'] },
  STD_LEDGER_DAY_BOOK: { kn: ['ದಿನಚರಿ ಪುಸ್ತಕ', 'ಒಂದು ದಿನದ ಪ್ರತಿ ನಮೂದು ಶೀರ್ಷಿಕೆವಾರು, ನಗದು ಸ್ಥಿತಿಯೊಂದಿಗೆ.'], hi: ['रोकड़ बही', 'एक दिन की हर प्रविष्टि शीर्षवार, नकद स्थिति सहित।'] },
  STD_LEDGER_CASH_BANK: { kn: ['ನಗದು ಮತ್ತು ಬ್ಯಾಂಕ್ ಸ್ಥಿತಿ', 'ಕೈಯಲ್ಲಿನ ನಗದು ಮತ್ತು ಪ್ರತಿ ಬ್ಯಾಂಕ್ ಖಾತೆಯ ಬಾಕಿ.'], hi: ['नकद और बैंक स्थिति', 'हाथ में नकद और हर बैंक खाते का शेष।'] },
  STD_LEDGER_CHART: { kn: ['ಖಾತೆಗಳ ಪಟ್ಟಿ', 'ಪ್ರತಿ ಲೆಡ್ಜರ್ ಗುಂಪು ಮತ್ತು ಶೀರ್ಷಿಕೆ ಅದರ ಕೋಡ್‌ನೊಂದಿಗೆ.'], hi: ['खातों का चार्ट', 'हर खाता समूह और शीर्ष उसके कोड सहित।'] },
  STD_LEDGER_ADJUSTMENTS: { kn: ['ಹೊಂದಾಣಿಕೆ ದಾಖಲೆ', 'ಆರ್ಥಿಕ ವರ್ಷದ ಪ್ರತಿ ವರ್ಷಾಂತ್ಯ ಹೊಂದಾಣಿಕೆ, ಕಾರಣ ಮತ್ತು ನಿರ್ಧಾರದೊಂದಿಗೆ.'], hi: ['समायोजन रजिस्टर', 'वित्तीय वर्ष का हर वर्ष-अंत समायोजन, कारण और निर्णय सहित।'] },
  STD_LEDGER_SCHEDULES: { kn: ['ಅನುಸೂಚಿ ಸಾರಾಂಶ', 'ಪ್ರತಿ ನಿಯಂತ್ರಣ ಶೀರ್ಷಿಕೆ: ಸದಸ್ಯರ ಖಾತೆಗಳು, ಅವುಗಳ ಒಟ್ಟು, ಲೆಡ್ಜರ್ ಬಾಕಿ ಮತ್ತು ತಾಳೆ.'], hi: ['अनुसूची सारांश', 'हर नियंत्रण शीर्ष: सदस्य खाते, उनका योग, खाता बही शेष और मिलान।'] },
  STD_LEDGER_SCHEDULE_HEAD: { kn: ['ಒಂದು ಶೀರ್ಷಿಕೆಯ ಅನುಸೂಚಿ', 'ಒಂದು ಲೆಡ್ಜರ್ ಶೀರ್ಷಿಕೆಯ ಕೆಳಗಿನ ಪ್ರತಿ ಸದಸ್ಯರ ಖಾತೆ ಮತ್ತು ಬಾಕಿ.'], hi: ['एक शीर्ष की अनुसूची', 'एक खाता शीर्ष के अंतर्गत हर सदस्य खाता और उसका शेष।'] },
  STD_LEDGER_RECONCILIATION: { kn: ['ತಾಳೆ ಪರಿಶೀಲನೆ', 'ಪ್ರತಿ ನಿಯಂತ್ರಣ ಶೀರ್ಷಿಕೆಯ ಲೆಡ್ಜರ್ ಬಾಕಿ ಮತ್ತು ಸದಸ್ಯರ ಖಾತೆಗಳ ಹೋಲಿಕೆ.'], hi: ['मिलान', 'हर नियंत्रण शीर्ष का खाता बही शेष और सदस्य खातों की तुलना।'] },
  STD_LEDGER_VOUCHERS: { kn: ['ವೋಚರ್ ಅನುಮೋದನೆಗಳು', 'ಕೈಯಾರೆ ನಮೂದಿಸಿದ ವೋಚರ್‌ಗಳು ಅನುಮೋದನೆ ಸ್ಥಿತಿಯಂತೆ, ಯಾರು ಎತ್ತಿದರು ಮತ್ತು ನಿರ್ಧರಿಸಿದರು.'], hi: ['वाउचर अनुमोदन', 'हाथ से दर्ज वाउचर अनुमोदन स्थिति के अनुसार, किसने बनाया और किसने तय किया।'] },
  STD_LEDGER_PERIODS: { kn: ['ಮುಕ್ತಾಯ ದಾಖಲೆ', 'ಪುಸ್ತಕಗಳನ್ನು ಮುಚ್ಚಿದ ಅಥವಾ ಮತ್ತೆ ತೆರೆದ ಪ್ರತಿ ದಿನ, ತಿಂಗಳು ಮತ್ತು ವರ್ಷ.'], hi: ['समापन रजिस्टर', 'हर दिन, माह और वर्ष जब खाते बंद किए गए या फिर खोले गए।'] },
};

export const LEDGER_KN: Record<string, string> = {
  [footer]: '{{document.generatedAt}} ರಂದು {{document.generatedBy}} ಮುದ್ರಿಸಿದ್ದು. ಇದು ಕಂಪ್ಯೂಟರ್‌ನಿಂದ ತಯಾರಾದ ವಿವರಣೆ.',
  'Accountant': 'ಲೆಕ್ಕಿಗರು', 'Branch Manager': 'ಶಾಖಾ ವ್ಯವಸ್ಥಾಪಕರು', 'Auditor': 'ಲೆಕ್ಕಪರಿಶೋಧಕರು',
  '{{bank.name}} · Balance sheet as on {{ledger.asOn | date}}': '{{bank.name}} · {{ledger.asOn | date}} ರಂದು ಆಸ್ತಿ-ಜವಾಬ್ದಾರಿ ಪಟ್ಟಿ',
  'Balance Sheet': 'ಆಸ್ತಿ-ಜವಾಬ್ದಾರಿ ಪಟ್ಟಿ', 'As on {{ledger.asOn | date}} · FY {{ledger.financialYear}}': '{{ledger.asOn | date}} ರಂದು · ಆ.ವ. {{ledger.financialYear}}',
  'Side': 'ಬದಿ', 'Group': 'ಗುಂಪು', 'Code': 'ಕೋಡ್', 'Head': 'ಶೀರ್ಷಿಕೆ', 'Amount': 'ಮೊತ್ತ',
  'Total liabilities': 'ಒಟ್ಟು ಜವಾಬ್ದಾರಿಗಳು', 'Total assets': 'ಒಟ್ಟು ಆಸ್ತಿಗಳು', 'Net profit for the year': 'ವರ್ಷದ ನಿವ್ವಳ ಲಾಭ', 'Difference': 'ವ್ಯತ್ಯಾಸ',
  '{{bank.name}} · Profit & loss {{ledger.from | date}} to {{ledger.to | date}}': '{{bank.name}} · ಲಾಭ-ನಷ್ಟ {{ledger.from | date}} ರಿಂದ {{ledger.to | date}}',
  'Profit & Loss Account': 'ಲಾಭ-ನಷ್ಟ ಖಾತೆ', 'From {{ledger.from | date}} to {{ledger.to | date}}': '{{ledger.from | date}} ರಿಂದ {{ledger.to | date}} ವರೆಗೆ',
  'Total income': 'ಒಟ್ಟು ಆದಾಯ', 'Total expenditure': 'ಒಟ್ಟು ವೆಚ್ಚ',
  '{{bank.name}} · Trial balance as on {{ledger.asOn | date}}': '{{bank.name}} · {{ledger.asOn | date}} ರಂದು ತಾಳೆ ಪಟ್ಟಿ',
  'Trial Balance': 'ತಾಳೆ ಪಟ್ಟಿ', 'From {{ledger.from | date}} to {{ledger.asOn | date}}': '{{ledger.from | date}} ರಿಂದ {{ledger.asOn | date}} ವರೆಗೆ',
  'Debit': 'ಡೆಬಿಟ್', 'Credit': 'ಕ್ರೆಡಿಟ್', 'Total': 'ಒಟ್ಟು', 'Difference: {{ledger.difference | money}}': 'ವ್ಯತ್ಯಾಸ: {{ledger.difference | money}}',
  '{{bank.name}} · Day book {{ledger.asOn | date}}': '{{bank.name}} · ದಿನಚರಿ ಪುಸ್ತಕ {{ledger.asOn | date}}',
  'Day Book': 'ದಿನಚರಿ ಪುಸ್ತಕ', 'Date {{ledger.asOn | date}}': 'ದಿನಾಂಕ {{ledger.asOn | date}}',
  'Opening cash': 'ಆರಂಭಿಕ ನಗದು', 'Cash received': 'ಬಂದ ನಗದು', 'Cash paid': 'ಕೊಟ್ಟ ನಗದು', 'Closing cash': 'ಅಂತಿಮ ನಗದು',
  'Entry': 'ನಮೂದು', 'Particulars': 'ವಿವರ', 'Nothing was posted on this day.': 'ಈ ದಿನ ಯಾವುದೇ ನಮೂದು ಇಲ್ಲ.',
  'Cash & Bank Position': 'ನಗದು ಮತ್ತು ಬ್ಯಾಂಕ್ ಸ್ಥಿತಿ', 'As on {{ledger.asOn | date}}': '{{ledger.asOn | date}} ರಂದು',
  'Kind': 'ವಿಧ', 'Balance': 'ಬಾಕಿ', 'Cash in hand': 'ಕೈಯಲ್ಲಿನ ನಗದು', 'Balance in banks': 'ಬ್ಯಾಂಕುಗಳಲ್ಲಿನ ಬಾಕಿ',
  '{{bank.name}} · Chart of accounts': '{{bank.name}} · ಖಾತೆಗಳ ಪಟ್ಟಿ', 'Chart of Accounts': 'ಖಾತೆಗಳ ಪಟ್ಟಿ',
  'As on {{ledger.asOn | date}} · {{ledger.count}} heads': '{{ledger.asOn | date}} ರಂದು · {{ledger.count}} ಶೀರ್ಷಿಕೆಗಳು',
  'Type': 'ವಿಧ', 'Note': 'ಟಿಪ್ಪಣಿ',
  '{{bank.name}} · Adjustment register FY {{ledger.financialYear}}': '{{bank.name}} · ಹೊಂದಾಣಿಕೆ ದಾಖಲೆ ಆ.ವ. {{ledger.financialYear}}',
  'Adjustment Register': 'ಹೊಂದಾಣಿಕೆ ದಾಖಲೆ', 'FY {{ledger.financialYear}} · {{ledger.count}} adjustments': 'ಆ.ವ. {{ledger.financialYear}} · {{ledger.count}} ಹೊಂದಾಣಿಕೆಗಳು',
  'No.': 'ಸಂ.', 'What': 'ಏನು', 'Date': 'ದಿನಾಂಕ', 'Status': 'ಸ್ಥಿತಿ', 'By': 'ಯಾರು', 'No adjustments in this year.': 'ಈ ವರ್ಷ ಯಾವುದೇ ಹೊಂದಾಣಿಕೆ ಇಲ್ಲ.',
  '{{bank.name}} · Schedule summary': '{{bank.name}} · ಅನುಸೂಚಿ ಸಾರಾಂಶ', 'Schedule Summary': 'ಅನುಸೂಚಿ ಸಾರಾಂಶ',
  'Accounts': 'ಖಾತೆಗಳು', 'Member total': 'ಸದಸ್ಯರ ಒಟ್ಟು', 'Ledger': 'ಲೆಡ್ಜರ್', 'No control head has member accounts yet.': 'ಯಾವುದೇ ನಿಯಂತ್ರಣ ಶೀರ್ಷಿಕೆಯಲ್ಲಿ ಇನ್ನೂ ಸದಸ್ಯರ ಖಾತೆಗಳಿಲ್ಲ.',
  'Total of member accounts': 'ಸದಸ್ಯರ ಖಾತೆಗಳ ಒಟ್ಟು', 'Ledger balance': 'ಲೆಡ್ಜರ್ ಬಾಕಿ', 'Heads that do not agree': 'ತಾಳೆಯಾಗದ ಶೀರ್ಷಿಕೆಗಳು',
  '{{bank.name}} · Schedule of {{ledger.head}}': '{{bank.name}} · {{ledger.head}} ಅನುಸೂಚಿ', 'Schedule of {{ledger.head}}': '{{ledger.head}} ಅನುಸೂಚಿ',
  'As on {{ledger.asOn | date}} · {{ledger.count}} accounts': '{{ledger.asOn | date}} ರಂದು · {{ledger.count}} ಖಾತೆಗಳು',
  'Account': 'ಖಾತೆ', 'Member': 'ಸದಸ್ಯರು', 'Branch': 'ಶಾಖೆ', 'No member account has a balance under this head.': 'ಈ ಶೀರ್ಷಿಕೆಯಲ್ಲಿ ಯಾವುದೇ ಸದಸ್ಯರ ಖಾತೆಗೆ ಬಾಕಿ ಇಲ್ಲ.',
  '{{bank.name}} · Reconciliation': '{{bank.name}} · ತಾಳೆ ಪರಿಶೀಲನೆ', 'Reconciliation': 'ತಾಳೆ ಪರಿಶೀಲನೆ',
  'As on {{ledger.asOn | date}} · {{ledger.breaks}} heads do not agree': '{{ledger.asOn | date}} ರಂದು · {{ledger.breaks}} ಶೀರ್ಷಿಕೆಗಳು ತಾಳೆಯಾಗಿಲ್ಲ',
  'Member accounts': 'ಸದಸ್ಯರ ಖಾತೆಗಳು', 'There are no control heads to check.': 'ಪರಿಶೀಲಿಸಲು ಯಾವುದೇ ನಿಯಂತ್ರಣ ಶೀರ್ಷಿಕೆ ಇಲ್ಲ.', 'Total difference': 'ಒಟ್ಟು ವ್ಯತ್ಯಾಸ',
  '{{bank.name}} · Voucher approvals · {{ledger.status}}': '{{bank.name}} · ವೋಚರ್ ಅನುಮೋದನೆಗಳು · {{ledger.status}}', 'Voucher Approvals': 'ವೋಚರ್ ಅನುಮೋದನೆಗಳು',
  '{{ledger.status}} · {{ledger.count}} vouchers · as on {{ledger.asOn | date}}': '{{ledger.status}} · {{ledger.count}} ವೋಚರ್‌ಗಳು · {{ledger.asOn | date}} ರಂದು',
  'Raised by': 'ಎತ್ತಿದವರು', 'Decided by': 'ನಿರ್ಧರಿಸಿದವರು', 'No vouchers with this status.': 'ಈ ಸ್ಥಿತಿಯ ಯಾವುದೇ ವೋಚರ್ ಇಲ್ಲ.',
  '{{bank.name}} · Closing register': '{{bank.name}} · ಮುಕ್ತಾಯ ದಾಖಲೆ', 'Closing Register': 'ಮುಕ್ತಾಯ ದಾಖಲೆ',
  'Books closed up to {{ledger.lockedUpTo | date}}': '{{ledger.lockedUpTo | date}} ವರೆಗೆ ಪುಸ್ತಕಗಳನ್ನು ಮುಚ್ಚಲಾಗಿದೆ',
  'Period': 'ಅವಧಿ', 'From – to': 'ಇಂದ – ವರೆಗೆ', 'Net profit': 'ನಿವ್ವಳ ಲಾಭ', 'The books have not been closed yet.': 'ಪುಸ್ತಕಗಳನ್ನು ಇನ್ನೂ ಮುಚ್ಚಿಲ್ಲ.',
};

export const LEDGER_HI: Record<string, string> = {
  [footer]: '{{document.generatedAt}} को {{document.generatedBy}} द्वारा मुद्रित। यह कंप्यूटर से बना विवरण है।',
  'Accountant': 'लेखाकार', 'Branch Manager': 'शाखा प्रबंधक', 'Auditor': 'लेखा परीक्षक',
  '{{bank.name}} · Balance sheet as on {{ledger.asOn | date}}': '{{bank.name}} · {{ledger.asOn | date}} का तुलन पत्र',
  'Balance Sheet': 'तुलन पत्र', 'As on {{ledger.asOn | date}} · FY {{ledger.financialYear}}': '{{ledger.asOn | date}} को · वि.व. {{ledger.financialYear}}',
  'Side': 'पक्ष', 'Group': 'समूह', 'Code': 'कोड', 'Head': 'शीर्ष', 'Amount': 'राशि',
  'Total liabilities': 'कुल देनदारियाँ', 'Total assets': 'कुल परिसंपत्तियाँ', 'Net profit for the year': 'वर्ष का शुद्ध लाभ', 'Difference': 'अंतर',
  '{{bank.name}} · Profit & loss {{ledger.from | date}} to {{ledger.to | date}}': '{{bank.name}} · लाभ-हानि {{ledger.from | date}} से {{ledger.to | date}}',
  'Profit & Loss Account': 'लाभ-हानि खाता', 'From {{ledger.from | date}} to {{ledger.to | date}}': '{{ledger.from | date}} से {{ledger.to | date}} तक',
  'Total income': 'कुल आय', 'Total expenditure': 'कुल व्यय',
  '{{bank.name}} · Trial balance as on {{ledger.asOn | date}}': '{{bank.name}} · {{ledger.asOn | date}} का तलपट',
  'Trial Balance': 'तलपट', 'From {{ledger.from | date}} to {{ledger.asOn | date}}': '{{ledger.from | date}} से {{ledger.asOn | date}} तक',
  'Debit': 'नामे', 'Credit': 'जमा', 'Total': 'कुल', 'Difference: {{ledger.difference | money}}': 'अंतर: {{ledger.difference | money}}',
  '{{bank.name}} · Day book {{ledger.asOn | date}}': '{{bank.name}} · रोकड़ बही {{ledger.asOn | date}}',
  'Day Book': 'रोकड़ बही', 'Date {{ledger.asOn | date}}': 'तारीख {{ledger.asOn | date}}',
  'Opening cash': 'प्रारंभिक नकद', 'Cash received': 'प्राप्त नकद', 'Cash paid': 'दिया गया नकद', 'Closing cash': 'अंतिम नकद',
  'Entry': 'प्रविष्टि', 'Particulars': 'विवरण', 'Nothing was posted on this day.': 'इस दिन कोई प्रविष्टि नहीं हुई।',
  'Cash & Bank Position': 'नकद और बैंक स्थिति', 'As on {{ledger.asOn | date}}': '{{ledger.asOn | date}} को',
  'Kind': 'प्रकार', 'Balance': 'शेष', 'Cash in hand': 'हाथ में नकद', 'Balance in banks': 'बैंकों में शेष',
  '{{bank.name}} · Chart of accounts': '{{bank.name}} · खातों का चार्ट', 'Chart of Accounts': 'खातों का चार्ट',
  'As on {{ledger.asOn | date}} · {{ledger.count}} heads': '{{ledger.asOn | date}} को · {{ledger.count}} शीर्ष',
  'Type': 'प्रकार', 'Note': 'टिप्पणी',
  '{{bank.name}} · Adjustment register FY {{ledger.financialYear}}': '{{bank.name}} · समायोजन रजिस्टर वि.व. {{ledger.financialYear}}',
  'Adjustment Register': 'समायोजन रजिस्टर', 'FY {{ledger.financialYear}} · {{ledger.count}} adjustments': 'वि.व. {{ledger.financialYear}} · {{ledger.count}} समायोजन',
  'No.': 'सं.', 'What': 'क्या', 'Date': 'तारीख', 'Status': 'स्थिति', 'By': 'किसने', 'No adjustments in this year.': 'इस वर्ष कोई समायोजन नहीं।',
  '{{bank.name}} · Schedule summary': '{{bank.name}} · अनुसूची सारांश', 'Schedule Summary': 'अनुसूची सारांश',
  'Accounts': 'खाते', 'Member total': 'सदस्यों का योग', 'Ledger': 'खाता बही', 'No control head has member accounts yet.': 'अभी किसी नियंत्रण शीर्ष में सदस्य खाते नहीं हैं।',
  'Total of member accounts': 'सदस्य खातों का योग', 'Ledger balance': 'खाता बही शेष', 'Heads that do not agree': 'मेल न खाने वाले शीर्ष',
  '{{bank.name}} · Schedule of {{ledger.head}}': '{{bank.name}} · {{ledger.head}} की अनुसूची', 'Schedule of {{ledger.head}}': '{{ledger.head}} की अनुसूची',
  'As on {{ledger.asOn | date}} · {{ledger.count}} accounts': '{{ledger.asOn | date}} को · {{ledger.count}} खाते',
  'Account': 'खाता', 'Member': 'सदस्य', 'Branch': 'शाखा', 'No member account has a balance under this head.': 'इस शीर्ष में किसी सदस्य खाते में शेष नहीं है।',
  '{{bank.name}} · Reconciliation': '{{bank.name}} · मिलान', 'Reconciliation': 'मिलान',
  'As on {{ledger.asOn | date}} · {{ledger.breaks}} heads do not agree': '{{ledger.asOn | date}} को · {{ledger.breaks}} शीर्ष मेल नहीं खाते',
  'Member accounts': 'सदस्य खाते', 'There are no control heads to check.': 'जाँचने के लिए कोई नियंत्रण शीर्ष नहीं है।', 'Total difference': 'कुल अंतर',
  '{{bank.name}} · Voucher approvals · {{ledger.status}}': '{{bank.name}} · वाउचर अनुमोदन · {{ledger.status}}', 'Voucher Approvals': 'वाउचर अनुमोदन',
  '{{ledger.status}} · {{ledger.count}} vouchers · as on {{ledger.asOn | date}}': '{{ledger.status}} · {{ledger.count}} वाउचर · {{ledger.asOn | date}} को',
  'Raised by': 'किसने बनाया', 'Decided by': 'किसने तय किया', 'No vouchers with this status.': 'इस स्थिति का कोई वाउचर नहीं।',
  '{{bank.name}} · Closing register': '{{bank.name}} · समापन रजिस्टर', 'Closing Register': 'समापन रजिस्टर',
  'Books closed up to {{ledger.lockedUpTo | date}}': '{{ledger.lockedUpTo | date}} तक खाते बंद',
  'Period': 'अवधि', 'From – to': 'से – तक', 'Net profit': 'शुद्ध लाभ', 'The books have not been closed yet.': 'खाते अभी बंद नहीं हुए हैं।',
};
