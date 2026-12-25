import { Injectable, Logger } from '@nestjs/common';
import { DataSource, EntityManager, IsNull } from 'typeorm';
import { runInTransaction } from 'typeorm-transactional';
import {
  CodedBadRequestException,
  CodedNotFoundException,
} from '../../common/utils/coded-exception.util';
import { UserEntity } from '../users/entities/user.entity';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import { JournalService } from './journal.service';
import { JournalEntryEntity, JournalSource, VoucherType } from './entities/journal-entry.entity';
import { JournalLineEntity } from './entities/journal-line.entity';
import { GlAccountEntity } from './entities/gl-account.entity';
import { CounterpartyHeadRole } from './entities/gl-counterparty.entity';

import { BusinessClock } from '../../common/business-date/business-clock';
/**
 * Cash in, cash out — of the society's own bank accounts.
 *
 * This is the CONTRA voucher every Indian accounting package has had since
 * the ledger was paper: money moving between the society's own cash and its
 * own bank, where nothing is earned, nothing is owed, and no member is
 * involved. Their day book already separates contra from real cash movement
 * for exactly this reason — the cash proof at close of day must not count a
 * trip to the bank as money taken over the counter.
 *
 *   banking the day's surplus   Dr Bank head        Cr Cash in Hand
 *   drawing cash for the till   Dr Cash in Hand     Cr Bank head
 *
 * Why it had to exist: nothing in the app moved money between those two
 * heads. Every counter transaction posted to Cash in Hand, so the drawer grew
 * without limit while the bank head sat at zero for ever — the books said the
 * society kept its entire reserves in a cupboard. A branch that banks its
 * cash every evening had no way to say so except a hand-typed voucher.
 */
@Injectable()
export class CashBankService {
  private readonly logger = new Logger(CashBankService.name);

  constructor(
    private readonly journal: JournalService,
    private readonly dataSource: DataSource,
  ) {}

  /**
   * Every head money can sit in on the bank side.
   *
   * The seeded chart opens one generic head ("Balance with Apex / Scheduled
   * Banks"). A society that has recorded its real relationships also has a
   * BALANCE head per institution — "KVG Bank Mudalagi C.D" — and those are
   * the ones its staff actually recognise. Both are offered, so this works on
   * day one and keeps working once the counterparties are set up.
   */
  private async bankHeads(bankId: string, mgr: EntityManager): Promise<GlAccountEntity[]> {
    return mgr
      .createQueryBuilder(GlAccountEntity, 'a')
      .where('a."bankId" = :bankId', { bankId })
      .andWhere('a.deleted_at IS NULL')
      .andWhere('a."isActive" = true')
      .andWhere('(a."systemKey" = :key OR a."counterpartyRole" = :role)', {
        key: 'BANK_BALANCE',
        role: CounterpartyHeadRole.BALANCE,
      })
      .orderBy('a.code', 'ASC')
      .getMany();
  }

  private async cashHead(bankId: string, mgr: EntityManager): Promise<GlAccountEntity> {
    const head = await mgr.findOne(GlAccountEntity, {
      where: { bankId, systemKey: 'CASH_IN_HAND', deletedAt: IsNull() },
    });
    if (!head) {
      throw new CodedBadRequestException(
        'LEDGER.CASH_HEAD_MISSING',
        'This bank has no Cash in Hand head, so cash cannot be moved to or from the bank.',
      );
    }
    return head;
  }

  /**
   * What a head holds, in the scope the movement will post to.
   *
   * Both sides are assets, so the balance is debits less credits. Branch
   * scoped, because a branch's drawer is its own — offering a teller the
   * bank's whole cash position is how a branch banks money it never held.
   */
  private async balanceOf(
    headId: string,
    branchId: string | null,
    mgr: EntityManager,
  ): Promise<number> {
    const q = mgr
      .createQueryBuilder(JournalLineEntity, 'l')
      .select('COALESCE(SUM(l.debit), 0)', 'dr')
      .addSelect('COALESCE(SUM(l.credit), 0)', 'cr')
      .innerJoin(JournalEntryEntity, 'e', 'e.id = l."entryId" AND e.deleted_at IS NULL')
      .where('l."glAccountId" = :id', { id: headId })
      .andWhere('l.deleted_at IS NULL');
    if (branchId) q.andWhere('e."branchId" = :branchId', { branchId });
    const row = await q.getRawOne<{ dr: string; cr: string }>();
    return Number((Number(row?.dr ?? 0) - Number(row?.cr ?? 0)).toFixed(2));
  }

  /**
   * The branch drawer's Cash in Hand balance, for the day-end cash count.
   * Same rule as the overview: one branch's own postings only.
   */
  async cashInHand(bankId: string, branchId: string): Promise<number> {
    const mgr = this.dataSource.manager;
    const cash = await this.cashHead(bankId, mgr);
    return this.balanceOf(cash.id, branchId, mgr);
  }

