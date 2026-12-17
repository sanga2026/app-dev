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
import { CodedBadRequestException, CodedNotFoundException } from '../../common/utils/coded-exception.util';
import { CustomFieldDefinitionEntity } from '../custom-fields/entities/custom-field-definition.entity';
import {
  DOCUMENT_TYPE_INFO, DocumentContext, DocumentType, MORE_FIELD_PROPS, MoreFieldColumn, customFieldKey, fieldKind, registerMoreFields,
} from './document-catalog';

export interface PrintRequest {
  accountId?: string;
  customerId?: string;
  dateFrom?: string;
  dateTo?: string;
  /** Financial year as "2025-26" (1 Apr 2025 – 31 Mar 2026). */
  financialYear?: string;
  asOf?: string;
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

    if (info.subject === 'ACCOUNT') {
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

    if (branchId) {
      const branch = await this.branches.findOne({ where: { id: branchId } });
      if (branch) this.putBranch(ctx, branch);
    }
    const now = new Date();
    Object.assign(ctx.values, {
      'document.date': ymd(now),
      'document.generatedAt': now.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: bank.timezone || 'Asia/Kolkata' }),
      'document.generatedBy': [user.firstName, user.lastName].filter(Boolean).join(' ') || user.username,
      'document.place': ctx.values['branch.city'] || bank.city || '',
      'document.reference': `DOC-${ymd(now).replace(/-/g, '')}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
    });
    return { ctx, title: info.label, fileName: `${fileKey}.pdf` };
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
