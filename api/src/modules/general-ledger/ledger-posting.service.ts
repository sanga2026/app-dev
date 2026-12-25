import { Injectable, Logger } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { JournalService } from './journal.service';
import { JournalSource, VoucherType } from './entities/journal-entry.entity';

/**
 * Channels whose money never touches the drawer.
 *
 * A member paying in by NEFT, RTGS, IMPS or UPI, or moving money through the
 * app, is paying into the society's BANK account — the cash in the branch is
 * unchanged. Posting those to Cash in Hand inflated the drawer by every
 * electronic rupee and left the bank head at zero for ever, which is why a
 * society's books could show its entire reserves sitting in a cupboard.
 *
 * ATM stays on the cash side deliberately: an ATM holds the society's own
 * physical cash, loaded from the branch. It is a different drawer, not a bank
 * account, and a society that runs one would want it as its own head rather
 * than silently merged into the bank balance.
 */
export const NON_CASH_CHANNELS = new Set(['NEFT', 'RTGS', 'IMPS', 'UPI', 'ONLINE', 'MOBILE']);

/** Which of the society's own heads a counter movement passes through. */
export function fundingHeadForChannel(channel: string | null | undefined): string {
  return NON_CASH_CHANNELS.has((channel ?? 'BRANCH').toUpperCase())
    ? 'BANK_BALANCE'
    : 'CASH_IN_HAND';
}

/**
 * Turns the events the app already handles into double entries.
 *
 * This is the layer the rest of the codebase talks to — accounts, maker-
 * checker and the interest job call the semantic methods here rather than
 * composing debits and credits themselves. Three reasons that boundary
 * matters:
 *
 *  - **The accounting lives in one file.** "A processing fee is income" is a
 *    decision, and it should be written down once, not re-derived at three
 *    call sites that can drift apart.
 *  - **Every method is a no-op until a bank keeps books.** JournalService.post
 *    returns null when the bank has no chart, so existing banks behave exactly
 *    as they do today and nothing needs a feature flag.
 *  - **Every method takes the caller's EntityManager.** The ledger entry
 *    commits or rolls back with the transaction that caused it. A ledger that
 *    can disagree with the postings it accounts for is worse than none.
 *
 * Anything that throws in here would roll back a real customer transaction,
 * so a failure to POST is contained and logged rather than propagated — with
 * one exception: an unbalanced entry, which JournalService refuses outright,
 * because silently accepting one is the failure this whole feature exists to
 * prevent.
 */
@Injectable()
export class LedgerPostingService {
  private readonly logger = new Logger(LedgerPostingService.name);

  constructor(private readonly journal: JournalService) {}

  /**
   * What this branch's drawer actually holds, right now.
   *
   * Cash in Hand is an asset: debits less credits, scoped to the branch the
   * money would leave from. Used to refuse a payout the till cannot cover —
   * see AccountsService.postTransaction(). Takes the caller's manager so the
   * figure is read inside the same transaction that is about to change it,
   * rather than from a stale snapshot alongside it.
   *
   * Returns null when the bank keeps no books yet: there is no drawer to
   * check, and a bank without a chart must go on working exactly as before.
   */
  async cashInHand(
    bankId: string,
    branchId: string | null | undefined,
    manager: EntityManager,
  ): Promise<number | null> {
    const rows = await manager.query(
      `SELECT COALESCE(SUM(l.debit), 0) - COALESCE(SUM(l.credit), 0) AS bal
         FROM gl_accounts a
         JOIN journal_lines l ON l."glAccountId" = a.id AND l.deleted_at IS NULL
         JOIN journal_entries e ON e.id = l."entryId" AND e.deleted_at IS NULL
        WHERE a."bankId" = $1 AND a."systemKey" = 'CASH_IN_HAND' AND a.deleted_at IS NULL
          AND ($2::uuid IS NULL OR e."branchId" = $2::uuid)`,
      [bankId, branchId ?? null],
    );
    const head = await manager.query(
      `SELECT 1 FROM gl_accounts
        WHERE "bankId" = $1 AND "systemKey" = 'CASH_IN_HAND' AND deleted_at IS NULL LIMIT 1`,
      [bankId],
    );
    if (!head?.length) return null;
    return Number(Number(rows?.[0]?.bal ?? 0).toFixed(2));
  }

