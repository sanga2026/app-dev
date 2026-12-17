import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { runInTransaction, Propagation } from 'typeorm-transactional';
import { AfterCommit } from '../../common/tenant/after-commit';
import { runAsPlatform } from '../../common/tenant/run-as-platform.util';
import { AccountEntity, AccountType } from '../accounting/entities/account.entity';
import { TransactionEntity } from '../accounting/entities/transaction.entity';
import { CustomerEntity } from '../customers/entities/customer.entity';
import { LoanApplicationEntity } from '../loans/entities/loan-application.entity';
import { AccountProductEntity } from '../account-products/entities/account-product.entity';
import { UserEntity } from '../users/entities/user.entity';
import { MessageCenterService, MessageRequest, maskAccount, msgDate, msgMoney, msgTime } from './message-center.service';

const LOAN_TYPES = new Set<string>([
  ...Object.values(AccountType).filter((t) => String(t).endsWith('_LOAN')),
  'MICROFINANCE', 'WORKING_CAPITAL', 'TRADE_FINANCE', 'BILL_DISCOUNTING', 'LOAN_AGAINST_DEPOSIT', 'CASH_CREDIT',
]);
const TERM_TYPES = new Set(['FIXED_DEPOSIT', 'RECURRING_DEPOSIT', 'FD', 'RD', 'TERM_DEPOSIT']);

const CHANNEL_WORDS: Record<string, string> = {
  BRANCH: 'Cash at branch', CASH: 'Cash at branch', TRANSFER: 'Transfer', NEFT: 'NEFT', RTGS: 'RTGS', IMPS: 'IMPS',
  UPI: 'UPI', CHEQUE: 'Cheque', ATM: 'ATM', ONLINE: 'Online', SYSTEM: 'Automatic', AGENT: 'Agent collection',
};

const humanize = (v: string) => v.toLowerCase().replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

/**
 * The banking events that message customers and staff. Each method is
 * called by the feature right after its work, inside the request; the
 * message itself is built and sent only once that work has been saved
 * (AfterCommit), outside any transaction, and never makes the feature fail.
 */
@Injectable()
export class BankingMessagesService {
  private readonly logger = new Logger(BankingMessagesService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly center: MessageCenterService,
  ) {}

  /** Runs `build` after commit, with the bank's data visible, then sends. */
  private after(bankId: string | null, operation: string, build: () => Promise<MessageRequest[] | MessageRequest | null>) {
    // A background job has no request to wait for: give its own
    // transaction a moment to commit so the message shows the new figures.
    const schedule = AfterCommit.active() ? (t: () => void) => AfterCommit.add(t) : (t: () => void) => setTimeout(t, 3000);
    schedule(() => {
      runInTransaction(async () => {
        const reqs = await runAsPlatform(this.dataSource, build, bankId);
        if (reqs && (!Array.isArray(reqs) || reqs.length)) await this.center.send(reqs, operation);
      }, { propagation: Propagation.NOT_SUPPORTED }).catch((e) => this.logger.warn(`${operation}: message not sent: ${e?.message ?? e}`));
    });
  }

  /** A loan's own account — its money moves are told by the loan messages. */
  private async isLoanAccount(a: AccountEntity) {
    if (LOAN_TYPES.has(String(a.accountType))) return true;
    return (await this.repo(LoanApplicationEntity).count({ where: { loanAccountId: a.id } })) > 0;
  }

  private repo<T>(e: new () => T) {
    return this.dataSource.getRepository(e as any) as any;
  }

  private customerValues(c: CustomerEntity | null | undefined) {
    const name = c ? [c.firstName, c.middleName, c.lastName].filter(Boolean).join(' ').trim() : '';
    return { 'customer.name': name, 'customer.firstName': c?.firstName ?? '', 'customer.cif': c?.customerNumber ?? '' };
  }

  private to(c: CustomerEntity | null | undefined) {
    return { email: c?.email ?? null, phone: c?.phoneNumber ?? null };
  }

  private async accountValues(a: AccountEntity) {
    let type = humanize(String(a.accountType));
    if (a.productId) {
      const p = await this.repo(AccountProductEntity).findOne({ where: { id: a.productId } });
      if (p?.productName) type = p.productName;
    }
    return {
      'account.number': a.accountNumber, 'account.masked': maskAccount(a.accountNumber), 'account.type': type,
      'account.balance': msgMoney(a.availableBalance ?? a.currentBalance),
    };
  }

  private depositValues(a: AccountEntity) {
    return {
      'deposit.number': a.accountNumber, 'deposit.amount': msgMoney(a.interestPrincipalBase ?? a.currentBalance),
      'deposit.rate': a.interestRate != null ? `${Number(a.interestRate)}%` : '',
      'deposit.maturityAmount': msgMoney(a.finalPayoutAmount ?? a.currentBalance), 'deposit.maturityDate': msgDate(a.maturityDate),
    };
  }