  /**
   * The cash book and the bank book side by side, plus what has moved between
   * them lately — the two pages a secretary actually turns to.
   */
  async overview(bankId: string, user: UserEntity, branchId?: string) {
    TenantScope.assertBankAccess(user, bankId, "this bank's books");
    const scoped = TenantScope.resolveBranchScope(user, branchId ?? null);
    const mgr = this.dataSource.manager;

    const cash = await this.cashHead(bankId, mgr);
    const banks = await this.bankHeads(bankId, mgr);

    const withBalances = await Promise.all(
      banks.map(async (h) => ({
        id: h.id,
        code: h.code,
        name: h.nameEn,
        nameKn: h.nameKn,
        balance: await this.balanceOf(h.id, scoped, mgr),
      })),
    );

    const q = mgr
      .createQueryBuilder(JournalEntryEntity, 'e')
      .where('e."bankId" = :bankId', { bankId })
      .andWhere('e."voucherType" = :vt', { vt: VoucherType.CONTRA })
      .andWhere('e.deleted_at IS NULL');
    if (scoped) q.andWhere('e."branchId" = :branchId', { branchId: scoped });
    const recent = await q
      .orderBy('e."entryDate"', 'DESC')
      .addOrderBy('e.created_at', 'DESC')
      .limit(25)
      .getMany();

    return {
      success: true,
      data: {
        branchId: scoped,
        cash: {
          id: cash.id,
          code: cash.code,
          name: cash.nameEn,
          nameKn: cash.nameKn,
          balance: await this.balanceOf(cash.id, scoped, mgr),
        },
        banks: withBalances,
        recent,
      },
    };
  }

  /**
   * Move money between the drawer and a bank account.
   *
   * `direction` is written from the society's point of view, which is how the
   * person doing it thinks about it: DEPOSIT is "I took cash to the bank",
   * WITHDRAW is "I drew cash for the counter".
   */
  async transfer(
    bankId: string,
    user: UserEntity,
    dto: {
      direction: 'DEPOSIT' | 'WITHDRAW';
      bankHeadId: string;
      amount: number;
      entryDate?: string;
      reference?: string;
      note?: string;
      branchId?: string;
    },
  ) {
    TenantScope.assertBankAccess(user, bankId, "this bank's books");
    const branchId = TenantScope.resolveBranchScope(user, dto.branchId ?? null);

    const amount = Number(dto.amount);
    if (!(amount > 0)) {
      throw new CodedBadRequestException('LEDGER.AMOUNT_REQUIRED', 'Enter an amount to move.');
    }

    const mgr = this.dataSource.manager;
    const cash = await this.cashHead(bankId, mgr);
    const bank = (await this.bankHeads(bankId, mgr)).find((h) => h.id === dto.bankHeadId);
    if (!bank) {
      throw new CodedNotFoundException(
        'LEDGER.BANK_HEAD_NOT_FOUND',
        'That bank account is not one of this bank’s own heads.',
      );
    }

    // Neither side may be driven negative. A drawer cannot hold less than
    // nothing, and an overdrawn bank head is a borrowing — which belongs on
    // the other side of the balance sheet under its own head, not as a minus
    // sign on an asset.
    const depositing = dto.direction === 'DEPOSIT';
    const from = depositing ? cash : bank;
    const available = await this.balanceOf(from.id, branchId, mgr);
    if (amount > available + 0.005) {
      throw new CodedBadRequestException(
        'LEDGER.INSUFFICIENT_BALANCE',
        `${from.nameEn} holds ${this.rupees(available)}, which is less than the ${this.rupees(amount)} being moved.`,
        { head: from.nameEn, available, amount },
      );
    }

    return runInTransaction(async () => {
      const entryDate = dto.entryDate ?? this.today();
      const ref = dto.reference?.trim() || null;
      const narration =
        dto.note?.trim() ||
        (depositing
          ? `Cash deposited into ${bank.nameEn}${ref ? ` (${ref})` : ''}`
          : `Cash drawn from ${bank.nameEn}${ref ? ` (${ref})` : ''}`);

      const entry = await this.journal.post({
        bankId,
        branchId,
        entryDate,
        voucherType: VoucherType.CONTRA,
        source: JournalSource.AUTO,
        sourceType: depositing ? 'CASH_TO_BANK' : 'BANK_TO_CASH',
        narration,
        userId: user.id,
        lines: depositing
          ? [
              { glAccountId: bank.id, debit: amount, particular: ref },
              { glAccountId: cash.id, credit: amount, particular: ref },
            ]
          : [
              { glAccountId: cash.id, debit: amount, particular: ref },
              { glAccountId: bank.id, credit: amount, particular: ref },
            ],
      });

      if (!entry) {
        throw new CodedBadRequestException(
          'LEDGER.NOT_SET_UP',
          'This bank has not set up its chart of accounts yet.',
        );
      }

      this.logger.log(
        `[${depositing ? 'CASH_TO_BANK' : 'BANK_TO_CASH'}] bank ${bankId} `
        + `${this.rupees(amount)} ${bank.nameEn} by ${user.id}`,
      );
      return { success: true, data: entry };
    });
  }

  private today(): string {
    const d = BusinessClock.now();
    const p = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  private rupees(n: number): string {
    return (
      '₹'
      + Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    );
  }
}
