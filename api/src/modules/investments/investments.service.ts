import { NumberSeriesService } from '../number-ranges/number-series.service';
import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, IsNull, DataSource, In } from 'typeorm';
import { runInTransaction } from 'typeorm-transactional';
import {
  CodedBadRequestException,
  CodedForbiddenException,
  CodedNotFoundException,
} from '../../common/utils/coded-exception.util';
import { UserEntity } from '../users/entities/user.entity';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import { JournalService } from '../general-ledger/journal.service';
import { GlCounterpartyService } from '../general-ledger/gl-counterparty.service';
import { JournalEntryEntity, JournalSource, VoucherType } from '../general-ledger/entities/journal-entry.entity';
import { JournalLineEntity } from '../general-ledger/entities/journal-line.entity';
import { GlAccountEntity, GlAccountKind } from '../general-ledger/entities/gl-account.entity';
import { GlGroupEntity } from '../general-ledger/entities/gl-group.entity';
import { GlCounterpartyEntity, CounterpartyHeadRole } from '../general-ledger/entities/gl-counterparty.entity';
import { InvestmentEntity, InvestmentStatus, InstrumentType } from './entities/investment.entity';

import { BusinessClock } from '../../common/business-date/business-clock';

/** One line of a journal entry before it is posted. */
type Line = { glAccountId: string; debit?: number; credit?: number; particular?: string };

/**
 * Heads an investment may need that older charts never had. Each is created
 * on first use in a bank that lacks it, beside the standard head named in
 * `near` (same group), with the platform's code when that code is free.
 */
const EXTRA_HEADS: Record<string, { code: number; nameEn: string; nameKn: string; near: string }> = {
  INVESTMENT_INTEREST_ACCRUED: {
    code: 59, nameEn: 'Interest Accrued on Investments', nameKn: 'ಗುಂತಾಣಿಗಳ ಮೇಲಿನ ಬರತಕ್ಕ ಬಡ್ಡಿ', near: 'SUNDRY_DEBTORS',
  },
  TDS_RECEIVABLE: {
    code: 60, nameEn: 'TDS Receivable', nameKn: 'ಮೂಲದಲ್ಲಿ ಕಡಿತಗೊಂಡ ತೆರಿಗೆ (ಬರತಕ್ಕದ್ದು)', near: 'SUNDRY_DEBTORS',
  },
  INCOME_DIVIDEND: {
    code: 79, nameEn: 'Dividend Received', nameKn: 'ಲಾಭಾಂಶ ಸ್ವೀಕೃತಿ', near: 'INCOME_INVESTMENT_INTEREST',
  },
  INCOME_INVESTMENT_GAIN: {
    code: 100, nameEn: 'Profit on Sale of Investments', nameKn: 'ಗುಂತಾಣಿ ಮಾರಾಟದ ಲಾಭ', near: 'INCOME_INVESTMENT_INTEREST',
  },
  EXPENSE_INVESTMENT_LOSS: {
    code: 101, nameEn: 'Loss on Investments', nameKn: 'ಗುಂತಾಣಿ ನಷ್ಟ', near: 'EXPENSE_OTHER',
  },
};

/** Instruments whose gain on sale is a profit, not interest. */
const TRADED = new Set<string>([
  InstrumentType.INSTITUTIONAL_SHARES,
  InstrumentType.MUTUAL_FUND,
  InstrumentType.BONDS_DEBENTURES,
  InstrumentType.GOVERNMENT_SECURITY,
]);

const PAYOUT_MONTHS: Record<string, number> = { MONTHLY: 1, QUARTERLY: 3, HALF_YEARLY: 6, YEARLY: 12 };

/**
 * The society's own money, placed elsewhere — with any institution, in any
 * instrument, from cash or from any bank account it keeps.
 *
 * Every movement of money is one journal entry, posted by head id:
 *
 *   place / add money   Dr <its investment head>       Cr <cash or bank account>
 *   interest received   Dr <account> + Dr TDS Receivable
 *                                                      Cr Interest Accrued (what was booked)
 *                                                      Cr <its income head> (the rest)
 *   interest booked     Dr Interest Accrued            Cr <its income head>
 *   part / full encash  Dr <account>                   Cr <its investment head> (cost)
 *                                                      ± profit / loss
 *   renew               the old one is closed and the new one placed in the
 *                       SAME entry, so nothing passes through cash.
 *
 * "Its investment head" is the institution's own head (e.g. "DCC Bank
 * Deposit", opened on first use under Investments) or the standard
 * Investments head when no institution is named. So the balance sheet shows
 * each institution separately, and the register adds up to those heads —
 * see reconcile().
 *
 * These do NOT use safePost: an investment whose ledger entry failed would
 * leave the register claiming money the books have never seen.
 */
@Injectable()
export class InvestmentsService {
  private readonly logger = new Logger(InvestmentsService.name);

  constructor(
    @InjectRepository(InvestmentEntity)
    private readonly repo: Repository<InvestmentEntity>,
    private readonly journal: JournalService,
    private readonly institutions: GlCounterpartyService,
    private readonly dataSource: DataSource,
  ) {}

  // ── reading ──────────────────────────────────────────────────────────

  async list(
    bankId: string,
    user: UserEntity,
    status?: string,
    branchId?: string,
    filters: { type?: string; institutionId?: string; search?: string; maturing?: string; page?: number; limit?: number } = {},
  ) {
    TenantScope.assertBankAccess(user, bankId, "this bank's investments");
    // A branch user is pinned to their own branch whatever the query says;
    // a bank user may narrow to one branch or see the bank's whole treasury.
    const scoped = TenantScope.resolveBranchScope(user, branchId);
    const all = await this.repo.find({
      where: { bankId, deletedAt: IsNull(), ...(scoped ? { branchId: scoped } : {}) },
      order: { investedOn: 'DESC', createdAt: 'DESC' },
      relations: ['creator'],
    });

    const names = await this.institutionNames(bankId, all);
    const today = this.dayOf(BusinessClock.today());

    const rows = all.filter((i) => {
      if (status && status !== 'ALL') {
        if (status === 'CLOSED') {
          if (i.status === InvestmentStatus.ACTIVE) return false;
        } else if (i.status !== status) return false;
      }
      if (filters.type && filters.type !== 'ALL' && i.instrumentType !== filters.type) return false;
      if (filters.institutionId && filters.institutionId !== 'ALL' && i.institutionId !== filters.institutionId) return false;
      if (filters.maturing && filters.maturing !== 'ALL') {
        if (i.status !== InvestmentStatus.ACTIVE || !i.maturityDate) return false;
        const d = this.dayOf(i.maturityDate) - today;
        if (filters.maturing === 'OVERDUE' ? d >= 0 : d < 0 || d > Number(filters.maturing)) return false;
      }
      if (filters.search) {
        const s = filters.search.trim().toLowerCase();
        const hay = [i.investmentNumber, i.counterparty, i.instrumentReference, names.get(i.institutionId ?? '')]
          .filter(Boolean).join(' ').toLowerCase();
        if (!hay.includes(s)) return false;
      }
      return true;
    });

    const limit = Math.min(Math.max(Number(filters.limit) || 10, 1), 100);
    const page = Math.max(Number(filters.page) || 1, 1);
    const pageRows = rows.slice((page - 1) * limit, page * limit);

    return {
      success: true,
      data: pageRows.map((i) => this.decorate(i, names)),
      meta: { total: rows.length, page, limit, totalPages: Math.max(1, Math.ceil(rows.length / limit)) },
      summary: await this.summary(bankId, scoped, all),
    };
  }