  private loanValues(l: LoanApplicationEntity, accountNumber?: string | null) {
    const p = Number(l.principalOutstanding ?? 0);
    const i = Number(l.interestOutstanding ?? 0);
    return {
      'loan.number': accountNumber ?? l.loanNumber ?? '', 'loan.amount': msgMoney(l.disbursedAmount ?? l.loanAmount),
      'loan.outstanding': msgMoney(p + i), 'loan.principal': msgMoney(p), 'loan.interest': msgMoney(i),
      'loan.emi': msgMoney(l.emiAmount ?? 0), 'loan.dueDate': msgDate(l.dueDate),
    };
  }

  private txnValues(t: TransactionEntity) {
    const when = t.createdAt ?? new Date();
    return {
      'txn.amount': msgMoney(t.amount), 'txn.date': msgDate(t.valueDate ?? when), 'txn.time': msgTime(when),
      'txn.reference': t.transactionNumber ?? t.reference ?? '', 'txn.narration': t.note || (t.type === 'CREDIT' ? 'Deposit' : 'Withdrawal'),
      'txn.mode': CHANNEL_WORDS[String(t.channel)] ?? humanize(String(t.channel ?? '')),
    };
  }

  // ── Customers and accounts ──────────────────────────────────────────────

  customerRegistered(bankId: string, customerId: string) {
    this.after(bankId, 'Customer registered', async () => {
      const c: CustomerEntity | null = await this.repo(CustomerEntity).findOne({ where: { id: customerId } });
      if (!c) return null;
      return { event: 'CUSTOMER_WELCOME', bankId, branchId: c.branchId, to: this.to(c), values: this.customerValues(c) };
    });
  }

  accountOpened(bankId: string, accountId: string) {
    this.after(bankId, 'Account opened', async () => {
      const a: AccountEntity | null = await this.repo(AccountEntity).findOne({ where: { id: accountId }, relations: ['customer'] });
      if (!a || (await this.isLoanAccount(a))) return null; // a loan account opens with the loan's own messages
      return { event: 'ACCOUNT_OPENED', bankId, branchId: a.branchId, to: this.to(a.customer), values: { ...this.customerValues(a.customer), ...(await this.accountValues(a)) } };
    });
  }

  accountClosed(bankId: string, accountId: string) {
    this.after(bankId, 'Account closed', async () => {
      const a: AccountEntity | null = await this.repo(AccountEntity).findOne({ where: { id: accountId }, relations: ['customer'] });
      if (!a) return null;
      const values = { ...this.customerValues(a.customer), ...(await this.accountValues(a)) };
      if (TERM_TYPES.has(String(a.accountType))) {
        return { event: 'DEPOSIT_MATURED', bankId, branchId: a.branchId, to: this.to(a.customer), values: { ...values, ...this.depositValues(a) } };
      }
      return { event: 'ACCOUNT_CLOSED', bankId, branchId: a.branchId, to: this.to(a.customer), values };
    });
  }

  // ── Money ───────────────────────────────────────────────────────────────

  /** Credit / debit / pigmy alert for one posted transaction. Loan
   * accounts are left to the loan's own messages. */
  transaction(bankId: string, transactionId: string) {
    this.after(bankId, 'Transaction alert', async () => {
      const t: TransactionEntity | null = await this.repo(TransactionEntity).findOne({ where: { id: transactionId } });
      if (!t) return null;
      const a: AccountEntity | null = await this.repo(AccountEntity).findOne({ where: { id: t.accountId }, relations: ['customer'] });
      if (!a || (await this.isLoanAccount(a))) return null;
      const event = t.type === 'DEBIT' ? 'AMOUNT_DEBITED' : a.accountType === AccountType.PIGMY ? 'PIGMY_COLLECTED' : 'AMOUNT_CREDITED';
      return {
        event, bankId, branchId: a.branchId, to: this.to(a.customer),
        values: { ...this.customerValues(a.customer), ...(await this.accountValues(a)), ...this.txnValues(t) },
      };
    });
  }

  interestCredited(bankId: string, accountId: string, amount: number, period: string) {
    this.after(bankId, 'Interest credited', async () => {
      const a: AccountEntity | null = await this.repo(AccountEntity).findOne({ where: { id: accountId }, relations: ['customer'] });
      if (!a) return null;
      return {
        event: 'INTEREST_CREDITED', bankId, branchId: a.branchId, to: this.to(a.customer),
        values: { ...this.customerValues(a.customer), ...(await this.accountValues(a)), 'interest.amount': msgMoney(amount), 'interest.period': period },
      };
    });
  }

