import PDFDocument from 'pdfkit';
import { LoanApplicationEntity } from '../loans/entities/loan-application.entity';
import { AccountEntity } from '../accounting/entities/account.entity';
import { CustomerEntity } from '../customers/entities/customer.entity';
import { BranchEntity } from '../branches/entities/branch.entity';
import { BankEntity } from '../banks/entities/bank.entity';

const PAGE_MARGIN = 40;
const PAGE_WIDTH = 595.28; // A4 points
const CONTENT_RIGHT = PAGE_WIDTH - PAGE_MARGIN;

function fmtDate(d: Date | string | null | undefined): string {
  if (!d) return '';
  return new Date(d).toLocaleDateString('en-IN', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
  });
}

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

// Both certificates below are short, prose-style letters (not ledgers) — a
// real bank's tax/audit certificate reads like a signed letter, not a table
// dump. Both share this letterhead so a recipient can tell at a glance which
// bank/branch issued it; kept intentionally lighter than
// accounting/report.util.ts's full Statement letterhead since there's no
// account-info side panel needed here, just the salutation body below it.
function drawLetterhead(
  doc: PDFKit.PDFDocument,
  bank: { name: string },
  branch: { name: string },
  title: string,
) {
  doc
    .fontSize(17)
    .font('Helvetica-Bold')
    .fillColor('#1e293b')
    .text(bank.name, PAGE_MARGIN, PAGE_MARGIN, { width: 300 });
  doc
    .fontSize(8)
    .font('Helvetica')
    .fillColor('#475569')
    .text(branch.name, 320, PAGE_MARGIN, {
      width: CONTENT_RIGHT - 320,
      align: 'right',
    });
  doc.moveDown(1.6);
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
  doc.moveDown(1.2);
}

function drawFooter(doc: PDFKit.PDFDocument) {
  doc.moveDown(3);
  doc
    .fontSize(8.5)
    .font('Helvetica')
    .fillColor('#334155')
    .text(
      'This certificate is issued on request based on our records available at the time of generation.',
      PAGE_MARGIN,
      doc.y,
      { width: CONTENT_RIGHT - PAGE_MARGIN },
    );
  doc.moveDown(2);
  doc.font('Helvetica-Bold').text('For the Bank', PAGE_MARGIN, doc.y);
  doc.moveDown(2);
  doc
    .font('Helvetica')
    .fontSize(7)
    .fillColor('#94a3b8')
    .text(
      `Generated on ${fmtDate(new Date())} — this is a system-generated document and does not require a signature.`,
      PAGE_MARGIN,
      doc.y,
      { width: CONTENT_RIGHT - PAGE_MARGIN },
    );
}