  /** The cards at the top of the page — always the whole scope, not the filtered page. */
  private async summary(bankId: string, scoped: string | null, all: InvestmentEntity[]) {
    const active = all.filter((i) => i.status === InvestmentStatus.ACTIVE);
    const today = this.dayOf(BusinessClock.today());
    const m = (n: number) => Number(n.toFixed(2));
    const byType: Record<string, { count: number; principal: number }> = {};
    for (const i of active) {
      const t = (byType[i.instrumentType] ??= { count: 0, principal: 0 });
      t.count++;
      t.principal = m(t.principal + Number(i.principal));
    }
    const valued = active.filter((i) => i.marketValue !== null && i.marketValue !== undefined);

    // Income this financial year, read from the books rather than the register
    // so it can only ever agree with the P&L.
    const fy = this.fyBounds(BusinessClock.today());
    const q = this.dataSource.manager
      .createQueryBuilder(JournalLineEntity, 'l')
      .innerJoin(JournalEntryEntity, 'e', 'e.id = l."entryId" AND e.deleted_at IS NULL')
      .innerJoin(GlAccountEntity, 'a', 'a.id = l."glAccountId"')
      .innerJoin(GlGroupEntity, 'g', 'g.id = a."groupId"')
      .select('COALESCE(SUM(l.credit - l.debit), 0)', 'net')
      .where('e."bankId" = :bankId', { bankId })
      .andWhere(`e."sourceType" LIKE 'INVESTMENT_%'`)
      .andWhere(`g.type::text = 'INCOME'`)
      .andWhere('e."entryDate" BETWEEN :from AND :to', fy)
      .andWhere('l.deleted_at IS NULL');
    if (scoped) q.andWhere('e."branchId" = :b', { b: scoped });
    const income = await q.getRawOne<{ net: string }>();

    return {
      activeCount: active.length,
      principalHeld: m(active.reduce((t, i) => t + Number(i.principal), 0)),
      interestReceived: m(all.reduce((t, i) => t + Number(i.interestReceived), 0)),
      interestAwaited: m(active.reduce((t, i) => t + Math.max(0, this.earnings(i).awaited), 0)),
      interestAccrued: m(active.reduce((t, i) => t + Number(i.interestAccrued ?? 0), 0)),
      tdsDeducted: m(all.reduce((t, i) => t + Number(i.tdsDeducted ?? 0), 0)),
      incomeThisYear: m(Number(income?.net ?? 0)),
      financialYear: fy,
      maturingSoon: active.filter((i) => {
        if (!i.maturityDate) return false;
        const d = this.dayOf(i.maturityDate) - today;
        return d >= 0 && d <= 90;
      }).length,
      maturing30: active.filter((i) => {
        if (!i.maturityDate) return false;
        const d = this.dayOf(i.maturityDate) - today;
        return d >= 0 && d <= 30;
      }).length,
      overdue: active.filter((i) => i.maturityDate && this.dayOf(i.maturityDate) < today).length,
      marketValue: valued.length ? m(valued.reduce((t, i) => t + Number(i.marketValue), 0)) : null,
      marketCost: valued.length ? m(valued.reduce((t, i) => t + Number(i.principal), 0)) : null,
      byType,
    };
  }

  /**
   * What this instrument SHOULD have earned by a given date, on simple
   * interest — principal x rate x days / 365, the basis a co-operative
   * society's FD receipt is written on.
   *
   * Nothing is posted from this; it exists so the treasurer can SEE that a
   * deposit is overdue on its interest and go and ask for it, and so the
   * "Book interest earned" window can suggest an amount.
   */
  private earnings(inv: InvestmentEntity, asOf = BusinessClock.today()) {
    const rate = Number(inv.interestRate ?? 0);
    const principal = Number(inv.principal);
    const start = this.dayOf(inv.investedOn);
    const today = this.dayOf(asOf);
    const end = inv.maturityDate ? this.dayOf(inv.maturityDate) : null;
    // Interest stops at maturity, or at closure, whichever came first.
    const stop = inv.closedOn ? this.dayOf(inv.closedOn)
      : end !== null && end < today ? end
      : today;
    const days = Math.max(0, stop - start);
    const money = (n: number) => Number(n.toFixed(2));
    const expectedToDate = money((principal * rate * days) / (100 * 365));
    const termDays = end === null ? null : Math.max(0, end - start);
    const booked = Number(inv.interestReceived) + Number(inv.interestAccrued ?? 0);
    return {
      daysElapsed: days,
      expectedToDate,
      expectedAtMaturity: termDays === null ? null : money((principal * rate * termDays) / (100 * 365)),
      /** Earned on paper but not yet in the bank. Negative = paid ahead. */
      awaited: money(expectedToDate - Number(inv.interestReceived)),
      /** Earned but neither received nor booked yet — what "Book interest" suggests. */
      unbooked: money(Math.max(0, expectedToDate - booked)),
    };
  }

  /** The next date interest should arrive, from how often it is paid out. */
  private nextPayout(inv: InvestmentEntity): string | null {
    if (inv.status !== InvestmentStatus.ACTIVE) return null;
    if (!inv.interestPayout || inv.interestPayout === 'AT_MATURITY') return inv.maturityDate ?? null;
    const step = PAYOUT_MONTHS[inv.interestPayout];
    if (!step) return null;
    const today = BusinessClock.today();
    const [y, mo, d] = String(inv.investedOn).slice(0, 10).split('-').map(Number);
    for (let k = 1; k < 1200; k++) {
      const dt = new Date(Date.UTC(y, mo - 1 + step * k, d));
      const iso = dt.toISOString().slice(0, 10);
      if (inv.maturityDate && iso > String(inv.maturityDate)) return inv.maturityDate;
      if (iso >= today) return iso;
    }
    return null;
  }

  /** The register row plus what it ought to have earned. */
  private decorate(inv: InvestmentEntity, names?: Map<string, string>) {
    const today = this.dayOf(BusinessClock.today());
    return {
      ...inv,
      institutionName: inv.institutionId ? names?.get(inv.institutionId) ?? null : null,
      earnings: this.earnings(inv),
      nextPayoutOn: this.nextPayout(inv),
      daysToMaturity: inv.maturityDate && inv.status === InvestmentStatus.ACTIVE
        ? this.dayOf(inv.maturityDate) - today : null,
      bookValue: Number((Number(inv.principal) + Number(inv.interestAccrued ?? 0)).toFixed(2)),
    };
  }

  async get(bankId: string, id: string, user: UserEntity) {
    TenantScope.assertBankAccess(user, bankId, "this bank's investments");
    const inv = await this.repo.findOne({
      where: { id, bankId, deletedAt: IsNull() },
      relations: ['creator'],
    });
    if (!inv) throw new CodedNotFoundException('INVESTMENTS.NOT_FOUND', 'That investment was not found.');
    this.assertOwnBranch(user, bankId, inv);
    const names = await this.institutionNames(bankId, [inv]);
    const heads = await this.headsOf(bankId, inv);
    return {
      success: true,
      data: {
        ...this.decorate(inv, names),
        assetHead: heads.asset ? { id: heads.asset.id, code: heads.asset.code, name: heads.asset.nameEn } : null,
        incomeHead: heads.income ? { id: heads.income.id, code: heads.income.code, name: heads.income.nameEn } : null,
      },
    };
  }

