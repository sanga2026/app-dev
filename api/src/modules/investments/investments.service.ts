import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, IsNull, DataSource } from 'typeorm';
import { runInTransaction } from 'typeorm-transactional';
import {
  CodedBadRequestException,
  CodedForbiddenException,
  CodedNotFoundException,
} from '../../common/utils/coded-exception.util';
import { UserEntity } from '../users/entities/user.entity';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import { JournalService } from '../general-ledger/journal.service';
import { JournalEntryEntity, JournalSource, VoucherType } from '../general-ledger/entities/journal-entry.entity';
import { JournalLineEntity } from '../general-ledger/entities/journal-line.entity';
import { GlAccountEntity } from '../general-ledger/entities/gl-account.entity';
import { InvestmentEntity, InvestmentStatus } from './entities/investment.entity';

import { BusinessClock } from '../../common/business-date/business-clock';
/**
 * The society's own money, placed elsewhere.
 *
 * Three events, each one a real movement of money and therefore each one a
 * journal entry:
 *
 *   placing it    Dr Investments            Cr Bank Balance / Cash in Hand
 *   interest in   Dr Bank Balance / Cash    Cr Interest on Investments
 *   getting it back
 *                 Dr Bank Balance / Cash    Cr Investments      (principal)
 *                                           Cr Interest on Investments (any premium)
 *
 * Every head involved already exists in the seeded chart, because their own
 * balance sheet and P&L already print these lines — the society has always
 * had investments, we simply had no register behind the figure.
 *
 * Unlike the automatic postings on member transactions, these do NOT use
 * safePost: an investment whose ledger entry failed would leave the register
 * claiming the society holds money the books have never seen. Better to
 * refuse the whole thing and let the operator try again.
 */
@Injectable()
export class InvestmentsService {
  private readonly logger = new Logger(InvestmentsService.name);

  constructor(
    @InjectRepository(InvestmentEntity)
    private readonly repo: Repository<InvestmentEntity>,
    private readonly journal: JournalService,
    private readonly dataSource: DataSource,
  ) {}

  async list(bankId: string, user: UserEntity, status?: string, branchId?: string) {
    TenantScope.assertBankAccess(user, bankId, "this bank's investments");
    const where: Record<string, unknown> = { bankId, deletedAt: IsNull() };
    if (status && status !== 'ALL') where.status = status;
    // A branch user is pinned to their own branch whatever the query says;
    // a bank user may narrow to one branch or see the bank's whole treasury.
    // Without this a teller at one branch could read every other branch's
    // deposits, which is the same leak the 2026-08 branch audit closed
    // everywhere else.
    const scoped = TenantScope.resolveBranchScope(user, branchId);
    if (scoped) where.branchId = scoped;
    const data = await this.repo.find({
      where,
      order: { investedOn: 'DESC', createdAt: 'DESC' },
      relations: ['creator'],
    });

    const active = data.filter((i) => i.status === InvestmentStatus.ACTIVE);
    return {
      success: true,
      data: data.map((i) => this.decorate(i)),
      summary: {
        activeCount: active.length,
        principalHeld: Number(active.reduce((t, i) => t + Number(i.principal), 0).toFixed(2)),
        interestReceived: Number(data.reduce((t, i) => t + Number(i.interestReceived), 0).toFixed(2)),
        // Earned but not yet in the bank, across everything still running —
        // the figure that says "go and chase somebody".
        interestAwaited: Number(active
          .reduce((t, i) => t + Math.max(0, this.earnings(i).awaited), 0).toFixed(2)),
        // What is coming back in the next ninety days — the figure a treasurer
        // actually plans around.
        maturingSoon: active.filter((i) => {
          if (!i.maturityDate) return false;
          const days = (new Date(i.maturityDate).getTime() - Date.now()) / 86400000;
          return days >= 0 && days <= 90;
        }).length,
      },
    };
  }

