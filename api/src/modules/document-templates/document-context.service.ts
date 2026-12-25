import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { AccountEntity } from '../accounting/entities/account.entity';
import { TransactionEntity } from '../accounting/entities/transaction.entity';
import { CustomerEntity } from '../customers/entities/customer.entity';
import { LoanApplicationEntity } from '../loans/entities/loan-application.entity';
import { BankEntity } from '../banks/entities/bank.entity';
import { BranchEntity } from '../branches/entities/branch.entity';
import { AccountProductEntity } from '../account-products/entities/account-product.entity';
import { UserEntity } from '../users/entities/user.entity';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import { CodedBadRequestException, CodedForbiddenException, CodedNotFoundException } from '../../common/utils/coded-exception.util';
import { CustomFieldDefinitionEntity } from '../custom-fields/entities/custom-field-definition.entity';
import {
  DOCUMENT_TYPE_INFO, DocumentContext, DocumentType, MORE_FIELD_PROPS, MoreFieldColumn, customFieldKey, fieldKind, registerMoreFields,
} from './document-catalog';
import { LedgerReportsService } from '../general-ledger/ledger-reports.service';
import { CashBankService } from '../general-ledger/cash-bank.service';
import { GeneralLedgerService } from '../general-ledger/general-ledger.service';
import { LedgerAdjustmentService } from '../general-ledger/ledger-adjustment.service';
import { LedgerSchedulesService } from '../general-ledger/ledger-schedules.service';
import { VoucherApprovalService } from '../general-ledger/voucher-approval.service';
import { PeriodCloseService } from '../general-ledger/period-close.service';
import { LEDGER_WORDS, LedgerLang } from './ledger-words';

export interface PrintRequest {
  accountId?: string;
  customerId?: string;
  dateFrom?: string;
  dateTo?: string;
  /** Financial year as "2025-26" (1 Apr 2025 – 31 Mar 2026). */
  financialYear?: string;
  asOf?: string;
  /** Ledger reports: whose books (bank users only; a branch user is fixed to theirs). */
  branchId?: string;
  /** Schedule of one head: which head. */
  glAccountId?: string;
  /** Voucher approvals: which status (PENDING, APPROVED, REJECTED, CANCELLED, ALL). */
  status?: string;
  /** Language the form is written in (en, kn, hi): words the system fills in follow it. */
  language?: string;
  /** Invoice: which bill. */
  billId?: string;
}

/** Words for each bill line, by its code (unknown codes are spelled out). */
const INVOICE_LINE_LABEL: Record<string, string> = {
  BASE: 'Plan fee',
  BASE_PART: 'Plan fee (part period)',
  DISCOUNT: 'Discount',
  BRANCHES: 'Branches above the plan',
  USERS: 'Users above the plan',
  READS: 'Reads above the plan',
  WRITES: 'Entries above the plan',
  WORKFLOW: 'Approvals above the plan',
  SMS: 'SMS above the free amount',
  WHATSAPP: 'WhatsApp above the free amount',
  EMAILS: 'Emails above the free amount',
};
const CYCLE_WORDS: Record<string, string> = {
  MONTHLY: 'Every month', QUARTERLY: 'Every 3 months', HALF_YEARLY: 'Every 6 months', SEMI_ANNUAL: 'Every 6 months', YEARLY: 'Every year', ANNUAL: 'Every year',
};
const METHOD_WORDS: Record<string, string> = {
  CASH: 'Cash', UPI: 'UPI', BANK_TRANSFER: 'Bank transfer', CHEQUE: 'Cheque', GATEWAY: 'Online', OTHER: 'Other',
};

/** Indian-style amount in words: "Rupees one lakh twenty thousand only". */
export function rupeesInWords(amount: number): string {
  const ones = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
  const tens = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
  const two = (n: number) => (n < 20 ? ones[n] : tens[Math.floor(n / 10)] + (n % 10 ? '-' + ones[n % 10] : ''));
  const three = (n: number) => (n >= 100 ? ones[Math.floor(n / 100)] + ' hundred' + (n % 100 ? ' ' + two(n % 100) : '') : two(n));
  const words = (n: number): string => {
    if (n === 0) return 'zero';
    const parts: string[] = [];
    const crore = Math.floor(n / 1e7); n %= 1e7;
    const lakh = Math.floor(n / 1e5); n %= 1e5;
    const thousand = Math.floor(n / 1000); n %= 1000;
    if (crore) parts.push(words(crore) + ' crore');
    if (lakh) parts.push(two(lakh) + ' lakh');
    if (thousand) parts.push(two(thousand) + ' thousand');
    if (n) parts.push(three(n));
    return parts.join(' ');
  };
  const paise = Math.round(Math.abs(amount) * 100);
  const r = Math.floor(paise / 100), p = paise % 100;
  return `Rupees ${words(r)}${p ? ` and ${two(p)} paise` : ''} only`;
}

const LOAN_TYPE = /LOAN|MICROFINANCE|WORKING_CAPITAL|TRADE_FINANCE|BILL_DISCOUNTING|CASH_CREDIT|OVERDRAFT/;
export const isLoanAccountType = (t: string) => LOAN_TYPE.test(t ?? '');

const TYPE_LABEL = (t: string) =>
  (t ?? '').toLowerCase().split('_').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
const ymd = (d: Date | string | null | undefined) => (d ? new Date(d).toISOString().slice(0, 10) : '');
const join = (...p: (string | null | undefined)[]) => p.filter((x) => x && String(x).trim()).join(', ');
const MAX_ROWS = 10000;

/**
 * Fills a form's values from the real records — the counterpart of
 * sampleContext() in document-catalog.ts, with the same keys.
 */