  /**
   * Every ledger entry this investment has made, newest first — the audit
   * trail behind each figure on its card.
   */
  async history(bankId: string, id: string, user: UserEntity) {
    TenantScope.assertBankAccess(user, bankId, "this bank's investments");
    const inv = await this.repo.findOne({ where: { id, bankId }, withDeleted: true });
    if (!inv) throw new CodedNotFoundException('INVESTMENTS.NOT_FOUND', 'That investment was not found.');
    this.assertOwnBranch(user, bankId, inv);
    // A renewal is posted once, against the NEW investment's id… and it is
    // just as much the old one's history.
    const ids = [inv.id, inv.renewedToId, inv.renewedFromId].filter(Boolean) as string[];
    const entries = await this.dataSource.manager.find(JournalEntryEntity, {
      where: { bankId, sourceId: In(ids), deletedAt: IsNull() },
      order: { entryDate: 'DESC', createdAt: 'DESC' },
    });
    const own = entries.filter((e) => e.sourceId === inv.id
      || (e.sourceType === 'INVESTMENT_RENEWED' && (e.sourceId === inv.renewedToId || e.sourceId === inv.id)));
    const lines = own.length
      ? await this.dataSource.manager.find(JournalLineEntity, { where: { entryId: In(own.map((e) => e.id)), deletedAt: IsNull() } })
      : [];
    const heads = lines.length
      ? await this.dataSource.manager.find(GlAccountEntity, { where: { id: In([...new Set(lines.map((l) => l.glAccountId))]) } })
      : [];
    const headById = new Map(heads.map((h) => [h.id, h]));
    return {
      success: true,
      data: own.map((e) => ({
        id: e.id,
        entryNumber: e.entryNumber,
        entryDate: e.entryDate,
        sourceType: e.sourceType,
        narration: e.narration,
        amount: Number(e.totalAmount),
        isReversed: e.isReversed,
        lines: lines.filter((l) => l.entryId === e.id).map((l) => ({
          code: headById.get(l.glAccountId)?.code ?? null,
          head: headById.get(l.glAccountId)?.nameEn ?? '',
          debit: Number(l.debit),
          credit: Number(l.credit),
        })),
      })),
    };
  }

  /**
   * Do the books agree with the register?
   *
   * Every investment head's balance must equal the cost of what the register
   * says is still held there, and the Interest Accrued head must equal the
   * interest booked but not yet received. Anything else means somebody
   * posted to an investment head by hand — the page says so, by head.
   */
  async reconcile(bankId: string, user: UserEntity, branchId?: string) {
    TenantScope.assertBankAccess(user, bankId, "this bank's investments");
    const scoped = TenantScope.resolveBranchScope(user, branchId ?? null);
    const invs = await this.repo.find({
      where: { bankId, deletedAt: IsNull(), status: InvestmentStatus.ACTIVE, ...(scoped ? { branchId: scoped } : {}) },
    });
    const chart = await this.dataSource.manager.find(GlAccountEntity, { where: { bankId, deletedAt: IsNull() } });
    const standard = chart.find((h) => h.systemKey === 'INVESTMENTS');
    const accrued = chart.find((h) => h.systemKey === 'INVESTMENT_INTEREST_ACCRUED');

    // Every head that is an investment head: the standard one, every
    // institution DEPOSIT/SHARE head, and any head an investment points at.
    const headIds = new Set<string>();
    if (standard) headIds.add(standard.id);
    for (const h of chart) {
      if (h.counterpartyRole === CounterpartyHeadRole.DEPOSIT || h.counterpartyRole === CounterpartyHeadRole.SHARE) headIds.add(h.id);
    }
    for (const i of invs) if (i.glAccountId) headIds.add(i.glAccountId);

    const bal = await this.balances([...headIds, ...(accrued ? [accrued.id] : [])], scoped);
    const m = (n: number) => Number(n.toFixed(2));
    const rows = [...headIds].map((hid) => {
      const head = chart.find((h) => h.id === hid)!;
      const register = m(invs.filter((i) => (i.glAccountId ?? standard?.id) === hid)
        .reduce((t, i) => t + Number(i.principal), 0));
      const books = m(bal.get(hid) ?? 0);
      return { glAccountId: hid, code: head?.code, name: head?.nameEn, books, register, difference: m(books - register) };
    }).filter((r) => r.books !== 0 || r.register !== 0);
    if (accrued) {
      const register = m(invs.reduce((t, i) => t + Number(i.interestAccrued ?? 0), 0));
      const books = m(bal.get(accrued.id) ?? 0);
      if (books !== 0 || register !== 0) {
        rows.push({ glAccountId: accrued.id, code: accrued.code, name: accrued.nameEn, books, register, difference: m(books - register) });
      }
    }
    rows.sort((a, b) => (a.code ?? 0) - (b.code ?? 0));
    return {
      success: true,
      data: { matches: rows.every((r) => Math.abs(r.difference) < 0.005), rows, branchId: scoped },
    };
  }

  /**
   * Where money can come from or go to: cash in hand, the general bank
   * balance head, and every bank account recorded against an institution.
   * Branch-scoped the same way the entry will be.
   */
  async funds(bankId: string, user: UserEntity, branchId?: string) {
    TenantScope.assertBankAccess(user, bankId, "this bank's investments");
    const scoped = TenantScope.resolveBranchScope(user, branchId ?? null);
    const heads = (await this.dataSource.manager.find(GlAccountEntity, { where: { bankId, deletedAt: IsNull(), isActive: true } }))
      .filter((h) => h.systemKey === 'CASH_IN_HAND' || h.systemKey === 'BANK_BALANCE'
        || h.counterpartyRole === CounterpartyHeadRole.BALANCE);
    const bal = await this.balances(heads.map((h) => h.id), scoped);
    const purse = (h: GlAccountEntity) => ({
      glAccountId: h.id,
      code: h.code,
      name: h.nameEn,
      kind: h.systemKey === 'CASH_IN_HAND' ? 'CASH' : h.systemKey === 'BANK_BALANCE' ? 'BANK' : 'ACCOUNT',
      available: Number((bal.get(h.id) ?? 0).toFixed(2)),
    });
    const purses = heads
      .sort((a, b) => (a.systemKey === 'CASH_IN_HAND' ? -2 : a.systemKey === 'BANK_BALANCE' ? -1 : a.code)
        - (b.systemKey === 'CASH_IN_HAND' ? -2 : b.systemKey === 'BANK_BALANCE' ? -1 : b.code))
      .map(purse);
    const cash = heads.find((h) => h.systemKey === 'CASH_IN_HAND');
    const bank = heads.find((h) => h.systemKey === 'BANK_BALANCE');
    return {
      success: true,
      data: {
        branchId: scoped,
        purses,
        // Kept for older screens.
        BANK: bank ? purse(bank) : null,
        CASH: cash ? purse(cash) : null,
      },
    };
  }

  /** Institutions money can be placed with — the ledger's institution list, trimmed for a picker. */
  async institutionOptions(bankId: string, user: UserEntity) {
    TenantScope.assertBankAccess(user, bankId, "this bank's investments");
    const rows = await this.dataSource.manager.find(GlCounterpartyEntity, {
      where: { bankId, deletedAt: IsNull() },
      order: { name: 'ASC' },
      take: 500,
    });
    return {
      success: true,
      data: rows.map((r) => ({ id: r.id, name: r.name, shortName: r.shortName, type: r.type, place: r.place, isActive: r.isActive })),
    };
  }

  /** Record a new institution straight from the investments page. */
  async addInstitution(bankId: string, user: UserEntity, dto: { name: string; shortName?: string; type?: string; place?: string }) {
    this.branchOnly(user);
    return this.institutions.create(bankId, user, dto);
  }

  // ── money moving ─────────────────────────────────────────────────────

  /**
   * Investments are run by each branch. Head-office (bank) users see every
   * branch's investments but change none of them; the platform changes none.
   */
  private branchOnly(user: UserEntity) {
    if (!user?.branchId) {
      throw new CodedForbiddenException(
        'INVESTMENTS.BRANCH_ONLY',
        "Investments are placed and managed by the branch. Head office can view them, but changes are made by the branch's own staff.",
      );
    }
  }