  /**
   * Everything this branch has to lend with: its drawer plus its balances at
   * the banks it keeps money in.
   *
   * A loan disbursement credits the member's savings account and moves no
   * cash, so Cash in Hand alone is the wrong measure of whether the society
   * can fund an advance — the money that actually backs it may be sitting at
   * the apex bank. Both are assets, so both are debits less credits, scoped
   * to the branch the advance is made from.
   *
   * Returns null when the bank keeps no books yet, exactly as cashInHand()
   * does: there is nothing to measure, and a bank without a chart must go on
   * working as before.
   */
  async branchFunds(
    bankId: string,
    branchId: string | null | undefined,
    manager: EntityManager,
  ): Promise<{ cash: number; bank: number; total: number } | null> {
    const head = await manager.query(
      `SELECT 1 FROM gl_accounts
        WHERE "bankId" = $1 AND "systemKey" = 'CASH_IN_HAND' AND deleted_at IS NULL LIMIT 1`,
      [bankId],
    );
    if (!head?.length) return null;

    // BANK_BALANCE is the seeded generic head; a society that has recorded
    // its real institutions also has one BALANCE head per bank, and those
    // are the ones its staff recognise. Both count — same set CashBankService
    // offers as a transfer destination, so the figure here agrees with what
    // the cash book shows.
    const rows = await manager.query(
      `SELECT
         COALESCE(SUM(CASE WHEN a."systemKey" = 'CASH_IN_HAND'
                           THEN l.debit - l.credit ELSE 0 END), 0) AS cash,
         COALESCE(SUM(CASE WHEN a."systemKey" <> 'CASH_IN_HAND'
                           THEN l.debit - l.credit ELSE 0 END), 0) AS bank
         FROM gl_accounts a
         JOIN journal_lines l ON l."glAccountId" = a.id AND l.deleted_at IS NULL
         JOIN journal_entries e ON e.id = l."entryId" AND e.deleted_at IS NULL
        WHERE a."bankId" = $1 AND a.deleted_at IS NULL AND a."isActive" = true
          AND (a."systemKey" IN ('CASH_IN_HAND', 'BANK_BALANCE')
               OR a."counterpartyRole" = 'BALANCE')
          AND ($2::uuid IS NULL OR e."branchId" = $2::uuid)`,
      [bankId, branchId ?? null],
    );
    const cash = Number(Number(rows?.[0]?.cash ?? 0).toFixed(2));
    const bank = Number(Number(rows?.[0]?.bank ?? 0).toFixed(2));
    return { cash, bank, total: Number((cash + bank).toFixed(2)) };
  }

  /**
   * A counter credit or debit on a deposit account.
   *
   * The contra depends on how the money physically moved: cash over the
   * counter moves Cash in Hand, while NEFT/RTGS/IMPS/UPI and the app move the
   * society's bank balance instead — see fundingHeadForChannel. This file
   * always said so; until now the code posted everything to Cash in Hand
   * regardless, which is the bug that kept the bank head empty.
   * A SYSTEM-channel posting is deliberately
   * skipped — those are always one leg of a composite event (disbursement,
   * interest, settlement) that posts its own complete entry, and posting here
   * too would double-count it.
   */
  /**
   * The ledger side of reversing a counter Credit/Debit: every entry booked
   * for that transaction (the counter voucher, and a pigmy agent's
   * commission on it) gets its mirror image, dated on the working date.
   * Without this a reversal moved the customer's balance but left Cash in
   * Hand and the deposit head as they were, so the books no longer matched
   * the accounts. Returns how many entries were reversed.
   */
  async onTransactionReversed(
    params: { bankId: string; transactionId: string; reason: string; userId: string },
    manager: EntityManager,
  ): Promise<number> {
    const rows: Array<{ id: string }> = await manager.query(
      `SELECT id FROM journal_entries
        WHERE "bankId" = $1 AND "transactionId" = $2
          AND "sourceType" IN ('COUNTER_TRANSACTION', 'PIGMY_AGENT_COMMISSION')
          AND "isReversed" = false AND "reversalOfEntryId" IS NULL AND deleted_at IS NULL
        ORDER BY created_at`,
      [params.bankId, params.transactionId],
    );
    for (const r of rows) {
      await this.journal.reverse(r.id, params.reason, params.userId, manager);
    }
    return rows.length;
  }

