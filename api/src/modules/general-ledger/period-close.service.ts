import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, IsNull, LessThanOrEqual } from 'typeorm';
import { runInTransaction } from 'typeorm-transactional';
import {
  CodedBadRequestException,
  CodedNotFoundException,
} from '../../common/utils/coded-exception.util';
import { UserEntity } from '../users/entities/user.entity';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import { LedgerPeriodCloseEntity, PeriodType } from './entities/ledger-period-close.entity';
import { GlAccountEntity } from './entities/gl-account.entity';
import { JournalSource, VoucherType } from './entities/journal-entry.entity';
import { JournalService } from './journal.service';
import { LedgerReportsService } from './ledger-reports.service';

import { BusinessClock } from '../../common/business-date/business-clock';
export interface AppropriationInput {
  glAccountId: string;
  amount: number;
}

/**
 * Closing the books.
 *
 * Two jobs that look separate and are not. Locking a period stops anything
 * being posted back into it; the year-end close does that AND moves the
 * year's surplus out of Profit & Loss into the society's reserves. Both are
 * the same act — declaring a stretch of the books final — so both are one
 * record.
 *
 * Their financial year runs 1 April to 31 March.
 */
@Injectable()
export class PeriodCloseService {
  private readonly logger = new Logger(PeriodCloseService.name);

  constructor(
    @InjectRepository(LedgerPeriodCloseEntity)
    private readonly closeRepo: Repository<LedgerPeriodCloseEntity>,
    @InjectRepository(GlAccountEntity)
    private readonly accountRepo: Repository<GlAccountEntity>,
    private readonly journal: JournalService,
    private readonly reports: LedgerReportsService,
  ) {}

  /** 1 April of the financial year containing `d`. */
  fyStart(d: string): string {
    const dt = new Date(d);
    const y = dt.getMonth() >= 3 ? dt.getFullYear() : dt.getFullYear() - 1;
    return `${y}-04-01`;
  }

  /** 31 March closing the financial year containing `d`. */
  fyEnd(d: string): string {
    const y = Number(this.fyStart(d).slice(0, 4)) + 1;
    return `${y}-03-31`;
  }