@Injectable()
export class DocumentContextService {
  constructor(
    @InjectRepository(AccountEntity) private readonly accounts: Repository<AccountEntity>,
    @InjectRepository(TransactionEntity) private readonly txns: Repository<TransactionEntity>,
    @InjectRepository(CustomerEntity) private readonly customers: Repository<CustomerEntity>,
    @InjectRepository(LoanApplicationEntity) private readonly loans: Repository<LoanApplicationEntity>,
    @InjectRepository(BankEntity) private readonly banks: Repository<BankEntity>,
    @InjectRepository(BranchEntity) private readonly branches: Repository<BranchEntity>,
    @InjectRepository(AccountProductEntity) private readonly products: Repository<AccountProductEntity>,
    @InjectRepository(CustomFieldDefinitionEntity) private readonly customFields: Repository<CustomFieldDefinitionEntity>,
    private readonly ledgerReports: LedgerReportsService,
    private readonly cashBank: CashBankService,
    private readonly gl: GeneralLedgerService,
    private readonly adjustments: LedgerAdjustmentService,
    private readonly schedules: LedgerSchedulesService,
    private readonly vouchers: VoucherApprovalService,
    private readonly periods: PeriodCloseService,
  ) {
    const cols = (r: Repository<any>): MoreFieldColumn[] =>
      r.metadata.columns
        .filter((c) => !c.isPrimary && !c.relationMetadata && !c.isVirtual)
        .map((c) => ({ prop: c.propertyName, type: typeof c.type === 'function' ? (c.type as any).name ?? 'text' : String(c.type), enumValues: c.enum }));
    registerMoreFields('bank', cols(banks));
    registerMoreFields('branch', cols(branches));
    registerMoreFields('customer', cols(customers));
    registerMoreFields('account', cols(accounts));
    registerMoreFields('loan', cols(loans));
  }

  /** The bank's own customer fields, for the designer and the preview. */
  async customFieldsFor(bankId: string | null | undefined): Promise<CustomFieldDefinitionEntity[]> {
    if (!bankId) return [];
    return this.customFields.find({ where: { bankId, isActive: true }, order: { displayOrder: 'ASC', label: 'ASC' } });
  }

  /** Copies a record's remaining columns into "<record>.<column>" values. */
  private putMore(ctx: DocumentContext, record: string, entity: any) {
    for (const [key, prop] of Object.entries(MORE_FIELD_PROPS[record] ?? {})) {
      if (key in ctx.values) continue;
      const v = entity?.[prop];
      if (v === null || v === undefined) { ctx.values[key] = ''; continue; }
      const kind = fieldKind(key);
      if (v instanceof Date || kind === 'date') ctx.values[key] = ymd(v);
      else if (typeof v === 'boolean') ctx.values[key] = v ? 'Yes' : 'No';
      else if (kind === 'amount' || kind === 'number' || kind === 'percent') ctx.values[key] = Number(v);
      else ctx.values[key] = typeof v === 'object' ? '' : String(v);
    }
  }

  private async putCustomFields(ctx: DocumentContext, c: CustomerEntity) {
    const defs = await this.customFieldsFor(c.bankId);
    const meta = (c.metadata ?? {}) as Record<string, unknown>;
    for (const d of defs) {
      const raw = meta[d.fieldKey];
      let v: unknown = raw ?? '';
      if (d.dataType === 'SELECT' && raw != null) v = d.options?.find((o) => o.value === raw)?.label ?? raw;
      else if (d.dataType === 'BOOLEAN' && raw != null && raw !== '') v = raw === true || raw === 'true' ? 'Yes' : 'No';
      else if (d.dataType === 'DATE' && raw) v = ymd(raw as string);
      ctx.values[customFieldKey(d.fieldKey)] = typeof v === 'object' ? '' : (v as string | number);
    }
  }

