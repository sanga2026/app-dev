import PDFDocument from 'pdfkit';
import { TransactionEntity } from './entities/transaction.entity';
import { AccountEntity, AccountType } from './entities/account.entity';
import { CustomerEntity } from '../customers/entities/customer.entity';
import { BranchEntity } from '../branches/entities/branch.entity';
import { BankEntity } from '../banks/entities/bank.entity';
import { CsvColumn, toCsv } from '../../common/utils/csv-export.util';
import type { PdfColumn } from '../document-templates/table-pdf';

// Real banks only ever issue a passbook for a "running" deposit/current-type
// account a customer transacts on day to day — never for a Fixed Deposit
// (gets a deposit receipt) or any loan (gets a loan statement/repayment
// schedule). A Statement, by contrast, is available for every account type.
// Kept here (report-only concern) rather than alongside
// INTEREST_BEARING_ACCOUNT_TYPES/RENEWABLE_DEPOSIT_TYPES in
// deposit-interest.util.ts since "can this be printed as a passbook" is an
// unrelated axis from "does this earn interest" — CURRENT/CASH_CREDIT/
// OVERDRAFT are passbook-eligible but never interest-bearing, and
// FIXED_DEPOSIT is interest-bearing but never passbook-eligible.
export const PASSBOOK_ELIGIBLE_ACCOUNT_TYPES: AccountType[] = [
  AccountType.SAVINGS,
  AccountType.SAVINGS_BASIC,
  AccountType.NRE_SAVINGS,
  AccountType.NRO_SAVINGS,
  AccountType.CURRENT,
  AccountType.RECURRING_DEPOSIT,
  AccountType.CASH_CREDIT,
  AccountType.OVERDRAFT,
];

function fmtDate(d: Date | string | null | undefined): string {
  if (!d) return '';
  const date = new Date(d);
  return date.toLocaleDateString('en-IN', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
  });
}