  /**
   * What this instrument SHOULD have earned by a given date, on simple
   * interest — principal x rate x days / 365, the basis a co-operative
   * society's FD receipt is written on.
   *
   * Nothing is posted from this. Their P&L reads "Interest Received", a
   * cash-basis line, so the books still only move when money actually
   * arrives. This figure exists so the treasurer can SEE that a deposit is
   * three months overdue on its quarterly interest and go and ask for it —
   * which is the whole reason a register beats a spreadsheet. Accruing it
   * automatically would put income in the books the society has not been
   * paid, which is exactly the misstatement they are audited against.
   */
  private earnings(inv: InvestmentEntity, asOf = new Date()) {
    const rate = Number(inv.interestRate ?? 0);
    const principal = Number(inv.principal);

    // Whole days only, and the same kind of value on both sides.
    //
    // The stored dates are date-only, which parse as UTC midnight, while
    // `new Date()` is a local instant — subtracting one from the other and
    // rounding counted a day that had not finished, so an investment placed
    // four days ago earned five days' interest from lunchtime onwards.
    // Interest accrues on completed days, so both ends become a day number
    // and the difference is exact.
    const dayOf = (v: string | Date): number => {
      const t = typeof v === 'string' ? v.slice(0, 10) : (() => {
        const p2 = (n: number) => String(n).padStart(2, '0');
        return `${v.getFullYear()}-${p2(v.getMonth() + 1)}-${p2(v.getDate())}`;
      })();
      const [y, m, d] = t.split('-').map(Number);
      return Math.floor(Date.UTC(y, m - 1, d) / 86400000);
    };

    const start = dayOf(inv.investedOn);
    const today = dayOf(asOf);
    const end = inv.maturityDate ? dayOf(inv.maturityDate) : null;
    // Interest stops at maturity, or at closure, whichever came first.
    const stop = inv.closedOn ? dayOf(inv.closedOn)
      : end !== null && end < today ? end
      : today;
    const days = Math.max(0, stop - start);
    const money = (n: number) => Number(n.toFixed(2));
    const expectedToDate = money((principal * rate * days) / (100 * 365));
    const termDays = end === null ? null : Math.max(0, end - start);
    return {
      daysElapsed: days,
      expectedToDate,
      expectedAtMaturity: termDays === null ? null : money((principal * rate * termDays) / (100 * 365)),
      /** Earned on paper but not yet in the bank. Negative means they have
       *  been paid ahead, which is normal right after a payout. */
      awaited: money(expectedToDate - Number(inv.interestReceived)),
    };
  }

  /** The register row plus what it ought to have earned. */
  private decorate(inv: InvestmentEntity) {
    return { ...inv, earnings: this.earnings(inv) };
  }

  async get(bankId: string, id: string, user: UserEntity) {
    TenantScope.assertBankAccess(user, bankId, "this bank's investments");
    const inv = await this.repo.findOne({
      where: { id, bankId, deletedAt: IsNull() },
      relations: ['creator'],
    });
    if (!inv) throw new CodedNotFoundException('INVESTMENTS.NOT_FOUND', 'That investment was not found.');
    this.assertOwnBranch(user, bankId, inv);
    return { success: true, data: this.decorate(inv) };
  }