  async onCounterTransaction(
    params: {
      bankId: string;
      branchId?: string | null;
      accountId: string;
      accountType: string;
      accountNumber: string;
      customerName?: string | null;
      type: 'CREDIT' | 'DEBIT';
      amount: number;
      channel?: string | null;
      transactionId?: string | null;
      note?: string | null;
      userId?: string | null;
    },
    manager: EntityManager,
  ): Promise<void> {
    const channel = (params.channel ?? 'BRANCH').toUpperCase();
    if (channel === 'SYSTEM') return;

    const isCredit = params.type === 'CREDIT';
    const particular = params.customerName ?? params.accountNumber;
    // Which of the society's own heads the money actually moved through.
    // Posting every channel to Cash in Hand overstated the drawer by every
    // rupee that arrived electronically and left the bank head permanently
    // empty — and the day book's cash proof, the figure a branch closes on,
    // was wrong by that amount.
    const ourSide = fundingHeadForChannel(channel);

    await this.safePost(
      {
        bankId: params.bankId,
        branchId: params.branchId,
        voucherType: isCredit ? VoucherType.RECEIPT : VoucherType.PAYMENT,
        source: JournalSource.AUTO,
        sourceType: 'COUNTER_TRANSACTION',
        sourceId: params.accountId,
        transactionId: params.transactionId,
        narration: params.note ?? `${params.type} ${params.accountNumber}`,
        userId: params.userId,
        lines: isCredit
          ? [
              // Money in: the till (or the bank account) grows, and the
              // society now owes the member more than it did.
              { systemKey: ourSide, debit: params.amount, particular },
              {
                controlAccountType: params.accountType,
                credit: params.amount,
                accountId: params.accountId,
                particular,
              },
            ]
          : [
              {
                controlAccountType: params.accountType,
                debit: params.amount,
                accountId: params.accountId,
                particular,
              },
              { systemKey: ourSide, credit: params.amount, particular },
            ],
      },
      manager,
      'counter transaction',
    );
  }

  /**
   * An account-to-account transfer. One entry, not two: the money never
   * touches cash, it moves straight from one member's balance to another's,
   * and a single voucher is what the Day Book should show.
   */
  /**
   * The agent's commission on a pigmy collection.
   *
   * Booked the moment the money is collected, not when the agent is paid:
   * the society owes it from that instant, and a month of collections with no
   * matching expense would overstate the surplus for that month. Credit goes
   * to Sundry Creditors, so paying the agent later is an ordinary payment
   * voucher against that head rather than a second expense.
   *
   * Contained like every other automatic posting — a commission that cannot
   * be booked must never stop a member's deposit being accepted.
   */
  async onPigmyCommission(
    params: {
      bankId: string;
      branchId?: string | null;
      accountId: string;
      accountNumber: string;
      collectionAmount: number;
      commissionRate: number;
      agentName?: string | null;
      transactionId?: string | null;
      userId?: string | null;
    },
    manager: EntityManager,
  ): Promise<void> {
    const rate = Number(params.commissionRate) || 0;
    if (rate <= 0 || Number(params.collectionAmount) <= 0) return;

    const commission = Number(((Number(params.collectionAmount) * rate) / 100).toFixed(2));
    if (commission < 0.005) return;

    const particular = params.agentName
      ? `${params.agentName} — ${params.accountNumber}`
      : params.accountNumber;

    await this.safePost(
      {
        bankId: params.bankId,
        branchId: params.branchId,
        voucherType: VoucherType.JOURNAL,
        source: JournalSource.AUTO,
        sourceType: 'PIGMY_AGENT_COMMISSION',
        sourceId: params.accountId,
        transactionId: params.transactionId,
        narration: `Agent commission ${rate}% on pigmy collection ${params.accountNumber}`,
        userId: params.userId,
        lines: [
          { systemKey: 'EXPENSE_AGENT_COMMISSION', debit: commission, particular },
          { systemKey: 'SUNDRY_CREDITORS', credit: commission, particular },
        ],
      },
      manager,
      'pigmy agent commission',
    );
  }