  /** Place money with another institution. */
  async create(bankId: string, user: UserEntity, dto: any) {
    this.branchOnly(user);
    TenantScope.assertBankAccess(user, bankId, "this bank's investments");

    const principal = this.money(dto.principal);
    if (!(principal > 0)) {
      throw new CodedBadRequestException('INVESTMENTS.PRINCIPAL_REQUIRED', 'An investment needs an amount.');
    }
    if (dto.maturityDate && dto.maturityDate < dto.investedOn) {
      throw new CodedBadRequestException(
        'INVESTMENTS.MATURITY_BEFORE_INVESTED',
        'The maturity date cannot fall before the date the money was placed.',
      );
    }

    // Investments belong to a branch: always the signed-in user's own
    // branch (branchOnly above); the body cannot move it elsewhere.
    const branchId = user.branchId as string;
    TenantScope.assertBranchAccess(user, bankId, branchId, 'that branch');
    await this.assertBranchOfBank(bankId, branchId);

    const institution = dto.institutionId ? await this.institution(bankId, dto.institutionId) : null;
    const counterparty = String(dto.counterparty ?? '').trim() || institution?.name || '';
    if (!counterparty) {
      throw new CodedBadRequestException('INVESTMENTS.COUNTERPARTY_REQUIRED', 'Say who the money is placed with.');
    }

    // You cannot place money you do not hold.
    const source = await this.purse(bankId, user, branchId, dto.fundedFrom, dto.fundingAccountId);
    this.assertCovers(source, principal);

    // The institution's own heads, opened on first use.
    const heads = institution
      ? await this.institutionHeads(bankId, user, institution, dto.instrumentType)
      : { asset: null, income: null };

    return runInTransaction(async () => {
      const investmentNumber = await this.nextNumber(bankId, dto.investedOn, branchId);
      const saved = await this.repo.save(
        this.repo.create({
          bankId,
          branchId,
          investmentNumber,
          instrumentType: dto.instrumentType,
          counterparty,
          instrumentReference: dto.instrumentReference?.trim() || null,
          principal,
          interestRate: Number(dto.interestRate ?? 0),
          investedOn: dto.investedOn,
          maturityDate: dto.maturityDate ?? null,
          interestReceived: 0,
          interestAccrued: 0,
          tdsDeducted: 0,
          status: InvestmentStatus.ACTIVE,
          notes: dto.notes?.trim() || null,
          institutionId: institution?.id ?? null,
          glAccountId: heads.asset,
          incomeGlAccountId: heads.income,
          interestPayout: dto.interestPayout ?? null,
          units: dto.units ?? null,
          instalmentAmount: dto.instalmentAmount ?? null,
          createdBy: user.id,
          updatedBy: user.id,
        } as Partial<InvestmentEntity>),
      );
      const asset = await this.assetHeadId(bankId, saved);

      await this.post(bankId, branchId, dto.investedOn, user.id, {
        sourceType: 'INVESTMENT_PLACED',
        sourceId: saved.id,
        narration: `Investment ${investmentNumber} placed with ${counterparty}`,
        voucherType: VoucherType.PAYMENT,
        lines: [
          { glAccountId: asset, debit: principal, particular: counterparty },
          { glAccountId: source.glAccountId, credit: principal, particular: counterparty },
        ],
      });

      this.logger.log(`[INVESTMENT_PLACED] bank ${bankId} ${investmentNumber} ₹${principal} with ${counterparty}`);
      return { success: true, data: saved };
    });
  }

  /** More money into the same investment: a top-up, an RD instalment, more shares or units. */
  async addMoney(bankId: string, id: string, user: UserEntity, dto: any) {
    this.branchOnly(user);
    TenantScope.assertBankAccess(user, bankId, "this bank's investments");
    const amount = this.money(dto.amount);
    if (!(amount > 0)) throw new CodedBadRequestException('INVESTMENTS.AMOUNT_REQUIRED', 'Enter the amount.');
    const pre = await this.load(bankId, id, user);
    const on = dto.on ?? BusinessClock.today();
    this.assertNotBefore(pre, on);
    const source = await this.purse(bankId, user, pre.branchId, dto.fundedFrom, dto.fundingAccountId);
    this.assertCovers(source, amount);

    return runInTransaction(async () => {
      const inv = await this.load(bankId, id, user);
      await this.post(bankId, inv.branchId, on, user.id, {
        sourceType: 'INVESTMENT_TOPUP',
        sourceId: inv.id,
        narration: `More money into ${inv.investmentNumber} with ${inv.counterparty}`,
        voucherType: VoucherType.PAYMENT,
        lines: [
          { glAccountId: await this.assetHeadId(bankId, inv), debit: amount, particular: inv.counterparty },
          { glAccountId: source.glAccountId, credit: amount, particular: inv.counterparty },
        ],
      });
      inv.principal = this.money(Number(inv.principal) + amount);
      if (dto.units) inv.units = Number((Number(inv.units ?? 0) + Number(dto.units)).toFixed(4));
      inv.updatedBy = user.id;
      return { success: true, data: await this.repo.save(inv) };
    });
  }

  /**
   * Interest or a dividend has arrived.
   *
   * `amount` is the GROSS amount the institution's statement shows; `tds` is
   * the part they kept back as tax, so only (amount − tds) reaches the
   * account. Whatever was booked earlier as "earned, not received" is cleared
   * first, so the same interest never counts as income twice. With
   * `reinvest`, the money stays in the investment (a cumulative deposit).
   */
  async recordInterest(bankId: string, id: string, user: UserEntity, dto: any) {
    this.branchOnly(user);
    TenantScope.assertBankAccess(user, bankId, "this bank's investments");
    const gross = this.money(dto.amount);
    const tds = this.money(dto.tds ?? 0);
    if (!(gross > 0)) {
      throw new CodedBadRequestException('INVESTMENTS.AMOUNT_REQUIRED', 'Enter the interest received.');
    }
    if (tds < 0 || tds >= gross) {
      throw new CodedBadRequestException('INVESTMENTS.TDS_TOO_HIGH', 'Tax deducted must be less than the amount.');
    }
    const dividend = dto.kind === 'DIVIDEND';
    const pre = await this.load(bankId, id, user);
    const on = dto.receivedOn ?? BusinessClock.today();
    this.assertNotBefore(pre, on);
    const into = dto.reinvest ? null : await this.purse(bankId, user, pre.branchId, dto.receivedInto, dto.receivedAccountId);
    const tdsHead = tds > 0 ? await this.ensureHead(bankId, user, 'TDS_RECEIVABLE') : null;
    const accruedHead = !dividend && Number(pre.interestAccrued) > 0
      ? await this.ensureHead(bankId, user, 'INVESTMENT_INTEREST_ACCRUED') : null;
    const incomeHead = dividend
      ? await this.ensureHead(bankId, user, 'INCOME_DIVIDEND')
      : await this.incomeHeadId(bankId, pre);

    return runInTransaction(async () => {
      const inv = await this.load(bankId, id, user);
      const net = this.money(gross - tds);
      const cleared = accruedHead ? Math.min(Number(inv.interestAccrued), gross) : 0;
      const lines: Line[] = [
        { glAccountId: into ? into.glAccountId : await this.assetHeadId(bankId, inv), debit: net, particular: inv.counterparty },
      ];
      if (tdsHead) lines.push({ glAccountId: tdsHead, debit: tds, particular: `${inv.counterparty} — TDS` });
      if (cleared > 0) lines.push({ glAccountId: accruedHead!, credit: this.money(cleared), particular: inv.counterparty });
      if (gross - cleared > 0.004) lines.push({ glAccountId: incomeHead, credit: this.money(gross - cleared), particular: inv.counterparty });

      await this.post(bankId, inv.branchId, on, user.id, {
        sourceType: dividend ? 'INVESTMENT_DIVIDEND' : 'INVESTMENT_INTEREST',
        sourceId: inv.id,
        narration: `${dividend ? 'Dividend' : 'Interest'} on ${inv.investmentNumber} from ${inv.counterparty}`
          + (dto.reinvest ? ' (added to the investment)' : ''),
        voucherType: dto.reinvest ? VoucherType.JOURNAL : VoucherType.RECEIPT,
        lines,
      });

      inv.interestReceived = this.money(Number(inv.interestReceived) + gross);
      inv.interestAccrued = this.money(Number(inv.interestAccrued) - cleared);
      inv.tdsDeducted = this.money(Number(inv.tdsDeducted) + tds);
      if (dto.reinvest) inv.principal = this.money(Number(inv.principal) + net);
      inv.updatedBy = user.id;
      return { success: true, data: await this.repo.save(inv) };
    });
  }