  /** Place money with another institution. */
  async create(bankId: string, user: UserEntity, dto: any) {
    TenantScope.assertBankAccess(user, bankId, "this bank's investments");

    const principal = Number(dto.principal);
    if (!(principal > 0)) {
      throw new CodedBadRequestException('INVESTMENTS.PRINCIPAL_REQUIRED', 'An investment needs an amount.');
    }
    if (dto.maturityDate && dto.maturityDate < dto.investedOn) {
      throw new CodedBadRequestException(
        'INVESTMENTS.MATURITY_BEFORE_INVESTED',
        'The maturity date cannot fall before the date the money was placed.',
      );
    }

    // A branch user places money for their OWN branch — the body cannot
    // move it elsewhere. A bank user may name a branch, or leave it at head
    // office. Resolved before the transaction so a bad branch fails cheaply.
    const branchId = TenantScope.resolveBranchScope(user, dto.branchId ?? null);
    if (branchId) {
      TenantScope.assertBranchAccess(user, bankId, branchId, 'that branch');
      await this.assertBranchOfBank(bankId, branchId);
    }

    // You cannot place money you do not hold.
    //
    // Both funding heads are assets; paying out more than the head carries
    // drives it NEGATIVE, which on a balance sheet means the society owes
    // its own cash drawer — an impossible position that then has to be
    // explained to an auditor. Checked before the transaction opens so the
    // operator is told plainly rather than discovering it in the books.
    const source = this.fundingHead(dto.fundedFrom) === 'CASH_IN_HAND' ? 'CASH' : 'BANK';
    const purse = (await this.funds(bankId, user, branchId ?? undefined)).data[source];
    if (!purse) {
      throw new CodedBadRequestException(
        'INVESTMENTS.FUNDING_HEAD_MISSING',
        'This bank has no head for that source of funds, so an investment cannot be paid out of it.',
      );
    }
    if (principal > purse.available + 0.005) {
      throw new CodedBadRequestException(
        'INVESTMENTS.INSUFFICIENT_FUNDS',
        `${purse.name} holds ${this.rupees(purse.available)}, which is less than the ${this.rupees(principal)} being placed. `
        + 'Record the money coming in first, or place a smaller amount.',
      );
    }

    return runInTransaction(async () => {
      const investmentNumber = await this.nextNumber(bankId, dto.investedOn);
      const saved = await this.repo.save(
        this.repo.create({
          bankId,
          branchId,
          investmentNumber,
          instrumentType: dto.instrumentType,
          counterparty: String(dto.counterparty).trim(),
          instrumentReference: dto.instrumentReference?.trim() || null,
          principal,
          interestRate: Number(dto.interestRate ?? 0),
          investedOn: dto.investedOn,
          maturityDate: dto.maturityDate ?? null,
          interestReceived: 0,
          status: InvestmentStatus.ACTIVE,
          notes: dto.notes?.trim() || null,
          createdBy: user.id,
          updatedBy: user.id,
        } as Partial<InvestmentEntity>),
      );

      await this.post(bankId, branchId, dto.investedOn, user.id, {
        sourceType: 'INVESTMENT_PLACED',
        sourceId: saved.id,
        narration: `Investment ${investmentNumber} placed with ${saved.counterparty}`,
        voucherType: VoucherType.PAYMENT,
        lines: [
          { systemKey: 'INVESTMENTS', debit: principal, particular: saved.counterparty },
          { systemKey: this.fundingHead(dto.fundedFrom), credit: principal, particular: saved.counterparty },
        ],
      });

      this.logger.log(`[INVESTMENT_PLACED] bank ${bankId} ${investmentNumber} ₹${principal} with ${saved.counterparty}`);
      return { success: true, data: saved };
    });
  }

  /** Interest has arrived. */
  async recordInterest(bankId: string, id: string, user: UserEntity, dto: any) {
    TenantScope.assertBankAccess(user, bankId, "this bank's investments");
    const amount = Number(dto.amount);
    if (!(amount > 0)) {
      throw new CodedBadRequestException('INVESTMENTS.AMOUNT_REQUIRED', 'Enter the interest received.');
    }

    return runInTransaction(async () => {
      const inv = await this.load(bankId, id, user);
      const on = dto.receivedOn ?? BusinessClock.today();

      await this.post(bankId, inv.branchId, on, user.id, {
        sourceType: 'INVESTMENT_INTEREST',
        sourceId: inv.id,
        narration: `Interest on ${inv.investmentNumber} from ${inv.counterparty}`,
        voucherType: VoucherType.RECEIPT,
        lines: [
          { systemKey: this.fundingHead(dto.receivedInto), debit: amount, particular: inv.counterparty },
          { systemKey: 'INCOME_INVESTMENT_INTEREST', credit: amount, particular: inv.counterparty },
        ],
      });

      inv.interestReceived = Number((Number(inv.interestReceived) + amount).toFixed(2));
      inv.updatedBy = user.id;
      const saved = await this.repo.save(inv);
      return { success: true, data: saved };
    });
  }