  async onTransfer(
    params: {
      bankId: string;
      branchId?: string | null;
      fromAccountId: string;
      fromAccountType: string;
      fromName: string;
      /** Where the paying account is kept. */
      fromBranchId?: string | null;
      toAccountId: string;
      toAccountType: string;
      toName: string;
      /** Where the receiving account is kept. */
      toBranchId?: string | null;
      amount: number;
      reference?: string | null;
      transactionId?: string | null;
      userId?: string | null;
    },
    manager: EntityManager,
  ): Promise<void> {
    const fromBranch = params.fromBranchId ?? params.branchId ?? null;
    const toBranch = params.toBranchId ?? params.branchId ?? null;

    // A transfer between two branches is two branch events, not one.
    //
    // Posted as a single entry it would sit entirely in one branch's books:
    // the paying branch would show a deposit it never received, or the
    // receiving branch a withdrawal it never made, and neither branch's trial
    // balance would describe what actually happened at its counter. So it
    // splits, joined by the inter-branch head — the paying branch owes head
    // office less, the receiving branch owes it more, and the two cancel
    // society-wide.
    //
    // Within one branch nothing changes: one balanced entry, as before.
    if (fromBranch && toBranch && fromBranch !== toBranch) {
      const ref = params.reference ? ` (${params.reference})` : '';
      await this.safePost(
        {
          bankId: params.bankId,
          branchId: fromBranch,
          voucherType: VoucherType.JOURNAL,
          source: JournalSource.AUTO,
          sourceType: 'TRANSFER_OUT',
          sourceId: params.fromAccountId,
          transactionId: params.transactionId,
          narration: `Transfer ${params.fromName} to ${params.toName}${ref}`,
          userId: params.userId,
          lines: [
            {
              controlAccountType: params.fromAccountType,
              debit: params.amount,
              accountId: params.fromAccountId,
              particular: params.fromName,
            },
            { systemKey: 'INTER_BRANCH', credit: params.amount, particular: params.toName },
          ],
        },
        manager,
        'cross-branch transfer (paying branch)',
      );
      await this.safePost(
        {
          bankId: params.bankId,
          branchId: toBranch,
          voucherType: VoucherType.JOURNAL,
          source: JournalSource.AUTO,
          sourceType: 'TRANSFER_IN',
          sourceId: params.toAccountId,
          transactionId: params.transactionId,
          narration: `Transfer ${params.fromName} to ${params.toName}${ref}`,
          userId: params.userId,
          lines: [
            { systemKey: 'INTER_BRANCH', debit: params.amount, particular: params.fromName },
            {
              controlAccountType: params.toAccountType,
              credit: params.amount,
              accountId: params.toAccountId,
              particular: params.toName,
            },
          ],
        },
        manager,
        'cross-branch transfer (receiving branch)',
      );
      return;
    }

    await this.safePost(
      {
        bankId: params.bankId,
        branchId: fromBranch,
        voucherType: VoucherType.JOURNAL,
        source: JournalSource.AUTO,
        sourceType: 'TRANSFER',
        sourceId: params.fromAccountId,
        transactionId: params.transactionId,
        narration: `Transfer ${params.fromName} to ${params.toName}${params.reference ? ` (${params.reference})` : ''}`,
        userId: params.userId,
        lines: [
          {
            controlAccountType: params.fromAccountType,
            debit: params.amount,
            accountId: params.fromAccountId,
            particular: params.fromName,
          },
          {
            controlAccountType: params.toAccountType,
            credit: params.amount,
            accountId: params.toAccountId,
            particular: params.toName,
          },
        ],
      },
      manager,
      'transfer',
    );
  }