  depositRenewed(bankId: string, accountId: string) {
    this.after(bankId, 'Deposit renewed', async () => {
      const a: AccountEntity | null = await this.repo(AccountEntity).findOne({ where: { id: accountId }, relations: ['customer'] });
      if (!a) return null;
      return {
        event: 'DEPOSIT_RENEWED', bankId, branchId: a.branchId, to: this.to(a.customer),
        values: { ...this.customerValues(a.customer), ...(await this.accountValues(a)), ...this.depositValues(a) },
      };
    });
  }

  // ── Loans ───────────────────────────────────────────────────────────────

  private async loanContext(loanId: string) {
    const l: LoanApplicationEntity | null = await this.repo(LoanApplicationEntity).findOne({ where: { id: loanId }, relations: ['customer'] });
    if (!l) return null;
    const acc: AccountEntity | null = l.loanAccountId ? await this.repo(AccountEntity).findOne({ where: { id: l.loanAccountId } }) : null;
    return { l, acc };
  }

  loanDisbursed(bankId: string | null, loanId: string) {
    this.after(bankId, 'Loan disbursed', async () => {
      const ctx = await this.loanContext(loanId);
      if (!ctx || !ctx.l.disbursedAt) return null;
      const { l, acc } = ctx;
      return {
        event: 'LOAN_DISBURSED', bankId: l.bankId, branchId: l.branchId, to: this.to(l.customer),
        values: { ...this.customerValues(l.customer), ...this.loanValues(l, acc?.accountNumber), 'txn.amount': msgMoney(l.disbursedAmount ?? l.loanAmount), 'txn.date': msgDate(l.disbursedAt) },
      };
    });
  }

  /** The newest payment on the loan (just posted by repay / settle). */
  loanRepayment(bankId: string | null, loanId: string) {
    this.after(bankId, 'Loan repayment', async () => {
      const ctx = await this.loanContext(loanId);
      if (!ctx?.acc) return null;
      const { l, acc } = ctx;
      const t: TransactionEntity | null = await this.repo(TransactionEntity).findOne({
        where: { accountId: acc.id, type: 'CREDIT', reversed: false }, order: { createdAt: 'DESC' },
      });
      if (!t || Date.now() - new Date(t.createdAt).getTime() > 10 * 60_000) return null;
      return {
        event: 'LOAN_REPAYMENT', bankId: l.bankId, branchId: l.branchId, to: this.to(l.customer),
        values: { ...this.customerValues(l.customer), ...this.loanValues(l, acc.accountNumber), ...this.txnValues(t) },
      };
    });
  }

  /** Overdue reminder to the member — sent now (the reminder run records
   * whether it went). */
  async loanOverdueNow(l: LoanApplicationEntity, accountNumber: string, overdueDays: number, operation: string) {
    return this.center.send({
      event: 'LOAN_OVERDUE', bankId: l.bankId, branchId: l.branchId, to: this.to(l.customer),
      values: { ...this.customerValues(l.customer), ...this.loanValues(l, accountNumber), 'loan.overdueDays': String(overdueDays) },
    }, operation);
  }

  /** "Follow up" to the branch staff about an overdue loan. */
  loanOverdueStaff(l: LoanApplicationEntity, accountNumber: string, overdueDays: number, staff: UserEntity[], link: string) {
    if (!staff.length) return;
    this.center.later(staff.map((u) => ({
      event: 'LOAN_OVERDUE_STAFF', bankId: l.bankId, branchId: l.branchId,
      to: { userId: u.id, email: u.email, phone: u.phoneNumber },
      values: { ...this.customerValues(l.customer), ...this.loanValues(l, accountNumber), 'loan.overdueDays': String(overdueDays), 'staff.name': `${u.firstName ?? ''} ${u.lastName ?? ''}`.trim() },
      link,
    })), 'Loan overdue staff notice');
  }

  // ── Staff ───────────────────────────────────────────────────────────────

  /** Something waits for this user's approval. */
  approvalRequested(approverId: string, title: string, detail: string, requestedBy: string, link: string) {
    AfterCommit.add(() => {
      runInTransaction(async () => {
        const u: UserEntity | null = await runAsPlatform(this.dataSource, () => this.repo(UserEntity).findOne({ where: { id: approverId } }));
        if (!u || !u.isActive) return;
        await this.center.send({
          event: 'APPROVAL_REQUESTED', bankId: u.bankId ?? null, branchId: u.branchId ?? null,
          to: { userId: u.id, email: u.email, phone: u.phoneNumber },
          values: { 'staff.name': `${u.firstName ?? ''} ${u.lastName ?? ''}`.trim() || u.username, 'approval.title': title, 'approval.detail': detail, 'approval.requestedBy': requestedBy },
          link,
        }, 'Approval waiting');
      }, { propagation: Propagation.NOT_SUPPORTED }).catch((e) => this.logger.warn(`Approval message not sent: ${e?.message ?? e}`));
    });
  }
}