  /**
   * The money comes back.
   *
   * Anything received above the principal is income, not a return of capital
   * — booking the whole receipt against Investments would leave the head with
   * a negative balance and quietly understate the year's earnings.
   */
  async close(bankId: string, id: string, user: UserEntity, dto: any) {
    TenantScope.assertBankAccess(user, bankId, "this bank's investments");
    const received = Number(dto.amountReceived);
    if (!(received > 0)) {
      throw new CodedBadRequestException('INVESTMENTS.AMOUNT_REQUIRED', 'Enter the amount received.');
    }

    return runInTransaction(async () => {
      const inv = await this.load(bankId, id, user);
      const on = dto.closedOn ?? BusinessClock.today();
      const principal = Number(inv.principal);
      const premium = Number((received - principal).toFixed(2));

      const lines: any[] = [
        { systemKey: this.fundingHead(dto.receivedInto), debit: received, particular: inv.counterparty },
        { systemKey: 'INVESTMENTS', credit: principal, particular: inv.counterparty },
      ];
      if (premium > 0.005) {
        lines.push({ systemKey: 'INCOME_INVESTMENT_INTEREST', credit: premium, particular: `${inv.counterparty} — on maturity` });
      } else if (premium < -0.005) {
        // Encashed early for less than was placed: a real loss, and it has to
        // land somewhere rather than being netted quietly against the asset.
        lines.push({ systemKey: 'EXPENSE_OTHER', debit: -premium, particular: `${inv.counterparty} — shortfall on encashment` });
      }

      await this.post(bankId, inv.branchId, on, user.id, {
        sourceType: 'INVESTMENT_CLOSED',
        sourceId: inv.id,
        narration: `Investment ${inv.investmentNumber} realised from ${inv.counterparty}`,
        voucherType: VoucherType.RECEIPT,
        lines,
      });

      inv.status = dto.early ? InvestmentStatus.CLOSED_EARLY : InvestmentStatus.MATURED;
      inv.closedAmount = received;
      inv.closedOn = on;
      if (premium > 0) {
        inv.interestReceived = Number((Number(inv.interestReceived) + premium).toFixed(2));
      }
      inv.updatedBy = user.id;
      const saved = await this.repo.save(inv);

      this.logger.log(`[INVESTMENT_CLOSED] bank ${bankId} ${inv.investmentNumber} realised ₹${received}`);
      return { success: true, data: saved };
    });
  }

  /**
   * Correct the record. Never the money.
   *
   * Only the descriptive fields move: who holds it, their receipt number,
   * the rate on the certificate, when it matures, a note. Principal and the
   * date it was placed are what the ledger posted, so they are not editable
   * here — see UpdateInvestmentDto.
   */
  async update(bankId: string, id: string, user: UserEntity, dto: any) {
    TenantScope.assertBankAccess(user, bankId, "this bank's investments");
    const inv = await this.repo.findOne({ where: { id, bankId, deletedAt: IsNull() } });
    if (!inv) throw new CodedNotFoundException('INVESTMENTS.NOT_FOUND', 'That investment was not found.');
    this.assertOwnBranch(user, bankId, inv);

    const maturity = dto.maturityDate ?? inv.maturityDate;
    if (maturity && maturity < inv.investedOn) {
      throw new CodedBadRequestException(
        'INVESTMENTS.MATURITY_BEFORE_INVESTED',
        'The maturity date cannot fall before the date the money was placed.',
      );
    }

    if (dto.instrumentType !== undefined) inv.instrumentType = dto.instrumentType;
    if (dto.counterparty !== undefined) inv.counterparty = String(dto.counterparty).trim();
    if (dto.instrumentReference !== undefined) inv.instrumentReference = dto.instrumentReference?.trim() || null;
    if (dto.interestRate !== undefined) inv.interestRate = Number(dto.interestRate);
    if (dto.maturityDate !== undefined) inv.maturityDate = dto.maturityDate || null;
    if (dto.notes !== undefined) inv.notes = dto.notes?.trim() || null;
    inv.updatedBy = user.id;

    const saved = await this.repo.save(inv);
    return { success: true, data: this.decorate(saved) };
  }