  /**
   * Loan disbursement — the entry that fixes the problem this feature was
   * built for.
   *
   * Today a processing fee is deducted from the borrower and then exists
   * nowhere as income; the share credit lands in a share account but is never
   * booked as capital. Here the whole event is one balanced voucher: the
   * society gains a receivable for the full sanctioned amount, and that is
   * split across what the borrower actually received, what was kept as fee,
   * and what was converted into their shareholding.
   */
  async onLoanDisbursement(
    params: {
      bankId: string;
      branchId?: string | null;
      loanId: string;
      loanAccountId: string;
      loanAccountType: string;
      loanNumber?: string | null;
      borrowerName: string;
      disbursedAmount: number;
      processingFee: number;
      shareCredit: number;
      netToWallet: number;
      walletAccountId?: string | null;
      walletAccountType?: string | null;
      shareAccountId?: string | null;
      /**
       * Amounts held back into the society's own heads — a building fund, a
       * welfare fund. Already validated as postable by
       * resolveLoanDeductions(); nothing here may be a control head, which is
       * why this takes resolved heads rather than raw ids.
       */
      deductions?: Array<{ glAccountId: string; amount: number; name?: string }>;
      userId?: string | null;
    },
    manager: EntityManager,
  ): Promise<void> {
    const lines: any[] = [
      {
        controlAccountType: params.loanAccountType,
        debit: params.disbursedAmount,
        accountId: params.loanAccountId,
        particular: params.borrowerName,
        remarks: params.loanNumber ?? undefined,
      },
    ];

    if (params.netToWallet > 0 && params.walletAccountType) {
      lines.push({
        controlAccountType: params.walletAccountType,
        credit: params.netToWallet,
        accountId: params.walletAccountId,
        particular: params.borrowerName,
      });
    } else if (params.netToWallet > 0) {
      // Paid out over the counter rather than into an account.
      lines.push({ systemKey: 'CASH_IN_HAND', credit: params.netToWallet, particular: params.borrowerName });
    }

    if (params.processingFee > 0) {
      lines.push({
        systemKey: 'INCOME_PROCESSING_FEE',
        credit: params.processingFee,
        particular: params.borrowerName,
      });
    }
    if (params.shareCredit > 0) {
      lines.push({
        systemKey: 'SHARE_CAPITAL',
        credit: params.shareCredit,
        accountId: params.shareAccountId,
        particular: params.borrowerName,
      });
    }

    // Each deduction credits the head the branch chose, as its own line. They
    // are part of THIS voucher rather than a separate entry because they are
    // part of this event: the receivable debited above is the full sanctioned
    // amount, and these are pieces of it that never reached the borrower.
    // Splitting them out would leave both entries unbalanced.
    for (const d of params.deductions ?? []) {
      if (!(d.amount > 0)) continue;
      lines.push({
        glAccountId: d.glAccountId,
        credit: d.amount,
        particular: params.borrowerName,
        remarks: d.name,
      });
    }

    await this.safePost(
      {
        bankId: params.bankId,
        branchId: params.branchId,
        voucherType: VoucherType.JOURNAL,
        source: JournalSource.AUTO,
        sourceType: 'LOAN_DISBURSEMENT',
        sourceId: params.loanId,
        narration: `Loan disbursed — ${params.borrowerName}${params.loanNumber ? ` (${params.loanNumber})` : ''}`,
        userId: params.userId,
        lines,
      },
      manager,
      'loan disbursement',
    );
  }

