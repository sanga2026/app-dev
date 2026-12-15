import { Injectable, Logger } from '@nestjs/common';
import { EntityManager, IsNull, MoreThan } from 'typeorm';
import {
  BusinessClock,
  parseDateOnly,
  toDateOnly,
  yearEndsBetween,
} from '../../common/business-date/business-clock';
import { CodedBadRequestException } from '../../common/utils/coded-exception.util';
import { generateReference } from '../../common/utils/reference-generator.util';
import { JournalService } from '../general-ledger/journal.service';
import { LedgerPostingService } from '../general-ledger/ledger-posting.service';
import { LoanApplicationEntity } from '../loans/entities/loan-application.entity';
import { AccountEntity, AccountStatus } from './entities/account.entity';
import { TransactionChannel, TransactionEntity } from './entities/transaction.entity';
import { computeDepositAccrual, INTEREST_BEARING_ACCOUNT_TYPES, RENEWABLE_DEPOSIT_TYPES } from './deposit-interest.util';
import { realizeDepositInterest, realizeLoanAccrual } from './interest-realization.util';
import { depositAnchorAt, loanStateAt } from './backdate.util';

/**
 * What changes when an entry is made on a PAST working date.
 *
 * The entry itself is simply dated that day (BusinessClock does that for
 * every posting path). What needs care is everything the system already did
 * AFTER that day on the same account — chiefly interest:
 *
 *  1. Refuse if a person has already posted to the account after that date.
 *     Slotting an entry in front of later real activity would silently
 *     rewrite every statement line, balance and interest split since; that is
 *     a correction to be made in date order, not a back-dated entry.
 *  2. Take back the interest the system posted after that date — deposit
 *     interest credits are reversed (append-only: a reversing row per credit,
 *     each on its original date, and the ledger entry reversed on its own
 *     date too); loan interest accrued past it is taken back out of what the
 *     member owes, with its accrual journals reversed.
 *  3. Make the entry, as of that date.
 *  4. If the account is still open, recalculate interest from that date up
 *     to today on the new balance, split at each 31 March so each financial
 *     year carries its own share — "the rest carries forward".
 *  5. Re-run the statement's running balance from that date.
 *
 * Every method is a no-op when the user is working on today.
 */
@Injectable()
export class BackdatedPostingService {
  private readonly logger = new Logger(BackdatedPostingService.name);

  constructor(
    private readonly ledger: LedgerPostingService,
    private readonly journal: JournalService,
  ) {}