  /**
   * Withdraw an investment recorded in error.
   *
   * This is NOT "the money came back" — that is close(). This is for a row
   * that should never have existed: a typo'd principal, a duplicate entry,
   * money placed by one branch and booked by another. So it reverses the
   * placing entry rather than pretending it away, and soft-deletes the
   * register row.
   *
   * Refused once interest has been received or the investment has been
   * closed, because by then the books carry receipts that a single reversal
   * would not undo — at that point the honest correction is a voucher
   * somebody reviews, not a delete button.
   */
  async withdraw(bankId: string, id: string, user: UserEntity, reason: string) {
    TenantScope.assertBankAccess(user, bankId, "this bank's investments");

    return runInTransaction(async () => {
      const inv = await this.repo.findOne({ where: { id, bankId, deletedAt: IsNull() } });
      if (!inv) throw new CodedNotFoundException('INVESTMENTS.NOT_FOUND', 'That investment was not found.');
      this.assertOwnBranch(user, bankId, inv);

      if (inv.status !== InvestmentStatus.ACTIVE) {
        throw new CodedBadRequestException(
          'INVESTMENTS.CANNOT_WITHDRAW_CLOSED',
          `${inv.investmentNumber} has already been realised, so it cannot be withdrawn. Correct it with a voucher instead.`,
        );
      }
      if (Number(inv.interestReceived) > 0) {
        throw new CodedBadRequestException(
          'INVESTMENTS.CANNOT_WITHDRAW_WITH_INTEREST',
          `Interest has already been received on ${inv.investmentNumber}, so the books hold more than one entry for it. Correct it with a voucher instead.`,
        );
      }

      const placing = await this.dataSource.manager.findOne(JournalEntryEntity, {
        where: { bankId, sourceType: 'INVESTMENT_PLACED', sourceId: inv.id, deletedAt: IsNull() },
      });
      if (placing && !placing.isReversed) {
        await this.journal.reverse(
          placing.id,
          `Investment ${inv.investmentNumber} withdrawn: ${reason}`,
          user.id,
          this.dataSource.manager,
        );
      }

      inv.notes = [inv.notes, `Withdrawn: ${reason}`].filter(Boolean).join(' — ');
      inv.updatedBy = user.id;
      inv.deletedBy = user.id;
      await this.repo.save(inv);
      await this.repo.softRemove(inv);

      this.logger.warn(`[INVESTMENT_WITHDRAWN] bank ${bankId} ${inv.investmentNumber} by ${user.id}: ${reason}`);
      return { success: true, data: { investmentNumber: inv.investmentNumber, reversed: !!placing } };
    });
  }

  /**
   * What the society actually has to invest, right now, in the scope the
   * placement would post to.
   *
   * Both funding heads are ASSETS, so their balance is debits minus credits.
   * Branch-scoped the same way the placing entry will be: a teller's drawer
   * is not the bank's whole cash position, and offering them the latter is
   * how a branch places money it does not hold.
   */
  async funds(bankId: string, user: UserEntity, branchId?: string) {
    TenantScope.assertBankAccess(user, bankId, "this bank's investments");
    const scoped = TenantScope.resolveBranchScope(user, branchId ?? null);

    const heads = await this.dataSource.manager.find(GlAccountEntity, {
      where: [
        { bankId, systemKey: 'BANK_BALANCE', deletedAt: IsNull() },
        { bankId, systemKey: 'CASH_IN_HAND', deletedAt: IsNull() },
      ],
    });

    const balanceOf = async (head?: GlAccountEntity) => {
      if (!head) return null;
      const q = this.dataSource.manager
        .createQueryBuilder(JournalLineEntity, 'l')
        .select('COALESCE(SUM(l.debit), 0)', 'dr')
        .addSelect('COALESCE(SUM(l.credit), 0)', 'cr')
        .innerJoin(JournalEntryEntity, 'e', 'e.id = l."entryId" AND e.deleted_at IS NULL')
        .where('l."glAccountId" = :id', { id: head.id })
        .andWhere('l.deleted_at IS NULL');
      if (scoped) q.andWhere('e."branchId" = :branchId', { branchId: scoped });
      const row = await q.getRawOne<{ dr: string; cr: string }>();
      return {
        code: head.code,
        name: head.nameEn,
        available: Number((Number(row?.dr ?? 0) - Number(row?.cr ?? 0)).toFixed(2)),
      };
    };

    return {
      success: true,
      data: {
        branchId: scoped,
        BANK: await balanceOf(heads.find((h) => h.systemKey === 'BANK_BALANCE')),
        CASH: await balanceOf(heads.find((h) => h.systemKey === 'CASH_IN_HAND')),
      },
    };
  }

  // ── helpers ──────────────────────────────────────────────────────────

  private async load(bankId: string, id: string, user: UserEntity): Promise<InvestmentEntity> {
    const inv = await this.repo.findOne({ where: { id, bankId, deletedAt: IsNull() } });
    if (!inv) throw new CodedNotFoundException('INVESTMENTS.NOT_FOUND', 'That investment was not found.');
    // Recording interest and closing both MOVE money, so the branch check
    // belongs here rather than only on the read path.
    this.assertOwnBranch(user, bankId, inv);
    if (inv.status !== InvestmentStatus.ACTIVE) {
      throw new CodedBadRequestException(
        'INVESTMENTS.ALREADY_CLOSED',
        `${inv.investmentNumber} is already ${inv.status.toLowerCase().replace('_', ' ')}.`,
      );
    }
    return inv;
  }