  /**
   * A repayment or settlement against a loan.
   *
   * The principal portion retires the receivable; the interest portion is
   * income. They are split because they mean different things on the
   * statements — one shrinks an asset, the other feeds Net Profit — and
   * collapsing them would make the P&L understate what the society earned.
   * Foreclosure charges and retained rounding are separate income heads for
   * the same reason.
   */
  async onLoanRepayment(
    params: {
      bankId: string;
      branchId?: string | null;
      loanId: string;
      loanAccountId: string;
      loanAccountType: string;
      loanNumber?: string | null;
      borrowerName: string;
      principalPaid: number;
      interestPaid: number;
      penaltyPaid?: number;
      foreclosureCharge?: number;
      roundingIncome?: number;
      /** Where the money came from: a member account, or the counter. */
      sourceAccountId?: string | null;
      sourceAccountType?: string | null;
      /** How it was paid at the counter: cash, or NEFT/UPI/… into the society's bank. */
      channel?: string | null;
      transactionId?: string | null;
      userId?: string | null;
    },
    manager: EntityManager,
  ): Promise<void> {
    const penalty = params.penaltyPaid ?? 0;
    const foreclosure = params.foreclosureCharge ?? 0;
    const rounding = params.roundingIncome ?? 0;
    const total = Number(
      (params.principalPaid + params.interestPaid + penalty + foreclosure + rounding).toFixed(2),
    );
    if (total <= 0) return;

    const lines: any[] = [];
    if (params.sourceAccountType) {
      lines.push({
        controlAccountType: params.sourceAccountType,
        debit: total,
        accountId: params.sourceAccountId,
        particular: params.borrowerName,
      });
    } else {
      // Paid electronically, the money lands in the society's bank account,
      // not the drawer — same rule as counter deposits (fundingHeadForChannel).
      lines.push({ systemKey: fundingHeadForChannel(params.channel), debit: total, particular: params.borrowerName });
    }

    if (params.principalPaid > 0) {
      lines.push({
        controlAccountType: params.loanAccountType,
        credit: params.principalPaid,
        accountId: params.loanAccountId,
        particular: params.borrowerName,
        remarks: 'Principal',
      });
    }
    // Interest already recognised by the accrual job sits in Interest
    // Receivable — collecting it CLEARS the receivable. Only interest that
    // was never accrued (a loan the job has not reached, or the part of a
    // period it has not posted yet) is income on collection. Crediting
    // income for all of it, as this used to, booked every accrued rupee
    // twice: once when it accrued and again when it was paid, and left the
    // receivable growing for ever.
    const receivable = await this.loanInterestReceivable(params.bankId, params.loanId, manager);
    let fromReceivable = Math.min(Math.max(receivable, 0), Number((params.interestPaid + penalty).toFixed(2)));
    fromReceivable = Number(fromReceivable.toFixed(2));
    if (fromReceivable > 0) {
      lines.push({
        systemKey: 'INTEREST_RECEIVABLE',
        credit: fromReceivable,
        particular: params.borrowerName,
        remarks: 'Accrued interest collected',
      });
    }
    // What is left after the receivable, interest first, then penalty.
    let left = fromReceivable;
    const interestIncome = Number(Math.max(0, params.interestPaid - left).toFixed(2));
    left = Math.max(0, left - params.interestPaid);
    const penaltyIncome = Number(Math.max(0, penalty - left).toFixed(2));
    if (interestIncome > 0) {
      lines.push({
        systemKey: 'INCOME_LOAN_INTEREST',
        credit: interestIncome,
        particular: params.borrowerName,
        remarks: 'Interest',
      });
    }
    if (penaltyIncome > 0) {
      lines.push({ systemKey: 'INCOME_PENAL_INTEREST', credit: penaltyIncome, particular: params.borrowerName });
    }
    if (foreclosure > 0) {
      lines.push({ systemKey: 'INCOME_FORECLOSURE', credit: foreclosure, particular: params.borrowerName });
    }
    if (rounding > 0) {
      lines.push({ systemKey: 'INCOME_ROUNDING', credit: rounding, particular: params.borrowerName });
    }

    await this.safePost(
      {
        bankId: params.bankId,
        branchId: params.branchId,
        voucherType: VoucherType.RECEIPT,
        source: JournalSource.AUTO,
        sourceType: 'LOAN_REPAYMENT',
        sourceId: params.loanId,
        transactionId: params.transactionId,
        narration: `Loan repayment — ${params.borrowerName}${params.loanNumber ? ` (${params.loanNumber})` : ''}`,
        userId: params.userId,
        lines,
      },
      manager,
      'loan repayment',
    );
  }

  /**
   * Interest credited to a member's deposit. The society's cost and the
   * member's gain, recorded together — the half that has never existed.
   */
  async onDepositInterest(
    params: {
      bankId: string;
      branchId?: string | null;
      accountId: string;
      accountType: string;
      accountNumber: string;
      customerName?: string | null;
      amount: number;
      transactionId?: string | null;
      userId?: string | null;
    },
    manager: EntityManager,
  ): Promise<void> {
    if (params.amount <= 0) return;
    const particular = params.customerName ?? params.accountNumber;
    await this.safePost(
      {
        bankId: params.bankId,
        branchId: params.branchId,
        voucherType: VoucherType.JOURNAL,
        source: JournalSource.AUTO,
        sourceType: 'DEPOSIT_INTEREST',
        sourceId: params.accountId,
        transactionId: params.transactionId,
        narration: `Interest credited — ${params.accountNumber}`,
        userId: params.userId,
        lines: [
          { systemKey: 'EXPENSE_DEPOSIT_INTEREST', debit: params.amount, particular },
          {
            controlAccountType: params.accountType,
            credit: params.amount,
            accountId: params.accountId,
            particular,
          },
        ],
      },
      manager,
      'deposit interest',
    );
  }