  async list(bankId: string, user: UserEntity) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");
    const data = await this.closeRepo.find({
      where: { bankId, deletedAt: IsNull() },
      order: { toDate: 'DESC', createdAt: 'DESC' },
      relations: ['creator'],
    });
    const lockedUpTo = await this.journal.lockedUpTo(bankId);
    return { success: true, data, lockedUpTo };
  }

  /**
   * Close a day, a month, or a financial year.
   *
   * A year close is the consequential one: it computes the surplus, moves it
   * into whichever reserve heads the society directs, and only then locks.
   * Doing it in that order matters — the appropriation entry itself is dated
   * inside the period being closed, so locking first would make the close
   * unable to complete its own work.
   */
  async closePeriod(
    bankId: string,
    user: UserEntity,
    input: {
      periodType: PeriodType;
      fromDate?: string;
      toDate: string;
      appropriations?: AppropriationInput[];
      notes?: string;
    },
  ) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");

    const toDate = input.toDate;
    const fromDate =
      input.fromDate ??
      (input.periodType === PeriodType.YEAR
        ? this.fyStart(toDate)
        : input.periodType === PeriodType.MONTH
          ? toDate.slice(0, 8) + '01'
          : toDate);

    if (toDate < fromDate) {
      throw new CodedBadRequestException(
        'LEDGER.PERIOD_RANGE_INVALID',
        'The period end cannot be before its start.',
      );
    }

    // A period that has not ended cannot be declared final. This is not
    // pedantry: the close writes a lock at toDate and every posting path
    // refuses entries on or before it, so a period ending in 2099 freezes the
    // society's books completely — nothing can be posted again until somebody
    // finds the reopen screen. One mistyped year is enough.
    const today = new Date().toISOString().slice(0, 10);
    if (toDate > today) {
      throw new CodedBadRequestException(
        'LEDGER.PERIOD_NOT_ENDED',
        `That period ends on ${toDate}, which has not arrived yet. A period can only be closed once it is over — closing it now would lock the books against every entry up to that date.`,
        { toDate, today },
      );
    }

    // Closing a period that is already inside a closed one would produce two
    // overlapping locks and no way to tell which one an auditor is looking at.
    const existingLock = await this.journal.lockedUpTo(bankId);
    if (existingLock && existingLock >= fromDate) {
      throw new CodedBadRequestException(
        'LEDGER.PERIOD_ALREADY_CLOSED',
        `The books are already closed to ${existingLock}. Reopen that period before closing this one.`,
        { lockedUpTo: existingLock },
      );
    }

    return runInTransaction(async () => {
      let netProfit: number | null = null;
      let appropriationEntryId: string | null = null;

      if (input.periodType === PeriodType.YEAR) {
        const pl = await this.reports.profitAndLoss(bankId, user, { from: fromDate, to: toDate });
        netProfit = pl.data.netProfit;

        const splits = (input.appropriations ?? []).filter((a) => Number(a.amount) > 0);
        const allocated = Number(
          splits.reduce((s, a) => s + Number(a.amount), 0).toFixed(2),
        );

        if (splits.length) {
          if (netProfit <= 0) {
            throw new CodedBadRequestException(
              'LEDGER.NO_SURPLUS_TO_APPROPRIATE',
              `There is no surplus to appropriate for this year (net ${netProfit < 0 ? 'loss' : 'result'} ₹${Math.abs(netProfit).toFixed(2)}).`,
              { netProfit },
            );
          }
          if (allocated > netProfit + 0.005) {
            throw new CodedBadRequestException(
              'LEDGER.APPROPRIATION_EXCEEDS_PROFIT',
              `Appropriations total ₹${allocated.toFixed(2)}, which is more than the year's surplus of ₹${netProfit.toFixed(2)}.`,
              { allocated, netProfit },
            );
          }

          // Dr Profit & Loss (reducing the surplus sitting there), Cr each
          // reserve the society directs it into. Any un-appropriated
          // remainder deliberately stays in P&L as retained surplus rather
          // than being swept somewhere nobody chose.
          const plHead = await this.accountRepo.findOne({
            where: { bankId, systemKey: 'RETAINED_SURPLUS', deletedAt: IsNull() },
          });
          if (!plHead) {
            throw new CodedBadRequestException(
              'LEDGER.NO_RETAINED_SURPLUS_HEAD',
              'This chart has no Retained Surplus head to appropriate from. Re-run ledger setup.',
            );
          }

          appropriationEntryId = await this.postClosingEntry(
            bankId, user, toDate, pl.data, plHead.id, splits, allocated,
          );
        } else {
          // No appropriation directed, but the year still has to be CLOSED —
          // see postClosingEntry for why that is not optional.
          const plHead = await this.accountRepo.findOne({
            where: { bankId, systemKey: 'RETAINED_SURPLUS', deletedAt: IsNull() },
          });
          if (plHead) {
            appropriationEntryId = await this.postClosingEntry(
              bankId, user, toDate, pl.data, plHead.id, [], 0,
            );
          }
        }
      }

      const saved = await this.closeRepo.save(
        this.closeRepo.create({
          bankId,
          periodType: input.periodType,
          fromDate,
          toDate,
          netProfit,
          appropriationEntryId,
          notes: input.notes ?? null,
          isReopened: false,
          createdBy: user.id,
          updatedBy: user.id,
        }),
      );

      this.logger.log(
        `[LEDGER_PERIOD_CLOSED] bank ${bankId} ${input.periodType} ${fromDate}..${toDate}` +
          (netProfit != null ? ` netProfit ₹${netProfit}` : '') +
          ` by ${user.email}`,
      );
      return { success: true, data: saved };
    });
  }

  /**
   * The year-end closing entry.
   *
   * The bug this fixes: closing a year used to post ONLY the appropriation —
   * moving the directed portion of the surplus into reserves — and left the
   * income and expenditure heads carrying their balances forever. The balance
   * sheet adds the CURRENT year's profit as a line, so once a year rolled
   * over, the prior year's surplus belonged to neither side and the statement
   * simply stopped balancing. A ₹40,000 year came out ₹39,900 adrift.
   *
   * Closing the books means what it says: every income and expenditure head
   * for the year is brought to zero, and the whole surplus lands in Retained
   * Surplus. Appropriations then move part of it out to the named reserves,
   * and whatever is left stays retained — which is exactly what their
   * statement shows under the Profit & Loss group.
   *
   * One entry, not two, because it is one event and a half-applied close is
   * worse than none:
   *
   *    Dr  each income head          (zeroing its credit balance)
   *      Cr  each expenditure head   (zeroing its debit balance)
   *      Cr  Retained Surplus        (the unappropriated remainder)
   *      Cr  each directed reserve   (the appropriations)
   *
   * A loss simply reverses the Retained Surplus side.
   */
  private async postClosingEntry(
    bankId: string,
    user: UserEntity,
    toDate: string,
    pl: any,
    retainedSurplusId: string,
    splits: AppropriationInput[],
    allocated: number,
  ): Promise<string | null> {
    const lines: Array<Record<string, unknown>> = [];

    for (const g of pl.income ?? []) {
      for (const a of g.accounts ?? []) {
        if (Math.abs(a.balance) < 0.005) continue;
        lines.push({ glAccountId: a.glAccountId, debit: a.balance, particular: 'Closed to Retained Surplus' });
      }
    }
    for (const g of pl.expenditure ?? []) {
      for (const a of g.accounts ?? []) {
        if (Math.abs(a.balance) < 0.005) continue;
        lines.push({ glAccountId: a.glAccountId, credit: a.balance, particular: 'Closed to Retained Surplus' });
      }
    }
    if (!lines.length) return null; // a year with no trading needs no close entry

    const netProfit = Number(pl.netProfit);
    const retained = Number((netProfit - allocated).toFixed(2));
    if (retained > 0.005) {
      lines.push({ glAccountId: retainedSurplusId, credit: retained, particular: 'Surplus retained' });
    } else if (retained < -0.005) {
      lines.push({ glAccountId: retainedSurplusId, debit: -retained, particular: 'Deficit carried' });
    }
    for (const a of splits) {
      lines.push({
        glAccountId: a.glAccountId,
        credit: Number(Number(a.amount).toFixed(2)),
        particular: 'Year-end appropriation',
      });
    }

    const entry = await this.journal.post({
      bankId,
      entryDate: toDate,
      voucherType: VoucherType.JOURNAL,
      source: JournalSource.MANUAL,
      sourceType: 'YEAR_END_APPROPRIATION',
      narration: `Closing entry and appropriation for the year ended ${toDate}`,
      userId: user.id,
      lines: lines as any,
    });
    return entry?.id ?? null;
  }

  /**
   * Reopen a closed period.
   *
   * Never deletes the close — it marks it reopened and keeps it, so a year
   * that was closed, reopened and closed again leaves all three facts on the
   * record. A reason is required, because reopening signed-off books is
   * exactly the act that has to carry its justification with it.
   *
   * The appropriation entry is NOT auto-reversed: whether last year's
   * transfer to reserves should be undone is a judgement for whoever is
   * reopening, and silently unwinding it would be the ledger making that call
   * on their behalf. The entry id is returned so they can reverse it
   * deliberately.
   */
  async reopen(bankId: string, id: string, reason: string, user: UserEntity) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");
    if (!reason?.trim()) {
      throw new CodedBadRequestException(
        'LEDGER.REOPEN_REASON_REQUIRED',
        'Give a reason for reopening these books — it is kept on the record.',
      );
    }
    const close = await this.closeRepo.findOne({
      where: { id, bankId, deletedAt: IsNull() },
    });
    if (!close) {
      throw new CodedNotFoundException('LEDGER.CLOSE_NOT_FOUND', 'That period close was not found.');
    }
    if (close.isReopened) {
      throw new CodedBadRequestException(
        'LEDGER.ALREADY_REOPENED',
        'That period has already been reopened.',
      );
    }

    close.isReopened = true;
    close.reopenedBy = user.id;
    close.reopenedAt = new Date();
    close.reopenReason = reason.trim();
    close.updatedBy = user.id;
    const saved = await this.closeRepo.save(close);

    this.logger.warn(
      `[LEDGER_PERIOD_REOPENED] bank ${bankId} ${close.periodType} ${close.fromDate}..${close.toDate} ` +
        `by ${user.email} — ${reason.trim()}`,
    );
    return {
      success: true,
      data: saved,
      // Handed back so the caller can decide, deliberately, whether last
      // year's appropriation should now be reversed.
      appropriationEntryId: close.appropriationEntryId,
    };
  }

  /**
   * What a year-end close would do, before it does it — the surplus available
   * and the reserve heads it can be directed into.
   */
  async previewYearEnd(bankId: string, user: UserEntity, asOn?: string) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");
    const to = asOn ?? this.fyEnd(BusinessClock.today());
    const from = this.fyStart(to);
    const pl = await this.reports.profitAndLoss(bankId, user, { from, to });

    // Only the reserve/fund heads make sense as a destination; offering the
    // whole chart would invite appropriating profit into a deposit head.
    const reserves = await this.accountRepo.find({
      where: { bankId, isActive: true, deletedAt: IsNull() },
      relations: ['group'],
      order: { code: 'ASC' },
    });
    const eligible = reserves.filter(
      (r) =>
        r.systemKey &&
        ['STATUTORY_RESERVE', 'BUILDING_FUND', 'BDDR', 'EMPLOYEE_WELFARE_FUND',
         'DIVIDEND_EQUALISATION', 'CONTRIBUTION'].includes(r.systemKey),
    );

    return {
      success: true,
      data: {
        financialYear: `${from} to ${to}`,
        from, to,
        netProfit: pl.data.netProfit,
        incomeTotal: pl.data.incomeTotal,
        expenditureTotal: pl.data.expenditureTotal,
        eligibleReserves: eligible.map((r) => ({
          glAccountId: r.id, code: r.code, nameEn: r.nameEn, nameKn: r.nameKn,
          systemKey: r.systemKey,
        })),
      },
    };
  }
}