export function renderLoanCertificatePdf(
  stream: NodeJS.WritableStream,
  data: {
    bank: Pick<BankEntity, 'name'>;
    branch: Pick<BranchEntity, 'name'>;
    customer: Pick<
      CustomerEntity,
      'firstName' | 'lastName' | 'title' | 'customerNumber'
    >;
    loan: Pick<LoanApplicationEntity, 'loanNumber' | 'loanType'>;
    account: Pick<AccountEntity, 'accountNumber' | 'currency'>;
    interestPaid: number;
    principalPaid: number;
    dateFrom?: string;
    dateTo?: string;
  },
): void {
  const doc = new PDFDocument({ size: 'A4', margin: PAGE_MARGIN });
  doc.pipe(stream);

  drawLetterhead(doc, data.bank, data.branch, 'LOAN INTEREST CERTIFICATE');

  const periodText =
    data.dateFrom && data.dateTo
      ? `for the period ${fmtDate(data.dateFrom)} to ${fmtDate(new Date(new Date(data.dateTo).getTime() - 86400000))}`
      : 'for the period requested';

  doc.font('Helvetica').fontSize(10).fillColor('#1e293b');
  doc.text('TO WHOMSOEVER IT MAY CONCERN', PAGE_MARGIN, doc.y);
  doc.moveDown(1);
  doc.text(
    `This is to certify that ${fullName(data.customer)} (CIF/Customer No.: ${data.customer.customerNumber}) holds Loan Account No. ${data.loan.loanNumber ?? data.account.accountNumber} (${data.loan.loanType.replace(/_/g, ' ')}) with the ${data.branch.name} branch of ${data.bank.name}.`,
    { width: CONTENT_RIGHT - PAGE_MARGIN, align: 'justify' },
  );
  doc.moveDown(1);
  doc.text(
    `As per our records, the following amounts were paid towards this loan ${periodText}:`,
    { width: CONTENT_RIGHT - PAGE_MARGIN },
  );
  doc.moveDown(1);

  const rows: [string, string][] = [
    [
      'Principal Paid',
      `${data.account.currency} ${fmtAmount(data.principalPaid)}`,
    ],
    [
      'Interest Paid',
      `${data.account.currency} ${fmtAmount(data.interestPaid)}`,
    ],
  ];
  let y = doc.y;
  for (const [label, value] of rows) {
    doc
      .font('Helvetica')
      .fillColor('#64748b')
      .text(label, PAGE_MARGIN + 10, y, { width: 200 });
    doc
      .font('Helvetica-Bold')
      .fillColor('#1e293b')
      .text(value, PAGE_MARGIN + 220, y, { width: 200 });
    y += 18;
  }

  // Explicit x=PAGE_MARGIN — the row loop above left pdfkit's cursor at the
  // last "value" column's x (PAGE_MARGIN+220), so a bare .text(str, {width})
  // here would resume from there instead of the page's left margin, clipping
  // most of the sentence off the right edge.
  doc.font('Helvetica').fontSize(10).fillColor('#1e293b');
  doc.text(
    'This certificate is issued for income-tax filing purposes based on our records as of the generation date above.',
    PAGE_MARGIN,
    y + 10,
    { width: CONTENT_RIGHT - PAGE_MARGIN, align: 'justify' },
  );

  drawFooter(doc);
  doc.end();
}

export function renderBalanceConfirmationPdf(
  stream: NodeJS.WritableStream,
  data: {
    bank: Pick<BankEntity, 'name'>;
    branch: Pick<BranchEntity, 'name'>;
    customer: Pick<
      CustomerEntity,
      'firstName' | 'lastName' | 'title' | 'customerNumber'
    >;
    account: Pick<AccountEntity, 'accountNumber' | 'accountType' | 'currency'>;
    asOfDate: Date;
    balance: number;
  },
): void {
  const doc = new PDFDocument({ size: 'A4', margin: PAGE_MARGIN });
  doc.pipe(stream);

  drawLetterhead(
    doc,
    data.bank,
    data.branch,
    'BALANCE CONFIRMATION CERTIFICATE',
  );

  doc.font('Helvetica').fontSize(10).fillColor('#1e293b');
  doc.text('TO WHOMSOEVER IT MAY CONCERN', PAGE_MARGIN, doc.y);
  doc.moveDown(1);
  doc.text(
    `This is to certify that, as per our records, the account detailed below stood at the balance noted, as of ${fmtDate(data.asOfDate)}:`,
    { width: CONTENT_RIGHT - PAGE_MARGIN, align: 'justify' },
  );
  doc.moveDown(1);

  const rows: [string, string][] = [
    ['Account Holder', fullName(data.customer)],
    ['CIF / Customer No.', data.customer.customerNumber],
    ['Account Number', data.account.accountNumber],
    ['Account Type', data.account.accountType.replace(/_/g, ' ')],
    [
      `Balance as of ${fmtDate(data.asOfDate)}`,
      `${data.account.currency} ${fmtAmount(data.balance)}`,
    ],
  ];
  let y = doc.y;
  for (const [label, value] of rows) {
    doc
      .font('Helvetica')
      .fillColor('#64748b')
      .text(label, PAGE_MARGIN + 10, y, { width: 200 });
    doc
      .font('Helvetica-Bold')
      .fillColor('#1e293b')
      .text(value, PAGE_MARGIN + 220, y, { width: 250 });
    y += 18;
  }

  // Explicit x=PAGE_MARGIN — see renderLoanCertificatePdf's identical fix above.
  doc.font('Helvetica').fontSize(10).fillColor('#1e293b');
  doc.text(
    'This certificate is issued on request for audit/verification purposes.',
    PAGE_MARGIN,
    y + 10,
    { width: CONTENT_RIGHT - PAGE_MARGIN, align: 'justify' },
  );

  drawFooter(doc);
  doc.end();
}