  /**
   * The paisa left over when a closing deposit's payout is rounded to the
   * rupee. `amount` is exact minus paid: positive means the society kept the
   * difference (income), negative means it paid the member a little more
   * (expense). Either way the member's control head ends at zero with the
   * account it mirrors.
   */
  async onClosureRounding(
    params: {
      bankId: string;
      branchId?: string | null;
      accountId: string;
      accountType: string;
      accountNumber: string;
      amount: number;
      transactionId?: string | null;
      userId?: string | null;
    },
    manager: EntityManager,
  ): Promise<void> {
    const amt = Number(Math.abs(params.amount).toFixed(2));
    if (amt <= 0) return;
    const kept = params.amount > 0;
    const control = { controlAccountType: params.accountType, accountId: params.accountId, particular: params.accountNumber };
    await this.safePost(
      {
        bankId: params.bankId,
        branchId: params.branchId,
        voucherType: VoucherType.JOURNAL,
        source: JournalSource.AUTO,
        sourceType: 'CLOSURE_ROUNDING',
        sourceId: params.accountId,
        transactionId: params.transactionId,
        narration: `Rounding on closure — ${params.accountNumber}`,
        userId: params.userId,
        lines: kept
          ? [{ ...control, debit: amt }, { systemKey: 'INCOME_ROUNDING', credit: amt, particular: params.accountNumber }]
          : [{ systemKey: 'EXPENSE_OTHER', debit: amt, particular: params.accountNumber }, { ...control, credit: amt }],
      },
      manager,
      'closure rounding',
    );
  }

  /**
   * One-off repair for loan interest counted twice.
   *
   * Before onLoanRepayment() cleared Interest Receivable, collecting interest
   * the accrual job had already recognised booked it as income a second time
   * and left the receivable standing. For each loan, the receivable in the
   * books should equal what the member still owes (interestOutstanding while
   * the loan runs, ₹0 once it is closed); anything ABOVE that is the double
   * count. It is taken back out of income, one balanced entry per loan
   * (sourceId = the loan, so the per-loan receivable that future repayments
   * read is right too), dated today in the open period.
   *
   * A receivable BELOW what is owed is not a double count — that interest was
   * simply never accrued in the books (recognised on collection instead) —
   * and is left alone. Safe to re-run: a repaired loan has nothing left over.
   */
  async correctLoanInterestDoubleCount(
    bankId: string,
    manager: EntityManager,
    opts: { dryRun: boolean; userId?: string | null },
  ): Promise<{ loans: Array<{ loanId: string; loanNumber: string | null; branchId: string | null; status: string; inBooks: number; owed: number; excess: number; entryNumber?: string | null }>; total: number; posted: boolean }> {
    const rows: any[] = await manager.query(
      `WITH r AS (
         SELECT e."sourceId" AS loan, SUM(l.debit - l.credit) AS rec
           FROM journal_lines l
           JOIN journal_entries e ON e.id = l."entryId" AND e.deleted_at IS NULL
           JOIN gl_accounts g ON g.id = l."glAccountId" AND g."systemKey" = 'INTEREST_RECEIVABLE'
          WHERE e."bankId" = $1 AND l.deleted_at IS NULL
          GROUP BY 1)
       SELECT la.id AS "loanId", la."loanNumber", la."branchId", la.status,
              ROUND(r.rec, 2) AS "inBooks",
              CASE WHEN la.status = 'DISBURSED' THEN COALESCE(la."interestOutstanding", 0) ELSE 0 END AS owed,
              TRIM(CONCAT(c."firstName", ' ', c."lastName")) AS borrower
         FROM r JOIN loan_applications la ON la.id = r.loan
         LEFT JOIN customers c ON c.id = la."customerId"
        WHERE la."bankId" = $1`,
      [bankId],
    );
    const loans = rows
      .map((r) => ({
        loanId: r.loanId, loanNumber: r.loanNumber, branchId: r.branchId, status: r.status,
        inBooks: Number(r.inBooks), owed: Number(Number(r.owed).toFixed(2)),
        excess: Number((Number(r.inBooks) - Number(r.owed)).toFixed(2)), borrower: r.borrower as string,
      }))
      .filter((l) => l.excess >= 0.01);
    const total = Number(loans.reduce((s, l) => s + l.excess, 0).toFixed(2));
    if (opts.dryRun || !loans.length) {
      return { loans: loans.map(({ borrower, ...l }) => l), total, posted: false };
    }
    const out: any[] = [];
    for (const l of loans) {
      const particular = l.borrower || l.loanNumber || 'Loan';
      // Straight through JournalService.post, not safePost: a correction that
      // silently failed would leave the books claiming to be fixed.
      const entry = await this.journal.post(
        {
          bankId,
          branchId: l.branchId,
          voucherType: VoucherType.JOURNAL,
          source: JournalSource.AUTO,
          sourceType: 'LOAN_INTEREST_CORRECTION',
          sourceId: l.loanId,
          narration: `Correction — interest on ${l.loanNumber ?? 'loan'} was counted twice (when accrued and again when paid)`,
          userId: opts.userId ?? null,
          lines: [
            { systemKey: 'INCOME_LOAN_INTEREST', debit: l.excess, particular, remarks: 'Double-counted interest taken back' },
            { systemKey: 'INTEREST_RECEIVABLE', credit: l.excess, particular, remarks: 'Receivable brought to what is owed' },
          ],
        } as any,
        manager,
      );
      const { borrower, ...rest } = l;
      out.push({ ...rest, entryNumber: (entry as any)?.entryNumber ?? null });
    }
    this.logger.warn(`[LEDGER_REPAIR] bank ${bankId}: took back ₹${total} of double-counted loan interest across ${out.length} loan(s)`);
    return { loans: out, total, posted: true };
  }