  /**
   * Take the ledger's per-financial-year numbering locks for every year from
   * the working date's to today's, oldest first, before anything else.
   *
   * JournalService numbers entries under a transaction-scoped advisory lock
   * per bank per financial year. A back-dated posting writes into more than
   * one year (the entry itself, then interest recalculated up to today), and
   * the order it reached them depended on the path — so two clerks working
   * on different past dates could each hold one year and wait for the other:
   * a deadlock. Taking them all up front, in year order, makes every
   * request queue the same way. The later acquisitions are re-entrant.
   */
  private async lockYears(manager: EntityManager, bankId: string, wd: string): Promise<void> {
    const from = parseDateOnly(wd)!;
    const fy = (d: Date) => (d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1);
    for (let y = fy(from); y <= fy(new Date()); y++) {
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`gl-entry-no:${bankId}:${y}`]);
    }
  }

  /** The working date in force, or null for today. */
  workingDate(): string | null {
    return BusinessClock.workingDate();
  }

  /**
   * Step 1. Staff entries (anything not posted by the system itself) dated
   * after the working date block a back-dated entry on this account.
   */
  async assertNoLaterEntries(manager: EntityManager, accountId: string): Promise<void> {
    const wd = BusinessClock.workingDate();
    if (!wd) return;
    const rows: Array<{ d: string; n: string | null }> = await manager.query(
      `SELECT t."valueDate"::text AS d, t."transactionNumber" AS n
         FROM transactions t
        WHERE t."accountId" = $1 AND t.deleted_at IS NULL
          -- Everything except the system's own interest postings, which
          -- step 2 takes back and recalculates. A loan disbursal or share
          -- credit is SYSTEM-channel too, but it is real activity.
          AND NOT (channel = 'SYSTEM' AND "interestComponent" IS NOT NULL)
          AND reversed = false
          AND "reversalOfTransactionId" IS NULL
          AND t."valueDate" > $2::date
        ORDER BY t."valueDate" DESC LIMIT 1`,
      [accountId, wd],
    );
    if (rows.length) {
      throw new CodedBadRequestException(
        'WORKING_DATE.ACCOUNT_HAS_LATER_ENTRIES',
        `This account already has entries dated after ${wd} (the latest is dated ${rows[0].d}). `
          + 'A back-dated entry would change every statement line since then. '
          + 'Make this entry on the current date, or reverse the later entries first.',
        { date: wd, latest: rows[0].d },
      );
    }
  }

  // ── Deposits ────────────────────────────────────────────────────────────

  /**
   * Steps 1–2 for a deposit/savings account. Call with the account row
   * already locked, before the back-dated movement is applied.
   */
  async prepareDeposit(manager: EntityManager, account: AccountEntity, userId: string): Promise<void> {
    const wd = BusinessClock.workingDate();
    if (!wd) return;
    await this.lockYears(manager, account.bankId, wd);
    await this.assertNoLaterEntries(manager, account.id);
    if (account.openedAt && toDateOnly(new Date(account.openedAt)) > wd) {
      throw new CodedBadRequestException(
        'WORKING_DATE.ACCOUNT_OPENED_AFTER',
        `This account was opened on ${toDateOnly(new Date(account.openedAt))}, after ${wd}.`,
        { date: wd, openedOn: toDateOnly(new Date(account.openedAt)) },
      );
    }
    if (!INTEREST_BEARING_ACCOUNT_TYPES.includes(account.accountType)) return;

    // Where this account's interest chain starts: its opening, or for a term
    // deposit the start of its current term. A term renewed AFTER the working
    // date ran on different terms from then — not something to unwind here.
    let origin = account.openedAt ? new Date(account.openedAt) : null;
    if (RENEWABLE_DEPOSIT_TYPES.includes(account.accountType) && account.maturityDate && account.tenureMonths) {
      const m = new Date(account.maturityDate);
      const termStart = new Date(m.getFullYear(), m.getMonth() - Number(account.tenureMonths), m.getDate());
      if (toDateOnly(termStart) > wd) {
        throw new CodedBadRequestException(
          'WORKING_DATE.DEPOSIT_RENEWED_AFTER',
          `This deposit was renewed on ${toDateOnly(termStart)}, after ${wd}. Make this entry on the current date.`,
          { date: wd, renewedOn: toDateOnly(termStart) },
        );
      }
      if (!origin || termStart.getTime() > origin.getTime()) origin = termStart;
    }

    const later = await manager.find(TransactionEntity, {
      where: {
        accountId: account.id,
        channel: TransactionChannel.SYSTEM,
        type: 'CREDIT',
        reversed: false,
        reversalOfTransactionId: IsNull(),
        valueDate: MoreThan(wd as any),
      },
      order: { valueDate: 'ASC', createdAt: 'ASC' },
    });
    const credits = later.filter((t) => Number(t.interestComponent ?? 0) > 0);
    if (!credits.length) {
      // Nothing posted since — but the anchor may still sit past the working
      // date (an accrual that credited nothing still moves it). Pull it back.
      if (origin && account.lastInterestAppliedDate && new Date(account.lastInterestAppliedDate).getTime() > BusinessClock.now().getTime()) {
        account.lastInterestAppliedDate = await this.depositAnchorBefore(manager, account, origin, wd);
        await manager.save(account);
      }
      return;
    }

    const reason = `Interest recalculated for an entry dated ${wd}`;
    let total = 0;
    for (const c of credits) {
      const amount = Number(c.amount);
      total += amount;
      account.currentBalance = Number((Number(account.currentBalance) - amount).toFixed(2));
      account.availableBalance = Number((Number(account.availableBalance) - amount).toFixed(2));
      await manager.save(
        manager.create(TransactionEntity, {
          accountId: account.id,
          bankId: account.bankId,
          transactionNumber: generateReference('TXN'),
          type: 'DEBIT',
          amount,
          interestComponent: -amount,
          note: `Interest reversed — ${reason}`,
          channel: TransactionChannel.SYSTEM,
          valueDate: c.valueDate,
          runningBalanceSnapshot: account.currentBalance,
          reversalOfTransactionId: c.id,
          reversalReason: reason,
          createdBy: userId,
          updatedBy: userId,
        } as any),
      );
      c.reversed = true;
      c.updatedBy = userId;
      await manager.save(c);
    }

    // The matching ledger entries, each reversed on its own date so every
    // financial year gives back exactly the interest it was charged.
    await this.reverseJournals(manager, account.bankId, 'DEPOSIT_INTEREST', account.id, wd, reason, userId);

    if (origin) {
      account.lastInterestAppliedDate = await this.depositAnchorBefore(manager, account, origin, wd);
    }
    account.updatedBy = userId;
    await manager.save(account);
    this.logger.log(
      `[BACKDATE] ${account.accountNumber}: reversed ${credits.length} interest credit(s) worth ₹${total.toFixed(2)} dated after ${wd}`,
    );
  }

  /**
   * The anchor as it was just before the first credit we took back: the
   * chain boundary at the last interest credit still standing (on or before
   * the working date), or the chain origin when there is none.
   */
  private async depositAnchorBefore(
    manager: EntityManager,
    account: AccountEntity,
    origin: Date,
    wd: string,
  ): Promise<Date> {
    const rows: Array<{ d: string }> = await manager.query(
      `SELECT MAX("valueDate")::text AS d FROM transactions
        WHERE "accountId" = $1 AND deleted_at IS NULL AND channel = 'SYSTEM'
          AND type = 'CREDIT' AND reversed = false AND "interestComponent" > 0
          AND "valueDate" <= $2::date`,
      [account.id, wd],
    );
    const last = rows?.[0]?.d ? parseDateOnly(rows[0].d) : null;
    if (!last || last.getTime() < origin.getTime()) return origin;
    last.setHours(23, 59, 59, 999);
    return depositAnchorAt(account, origin, last);
  }

  /**
   * Steps 4–5 for a deposit/savings account, after the back-dated movement
   * has been saved.
   */
  async finishDeposit(manager: EntityManager, account: AccountEntity, userId: string): Promise<void> {
    const wd = BusinessClock.workingDate();
    if (!wd) return;
    if (account.status === AccountStatus.ACTIVE && INTEREST_BEARING_ACCOUNT_TYPES.includes(account.accountType)) {
      const segments = this.segmentsFrom(wd);
      for (const seg of segments) {
        await BusinessClock.run(seg.date, async () => {
          const credited = await realizeDepositInterest(
            manager,
            account,
            userId,
            'Interest credited (recalculated after a back-dated entry)',
            seg.at,
          );
          if (credited > 0) await this.postDepositInterest(manager, account, credited, userId);
        });
      }
    }
    await this.recomputeRunningBalances(manager, account, wd);
  }

  private async postDepositInterest(
    manager: EntityManager,
    account: AccountEntity,
    amount: number,
    userId: string,
  ): Promise<void> {
    const withCustomer = account.customer
      ? account
      : await manager.findOne(AccountEntity, { where: { id: account.id }, relations: ['customer'] });
    await this.ledger.onDepositInterest(
      {
        bankId: account.bankId,
        branchId: account.branchId ?? null,
        accountId: account.id,
        accountType: account.accountType,
        accountNumber: account.accountNumber,
        customerName: withCustomer?.customer
          ? `${withCustomer.customer.firstName ?? ''} ${withCustomer.customer.lastName ?? ''}`.trim()
          : null,
        amount,
        userId,
      },
      manager,
    );
  }

  /**
   * Read-only: the account as it stood on the working date — balance with the
   * interest credited after it taken back out, plus interest due up to that
   * day. Mirrors prepareDeposit() + the realisation postTransaction() makes,
   * without writing anything, so the screen shows exactly what a back-dated
   * closure would pay. Null when working on today.
   */
  async depositViewAt(manager: EntityManager, account: AccountEntity): Promise<{
    date: string;
    balance: number;
    interestTakenBack: number;
    interestDueToDate: number;
    payableOnDate: number;
    laterEntryDate: string | null;
  } | null> {
    const wd = BusinessClock.workingDate();
    if (!wd) return null;
    const later: Array<{ d: string }> = await manager.query(
      `SELECT MAX("valueDate")::text AS d FROM transactions
        WHERE "accountId" = $1 AND deleted_at IS NULL
          AND NOT (channel = 'SYSTEM' AND "interestComponent" IS NOT NULL)
          AND reversed = false AND "reversalOfTransactionId" IS NULL
          AND "valueDate" > $2::date`,
      [account.id, wd],
    );
    const sums: Array<{ s: string }> = await manager.query(
      `SELECT COALESCE(SUM(amount), 0) AS s FROM transactions
        WHERE "accountId" = $1 AND deleted_at IS NULL AND channel = 'SYSTEM'
          AND type = 'CREDIT' AND reversed = false AND "reversalOfTransactionId" IS NULL
          AND "interestComponent" > 0 AND "valueDate" > $2::date`,
      [account.id, wd],
    );
    const takenBack = Number(Number(sums?.[0]?.s ?? 0).toFixed(2));
    const balance = Number((Number(account.currentBalance) - takenBack).toFixed(2));
    let due = 0;
    if (INTEREST_BEARING_ACCOUNT_TYPES.includes(account.accountType) && account.openedAt) {
      let origin = new Date(account.openedAt);
      if (RENEWABLE_DEPOSIT_TYPES.includes(account.accountType) && account.maturityDate && account.tenureMonths) {
        const m = new Date(account.maturityDate);
        const termStart = new Date(m.getFullYear(), m.getMonth() - Number(account.tenureMonths), m.getDate());
        if (termStart.getTime() > origin.getTime()) origin = termStart;
      }
      const anchor = takenBack > 0
        ? await this.depositAnchorBefore(manager, account, origin, wd)
        : account.lastInterestAppliedDate ? new Date(account.lastInterestAppliedDate) : origin;
      const clone = { ...account, currentBalance: balance, lastInterestAppliedDate: anchor } as AccountEntity;
      due = computeDepositAccrual(clone, BusinessClock.now()).accruedInterest;
    }
    return {
      date: wd,
      balance,
      interestTakenBack: takenBack,
      interestDueToDate: due,
      payableOnDate: Number((balance + due).toFixed(2)),
      laterEntryDate: later?.[0]?.d ?? null,
    };
  }

  // ── Loans ───────────────────────────────────────────────────────────────

  /**
   * Steps 1–2 for a loan: refuse later repayments, then take back interest
   * accrued past the working date so the repayment/settlement that follows
   * is computed on what was owed THAT day. Mutates `loan` and saves it.
   */
  async prepareLoan(
    manager: EntityManager,
    loan: LoanApplicationEntity,
    loanAccountId: string | null,
    userId: string,
  ): Promise<void> {
    const wd = BusinessClock.workingDate();
    if (!wd) return;
    await this.lockYears(manager, loan.bankId, wd);
    if (loanAccountId) await this.assertNoLaterEntries(manager, loanAccountId);
    if (loan.disbursedAt && toDateOnly(new Date(loan.disbursedAt)) > wd) {
      throw new CodedBadRequestException(
        'WORKING_DATE.LOAN_DISBURSED_AFTER',
        `This loan was disbursed on ${toDateOnly(new Date(loan.disbursedAt))}, after ${wd}.`,
        { date: wd, disbursedOn: toDateOnly(new Date(loan.disbursedAt)) },
      );
    }
    if (loan.status !== 'DISBURSED' || loan.principalOutstanding == null) return;

    const at = BusinessClock.now();
    const state = loanStateAt(loan, at);
    const before = loan.lastInterestAccrualDate ? new Date(loan.lastInterestAccrualDate).getTime() : null;
    if (state.lastInterestAccrualDate && before !== null && state.lastInterestAccrualDate.getTime() !== before) {
      loan.interestOutstanding = state.interestOutstanding;
      loan.penaltyInterestAccrued = state.penaltyInterestAccrued;
      loan.lastInterestAccrualDate = state.lastInterestAccrualDate;
      loan.updatedBy = userId;
      await manager.save(loan);

      // The books: accrual journals after the working date come back out
      // on their own dates. Any part of them that was for periods ending on
      // or before the working date is still earned — re-recognised on it.
      const reason = `Interest recalculated for an entry dated ${wd}`;
      const reversed = await this.reverseJournals(
        manager, loan.bankId, 'LOAN_INTEREST_ACCRUAL', loan.id, wd, reason, userId,
      );
      const stillEarned = Number((reversed - state.rewound).toFixed(2));
      if (stillEarned > 0) {
        await this.ledger.onLoanInterestAccrual(
          {
            bankId: loan.bankId,
            branchId: loan.branchId ?? null,
            loanId: loan.id,
            loanNumber: loan.loanNumber ?? null,
            interestAccrued: stillEarned,
            userId,
          },
          manager,
        );
      }
      this.logger.log(
        `[BACKDATE] loan ${loan.loanNumber ?? loan.id}: took back ₹${state.rewound} interest accrued after ${wd}`,
      );
    }
  }

  /**
   * Step 4 for a loan still running after the back-dated entry: accrue from
   * the working date to today on the new principal, split at each year-end,
   * with the accrual journal on each segment's own date.
   */
  async finishLoan(manager: EntityManager, loan: LoanApplicationEntity, userId: string): Promise<void> {
    const wd = BusinessClock.workingDate();
    if (!wd) return;
    if (loan.status !== 'DISBURSED' || loan.principalOutstanding == null) return;
    for (const seg of this.segmentsFrom(wd)) {
      await BusinessClock.run(seg.date, async () => {
        const result = await realizeLoanAccrual(manager, loan, userId, seg.at);
        if (result.amountApplied > 0) {
          await this.ledger.onLoanInterestAccrual(
            {
              bankId: loan.bankId,
              branchId: loan.branchId ?? null,
              loanId: loan.id,
              loanNumber: loan.loanNumber ?? null,
              interestAccrued: result.amountApplied,
              userId,
            },
            manager,
          );
        }
      });
    }
  }

  // ── Shared ──────────────────────────────────────────────────────────────

  /**
   * Re-run the statement's running balance from the working date onward, in
   * value-date order, starting from the last line before it. Only written
   * when the result lands exactly on the account's balance — a legacy
   * account whose history never added up is left as it was rather than
   * "corrected" into something new.
   */
  async recomputeRunningBalances(manager: EntityManager, account: AccountEntity, fromDate: string): Promise<void> {
    const prior: Array<{ bal: string }> = await manager.query(
      `SELECT "runningBalanceSnapshot" AS bal FROM transactions
        WHERE "accountId" = $1 AND deleted_at IS NULL AND "valueDate" < $2::date
        ORDER BY "valueDate" DESC, created_at DESC LIMIT 1`,
      [account.id, fromDate],
    );
    const rows: Array<{ id: string; type: string; amount: string; bal: string }> = await manager.query(
      `SELECT id, type, amount, "runningBalanceSnapshot" AS bal FROM transactions
        WHERE "accountId" = $1 AND deleted_at IS NULL AND "valueDate" >= $2::date
        ORDER BY "valueDate" ASC, created_at ASC`,
      [account.id, fromDate],
    );
    if (!rows.length) return;
    let running = prior.length ? Number(prior[0].bal) : 0;
    const updates: Array<[string, number]> = [];
    for (const r of rows) {
      running = Number((running + (r.type === 'CREDIT' ? Number(r.amount) : -Number(r.amount))).toFixed(2));
      if (Number(r.bal) !== running) updates.push([r.id, running]);
    }
    if (Math.abs(running - Number(account.currentBalance)) > 0.005) {
      this.logger.warn(
        `[BACKDATE] ${account.accountNumber}: statement does not add up to the balance (₹${running} vs ₹${account.currentBalance}); running balances left unchanged`,
      );
      return;
    }
    for (const [id, bal] of updates) {
      await manager.query(`UPDATE transactions SET "runningBalanceSnapshot" = $2 WHERE id = $1`, [id, bal]);
    }
  }

  /** Reverse the auto journals of one source dated after `wd`, each on its own date. Returns their total. */
  private async reverseJournals(
    manager: EntityManager,
    bankId: string,
    sourceType: string,
    sourceId: string,
    wd: string,
    reason: string,
    userId: string,
  ): Promise<number> {
    const entries: Array<{ id: string; d: string; amt: string }> = await manager.query(
      `SELECT id, "entryDate"::text AS d, "totalAmount" AS amt FROM journal_entries
        WHERE "bankId" = $1 AND "sourceType" = $2 AND "sourceId" = $3
          AND "entryDate" > $4::date AND "isReversed" = false
          AND "reversalOfEntryId" IS NULL AND deleted_at IS NULL
        ORDER BY "entryDate" ASC`,
      [bankId, sourceType, sourceId, wd],
    );
    let total = 0;
    for (const e of entries) {
      await this.journal.reverse(e.id, reason, userId, manager, e.d);
      total += Number(e.amt);
    }
    return Number(total.toFixed(2));
  }

  /**
   * Where catch-up interest is cut: each 31 March after the working date
   * (end of day, dated that day), then the real present.
   */
  private segmentsFrom(wd: string): Array<{ date: string | null; at: Date }> {
    const from = parseDateOnly(wd)!;
    const now = new Date();
    const out: Array<{ date: string | null; at: Date }> = yearEndsBetween(from, now).map((ye) => {
      const at = new Date(ye);
      at.setHours(23, 59, 59, 999);
      return { date: toDateOnly(ye), at };
    });
    out.push({ date: null, at: now });
    return out;
  }
}