  /**
   * Book interest earned but not yet paid — usually at the year end, so the
   * year's income is right even when the institution pays later.
   * Dr Interest Accrued on Investments, Cr its income head.
   */
  async accrue(bankId: string, id: string, user: UserEntity, dto: any) {
    this.branchOnly(user);
    TenantScope.assertBankAccess(user, bankId, "this bank's investments");
    const amount = this.money(dto.amount);
    if (!(amount > 0)) throw new CodedBadRequestException('INVESTMENTS.AMOUNT_REQUIRED', 'Enter the interest earned.');
    const pre = await this.load(bankId, id, user);
    const on = dto.on ?? BusinessClock.today();
    this.assertNotBefore(pre, on);
    const accruedHead = await this.ensureHead(bankId, user, 'INVESTMENT_INTEREST_ACCRUED');
    const incomeHead = await this.incomeHeadId(bankId, pre);

    return runInTransaction(async () => {
      const inv = await this.load(bankId, id, user);
      await this.post(bankId, inv.branchId, on, user.id, {
        sourceType: 'INVESTMENT_ACCRUED',
        sourceId: inv.id,
        narration: `Interest earned on ${inv.investmentNumber} (${inv.counterparty}), not yet received`,
        voucherType: VoucherType.JOURNAL,
        lines: [
          { glAccountId: accruedHead, debit: amount, particular: inv.counterparty },
          { glAccountId: incomeHead, credit: amount, particular: inv.counterparty },
        ],
      });
      inv.interestAccrued = this.money(Number(inv.interestAccrued) + amount);
      inv.updatedBy = user.id;
      return { success: true, data: await this.repo.save(inv) };
    });
  }

  /**
   * Take part of it out: sell some shares or units, encash part of a deposit.
   * `cost` is how much of the original money is coming out; anything received
   * above or below that is a profit or a loss.
   */
  async redeem(bankId: string, id: string, user: UserEntity, dto: any) {
    this.branchOnly(user);
    TenantScope.assertBankAccess(user, bankId, "this bank's investments");
    const received = this.money(dto.amountReceived);
    const cost = this.money(dto.cost);
    if (!(received > 0) || !(cost > 0)) {
      throw new CodedBadRequestException('INVESTMENTS.AMOUNT_REQUIRED', 'Enter the amount received and how much of the investment it takes out.');
    }
    const pre = await this.load(bankId, id, user);
    if (cost >= Number(pre.principal) - 0.004) {
      throw new CodedBadRequestException(
        'INVESTMENTS.REDEEM_USE_CLOSE',
        `That takes out all of ${pre.investmentNumber}. Use "Close" to take the whole investment out.`,
        { number: pre.investmentNumber },
      );
    }
    if (dto.units && pre.units !== null && Number(dto.units) >= Number(pre.units)) {
      throw new CodedBadRequestException('INVESTMENTS.REDEEM_UNITS', `Only ${pre.units} units are held.`, { units: String(pre.units) });
    }
    const on = dto.on ?? BusinessClock.today();
    this.assertNotBefore(pre, on);
    const into = await this.purse(bankId, user, pre.branchId, dto.receivedInto, dto.receivedAccountId);
    const diffLines = await this.gainOrLoss(bankId, user, pre, this.money(received - cost));

    return runInTransaction(async () => {
      const inv = await this.load(bankId, id, user);
      await this.post(bankId, inv.branchId, on, user.id, {
        sourceType: 'INVESTMENT_REDEEMED',
        sourceId: inv.id,
        narration: `Part of ${inv.investmentNumber} taken out from ${inv.counterparty}`,
        voucherType: VoucherType.RECEIPT,
        lines: [
          { glAccountId: into.glAccountId, debit: received, particular: inv.counterparty },
          { glAccountId: await this.assetHeadId(bankId, inv), credit: cost, particular: inv.counterparty },
          ...diffLines,
        ],
      });
      inv.principal = this.money(Number(inv.principal) - cost);
      if (dto.units && inv.units !== null) inv.units = Number((Number(inv.units) - Number(dto.units)).toFixed(4));
      // A market value written for the whole holding no longer describes it.
      inv.marketValue = null;
      inv.marketValueOn = null;
      inv.updatedBy = user.id;
      return { success: true, data: await this.repo.save(inv) };
    });
  }

  /**
   * The money comes back, all of it.
   *
   * `amountReceived` is what reached the account; `tds` anything kept back.
   * Their sum less the money placed is the earning, of which whatever was
   * booked earlier as accrued is cleared first; the rest is income (or, for
   * shares and funds, profit on sale). Below cost is a loss.
   */
  async close(bankId: string, id: string, user: UserEntity, dto: any) {
    this.branchOnly(user);
    TenantScope.assertBankAccess(user, bankId, "this bank's investments");
    const received = this.money(dto.amountReceived);
    const tds = this.money(dto.tds ?? 0);
    if (!(received > 0)) {
      throw new CodedBadRequestException('INVESTMENTS.AMOUNT_REQUIRED', 'Enter the amount received.');
    }
    if (tds < 0) throw new CodedBadRequestException('INVESTMENTS.TDS_TOO_HIGH', 'Tax deducted cannot be negative.');
    const pre = await this.load(bankId, id, user);
    const on = dto.closedOn ?? BusinessClock.today();
    this.assertNotBefore(pre, on);
    const into = await this.purse(bankId, user, pre.branchId, dto.receivedInto, dto.receivedAccountId);
    const settle = await this.settlementLines(bankId, user, pre, this.money(received + tds), tds);

    return runInTransaction(async () => {
      const inv = await this.load(bankId, id, user);
      await this.post(bankId, inv.branchId, on, user.id, {
        sourceType: 'INVESTMENT_CLOSED',
        sourceId: inv.id,
        narration: `Investment ${inv.investmentNumber} realised from ${inv.counterparty}`,
        voucherType: VoucherType.RECEIPT,
        lines: [{ glAccountId: into.glAccountId, debit: received, particular: inv.counterparty }, ...settle.lines],
      });

      inv.status = dto.early ? InvestmentStatus.CLOSED_EARLY : InvestmentStatus.MATURED;
      inv.closedAmount = received;
      inv.closedOn = on;
      inv.interestReceived = this.money(Number(inv.interestReceived) + Math.max(0, settle.earning));
      inv.interestAccrued = 0;
      inv.tdsDeducted = this.money(Number(inv.tdsDeducted) + tds);
      inv.updatedBy = user.id;
      const saved = await this.repo.save(inv);

      this.logger.log(`[INVESTMENT_CLOSED] bank ${bankId} ${inv.investmentNumber} realised ₹${received}`);
      return { success: true, data: saved };
    });
  }