  /** What this loan still has in Interest Receivable: accrued, not yet collected. */
  async loanInterestReceivable(bankId: string, loanId: string, manager: EntityManager): Promise<number> {
    const rows = await manager.query(
      `SELECT COALESCE(SUM(l.debit - l.credit), 0) AS bal
         FROM journal_lines l
         JOIN journal_entries e ON e.id = l."entryId" AND e.deleted_at IS NULL
         JOIN gl_accounts g ON g.id = l."glAccountId"
        WHERE e."bankId" = $1 AND e."sourceId" = $2 AND g."systemKey" = 'INTEREST_RECEIVABLE'
          AND l.deleted_at IS NULL`,
      [bankId, loanId],
    );
    return Number(Number(rows?.[0]?.bal ?? 0).toFixed(2));
  }

  /**
   * Interest accrued on a loan but not yet collected.
   *
   * Recognised when earned, not when received: the society has a receivable
   * the moment the period elapses. The later repayment clears that receivable
   * rather than booking the income a second time — which is why
   * onLoanRepayment credits the income head only for what it actually
   * collects, and why a society running cash-basis books would want this hook
   * disabled rather than reinterpreted.
   */
  async onLoanInterestAccrual(
    params: {
      bankId: string;
      branchId?: string | null;
      loanId: string;
      loanNumber?: string | null;
      borrowerName?: string | null;
      interestAccrued: number;
      penaltyAccrued?: number;
      userId?: string | null;
    },
    manager: EntityManager,
  ): Promise<void> {
    const penalty = params.penaltyAccrued ?? 0;
    const base = Number((params.interestAccrued - penalty).toFixed(2));
    const total = Number((base + penalty).toFixed(2));
    if (total <= 0) return;

    const particular = params.borrowerName ?? params.loanNumber ?? 'Loan';
    const lines: any[] = [
      { systemKey: 'INTEREST_RECEIVABLE', debit: total, particular },
    ];
    if (base > 0) lines.push({ systemKey: 'INCOME_LOAN_INTEREST', credit: base, particular });
    if (penalty > 0) lines.push({ systemKey: 'INCOME_PENAL_INTEREST', credit: penalty, particular });

    await this.safePost(
      {
        bankId: params.bankId,
        branchId: params.branchId,
        voucherType: VoucherType.JOURNAL,
        source: JournalSource.AUTO,
        sourceType: 'LOAN_INTEREST_ACCRUAL',
        sourceId: params.loanId,
        narration: `Interest accrued — ${particular}${params.loanNumber ? ` (${params.loanNumber})` : ''}`,
        userId: params.userId,
        lines,
      },
      manager,
      'loan interest accrual',
    );
  }

  /**
   * Post, but never let a ledger problem destroy a real customer transaction.
   *
   * The judgement here: a failed POSTING is a correctness emergency the
   * ledger's own reconciliation will surface within a day, whereas a
   * rolled-back disbursement is a member standing at a counter without their
   * money. So this contains and logs rather than rethrows — loudly, at error
   * level, with the event named, because a silent gap in the books is exactly
   * what we are trying to abolish.
   */
  private async safePost(input: any, manager: EntityManager, what: string): Promise<void> {
    try {
      await this.journal.post(input, manager);
    } catch (err) {
      this.logger.error(
        `[LEDGER_POST_FAILED] ${what} for bank ${input.bankId} (${input.sourceType}/${input.sourceId}) — ` +
          `the customer transaction stands, but the books are now short one entry: ${(err as Error).message}`,
        (err as Error).stack,
      );
    }
  }
}