  /** For a message a teller reads, not a log line. */
  private rupees(n: number): string {
    return '₹' + Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  /** Money leaves and returns through the bank account unless told otherwise. */
  private fundingHead(from?: string): string {
    return from === 'CASH' ? 'CASH_IN_HAND' : 'BANK_BALANCE';
  }

  private async post(
    bankId: string,
    branchId: string | null | undefined,
    entryDate: string,
    userId: string,
    input: { sourceType: string; sourceId: string; narration: string; voucherType: VoucherType; lines: any[] },
  ) {
    const entry = await this.journal.post({
      bankId,
      branchId: branchId ?? null,
      entryDate,
      voucherType: input.voucherType,
      source: JournalSource.AUTO,
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      narration: input.narration,
      userId,
      lines: input.lines,
    });
    if (!entry) {
      // isEnabled() returns null when the bank keeps no books yet. An
      // investment recorded with no ledger behind it is exactly the gap this
      // module exists to close, so say so rather than saving half of it.
      throw new CodedBadRequestException(
        'INVESTMENTS.LEDGER_NOT_SET_UP',
        'This bank has not set up its chart of accounts yet, so an investment cannot be recorded against it.',
      );
    }
    return entry;
  }

  /**
   * The next INV-<FY>-<seq> for this bank.
   *
   * COUNT(*) + 1 was wrong twice over: it reissues a number as soon as one
   * row is deleted, and two operators placing money at the same moment both
   * read the same count and collide on the unique index. MAX of the actual
   * suffix never reuses, `withDeleted` keeps retired numbers spent, and the
   * transaction-scoped advisory lock serialises the two operators — the same
   * shape as the head-request and voucher numbering.
   */
  private async nextNumber(bankId: string, on?: string): Promise<string> {
    const d = new Date(on ?? BusinessClock.today());
    const fy = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
    const prefix = `INV-${fy}-`;
    const mgr = this.dataSource.manager;
    await mgr.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`investment-no:${bankId}:${fy}`]);
    const row = await mgr
      .createQueryBuilder(InvestmentEntity, 'i')
      .withDeleted()
      .select(`COALESCE(MAX(NULLIF(regexp_replace(i."investmentNumber", '^.*-', ''), '')::int), 0)`, 'max')
      .where('i."bankId" = :bankId', { bankId })
      .andWhere('i."investmentNumber" LIKE :p', { p: `${prefix}%` })
      .getRawOne<{ max: string }>();
    return `${prefix}${String(Number(row?.max ?? 0) + 1).padStart(4, '0')}`;
  }

  /**
   * A branch user may only reach their own branch's instruments — including
   * NOT reaching head office's.
   *
   * TenantScope.assertBranchAccess deliberately lets a null target through:
   * across the rest of the app a branch-less row is bank-level reference
   * data every branch may read. Treasury is the opposite. Head office
   * placing the society's reserves is not a teller's business, and `list`
   * already hides those rows — without this, the id was still openable and
   * the list filter was decoration. Widening the shared helper would change
   * every other caller, so the stricter rule lives here.
   */
  private assertOwnBranch(user: UserEntity, bankId: string, inv: InvestmentEntity): void {
    TenantScope.assertBranchAccess(user, bankId, inv.branchId, "this branch's investments");
    if (user.branchId && inv.branchId !== user.branchId) {
      throw new CodedForbiddenException(
        'PERMISSIONS.CROSS_TENANT_ACCESS_DENIED',
        "Access Denied: You do not have permission to access this branch's investments.",
        { context: "this branch's investments" },
      );
    }
  }

  /**
   * A bank-level user naming a branch must name one of their OWN — otherwise
   * a valid uuid from another society would park this bank's investment in
   * a branch it does not own.
   */
  private async assertBranchOfBank(bankId: string, branchId: string): Promise<void> {
    const found = await this.dataSource.query(
      // deleted_at, not "deletedAt": `branches` uses snake_case timestamps
      // while its own bankId is camelCase. Raw SQL gets no help from the
      // entity's naming strategy, so the real column name is what counts.
      'SELECT 1 FROM branches WHERE id = $1 AND "bankId" = $2 AND deleted_at IS NULL LIMIT 1',
      [branchId, bankId],
    );
    if (!found?.length) {
      throw new CodedBadRequestException(
        'INVESTMENTS.BRANCH_NOT_FOUND',
        'That branch does not belong to this bank.',
      );
    }
  }
}