  /** Throws unless the caller may print for this record; returns its bank. */
  async build(
    type: DocumentType,
    bankId: string,
    req: PrintRequest,
    user: UserEntity,
  ): Promise<{ ctx: DocumentContext; title: string; fileName: string }> {
    const info = DOCUMENT_TYPE_INFO[type];
    const ctx: DocumentContext = { values: {}, tables: {} };
    const bank = await this.banks.findOne({ where: { id: bankId } });
    if (!bank) throw new CodedNotFoundException('DOCUMENTS.BANK_NOT_FOUND', 'Bank not found.');
    this.putBank(ctx, bank);

    const period = this.period(info.period, req);
    Object.assign(ctx.values, {
      'period.from': period.from,
      'period.to': period.to,
      'period.label': period.label,
      'period.financialYear': period.fy,
    });

    let fileKey = type.toLowerCase().replace(/_/g, '-');
    let branchId: string | null = null;

    if (info.subject === 'BILL') {
      await this.putInvoice(ctx, bankId, req, user);
      fileKey = `invoice-${ctx.values['invoice.number']}`;
    } else if (info.subject === 'LEDGER') {
      branchId = TenantScope.resolveBranchScope(user, req.branchId || null);
      await this.putLedger(ctx, type, bankId, branchId, req, user);
      // Branch and dates go on after the branch is known (below).
    } else if (info.subject === 'ACCOUNT') {
      if (!req.accountId) throw new CodedBadRequestException('DOCUMENTS.ACCOUNT_REQUIRED', 'Choose the account to print this for.');
      const account = await this.accounts.findOne({ where: { id: req.accountId, bankId }, relations: ['customer', 'branch'] });
      if (!account) throw new CodedNotFoundException('DOCUMENTS.ACCOUNT_NOT_FOUND', 'Account not found.');
      TenantScope.assertBranchAccess(user, account.bankId, account.branchId, 'this account');
      if (info.accountTypes?.length) {
        const ok = info.accountTypes.some((t) => (t === 'LOAN' ? isLoanAccountType(account.accountType) : t === account.accountType));
        if (!ok) {
          throw new CodedBadRequestException('DOCUMENTS.WRONG_ACCOUNT_TYPE', `A ${info.label} cannot be printed for this kind of account.`, { document: info.label });
        }
      }
      branchId = account.branchId;
      fileKey += `-${account.accountNumber}`;
      // A statement names the dates it covers: "account-statement-SB001010-2026-04-01-to-2026-12-25".
      const covers = info.period === 'AS_OF' ? (period.to ? `as-on-${period.to}` : '') : spanOf(period.from, period.to);
      if (covers) fileKey += `-${covers}`;
      await this.putAccount(ctx, account);
      if (account.customer) { this.putCustomer(ctx, account.customer); await this.putCustomFields(ctx, account.customer); }
      if (isLoanAccountType(account.accountType)) await this.putLoan(ctx, account);
      if (info.tables.includes('transactions')) await this.putTransactions(ctx, account, period);
    } else {
      if (!req.customerId) throw new CodedBadRequestException('DOCUMENTS.CUSTOMER_REQUIRED', 'Choose the customer to print this for.');
      const customer = await this.customers.findOne({ where: { id: req.customerId, bankId } });
      if (!customer) throw new CodedNotFoundException('DOCUMENTS.CUSTOMER_NOT_FOUND', 'Customer not found.');
      TenantScope.assertBranchAccess(user, customer.bankId, customer.branchId, 'this customer');
      branchId = customer.branchId;
      fileKey += `-${customer.customerNumber ?? customer.id.slice(0, 8)}`;
      this.putCustomer(ctx, customer);
      await this.putCustomFields(ctx, customer);
      await this.putCustomerAccounts(ctx, customer);
    }

    let branchCode = '';
    if (branchId) {
      const branch = await this.branches.findOne({ where: { id: branchId } });
      if (branch) { this.putBranch(ctx, branch); branchCode = branch.branchCode || ''; }
    }
    if (info.subject === 'LEDGER') {
      // "trial-balance-KTH-2026-04-01-to-2026-12-25": which branch, which dates.
      const v = ctx.values;
      const from = String(v['ledger.from'] || ''), to = String(v['ledger.to'] || '');
      const asOn = String(v['ledger.asOn'] || '');
      const covers = (from || to) ? spanOf(from, to || asOn)
        : asOn ? `as-on-${asOn.slice(0, 10)}`
        : String(v['ledger.financialYear'] || '') || ymd(new Date());
      fileKey = fileKey.replace(/^ledger-/, '') + `-${branchCode || 'all-branches'}-${covers}`;
    }
    const now = new Date();
    Object.assign(ctx.values, {
      'document.date': ymd(now),
      'document.generatedAt': now.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: bank.timezone || 'Asia/Kolkata' }),
      'document.generatedBy': [user.firstName, user.lastName].filter(Boolean).join(' ') || user.username,
      'document.place': ctx.values['branch.city'] || bank.city || '',
      'document.reference': `DOC-${ymd(now).replace(/-/g, '')}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
    });
    return { ctx, title: info.label, fileName: `${safeFileName(fileKey)}.pdf` };
  }

  // ── Invoice to a bank ──────────────────────────────────────────────

  /**
   * The platform's invoice for one bank bill. Head-office and platform users
   * only; a branch user never sees the bank's bill. Amounts are read straight
   * from the bill and the payments allocated to it, never recomputed.
   */
  private async putInvoice(ctx: DocumentContext, bankId: string, req: PrintRequest, user: UserEntity) {
    if (!req.billId) throw new CodedBadRequestException('DOCUMENTS.BILL_REQUIRED', 'Choose the bill to print the invoice for.');
    const q = this.banks.manager;
    const [bill] = await q.query(
      `SELECT * FROM subscription_bills WHERE id = $1 AND "bankId" = $2 AND deleted_at IS NULL`, [req.billId, bankId],
    );
    if (!bill) throw new CodedNotFoundException('DOCUMENTS.BILL_NOT_FOUND', 'Bill not found.');
    // Branch staff print only their own branch's bills; head office and the
    // platform print any of the bank's bills.
    if (!TenantScope.isPlatformUser(user) && user.branchId && bill.branchId !== user.branchId) {
      throw new CodedForbiddenException('DOCUMENTS.INVOICE_HEAD_OFFICE', 'You can print only your own branch\'s invoices.');
    }
    const [branch] = bill.branchId
      ? await q.query(`SELECT name, "branchCode" FROM branches WHERE id = $1`, [bill.branchId]) : [null];
    const [bankRow] = await q.query(`SELECT name FROM banks WHERE id = $1`, [bankId]);

    const settings: Record<string, string> = {};
    for (const r of await q.query(
      `SELECT key, value FROM global_settings WHERE key = ANY($1)`,
      [['PLATFORM_LEGAL_NAME', 'PLATFORM_ADDRESS', 'PLATFORM_GSTIN', 'PLATFORM_EMAIL', 'PLATFORM_PHONE', 'INVOICE_NOTE', 'SUPPORT_EMAIL']],
    )) settings[r.key] = r.value ?? '';

    const [sub] = bill.branchId
      ? await q.query(`SELECT "paymentTermsDays", "paymentExtendedUntil", "nextBillingDate" FROM branch_subscriptions WHERE "branchId" = $1 AND deleted_at IS NULL LIMIT 1`, [bill.branchId])
      : await q.query(`SELECT "paymentTermsDays", "paymentExtendedUntil", "nextBillingDate" FROM bank_subscriptions WHERE "bankId" = $1 LIMIT 1`, [bankId]);
    const terms = Number(sub?.paymentTermsDays ?? 0);
    const payBy = new Date(new Date(bill.periodEnd).getTime() + terms * 86400000);
    const ext = sub?.paymentExtendedUntil && Number(bill.amountPaid) < Number(bill.totalAmount) ? new Date(sub.paymentExtendedUntil) : null;

    const payments = (await q.query(
      `SELECT "paymentDate", method, "referenceNumber", allocations FROM subscription_payments
        WHERE "bankId" = $1 AND deleted_at IS NULL AND allocations @> $2::jsonb ORDER BY "paymentDate", created_at`,
      [bankId, JSON.stringify([{ billId: bill.id }])],
    )).map((p: any) => ({
      date: ymd(p.paymentDate),
      method: METHOD_WORDS[p.method] ?? p.method ?? '',
      reference: p.referenceNumber ?? '',
      amount: Number((p.allocations ?? []).filter((a: any) => a.billId === bill.id).reduce((s: number, a: any) => s + Number(a.amount), 0).toFixed(2)),
    }));

    const lines: any[] = Array.isArray(bill.lines) ? bill.lines : [];
    const label = (c: string) => INVOICE_LINE_LABEL[c] ?? TYPE_LABEL(c);
    ctx.tables.invoiceLines = lines.filter((l) => Number(l.amount) !== 0 || l.code === 'BASE').map((l, i) => ({
      serial: i + 1,
      description: label(l.code),
      detail: [l.note, l.included ? `${l.included} included` : '', l.months ? `${l.months} month(s)` : ''].filter(Boolean).join(', '),
      quantity: Number(l.chargeable ?? l.quantity ?? 1),
      unitPrice: Number(l.unitPrice),
      amount: Number(l.amount),
    }));
    ctx.tables.invoicePayments = payments;

    const total = Number(bill.totalAmount), paid = Number(bill.amountPaid);
    Object.assign(ctx.values, {
      'seller.name': settings.PLATFORM_LEGAL_NAME || 'Banking OS',
      'seller.address': settings.PLATFORM_ADDRESS || '',
      'seller.gstin': settings.PLATFORM_GSTIN || '',
      'seller.email': settings.PLATFORM_EMAIL || settings.SUPPORT_EMAIL || '',
      'seller.phone': settings.PLATFORM_PHONE || '',
      'seller.note': settings.INVOICE_NOTE || '',
      'invoice.number': bill.billNumber,
      'invoice.billedTo': branch ? `${bankRow?.name ?? ''} — ${branch.name} (${branch.branchCode})` : (bankRow?.name ?? ''),
      'invoice.branch': branch ? `${branch.name} (${branch.branchCode})` : 'Head office',
      'invoice.date': ymd(bill.created_at ?? bill.periodEnd),
      'invoice.periodFrom': ymd(bill.periodStart),
      'invoice.periodTo': ymd(bill.periodEnd),
      'invoice.payBy': ymd(ext && ext > payBy ? ext : payBy),
      'invoice.plan': bill.planName ?? '',
      'invoice.frequency': CYCLE_WORDS[bill.billingCycle] ?? TYPE_LABEL(bill.billingCycle),
      'invoice.planFee': Number(bill.baseAmount),
      'invoice.extras': Number(bill.overageAmount),
      'invoice.discount': Number(bill.discountAmount),
      'invoice.total': total,
      'invoice.totalInWords': rupeesInWords(total),
      'invoice.paid': paid,
      'invoice.balance': Number(Math.max(0, total - paid).toFixed(2)),
      'invoice.status': bill.status === 'PAID' ? 'Paid' : bill.status === 'PARTIALLY_PAID' ? 'Part paid' : 'Not paid yet',
      'invoice.paidOn': ymd(bill.paidAt),
    });
  }

  // ── Ledger reports ─────────────────────────────────────────────────

  /**
   * Fill a ledger report from the same service the Ledger screen reads, so
   * the PDF and the screen can never disagree. Every figure stays in paise
   * precision as the service returns it; nothing is re-added here except the
   * row serials.
   */
  private async putLedger(ctx: DocumentContext, type: DocumentType, bankId: string, branchId: string | null, req: PrintRequest, user: UserEntity) {
    const un = (r: any) => (r && typeof r === 'object' && 'data' in r ? r.data : r);
    const today = ymd(new Date());
    const day = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : '');
    const asOn = day(req.asOf) || today;
    const fyOf = (d: string) => { const x = new Date(d); const y = x.getMonth() >= 3 ? x.getFullYear() : x.getFullYear() - 1; return { start: y, code: `${y}-${String((y + 1) % 100).padStart(2, '0')}`, from: `${y}-04-01`, to: `${y + 1}-03-31` }; };
    const rows: Record<string, string | number | null | undefined>[] = [];
    const push = (r: Record<string, string | number | null | undefined>) => rows.push({ serial: rows.length + 1, ...r });
    const v = ctx.values;

    // Words the system fills in, and head/group names, in the form's language.
    const lang = (['en', 'kn', 'hi'].includes(req.language ?? '') ? req.language : 'en') as LedgerLang;
    const w = (key: string) => LEDGER_WORDS[key]?.[lang] ?? LEDGER_WORDS[key]?.en ?? key;
    const names = await this.ledgerNames(bankId);
    // The balance sheet's year-result row is made up by the report, not a chart head.
    const made = (en: string | null | undefined) => (en === 'Net Profit' ? w('NET_PROFIT') : en === 'Net Loss' ? w('NET_LOSS') : null);
    const headName = (code: unknown, en: string) => (lang === 'en' ? en : made(en) ?? (names.heads.get(String(code))?.[lang] || en));
    const groupName = (en: string | null | undefined) => (!en || lang === 'en' ? en ?? '' : made(en) ?? (names.groups.get(en)?.[lang] || en));
    const side = (t: string | null | undefined) => (t ? w(`SIDE_${t}`) : '');
    const who = (u?: { firstName?: string; lastName?: string } | null) => (u ? `${u.firstName ?? ''} ${u.lastName ?? ''}`.trim() : '');

    v['ledger.scope'] = branchId ? (await this.branches.findOne({ where: { id: branchId } }))?.name ?? '' : w('ALL_BRANCHES');

    const groupsInto = (section: string, groups: any[]) => {
      for (const g of groups ?? []) {
        for (const a of g.accounts ?? []) push({ section, group: groupName(g.nameEn), code: a.code, head: headName(a.code, a.nameEn), amount: a.balance, balance: a.balance });
      }
    };

    if (type === 'LEDGER_BALANCE_SHEET') {
      const d = un(await this.ledgerReports.balanceSheet(bankId, user, { asOn, branchId }));
      v['ledger.asOn'] = d.asOn; v['ledger.financialYear'] = fyOf(d.asOn).code;
      v['ledger.liabilitiesTotal'] = d.liabilitiesTotal; v['ledger.assetsTotal'] = d.assetsTotal;
      v['ledger.netProfit'] = d.netProfit; v['ledger.difference'] = d.difference ?? 0;
      groupsInto(w('SIDE_LIABILITY'), d.liabilities);
      // The year's profit is already one of the liabilities rows the sheet
      // returns (its Net Profit head), exactly as the screen shows it.
      groupsInto(w('SIDE_ASSET'), d.assets);
    } else if (type === 'LEDGER_PROFIT_LOSS') {
      const to = day(req.dateTo) || asOn;
      const from = day(req.dateFrom) || fyOf(to).from;
      const d = un(await this.ledgerReports.profitAndLoss(bankId, user, { from, to, branchId }));
      v['ledger.from'] = d.from; v['ledger.to'] = d.to; v['ledger.financialYear'] = fyOf(d.to).code;
      v['ledger.incomeTotal'] = d.incomeTotal; v['ledger.expenditureTotal'] = d.expenditureTotal; v['ledger.netProfit'] = d.netProfit;
      groupsInto(w('SIDE_INCOME'), d.income);
      groupsInto(w('SIDE_EXPENDITURE'), d.expenditure);
    } else if (type === 'LEDGER_TRIAL_BALANCE') {
      const from = day(req.dateFrom) || undefined;
      const d = un(await this.ledgerReports.trialBalance(bankId, user, { asOn, from, branchId }));
      v['ledger.asOn'] = d.asOn; v['ledger.from'] = d.from; v['ledger.financialYear'] = fyOf(d.asOn).code;
      v['ledger.totalDebit'] = d.debitTotal; v['ledger.totalCredit'] = d.creditTotal;
      v['ledger.difference'] = Math.round((Number(d.debitTotal) - Number(d.creditTotal)) * 100) / 100;
      for (const r of d.rows ?? []) push({ section: side(r.groupType), group: groupName(r.groupNameEn), code: r.code, head: headName(r.code, r.nameEn), debit: r.debit || '', credit: r.credit || '', balance: r.balance });
    } else if (type === 'LEDGER_DAY_BOOK') {
      const d = un(await this.ledgerReports.dayBook(bankId, user, { date: asOn, branchId: branchId ?? undefined }));
      v['ledger.asOn'] = d.date; v['ledger.financialYear'] = fyOf(d.date).code;
      v['ledger.totalDebit'] = d.debitTotal; v['ledger.totalCredit'] = d.creditTotal;
      if (d.cash) { v['ledger.cashOpening'] = d.cash.opening; v['ledger.cashReceipts'] = d.cash.receipts; v['ledger.cashPayments'] = d.cash.payments; v['ledger.cashClosing'] = d.cash.closing; }
      for (const g of d.groups ?? []) {
        const hn = headName(g.ledgerCode, g.ledgerNameEn);
        for (const l of g.lines ?? []) push({ section: '', group: `${g.ledgerCode} ${hn}`, code: g.ledgerCode, head: hn, date: d.date, reference: l.entryNumber, narration: [l.particular, l.accountNumber].filter(Boolean).join(' · '), debit: l.debit || '', credit: l.credit || '' });
      }
    } else if (type === 'LEDGER_CASH_BANK') {
      const d = un(await this.cashBank.overview(bankId, user, branchId ?? undefined));
      v['ledger.asOn'] = today;
      if (d.cash) { push({ section: w('CASH'), code: d.cash.code, head: headName(d.cash.code, d.cash.name), balance: d.cash.balance, amount: d.cash.balance }); v['ledger.cashClosing'] = d.cash.balance; }
      let banks = 0;
      for (const b of d.banks ?? []) { push({ section: w('BANKS'), code: b.code, head: headName(b.code, b.name), balance: b.balance, amount: b.balance }); banks += Math.round(Number(b.balance || 0) * 100); }
      v['ledger.bankBalance'] = banks / 100;
    } else if (type === 'LEDGER_CHART') {
      const d = un(await this.gl.listAccounts(bankId, user, {}));
      v['ledger.asOn'] = today;
      for (const a of d ?? []) push({ section: side(a.group?.type), group: groupName(a.group?.nameEn), code: a.code, head: headName(a.code, a.nameEn), status: a.isActive === false ? w('INACTIVE') : a.kind === 'CONTROL' ? w('CONTROL_HEAD') : '' });
    } else if (type === 'LEDGER_ADJUSTMENTS') {
      const fy = /^\d{4}-\d{2}$/.test(req.financialYear ?? '') ? req.financialYear! : fyOf(today).code;
      v['ledger.financialYear'] = fy;
      let offset = 0; let total = 0;
      do {
        const page = await this.adjustments.list(bankId, user, { branchId, financialYear: fy, limit: 100, offset });
        total = page.total;
        for (const a of page.items as any[]) {
          push({ section: w(`ADJ_${a.action}`), reference: a.adjustmentNumber, date: a.entryDate || a.originalDate, narration: `${a.originalEntryNumber ? a.originalEntryNumber + ' · ' : ''}${a.reason}`, amount: a.action === 'REMOVE' ? a.originalAmount : a.totalAmount, status: w(`ADJ_ST_${a.status}`), by: a.createdByName });
        }
        offset += 100;
      } while (offset < total && offset < 5000);
    } else if (type === 'LEDGER_SCHEDULES') {
      const d = un(await this.schedules.summary(bankId, user, branchId ?? undefined));
      v['ledger.asOn'] = today;
      v['ledger.memberTotal'] = d.memberGrandTotal; v['ledger.breaks'] = d.breakCount;
      let ledger = 0;
      for (const r of d.rows ?? []) {
        push({ section: side(r.groupType), group: groupName(r.groupNameEn), code: r.code, head: headName(r.code, r.nameEn), count: r.accountCount, amount: r.memberTotal, balance: r.ledgerBalance ?? '', difference: r.difference ?? '', status: r.difference != null && Math.abs(r.difference) > 0.005 ? w('DOES_NOT_AGREE') : w('AGREES') });
        ledger += Math.round(Number(r.ledgerBalance ?? 0) * 100);
      }
      v['ledger.ledgerBalance'] = ledger / 100;
    } else if (type === 'LEDGER_SCHEDULE_HEAD') {
      if (!req.glAccountId) throw new CodedBadRequestException('DOCUMENTS.HEAD_REQUIRED', 'Choose the ledger head to print its schedule.');
      v['ledger.asOn'] = today;
      let page = 1; let total = 0; let d: any;
      do {
        d = un(await this.schedules.schedule(bankId, user, { glAccountId: req.glAccountId, branchId: branchId ?? undefined, page, limit: 100, includeZero: false }));
        total = d.total;
        for (const r of d.rows ?? []) push({ reference: r.accountNumber, narration: [r.memberName, r.customerNumber].filter(Boolean).join(' · '), group: r.branchName, date: r.openedAt ? String(r.openedAt).slice(0, 10) : '', status: r.status, amount: r.balance, balance: r.balance });
        page++;
      } while ((page - 1) * 100 < total && page <= 100);
      v['ledger.head'] = `${d.head?.code ?? ''} ${headName(d.head?.code, d.head?.nameEn ?? '')}`.trim();
      v['ledger.memberTotal'] = d.memberTotal; v['ledger.ledgerBalance'] = d.ledgerBalance; v['ledger.difference'] = d.difference;
    } else if (type === 'LEDGER_RECONCILIATION') {
      const perms = (user as any).role?.permissions?.['general-ledger'];
      if (user.bankId && perms && perms.reconcile !== true) {
        throw new CodedForbiddenException('DOCUMENTS.NO_RECONCILE_RIGHT', 'Your role cannot see the reconciliation.');
      }
      const d = un(await this.gl.reconcile(bankId, user));
      v['ledger.asOn'] = today;
      v['ledger.breaks'] = d.breakCount; v['ledger.difference'] = d.totalDifference;
      let led = 0; let mem = 0;
      for (const r of d.rows ?? []) {
        push({ section: side(r.groupType), code: r.code, head: headName(r.code, r.nameEn), count: r.accountCount, balance: r.ledgerBalance, amount: r.subsidiaryBalance, difference: r.difference, status: Math.abs(r.difference) > 0.005 ? w('DOES_NOT_AGREE') : w('AGREES') });
        led += Math.round(Number(r.ledgerBalance) * 100); mem += Math.round(Number(r.subsidiaryBalance) * 100);
      }
      for (const u of d.unmapped ?? []) push({ section: w('NOT_CHECKED'), head: u.accountType, count: u.accountCount, amount: u.balance, status: w('NO_CONTROL_HEAD') });
      v['ledger.ledgerBalance'] = led / 100; v['ledger.memberTotal'] = mem / 100;
    } else if (type === 'LEDGER_VOUCHERS') {
      const status = req.status ?? 'PENDING';
      v['ledger.status'] = w(`V_ST_${status}`);
      v['ledger.asOn'] = today;
      let sum = 0;
      if (status === 'DIRECT') {
        // Posted straight to the books (no approval needed for them).
        let offset = 0; let total = 0;
        do {
          const page = await this.vouchers.directEntries(bankId, user, 100, offset, branchId ?? undefined);
          total = page.meta.total;
          for (const e of page.data as any[]) {
            const heads = (e.lines ?? []).map((l: any) => headName(l.code, l.nameEn)).filter(Boolean);
            push({ reference: e.entryNumber, date: String(e.entryDate ?? '').slice(0, 10), section: w(`VT_${e.voucherType}`), narration: [e.narration, [...new Set(heads)].join(', ')].filter(Boolean).join(' · '), amount: Number(e.totalAmount), status: e.isReversed ? w('REVERSED') : w('V_ST_DIRECT'), by: who(e.postedBy) });
            sum += Math.round(Number(e.totalAmount) * 100);
          }
          offset += 100;
        } while (offset < total && offset < 5000);
        v['ledger.totalDebit'] = sum / 100;
        DocumentContextService.noNegativeZero(rows);
        v['ledger.count'] = rows.length;
        ctx.tables['ledgerRows'] = rows;
        return;
      }
      const d = un(await this.vouchers.list(bankId, user, status, branchId ?? undefined));
      for (const r of (d ?? []) as any[]) {
        const heads = (r.lines ?? []).map((l: any) => headName(l.code, l.nameEn)).filter(Boolean);
        push({ reference: r.requestNumber, date: String(r.entryDate ?? '').slice(0, 10), section: w(`VT_${r.voucherType}`), narration: [r.narration, [...new Set(heads)].join(', ')].filter(Boolean).join(' · '), amount: Number(r.totalAmount), status: w(`V_ST_${r.status}`), by: who(r.maker), head: who(r.checker), group: r.postedEntryNumber ?? r.decisionReason ?? '' });
        sum += Math.round(Number(r.totalAmount) * 100);
      }
      v['ledger.totalDebit'] = sum / 100;
    } else if (type === 'LEDGER_PERIODS') {
      const d = await this.periods.list(bankId, user);
      v['ledger.asOn'] = today;
      v['ledger.lockedUpTo'] = d.lockedUpTo ?? '';
      for (const c of (d.data ?? []) as any[]) {
        push({ section: w(`PERIOD_${c.periodType}`), date: String(c.toDate).slice(0, 10), reference: `${String(c.fromDate).slice(0, 10)} – ${String(c.toDate).slice(0, 10)}`, amount: c.netProfit ?? '', status: c.isReopened ? w('REOPENED') : w('CLOSED'), by: who(c.creator), narration: c.isReopened ? c.reopenReason ?? '' : c.notes ?? '' });
      }
    }
    DocumentContextService.noNegativeZero(rows);
    v['ledger.count'] = rows.length;
    ctx.tables['ledgerRows'] = rows;
  }

  /** "-0.00" is a rounding artefact, not a figure: print it as 0. */
  private static noNegativeZero(rows: Record<string, unknown>[]) {
    for (const r of rows) {
      for (const k of ['amount', 'balance', 'difference', 'debit', 'credit']) {
        const x = r[k];
        if (typeof x === 'number' && Math.abs(x) < 0.005) r[k] = 0;
      }
    }
  }

  /** Every head's and group's names in all languages, for this bank. */
  private async ledgerNames(bankId: string) {
    const heads = await this.accounts.manager.query(`SELECT code::text AS code, names, "nameEn", "nameKn" FROM gl_accounts WHERE "bankId" = $1 AND deleted_at IS NULL`, [bankId]);
    const groups = await this.accounts.manager.query(`SELECT names, "nameEn", "nameKn" FROM gl_groups WHERE ("bankId" = $1 OR "bankId" IS NULL) AND deleted_at IS NULL`, [bankId]);
    const pack = (r: any) => ({ en: r.nameEn, kn: r.names?.kn || r.nameKn || '', hi: r.names?.hi || '' });
    return {
      heads: new Map<string, Record<string, string>>(heads.map((r: any) => [String(r.code), pack(r)])),
      groups: new Map<string, Record<string, string>>(groups.map((r: any) => [r.nameEn, pack(r)])),
    };
  }

  private period(kind: string, req: PrintRequest) {
    const fmt = (s: string) => new Date(s).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
    if (kind === 'FINANCIAL_YEAR') {
      const now = new Date();
      const defaultStart = now.getMonth() >= 3 ? now.getFullYear() - 1 : now.getFullYear() - 2; // last completed FY
      const m = /^(\d{4})-(\d{2})$/.exec(req.financialYear ?? '');
      const start = m ? Number(m[1]) : defaultStart;
      const from = `${start}-04-01`;
      const to = `${start + 1}-03-31`;
      return { from, to, toExclusive: `${start + 1}-04-01`, fy: `${start}-${String(start + 1).slice(2)}`, label: `${fmt(from)} to ${fmt(to)}` };
    }
    if (kind === 'AS_OF') {
      const to = req.asOf && !isNaN(Date.parse(req.asOf)) ? req.asOf.slice(0, 10) : ymd(new Date());
      return { from: '', to, toExclusive: '', fy: '', label: `As on ${fmt(to)}` };
    }
    if (kind === 'RANGE') {
      const from = req.dateFrom && !isNaN(Date.parse(req.dateFrom)) ? req.dateFrom.slice(0, 10) : '';
      const to = req.dateTo && !isNaN(Date.parse(req.dateTo)) ? req.dateTo.slice(0, 10) : '';
      const label = from && to ? `${fmt(from)} to ${fmt(to)}` : from ? `From ${fmt(from)}` : to ? `Up to ${fmt(to)}` : 'All entries';
      return { from, to, toExclusive: to ? ymd(new Date(new Date(to).getTime() + 86400000)) : '', fy: '', label };
    }
    return { from: '', to: '', toExclusive: '', fy: '', label: 'From account opening' };
  }

  private putBank(ctx: DocumentContext, b: BankEntity) {
    Object.assign(ctx.values, {
      'bank.name': b.name,
      'bank.address': join(b.addressLine1, b.addressLine2, b.village, b.city, b.state, b.postalCode),
      'bank.city': b.city,
      'bank.state': b.state,
      'bank.phone': b.hqPhone,
      'bank.email': b.hqEmail,
      'bank.website': b.website,
      'bank.registrationNumber': b.registrationNumber,
      'bank.gstin': b.taxIdentifier,
      'bank.currency': b.baseCurrency || 'INR',
    });
    this.putMore(ctx, 'bank', b);
  }

  private putBranch(ctx: DocumentContext, b: BranchEntity) {
    Object.assign(ctx.values, {
      'branch.name': b.name,
      'branch.code': b.branchCode,
      'branch.ifsc': b.ifsc,
      'branch.address': join(b.addressLine1, b.addressLine2, b.village, b.taluk, b.city, b.state, b.postalCode),
      'branch.city': b.city,
      'branch.phone': b.phone,
      'branch.email': b.email,
      'branch.managerName': b.managerName,
    });
    this.putMore(ctx, 'branch', b);
  }

  private putCustomer(ctx: DocumentContext, c: CustomerEntity) {
    Object.assign(ctx.values, {
      'customer.fullName': [c.title, c.firstName, c.middleName, c.lastName].filter(Boolean).join(' '),
      'customer.firstName': c.firstName,
      'customer.lastName': c.lastName,
      'customer.number': c.customerNumber,
      'customer.phone': c.phoneNumber,
      'customer.email': c.email,
      'customer.address': join(c.addressLine1, c.addressLine2, c.village, c.taluk, c.city, c.state, c.pinCode),
      'customer.village': c.village,
      'customer.taluk': c.taluk,
      'customer.district': c.city,
      'customer.state': c.state,
      'customer.pinCode': c.pinCode,
      'customer.dateOfBirth': ymd(c.dateOfBirth),
      'customer.guardianName': c.guardianName,
      'customer.pan': c.panNumber,
      'customer.kycStatus': c.kycStatus,
    });
    this.putMore(ctx, 'customer', c);
  }

  private async putAccount(ctx: DocumentContext, a: AccountEntity) {
    const product = a.productId ? await this.products.findOne({ where: { id: a.productId } }) : null;
    const principal = Number(a.interestPrincipalBase ?? a.minimumOpeningAmount ?? a.currentBalance ?? 0);
    const rate = Number(a.interestRate ?? 0);
    const months = Number(a.tenureMonths ?? 0);
    // Simple estimate when the account does not carry its own payout figure.
    const maturity = a.finalPayoutAmount ?? (months && rate ? principal + (principal * rate * months) / 1200 : null);
    Object.assign(ctx.values, {
      'account.number': a.accountNumber,
      'account.type': TYPE_LABEL(a.accountType),
      'account.productName': product?.productName ?? TYPE_LABEL(a.accountType),
      'account.status': a.status,
      'account.openedOn': ymd(a.openedAt),
      'account.balance': Number(a.currentBalance ?? 0),
      'account.availableBalance': Number(a.availableBalance ?? a.currentBalance ?? 0),
      'account.interestRate': a.interestRate,
      'account.ifsc': a.ifscCode,
      'account.nomineeName': a.nomineeName,
      'account.nomineeRelationship': a.nomineeRelationship,
      'account.principal': principal,
      'account.maturityDate': ymd(a.maturityDate),
      'account.maturityAmount': maturity != null ? Number(Number(maturity).toFixed(2)) : '',
      'account.tenureMonths': a.tenureMonths,
    });
    this.putMore(ctx, 'account', a);
  }

  private async putLoan(ctx: DocumentContext, a: AccountEntity) {
    const loan = await this.loans.findOne({ where: { loanAccountId: a.id, bankId: a.bankId } });
    if (!loan) return;
    const principal = Number(loan.principalOutstanding ?? 0);
    const interest = Number(loan.interestOutstanding ?? 0) + Number(loan.penaltyInterestAccrued ?? 0);
    Object.assign(ctx.values, {
      'loan.number': loan.loanNumber,
      'loan.accountNumber': a.accountNumber,
      'loan.type': TYPE_LABEL(loan.loanType),
      'loan.sanctionedAmount': Number(loan.loanAmount ?? 0),
      'loan.disbursedAmount': Number(loan.disbursedAmount ?? 0),
      'loan.disbursedOn': ymd(loan.disbursedAt),
      'loan.interestRate': loan.interestRate,
      'loan.emi': loan.emiAmount,
      'loan.tenureMonths': loan.tenureMonths,
      'loan.dueDate': ymd(loan.dueDate),
      'loan.principalOutstanding': principal,
      'loan.interestOutstanding': interest,
      'loan.totalOutstanding': Number((principal + interest).toFixed(2)),
      'loan.status': loan.status,
    });
    this.putMore(ctx, 'loan', loan);
  }

  private async putTransactions(
    ctx: DocumentContext,
    a: AccountEntity,
    p: { from: string; toExclusive: string; to: string },
  ) {
    const q = this.txns.createQueryBuilder('t').where('t.accountId = :id', { id: a.id }).andWhere('t.bankId = :bankId', { bankId: a.bankId });
    if (p.from) q.andWhere('t.valueDate >= :from', { from: p.from });
    if (p.toExclusive) q.andWhere('t.valueDate < :to', { to: p.toExclusive });
    else if (p.to) q.andWhere('t.valueDate <= :to', { to: p.to });
    const list = await q.orderBy('t.valueDate', 'ASC').addOrderBy('t.createdAt', 'ASC').take(MAX_ROWS).getMany();

    let credits = 0, debits = 0, interestPaid = 0, principalPaid = 0;
    const rows = list.map((t, i) => {
      const amt = Number(t.amount ?? 0);
      const credit = t.type === 'CREDIT';
      if (credit) credits += amt; else debits += amt;
      const ip = Number(t.interestComponent ?? 0);
      const pp = Number(t.principalComponent ?? 0);
      interestPaid += ip || (credit && t.channel === 'SYSTEM' && /interest/i.test(t.note ?? t.reference ?? '') ? amt : 0);
      principalPaid += pp;
      return {
        serial: i + 1,
        date: ymd(t.valueDate ?? t.createdAt),
        valueDate: ymd(t.valueDate),
        reference: t.transactionNumber ?? t.reference ?? '',
        narration: (t.note || t.reference || TYPE_LABEL(t.channel)) + (t.reversed ? ' (reversed)' : ''),
        channel: TYPE_LABEL(t.channel),
        debit: credit ? '' : amt,
        credit: credit ? amt : '',
        balance: Number(t.runningBalanceSnapshot ?? 0),
        interest: ip || '',
        principal: pp || '',
      };
    });
    const first = list[0];
    const opening = first
      ? Number(first.runningBalanceSnapshot ?? 0) - (first.type === 'CREDIT' ? Number(first.amount) : -Number(first.amount))
      : Number(a.currentBalance ?? 0);
    const closing = list.length ? Number(list[list.length - 1].runningBalanceSnapshot ?? 0) : opening;
    ctx.tables.transactions = rows;
    Object.assign(ctx.values, {
      'totals.openingBalance': Number(opening.toFixed(2)),
      'totals.closingBalance': Number(closing.toFixed(2)),
      'totals.credits': Number(credits.toFixed(2)),
      'totals.debits': Number(debits.toFixed(2)),
      'totals.count': rows.length,
      'totals.interestPaid': Number(interestPaid.toFixed(2)),
      'totals.principalPaid': Number(principalPaid.toFixed(2)),
    });
  }

  private async putCustomerAccounts(ctx: DocumentContext, c: CustomerEntity) {
    const list = await this.accounts.find({ where: { customerId: c.id, bankId: c.bankId }, order: { openedAt: 'ASC' }, take: 200 });
    const productIds = [...new Set(list.map((a) => a.productId).filter(Boolean))] as string[];
    const products = productIds.length ? await this.products.find({ where: { id: In(productIds) } }) : [];
    let deposits = 0, loans = 0;
    ctx.tables.accounts = list.map((a, i) => {
      const bal = Number(a.currentBalance ?? 0);
      if (isLoanAccountType(a.accountType)) loans += Math.abs(bal); else deposits += bal;
      return {
        serial: i + 1,
        number: a.accountNumber,
        type: TYPE_LABEL(a.accountType),
        productName: products.find((p) => p.id === a.productId)?.productName ?? TYPE_LABEL(a.accountType),
        openedOn: ymd(a.openedAt),
        status: a.status,
        interestRate: a.interestRate ?? '',
        balance: bal,
        maturityDate: ymd(a.maturityDate),
      };
    });
    Object.assign(ctx.values, { 'totals.deposits': Number(deposits.toFixed(2)), 'totals.loans': Number(loans.toFixed(2)) });
  }
}

/** "2026-04-01" + "2026-12-25" → "2026-04-01-to-2026-12-25"; one date alone stays as it is. */
function spanOf(from: string, to: string): string {
  const f = (from || '').slice(0, 10), t = (to || '').slice(0, 10);
  if (f && t) return f === t ? t : `${f}-to-${t}`;
  return t || f;
}

/** Letters, digits, dot and dash only, so the name is the same on every computer. */
function safeFileName(name: string): string {
  return name.replace(/[^\w.-]+/g, '-').replace(/-{2,}/g, '-').replace(/^-|-$/g, '') || 'document';
}