function fmtDateTime(d: Date | string | null | undefined): string {
  if (!d) return '';
  const date = new Date(d);
  return date.toLocaleString('en-IN', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

// Indian digit-grouping (1,23,456.78) via the 'en-IN' locale — matches how
// every real Indian bank statement formats amounts, not the plain
// thousands-grouping toFixed()/toLocaleString('en-US') would produce.
function fmtAmount(n: number | null | undefined): string {
  return Number(n ?? 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function fullName(c: {
  firstName: string;
  lastName: string;
  title?: string | null;
}): string {
  return [c.title, c.firstName, c.lastName].filter(Boolean).join(' ');
}

function addressLines(entity: {
  addressLine1?: string | null;
  addressLine2?: string | null;
  city?: string | null;
  state?: string | null;
  postalCode?: string | null;
  pinCode?: string | null;
}): string[] {
  const lines: string[] = [];
  if (entity.addressLine1) lines.push(entity.addressLine1);
  if (entity.addressLine2) lines.push(entity.addressLine2);
  const pin = entity.postalCode ?? entity.pinCode;
  const cityLine = [entity.city, entity.state, pin].filter(Boolean).join(', ');
  if (cityLine) lines.push(cityLine);
  return lines;
}

// Columns shared by every transaction CSV export — relation columns
// (account/customer/branch/bank) degrade to '' when the row wasn't fetched
// with that join, so the same column list works whether or not a given
// scope's query populated it.
export function transactionCsvColumns(
  opts: {
    includeAccount?: boolean;
    includeCustomer?: boolean;
    includeBranch?: boolean;
    includeBank?: boolean;
  } = {},
): CsvColumn<TransactionEntity>[] {
  const columns: CsvColumn<TransactionEntity>[] = [];
  if (opts.includeBank)
    columns.push({
      header: 'Bank',
      value: (t) => (t as any).account?.bank?.name,
    });
  if (opts.includeBranch)
    columns.push({
      header: 'Branch',
      value: (t) => (t as any).account?.branch?.name,
    });
  if (opts.includeAccount)
    columns.push({
      header: 'Account Number',
      value: (t) => (t as any).account?.accountNumber,
    });
  if (opts.includeCustomer)
    columns.push({
      header: 'Customer Name',
      value: (t) => {
        const c = (t as any).account?.customer;
        return c ? `${c.firstName} ${c.lastName}` : '';
      },
    });
  columns.push(
    { header: 'Date', value: (t) => fmtDateTime(t.createdAt) },
    { header: 'Transaction No.', value: (t) => t.transactionNumber },
    { header: 'Type', value: (t) => t.type },
    { header: 'Channel', value: (t) => t.channel },
    { header: 'Amount', value: (t) => fmtAmount(t.amount) },
    {
      header: 'Running Balance',
      value: (t) => fmtAmount(t.runningBalanceSnapshot),
    },
    { header: 'Reference', value: (t) => t.reference },
    { header: 'Note', value: (t) => t.note },
  );
  return columns;
}

/** Same columns as the old CSV export, for the PDF list (amounts right-aligned). */
export function transactionPdfColumns(
  opts: {
    includeAccount?: boolean;
    includeCustomer?: boolean;
    includeBranch?: boolean;
    includeBank?: boolean;
  } = {},
): PdfColumn<TransactionEntity>[] {
  return transactionCsvColumns(opts).map((c) => ({
    header: c.header === 'Running Balance' ? 'Balance' : c.header,
    value: c.value,
    align: c.header === 'Amount' || c.header === 'Running Balance' ? 'right' : 'left',
    width: c.header === 'Note' || c.header === 'Customer Name' ? 1.4 : c.header === 'Type' || c.header === 'Channel' ? 0.8 : 1,
  }));
}

export function transactionsToCsv(
  rows: TransactionEntity[],
  opts: {
    includeAccount?: boolean;
    includeCustomer?: boolean;
    includeBranch?: boolean;
    includeBank?: boolean;
  } = {},
): string {
  return toCsv(rows, transactionCsvColumns(opts));
}

export type ReportType = 'STATEMENT' | 'PASSBOOK';

const PAGE_MARGIN = 40;
const PAGE_WIDTH = 595.28; // A4 points
const CONTENT_RIGHT = PAGE_WIDTH - PAGE_MARGIN;

// Renders a Statement or Passbook PDF straight to the given writable stream
// (the controller pipes this directly into the HTTP response) — laid out to
// match a real Indian bank's statement (SBI/HDFC-style): bank letterhead,
// boxed account-holder/account-info panels, a summary strip with opening/
// closing balance, a banded transaction table, and a page-numbered footer.
// pdfkit builds the document incrementally rather than in memory, so this
// doesn't buffer the whole file before sending.
export function renderAccountReportPdf(
  stream: NodeJS.WritableStream,
  data: {
    reportType: ReportType;
    bank: Pick<BankEntity, 'name'>;
    branch: Pick<
      BranchEntity,
      | 'name'
      | 'ifsc'
      | 'micrCode'
      | 'addressLine1'
      | 'addressLine2'
      | 'city'
      | 'state'
      | 'postalCode'
      | 'phone'
    >;
    customer: Pick<
      CustomerEntity,
      | 'firstName'
      | 'lastName'
      | 'title'
      | 'customerNumber'
      | 'addressLine1'
      | 'addressLine2'
      | 'city'
      | 'state'
      | 'pinCode'
    >;
    account: Pick<
      AccountEntity,
      | 'accountNumber'
      | 'accountType'
      | 'currency'
      | 'currentBalance'
      | 'openedAt'
      | 'ifscCode'
      | 'micrCode'
      | 'nomineeRegistered'
      | 'interestRate'
      | 'overdraftLimit'
    >;
    transactions: TransactionEntity[];
    dateFrom?: string;
    dateTo?: string;
  },
): void {
  const doc = new PDFDocument({
    size: 'A4',
    margin: PAGE_MARGIN,
    bufferPages: true,
  });
  doc.pipe(stream);

  // ── Letterhead ──
  doc
    .fontSize(17)
    .font('Helvetica-Bold')
    .fillColor('#1e293b')
    .text(data.bank.name, PAGE_MARGIN, PAGE_MARGIN, { width: 300 });

  const branchAddr = [data.branch.name, ...addressLines(data.branch)].filter(
    Boolean,
  );
  doc
    .fontSize(8)
    .font('Helvetica')
    .fillColor('#475569')
    .text(branchAddr.join('\n'), 320, PAGE_MARGIN, {
      width: CONTENT_RIGHT - 320,
      align: 'right',
    });

  doc.moveDown(1.4);
  const title =
    data.reportType === 'PASSBOOK'
      ? 'ACCOUNT PASSBOOK'
      : 'STATEMENT OF ACCOUNT';
  doc
    .fontSize(12)
    .font('Helvetica-Bold')
    .fillColor('#1e293b')
    .text(title, PAGE_MARGIN, doc.y, {
      width: CONTENT_RIGHT - PAGE_MARGIN,
      align: 'center',
    });
  doc.moveDown(0.6);
  doc
    .moveTo(PAGE_MARGIN, doc.y)
    .lineTo(CONTENT_RIGHT, doc.y)
    .strokeColor('#cbd5e1')
    .stroke();
  doc.moveDown(0.8);

  // ── Account holder / account information panels ──
  const infoTop = doc.y;
  const colWidth = (CONTENT_RIGHT - PAGE_MARGIN - 20) / 2;

  // Name + address + CIF only — matches a real SBI/HDFC statement letterhead;
  // phone/email are account-holder profile data, not something a formal
  // bank statement's header block actually shows.
  doc
    .fontSize(8)
    .font('Helvetica-Bold')
    .fillColor('#64748b')
    .text('ACCOUNT HOLDER', PAGE_MARGIN, infoTop);
  doc
    .font('Helvetica-Bold')
    .fontSize(9.5)
    .fillColor('#1e293b')
    .text(fullName(data.customer), PAGE_MARGIN, infoTop + 13, {
      width: colWidth,
    });
  let leftY = doc.y + 2;
  doc.font('Helvetica').fontSize(8.5).fillColor('#334155');
  const custAddr = addressLines(data.customer);
  if (custAddr.length) {
    doc.text(custAddr.join('\n'), PAGE_MARGIN, leftY, { width: colWidth });
    leftY = doc.y + 2;
  }
  doc.text(
    `CIF / Customer No.: ${data.customer.customerNumber}`,
    PAGE_MARGIN,
    leftY,
    { width: colWidth },
  );

  const rightX = PAGE_MARGIN + colWidth + 20;
  doc
    .fontSize(8)
    .font('Helvetica-Bold')
    .fillColor('#64748b')
    .text('ACCOUNT INFORMATION', rightX, infoTop);
  doc.font('Helvetica').fontSize(8.5).fillColor('#334155');
  const ifsc = data.account.ifscCode ?? data.branch.ifsc;
  const micr = data.account.micrCode ?? data.branch.micrCode;
  // Interest Rate + Drawing Power match fields a real SBI/HDFC statement
  // always shows (per the reference sample) — Drawing Power is mainly
  // meaningful for a CC/OD account (its sanctioned limit) but every real
  // statement shows it regardless, defaulting to 0.00 otherwise.
  const accountRows: [string, string][] = [
    ['Account Number', data.account.accountNumber],
    ['Account Type', data.account.accountType.replace(/_/g, ' ')],
    ['Branch', data.branch.name],
    ['IFSC Code', ifsc || '—'],
    ['MICR Code', micr || '—'],
    ['Currency', data.account.currency],
    [
      'Interest Rate (% p.a.)',
      data.account.interestRate
        ? Number(data.account.interestRate).toFixed(2)
        : '0.00',
    ],
    ['Drawing Power', fmtAmount(data.account.overdraftLimit)],
    ['Nomination Registered', data.account.nomineeRegistered ? 'Yes' : 'No'],
  ];
  let rowY = infoTop + 13;
  for (const [label, value] of accountRows) {
    doc
      .font('Helvetica')
      .fillColor('#64748b')
      .text(label, rightX, rowY, { width: 90, continued: false });
    doc
      .font('Helvetica-Bold')
      .fillColor('#1e293b')
      .text(value, rightX + 95, rowY, { width: colWidth - 95 });
    rowY += 13;
  }

  doc.y = Math.max(leftY + 14, rowY) + 6;

  // ── Summary strip ──
  const periodFrom = data.dateFrom
    ? fmtDate(data.dateFrom)
    : fmtDate(data.account.openedAt);
  const periodTo = data.dateTo
    ? fmtDate(new Date(new Date(data.dateTo).getTime() - 86400000))
    : fmtDate(new Date());
  const openingBalance =
    data.transactions.length > 0
      ? data.transactions[0].type === 'DEBIT'
        ? Number(data.transactions[0].runningBalanceSnapshot) +
          Number(data.transactions[0].amount)
        : Number(data.transactions[0].runningBalanceSnapshot) -
          Number(data.transactions[0].amount)
      : Number(data.account.currentBalance);
  const closingBalance =
    data.transactions.length > 0
      ? Number(
          data.transactions[data.transactions.length - 1]
            .runningBalanceSnapshot,
        )
      : Number(data.account.currentBalance);

  // A real physical passbook page has no such summary box at all — it's
  // just the account-holder/info panels above, then straight into the
  // ledger. Only a Statement (a formal, period-bound document) gets this
  // strip, matching the reference SBI statement's "Balance as on..." /
  // "Account Statement from X to Y" framing.
  if (data.reportType === 'STATEMENT') {
    const stripTop = doc.y;
    const stripHeight = 34;
    doc
      .rect(PAGE_MARGIN, stripTop, CONTENT_RIGHT - PAGE_MARGIN, stripHeight)
      .fill('#f1f5f9');
    const stripItems: [string, string][] = [
      ['Statement Period', `${periodFrom} to ${periodTo}`],
      [
        'Opening Balance',
        `${data.account.currency} ${fmtAmount(openingBalance)}`,
      ],
      [
        'Closing Balance',
        `${data.account.currency} ${fmtAmount(closingBalance)}`,
      ],
      ['Statement Date', fmtDateTime(new Date())],
    ];
    const stripColW = (CONTENT_RIGHT - PAGE_MARGIN) / stripItems.length;
    stripItems.forEach(([label, value], i) => {
      const x = PAGE_MARGIN + 10 + i * stripColW;
      doc
        .fontSize(7)
        .font('Helvetica')
        .fillColor('#64748b')
        .text(label.toUpperCase(), x, stripTop + 6, { width: stripColW - 15 });
      doc
        .fontSize(8.5)
        .font('Helvetica-Bold')
        .fillColor('#1e293b')
        .text(value, x, stripTop + 17, { width: stripColW - 15 });
    });
    doc.y = stripTop + stripHeight + 12;
  } else {
    doc.moveDown(0.5);
  }

  // ── Transaction table ── column edges sum exactly to CONTENT_RIGHT (555)
  // so the Balance column's right edge never clips off the printable page.
  // Separate Date/Value Date columns match the reference SBI statement —
  // they can legitimately differ (e.g. a cheque deposited on the 10th but
  // valued the 12th), so collapsing them into one column loses information
  // a real statement always shows. Ref/Cheque No. is widened to comfortably
  // fit this app's ~15-char generated transaction numbers without wrapping.
  const colX = {
    date: PAGE_MARGIN,
    valueDate: 85,
    ref: 130,
    desc: 215,
    debit: 355,
    credit: 410,
    balance: 465,
  };
  const colW = {
    date: 45,
    valueDate: 45,
    ref: 85,
    desc: 140,
    debit: 55,
    credit: 55,
    balance: CONTENT_RIGHT - 465,
  };
  const MIN_ROW_HEIGHT = 16;
  const CELL_FONT_SIZE = 7.3;

  function drawTableHeader(y: number) {
    doc.rect(PAGE_MARGIN, y, CONTENT_RIGHT - PAGE_MARGIN, 16).fill('#334155');
    doc.font('Helvetica-Bold').fontSize(7).fillColor('#ffffff');
    doc.text('DATE', colX.date + 3, y + 4.5, { width: colW.date });
    doc.text('VALUE DATE', colX.valueDate + 3, y + 4.5, {
      width: colW.valueDate,
    });
    doc.text('REF/CHEQUE NO.', colX.ref + 3, y + 4.5, { width: colW.ref });
    doc.text('PARTICULARS', colX.desc + 3, y + 4.5, { width: colW.desc });
    doc.text('DEBIT', colX.debit, y + 4.5, {
      width: colW.debit - 3,
      align: 'right',
    });
    doc.text('CREDIT', colX.credit, y + 4.5, {
      width: colW.credit - 3,
      align: 'right',
    });
    doc.text('BALANCE', colX.balance, y + 4.5, {
      width: colW.balance - 3,
      align: 'right',
    });
  }

  function pageBottomLimit() {
    return doc.page.height - PAGE_MARGIN - 24;
  }

  // A long reference number or narration can still legitimately wrap even
  // with the widened columns above (a manually-entered reference, an
  // unusually long note) — measuring each row's tallest wrapping cell and
  // sizing the row to fit it (rather than a fixed single-line height) is
  // what stops wrapped text from bleeding into the row below, instead of
  // just making the overlap less likely.
  function rowHeightFor(refText: string, descText: string): number {
    doc.fontSize(CELL_FONT_SIZE);
    const refH = doc.heightOfString(refText, { width: colW.ref - 3 });
    const descH = doc.heightOfString(descText, { width: colW.desc - 3 });
    return Math.max(MIN_ROW_HEIGHT, refH + 8, descH + 8);
  }

  drawTableHeader(doc.y);
  let y = doc.y + 16;
  let rowIndex = 0;

  // Opening Balance row — every real statement leads the table with this,
  // so the running-balance column reads correctly from the very first line.
  doc
    .rect(PAGE_MARGIN, y, CONTENT_RIGHT - PAGE_MARGIN, MIN_ROW_HEIGHT)
    .fill('#f8fafc');
  doc.font('Helvetica-Oblique').fontSize(8).fillColor('#475569');
  doc.text('Opening Balance', colX.date + 3, y + 4, { width: 300 });
  doc.text(fmtAmount(openingBalance), colX.balance, y + 4, {
    width: colW.balance - 3,
    align: 'right',
  });
  y += MIN_ROW_HEIGHT;
  rowIndex++;

  doc.font('Helvetica').fontSize(CELL_FONT_SIZE);
  for (const txn of data.transactions) {
    const refText = txn.transactionNumber || txn.reference || '-';
    const descText = txn.note || '-';
    const thisRowHeight = rowHeightFor(refText, descText);

    if (y + thisRowHeight > pageBottomLimit()) {
      doc.addPage();
      y = PAGE_MARGIN;
      drawTableHeader(y);
      y += 16;
      rowIndex = 0;
    }
    if (rowIndex % 2 === 1) {
      doc
        .rect(PAGE_MARGIN, y, CONTENT_RIGHT - PAGE_MARGIN, thisRowHeight)
        .fill('#f8fafc');
    }
    const isDebit = txn.type === 'DEBIT';
    doc.fillColor('#334155').font('Helvetica').fontSize(CELL_FONT_SIZE);
    doc.text(fmtDate(txn.createdAt), colX.date + 3, y + 4, {
      width: colW.date,
    });
    doc.text(
      fmtDate(txn.valueDate ?? txn.createdAt),
      colX.valueDate + 3,
      y + 4,
      { width: colW.valueDate },
    );
    doc.text(refText, colX.ref + 3, y + 4, { width: colW.ref - 3 });
    doc.text(descText, colX.desc + 3, y + 4, { width: colW.desc - 3 });
    doc.text(isDebit ? fmtAmount(txn.amount) : '', colX.debit, y + 4, {
      width: colW.debit - 3,
      align: 'right',
    });
    doc.text(!isDebit ? fmtAmount(txn.amount) : '', colX.credit, y + 4, {
      width: colW.credit - 3,
      align: 'right',
    });
    doc
      .font('Helvetica-Bold')
      .text(fmtAmount(txn.runningBalanceSnapshot), colX.balance, y + 4, {
        width: colW.balance - 3,
        align: 'right',
      });
    y += thisRowHeight;
    rowIndex++;
  }

  doc
    .moveTo(PAGE_MARGIN, y + 2)
    .lineTo(CONTENT_RIGHT, y + 2)
    .strokeColor('#cbd5e1')
    .stroke();
  y += 10;
  doc.font('Helvetica-Bold').fontSize(9).fillColor('#1e293b');
  doc.text(
    `Closing Balance: ${data.account.currency} ${fmtAmount(closingBalance)}`,
    PAGE_MARGIN,
    y,
    { align: 'right', width: CONTENT_RIGHT - PAGE_MARGIN },
  );

  // ── Footer (every page) — added last via bufferPages so the total page
  // count is known before any "Page X of Y" text is drawn. Writing this low
  // (inside the page's bottom margin band) would normally make pdfkit think
  // the content overflows and silently insert a fresh blank page per footer
  // line — zeroing the bottom margin for the write disables that autoflow
  // since there's nothing else left to add to the page after this. ──
  const pageRange = doc.bufferedPageRange();
  for (let i = 0; i < pageRange.count; i++) {
    doc.switchToPage(pageRange.start + i);
    doc.page.margins.bottom = 0;
    const footerY = doc.page.height - PAGE_MARGIN + 4;
    doc.fontSize(7).font('Helvetica').fillColor('#94a3b8');
    doc.text(
      'This is a system-generated document and does not require a signature.',
      PAGE_MARGIN,
      footerY,
      { width: 350, lineBreak: false },
    );
    doc.text(
      `Page ${i + 1} of ${pageRange.count}`,
      CONTENT_RIGHT - 100,
      footerY,
      { width: 100, align: 'right', lineBreak: false },
    );
  }

  doc.end();
}