  /**
   * Renew at maturity: the old one is closed and a new one placed with the
   * same institution in ONE entry, so the money never passes through cash.
   * `maturityAmount` is what the old one was worth (principal + interest);
   * `reinvestAmount` how much of it goes into the new one; any rest is paid
   * into the account named.
   */
  async renew(bankId: string, id: string, user: UserEntity, dto: any) {
    this.branchOnly(user);
    TenantScope.assertBankAccess(user, bankId, "this bank's investments");
    const maturity = this.money(dto.maturityAmount);
    const tds = this.money(dto.tds ?? 0);
    const reinvest = this.money(dto.reinvestAmount ?? maturity - tds);
    if (!(maturity > 0) || !(reinvest > 0)) {
      throw new CodedBadRequestException('INVESTMENTS.AMOUNT_REQUIRED', 'Enter the maturity amount and how much to put back in.');
    }
    if (reinvest > maturity - tds + 0.004) {
      throw new CodedBadRequestException(
        'INVESTMENTS.RENEW_TOO_MUCH',
        `Only ${this.rupees(maturity - tds)} came back after tax, so no more than that can be put back in.`,
        { amount: this.rupees(maturity - tds) },
      );
    }
    const pre = await this.load(bankId, id, user);
    const on = dto.on ?? BusinessClock.today();
    this.assertNotBefore(pre, on);
    if (dto.maturityDate && dto.maturityDate < on) {
      throw new CodedBadRequestException('INVESTMENTS.MATURITY_BEFORE_INVESTED', 'The new maturity date cannot fall before the renewal date.');
    }
    const payout = this.money(maturity - tds - reinvest);
    const into = payout > 0 ? await this.purse(bankId, user, pre.branchId, dto.receivedInto, dto.receivedAccountId) : null;
    const settle = await this.settlementLines(bankId, user, pre, maturity, tds);

    return runInTransaction(async () => {
      const old = await this.load(bankId, id, user);
      const investmentNumber = await this.nextNumber(bankId, on, old.branchId ?? pre.branchId ?? null);
      const fresh = await this.repo.save(this.repo.create({
        bankId,
        branchId: old.branchId,
        investmentNumber,
        instrumentType: old.instrumentType,
        counterparty: old.counterparty,
        instrumentReference: dto.instrumentReference?.trim() || old.instrumentReference,
        principal: reinvest,
        interestRate: Number(dto.interestRate ?? old.interestRate),
        investedOn: on,
        maturityDate: dto.maturityDate ?? null,
        interestReceived: 0,
        interestAccrued: 0,
        tdsDeducted: 0,
        status: InvestmentStatus.ACTIVE,
        notes: dto.notes?.trim() || null,
        institutionId: old.institutionId,
        glAccountId: old.glAccountId,
        incomeGlAccountId: old.incomeGlAccountId,
        interestPayout: dto.interestPayout ?? old.interestPayout,
        units: old.units,
        instalmentAmount: old.instalmentAmount,
        renewedFromId: old.id,
        createdBy: user.id,
        updatedBy: user.id,
      } as Partial<InvestmentEntity>));

      const lines: Line[] = [
        { glAccountId: await this.assetHeadId(bankId, fresh), debit: reinvest, particular: `${old.counterparty} — renewed as ${investmentNumber}` },
        ...settle.lines,
      ];
      if (into) lines.push({ glAccountId: into.glAccountId, debit: payout, particular: old.counterparty });

      await this.post(bankId, old.branchId, on, user.id, {
        sourceType: 'INVESTMENT_RENEWED',
        sourceId: fresh.id,
        narration: `Investment ${old.investmentNumber} renewed as ${investmentNumber} with ${old.counterparty}`,
        voucherType: VoucherType.JOURNAL,
        lines,
      }, true);

      old.status = InvestmentStatus.RENEWED;
      old.closedAmount = maturity;
      old.closedOn = on;
      old.interestReceived = this.money(Number(old.interestReceived) + Math.max(0, settle.earning));
      old.interestAccrued = 0;
      old.tdsDeducted = this.money(Number(old.tdsDeducted) + tds);
      old.renewedToId = fresh.id;
      old.updatedBy = user.id;
      await this.repo.save(old);

      this.logger.log(`[INVESTMENT_RENEWED] bank ${bankId} ${old.investmentNumber} → ${investmentNumber} ₹${reinvest}`);
      return { success: true, data: fresh };
    });
  }

  /**
   * Correct the record. Never the money.
   *
   * Only the descriptive fields move, plus the market value (a memo the books
   * never see). Principal and the date it was placed are what the ledger
   * posted, so they are not editable here — see UpdateInvestmentDto.
   */
  async update(bankId: string, id: string, user: UserEntity, dto: any) {
    this.branchOnly(user);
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
    if (dto.interestPayout !== undefined) inv.interestPayout = dto.interestPayout || null;
    if (dto.units !== undefined) inv.units = dto.units ?? null;
    if (dto.instalmentAmount !== undefined) inv.instalmentAmount = dto.instalmentAmount ?? null;
    if (dto.marketValue !== undefined) {
      inv.marketValue = dto.marketValue === null ? null : this.money(dto.marketValue);
      inv.marketValueOn = dto.marketValue === null ? null : (dto.marketValueOn ?? BusinessClock.today());
    }
    inv.updatedBy = user.id;

    const saved = await this.repo.save(inv);
    const names = await this.institutionNames(bankId, [saved]);
    return { success: true, data: this.decorate(saved, names) };
  }

  /**
   * Withdraw an investment recorded in error.
   *
   * This is NOT "the money came back" — that is close(). This is for a row
   * that should never have existed. It reverses the placing entry and
   * soft-deletes the register row — refused once anything else has been
   * posted for it, because a single reversal would not undo that.
   */
  async withdraw(bankId: string, id: string, user: UserEntity, reason: string) {
    this.branchOnly(user);
    TenantScope.assertBankAccess(user, bankId, "this bank's investments");

    return runInTransaction(async () => {
      const inv = await this.repo.findOne({ where: { id, bankId, deletedAt: IsNull() } });
      if (!inv) throw new CodedNotFoundException('INVESTMENTS.NOT_FOUND', 'That investment was not found.');
      this.assertOwnBranch(user, bankId, inv);

      if (inv.status !== InvestmentStatus.ACTIVE) {
        throw new CodedBadRequestException(
          'INVESTMENTS.CANNOT_WITHDRAW_CLOSED',
          `${inv.investmentNumber} has already been realised, so it cannot be withdrawn. Correct it with a voucher instead.`,
          { number: inv.investmentNumber },
        );
      }
      if (inv.renewedFromId) {
        throw new CodedBadRequestException(
          'INVESTMENTS.CANNOT_WITHDRAW_RENEWAL',
          `${inv.investmentNumber} came from a renewal, so withdrawing it would not undo the renewal. Correct it with a voucher instead.`,
          { number: inv.investmentNumber },
        );
      }
      const others = await this.dataSource.manager.count(JournalEntryEntity, {
        where: { bankId, sourceId: inv.id, deletedAt: IsNull(), isReversed: false },
      });
      if (Number(inv.interestReceived) > 0 || others > 1) {
        throw new CodedBadRequestException(
          'INVESTMENTS.CANNOT_WITHDRAW_WITH_INTEREST',
          `More than one entry has been posted for ${inv.investmentNumber}, so the books hold more than the first payment. Correct it with a voucher instead.`,
          { number: inv.investmentNumber },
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

  // ── helpers ──────────────────────────────────────────────────────────

  /**
   * The lines that take an investment off the books when `gross` comes back
   * for it (gross = what came in + tax kept back). Shared by close and renew.
   */
  private async settlementLines(bankId: string, user: UserEntity, inv: InvestmentEntity, gross: number, tds: number) {
    const principal = Number(inv.principal);
    const accrued = Number(inv.interestAccrued ?? 0);
    const lines: Line[] = [
      { glAccountId: await this.assetHeadId(bankId, inv), credit: this.money(principal), particular: inv.counterparty },
    ];
    if (tds > 0) {
      lines.push({ glAccountId: await this.ensureHead(bankId, user, 'TDS_RECEIVABLE'), debit: tds, particular: `${inv.counterparty} — TDS` });
    }
    if (accrued > 0) {
      lines.push({ glAccountId: await this.ensureHead(bankId, user, 'INVESTMENT_INTEREST_ACCRUED'), credit: this.money(accrued), particular: inv.counterparty });
    }
    // What it earned on top of the money placed, beyond what was already booked.
    const earning = this.money(gross - principal);
    const extra = this.money(earning - accrued);
    if (extra > 0) {
      lines.push(...await this.gainOrLoss(bankId, user, inv, extra));
    } else if (extra < 0) {
      // Less came back than was booked as earned: undo the over-booked
      // income first, and only what is left beyond that is a loss of capital.
      const unbook = this.money(Math.min(-extra, accrued));
      if (unbook > 0) lines.push({ glAccountId: await this.incomeHeadId(bankId, inv), debit: unbook, particular: `${inv.counterparty} — less than booked` });
      const loss = this.money(-extra - unbook);
      if (loss > 0) lines.push({ glAccountId: await this.ensureHead(bankId, user, 'EXPENSE_INVESTMENT_LOSS'), debit: loss, particular: `${inv.counterparty} — shortfall` });
    }
    return { lines, earning };
  }

  /** A difference over cost: income (or profit on sale for shares/funds), or a loss. */
  private async gainOrLoss(bankId: string, user: UserEntity, inv: InvestmentEntity, diff: number): Promise<Line[]> {
    if (Math.abs(diff) < 0.005) return [];
    if (diff > 0) {
      const head = TRADED.has(inv.instrumentType)
        ? await this.ensureHead(bankId, user, 'INCOME_INVESTMENT_GAIN')
        : await this.incomeHeadId(bankId, inv);
      return [{ glAccountId: head, credit: diff, particular: `${inv.counterparty} — earned` }];
    }
    return [{ glAccountId: await this.ensureHead(bankId, user, 'EXPENSE_INVESTMENT_LOSS'), debit: -diff, particular: `${inv.counterparty} — loss` }];
  }

  /** Where it sits: the institution's head, or the standard Investments head. */
  private async assetHeadId(bankId: string, inv: InvestmentEntity): Promise<string> {
    if (inv.glAccountId) return inv.glAccountId;
    return this.systemHead(bankId, 'INVESTMENTS');
  }

  private async incomeHeadId(bankId: string, inv: InvestmentEntity): Promise<string> {
    if (inv.incomeGlAccountId) return inv.incomeGlAccountId;
    return this.systemHead(bankId, 'INCOME_INVESTMENT_INTEREST');
  }

  private async headsOf(bankId: string, inv: InvestmentEntity) {
    const mgr = this.dataSource.manager;
    const find = (id: string | null, key: string) => id
      ? mgr.findOne(GlAccountEntity, { where: { id } })
      : mgr.findOne(GlAccountEntity, { where: { bankId, systemKey: key, deletedAt: IsNull() } });
    return {
      asset: await find(inv.glAccountId, 'INVESTMENTS'),
      income: await find(inv.incomeGlAccountId, 'INCOME_INVESTMENT_INTEREST'),
    };
  }

  private async systemHead(bankId: string, key: string): Promise<string> {
    const head = await this.dataSource.manager.findOne(GlAccountEntity, {
      where: { bankId, systemKey: key, deletedAt: IsNull() },
    });
    if (!head) {
      throw new CodedBadRequestException(
        'INVESTMENTS.LEDGER_NOT_SET_UP',
        'This bank has not set up its chart of accounts yet, so an investment cannot be recorded against it.',
      );
    }
    return head.id;
  }

  /**
   * A head older charts never had, created on first use beside its standard
   * neighbour. Never guessed into Suspense: an unresolved head would post
   * real money nowhere anyone looks.
   */
  private async ensureHead(bankId: string, user: UserEntity, key: string): Promise<string> {
    const mgr = this.dataSource.manager;
    const have = await mgr.findOne(GlAccountEntity, { where: { bankId, systemKey: key, deletedAt: IsNull() } });
    if (have) {
      if (!have.isActive) {
        throw new CodedBadRequestException(
          'INVESTMENTS.HEAD_SWITCHED_OFF',
          `The ledger head "${have.nameEn}" is switched off. Switch it on under General Ledger first.`,
          { name: have.nameEn },
        );
      }
      return have.id;
    }
    const spec = EXTRA_HEADS[key];
    const near = spec ? await mgr.findOne(GlAccountEntity, { where: { bankId, systemKey: spec.near, deletedAt: IsNull() } }) : null;
    if (!spec || !near) {
      throw new CodedBadRequestException(
        'INVESTMENTS.LEDGER_NOT_SET_UP',
        'This bank has not set up its chart of accounts yet, so an investment cannot be recorded against it.',
      );
    }
    return runInTransaction(async () => {
      await mgr.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`gl-head-code:${bankId}`]);
      const again = await mgr.findOne(GlAccountEntity, { where: { bankId, systemKey: key, deletedAt: IsNull() } });
      if (again) return again.id;
      const taken = await mgr.findOne(GlAccountEntity, { where: { bankId, code: spec.code }, withDeleted: true });
      let code = spec.code;
      if (taken) {
        const row = await mgr.query(`SELECT COALESCE(MAX(code), 199) AS m FROM gl_accounts WHERE "bankId" = $1`, [bankId]);
        code = Math.max(Number(row?.[0]?.m ?? 199), 199) + 1;
      }
      const saved = await mgr.save(mgr.create(GlAccountEntity, {
        bankId,
        groupId: near.groupId,
        code,
        nameEn: spec.nameEn,
        nameKn: spec.nameKn,
        names: { en: spec.nameEn, kn: spec.nameKn },
        kind: GlAccountKind.STANDARD,
        systemKey: key,
        isSystem: true,
        isActive: true,
        createdBy: user.id,
        updatedBy: user.id,
      }));
      this.logger.log(`[INVESTMENT_HEAD_OPENED] bank ${bankId} ${code} ${spec.nameEn}`);
      return saved.id;
    });
  }

  /**
   * The institution's deposit (or share) head and its interest head, opened
   * on first use. Returns head ids.
   */
  private async institutionHeads(bankId: string, user: UserEntity, cp: GlCounterpartyEntity, type: string) {
    const assetRole = type === InstrumentType.INSTITUTIONAL_SHARES ? CounterpartyHeadRole.SHARE : CounterpartyHeadRole.DEPOSIT;
    const mgr = this.dataSource.manager;
    const find = () => mgr.find(GlAccountEntity, { where: { bankId, counterpartyId: cp.id, deletedAt: IsNull() } });
    let heads = await find();
    const missing = [assetRole, CounterpartyHeadRole.INTEREST].filter((r) => !heads.some((h) => h.counterpartyRole === r));
    if (missing.length) {
      await this.institutions.openHeads(bankId, cp.id, user, missing);
      heads = await find();
    }
    const asset = heads.find((h) => h.counterpartyRole === assetRole);
    const income = heads.find((h) => h.counterpartyRole === CounterpartyHeadRole.INTEREST);
    for (const h of [asset, income]) {
      if (h && !h.isActive) {
        throw new CodedBadRequestException(
          'INVESTMENTS.HEAD_SWITCHED_OFF',
          `The ledger head "${h.nameEn}" is switched off. Switch it on under General Ledger first.`,
          { name: h.nameEn },
        );
      }
    }
    return { asset: asset?.id ?? null, income: income?.id ?? null };
  }

  private async institution(bankId: string, id: string): Promise<GlCounterpartyEntity> {
    const cp = await this.dataSource.manager.findOne(GlCounterpartyEntity, { where: { id, bankId, deletedAt: IsNull() } });
    if (!cp) throw new CodedNotFoundException('LEDGER.COUNTERPARTY_NOT_FOUND', 'That institution is not recorded here.');
    if (!cp.isActive) {
      throw new CodedBadRequestException('INVESTMENTS.INSTITUTION_INACTIVE', `${cp.name} is switched off, so no new money can be placed with it.`, { name: cp.name });
    }
    return cp;
  }

  private async institutionNames(bankId: string, invs: InvestmentEntity[]): Promise<Map<string, string>> {
    const ids = [...new Set(invs.map((i) => i.institutionId).filter(Boolean))] as string[];
    if (!ids.length) return new Map();
    const rows = await this.dataSource.manager.find(GlCounterpartyEntity, { where: { bankId, id: In(ids) }, withDeleted: true });
    return new Map(rows.map((r) => [r.id, r.place ? `${r.name}, ${r.place}` : r.name]));
  }

  /**
   * The account money moves through. `from` is CASH, BANK or ACCOUNT (with
   * `accountId` = one of the purses funds() lists). Its balance comes back
   * too, so the caller can refuse money the society does not hold.
   */
  private async purse(bankId: string, user: UserEntity, branchId: string | null, from?: string, accountId?: string) {
    const all = (await this.funds(bankId, user, branchId ?? undefined)).data.purses;
    const chosen = accountId
      ? all.find((p) => p.glAccountId === accountId)
      : all.find((p) => p.kind === (from === 'CASH' ? 'CASH' : 'BANK'));
    if (!chosen) {
      throw new CodedBadRequestException(
        'INVESTMENTS.FUNDING_HEAD_MISSING',
        'This bank has no head for that source of funds, so money cannot move through it.',
      );
    }
    return chosen;
  }

  private assertCovers(purse: { name: string; available: number }, amount: number) {
    // Paying out more than an asset head carries drives it NEGATIVE — an
    // impossible position an auditor then has to have explained.
    if (amount > purse.available + 0.005) {
      throw new CodedBadRequestException(
        'INVESTMENTS.INSUFFICIENT_FUNDS',
        `${purse.name} holds ${this.rupees(purse.available)}, which is less than the ${this.rupees(amount)} being placed. `
        + 'Record the money coming in first, or place a smaller amount.',
        { name: purse.name, available: this.rupees(purse.available), amount: this.rupees(amount) },
      );
    }
  }

  private assertNotBefore(inv: InvestmentEntity, on: string) {
    if (on < String(inv.investedOn).slice(0, 10)) {
      throw new CodedBadRequestException(
        'INVESTMENTS.DATE_BEFORE_INVESTED',
        `That date is before ${inv.investmentNumber} was placed.`,
        { number: inv.investmentNumber },
      );
    }
  }

  /** Balance (debit − credit) of each head, in one query. */
  private async balances(ids: string[], branchId: string | null): Promise<Map<string, number>> {
    if (!ids.length) return new Map();
    const q = this.dataSource.manager
      .createQueryBuilder(JournalLineEntity, 'l')
      .select('l."glAccountId"', 'id')
      .addSelect('COALESCE(SUM(l.debit - l.credit), 0)', 'net')
      .innerJoin(JournalEntryEntity, 'e', 'e.id = l."entryId" AND e.deleted_at IS NULL')
      .where('l."glAccountId" IN (:...ids)', { ids })
      .andWhere('l.deleted_at IS NULL')
      .groupBy('l."glAccountId"');
    if (branchId) q.andWhere('e."branchId" = :branchId', { branchId });
    const rows = await q.getRawMany<{ id: string; net: string }>();
    return new Map(rows.map((r) => [r.id, Number(r.net)]));
  }

  private async load(bankId: string, id: string, user: UserEntity): Promise<InvestmentEntity> {
    const inv = await this.repo.findOne({ where: { id, bankId, deletedAt: IsNull() } });
    if (!inv) throw new CodedNotFoundException('INVESTMENTS.NOT_FOUND', 'That investment was not found.');
    // Every money action moves money, so the branch check belongs here too.
    this.assertOwnBranch(user, bankId, inv);
    if (inv.status !== InvestmentStatus.ACTIVE) {
      throw new CodedBadRequestException(
        'INVESTMENTS.ALREADY_CLOSED',
        `${inv.investmentNumber} is already ${inv.status.toLowerCase().replace('_', ' ')}.`,
        { number: inv.investmentNumber },
      );
    }
    return inv;
  }

  private money(n: unknown): number {
    return Number(Number(n ?? 0).toFixed(2));
  }

  /** For a message a teller reads, not a log line. */
  private rupees(n: number): string {
    return '₹' + Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  /** Date-only values as a whole day number, so day counts never include a part day. */
  private dayOf(v: string | Date): number {
    const t = typeof v === 'string' ? v.slice(0, 10) : (() => {
      const p2 = (n: number) => String(n).padStart(2, '0');
      return `${v.getFullYear()}-${p2(v.getMonth() + 1)}-${p2(v.getDate())}`;
    })();
    const [y, m, d] = t.split('-').map(Number);
    return Math.floor(Date.UTC(y, m - 1, d) / 86400000);
  }

  private fyBounds(on: string) {
    const [y, m] = on.slice(0, 10).split('-').map(Number);
    const start = m >= 4 ? y : y - 1;
    return { from: `${start}-04-01`, to: `${start + 1}-03-31` };
  }

  /**
   * Post one entry. Lines on the same head are netted first (a renewal with
   * the same institution debits and credits one head) and an entry that
   * nets to nothing is skipped when `mayBeEmpty`.
   */
  private async post(
    bankId: string,
    branchId: string | null | undefined,
    entryDate: string,
    userId: string,
    input: { sourceType: string; sourceId: string; narration: string; voucherType: VoucherType; lines: Line[] },
    mayBeEmpty = false,
  ) {
    const net = new Map<string, { v: number; particular?: string }>();
    for (const l of input.lines) {
      const cur = net.get(l.glAccountId) ?? { v: 0, particular: l.particular };
      cur.v += Number(l.debit ?? 0) - Number(l.credit ?? 0);
      net.set(l.glAccountId, cur);
    }
    const lines = [...net.entries()]
      .map(([glAccountId, { v, particular }]) => ({ glAccountId, particular, v: this.money(v) }))
      .filter((l) => Math.abs(l.v) >= 0.005)
      .map((l) => ({ glAccountId: l.glAccountId, particular: l.particular, debit: l.v > 0 ? l.v : 0, credit: l.v < 0 ? -l.v : 0 }));
    if (!lines.length && mayBeEmpty) return null;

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
      lines,
    });
    if (!entry) {
      // isEnabled() returns null when the bank keeps no books yet.
      throw new CodedBadRequestException(
        'INVESTMENTS.LEDGER_NOT_SET_UP',
        'This bank has not set up its chart of accounts yet, so an investment cannot be recorded against it.',
      );
    }
    return entry;
  }

  /** Branch number series (created lazily: only needs the database). */
  private _series?: NumberSeriesService;
  private get series(): NumberSeriesService { return (this._series ??= new NumberSeriesService(this.dataSource)); }

  /** INV number from the branch's yearly series. */
  private async nextNumber(bankId: string, on: string | undefined, branchId: string | null): Promise<string> {
    return this.series.next(bankId, 'INVESTMENT', { branchId, date: on ?? BusinessClock.today() });
  }

  /**
   * A branch user may only reach their own branch's instruments — including
   * NOT reaching head office's (TenantScope lets a null branch through for
   * reference data; treasury is the opposite).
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

  /** A bank-level user naming a branch must name one of their OWN. */
  private async assertBranchOfBank(bankId: string, branchId: string): Promise<void> {
    const found = await this.dataSource.query(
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
