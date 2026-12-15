import { Injectable } from '@nestjs/common';
import { productsWithOwnHead, scopeAccountsToHead } from './control-head-scope.util';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, IsNull, DataSource } from 'typeorm';
import { CodedNotFoundException } from '../../common/utils/coded-exception.util';
import { UserEntity } from '../users/entities/user.entity';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import { AccountEntity } from '../accounting/entities/account.entity';
import { TransactionEntity } from '../accounting/entities/transaction.entity';
import { GlAccountEntity, GlAccountKind } from './entities/gl-account.entity';
import { GlGroupType } from './entities/gl-group.entity';
import { JournalLineEntity } from './entities/journal-line.entity';

/**
 * The schedules — the evidence behind each balance-sheet line.
 *
 * Their legacy system prints, for every product, the same four things: a
 * Subsidiary Daybook, a Schedule in Kannada, the same Schedule in English,
 * and a Schedule Summary. That quartet is not four reports so much as one
 * question asked four ways: *what exactly makes up this figure?* A balance
 * sheet says "Savings Bank A/c 58,53,067.16"; the schedule is the list of
 * forty-six member accounts that add up to it, and the summary is every such
 * line at once.
 *
 * We collapse the Kannada and English schedules into one report that follows
 * the reader's own language, because the app is already bilingual end to end
 * and printing the same numbers twice under two menu entries is a limitation
 * of their software, not a requirement of their accounting.
 *
 * The schedule is also the reconciliation's evidence: reconcile() says a head
 * disagrees with its members by some amount, and this says which members.
 */
@Injectable()
export class LedgerSchedulesService {
  constructor(
    @InjectRepository(GlAccountEntity)
    private readonly accountRepo: Repository<GlAccountEntity>,
    @InjectRepository(JournalLineEntity)
    private readonly lineRepo: Repository<JournalLineEntity>,
    private readonly dataSource: DataSource,
  ) {}

  /**
   * Every member account sitting under one control head.
   *
   * Paginated because a savings head on a real society runs to thousands of
   * rows, and an auditor asking "what is in this figure" should not have to
   * wait for all of them to render before seeing the total — so the totals
   * are computed over the whole set, independently of the page.
   */
  async schedule(
    bankId: string,
    user: UserEntity,
    opts: {
      glAccountId: string;
      branchId?: string;
      page?: number;
      limit?: number;
      includeZero?: boolean;
      search?: string;
    },
  ) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");

    const head = await this.accountRepo.findOne({
      where: { id: opts.glAccountId, bankId, deletedAt: IsNull() },
      relations: ['group'],
    });
    if (!head) {
      throw new CodedNotFoundException('LEDGER.HEAD_NOT_FOUND', 'That ledger head was not found.');
    }
    if (head.kind !== GlAccountKind.CONTROL) {
      // A standard head has no member accounts beneath it; its evidence is
      // the journal, which the ledger-detail view already shows.
      return {
        success: true,
        data: {
          head: this.headSummary(head),
          notAControlHead: true,
          rows: [], total: 0, page: 1, limit: 0,
          memberTotal: 0, ledgerBalance: await this.ledgerBalance(head.id),
          difference: 0,
        },
      };
    }

    const page = Math.max(1, Number(opts.page) || 1);
    const limit = Math.min(500, Math.max(1, Number(opts.limit) || 50));

    // Resolved once: base() is a sync closure called several times below.
    const ownHeadProducts = await productsWithOwnHead(this.dataSource.manager, bankId);

    const base = () => {
      const q = this.dataSource
        .getRepository(AccountEntity)
        .createQueryBuilder('acc')
        .leftJoin('acc.customer', 'cust')
        .leftJoin('acc.branch', 'br')
        .where('acc."bankId" = :bankId', { bankId })
        .andWhere('acc.deleted_at IS NULL');
      scopeAccountsToHead(q, 'acc', head, ownHeadProducts);
      if (opts.branchId) q.andWhere('acc."branchId" = :b', { b: opts.branchId });
      if (!opts.includeZero) q.andWhere('acc."currentBalance" <> 0');
      if (opts.search?.trim()) {
        const s = `%${opts.search.trim().toLowerCase()}%`;
        q.andWhere(
          `(LOWER(acc."accountNumber") LIKE :s
            OR LOWER(COALESCE(cust."firstName", '') || ' ' || COALESCE(cust."lastName", '')) LIKE :s)`,
          { s },
        );
      }
      return q;
    };

    const totalsRow = await base()
      .select('COALESCE(SUM(acc."currentBalance"), 0)', 'bal')
      .addSelect('COUNT(*)', 'n')
      .getRawOne<{ bal: string; n: string }>();

    const rows = await base()
      .select([
        'acc.id AS "accountId"',
        'acc."accountNumber" AS "accountNumber"',
        'acc."currentBalance" AS "balance"',
        'acc.status AS "status"',
        'acc."openedAt" AS "openedAt"',
        'cust.id AS "customerId"',
        'cust."firstName" AS "firstName"',
        'cust."lastName" AS "lastName"',
        'cust."customerNumber" AS "customerNumber"',
        'br.id AS "branchId"',
        'br.name AS "branchName"',
      ])
      .orderBy('acc."accountNumber"', 'ASC')
      .offset((page - 1) * limit)
      .limit(limit)
      .getRawMany();

    // Same sign convention as reconcile(): a loan is an asset, so the member
    // side carries the opposite sign to a deposit's.
    const isAsset = head.group?.type === GlGroupType.ASSET;
    const rawTotal = Number(Number(totalsRow?.bal ?? 0).toFixed(2));
    const rawMember = isAsset ? -rawTotal : rawTotal;
    const rawLedger = await this.ledgerBalance(head.id);
    // Presented the way the balance sheet presents it: debit-natured groups
    // read positive, so the reader can compare the two screens directly.
    const sign = isAsset ? -1 : 1;
    const memberTotal = Number((rawMember * sign).toFixed(2));
    const ledgerBalance = Number((rawLedger * sign).toFixed(2));

    return {
      success: true,
      data: {
        head: this.headSummary(head),
        rows: rows.map((r) => ({
          ...r,
          balance: Number(Number(r.balance).toFixed(2)),
          memberName: `${r.firstName ?? ''} ${r.lastName ?? ''}`.trim(),
        })),
        total: Number(totalsRow?.n ?? 0),
        page,
        limit,
        memberTotal,
        ledgerBalance,
        /** Non-zero means this schedule does NOT prove its balance-sheet line. */
        difference: Number((ledgerBalance - memberTotal).toFixed(2)),
        proves: Math.abs(ledgerBalance - memberTotal) < 0.005,
      },
    };
  }

  /**
   * Every control head at once — their Schedule Summary.
   *
   * Deliberately carries the same difference column the reconciliation does.
   * A summary that showed only totals would let a society file a set of
   * schedules that quietly disagree with the balance sheet they support.
   */
  async summary(bankId: string, user: UserEntity, branchId?: string) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");

    const controls = await this.accountRepo.find({
      where: { bankId, kind: GlAccountKind.CONTROL, deletedAt: IsNull() },
      relations: ['group'],
      order: { code: 'ASC' },
    });

    // Typed up front: an untyped [] infers never[] and every push below
    // becomes an error rather than a row.
    const rows: Array<{
      glAccountId: string; code: number; nameEn: string; nameKn: string | null;
      groupType: GlGroupType | null; groupNameEn: string | null; groupNameKn: string | null;
      accountCount: number; liveAccountCount: number; memberTotal: number;
      ledgerBalance: number | null; difference: number | null;
    }> = [];
    // One lookup for the whole summary rather than one per head.
    const summaryOwnHeadProducts = await productsWithOwnHead(this.dataSource.manager, bankId);

    for (const head of controls) {
      const q = this.dataSource
        .getRepository(AccountEntity)
        .createQueryBuilder('acc')
        .select('COALESCE(SUM(acc."currentBalance"), 0)', 'bal')
        .addSelect('COUNT(*)', 'n')
        .addSelect(`COUNT(*) FILTER (WHERE acc."currentBalance" <> 0)`, 'live')
        .where('acc."bankId" = :bankId', { bankId })
        .andWhere('acc.deleted_at IS NULL');
      scopeAccountsToHead(q, 'acc', head, summaryOwnHeadProducts);
      if (branchId) q.andWhere('acc."branchId" = :b', { b: branchId });
      const row = await q.getRawOne<{ bal: string; n: string; live: string }>();

      const isAsset = head.group?.type === GlGroupType.ASSET;
      const raw = Number(Number(row?.bal ?? 0).toFixed(2));
      // Same normalisation as schedule() above - the summary sits beside the
      // balance sheet and must not contradict its signs.
      const sign = isAsset ? -1 : 1;
      const memberTotal = Number(((isAsset ? -raw : raw) * sign).toFixed(2));
      // Branch-filtered figures cannot be compared against a bank-wide ledger
      // balance, so the comparison is simply not offered in that mode rather
      // than shown as a false break.
      const rawLedger = branchId ? null : await this.ledgerBalance(head.id);
      const ledgerBalance = rawLedger === null ? null : Number((rawLedger * sign).toFixed(2));

      rows.push({
        glAccountId: head.id,
        code: head.code,
        nameEn: head.nameEn,
        nameKn: head.nameKn,
        groupType: head.group?.type ?? null,
        groupNameEn: head.group?.nameEn ?? null,
        groupNameKn: head.group?.nameKn ?? null,
        accountCount: Number(row?.n ?? 0),
        liveAccountCount: Number(row?.live ?? 0),
        memberTotal,
        ledgerBalance,
        difference: ledgerBalance === null ? null : Number((ledgerBalance - memberTotal).toFixed(2)),
      });
    }

    const withBalances = rows.filter((r) => r.memberTotal !== 0 || r.accountCount > 0);
    return {
      success: true,
      data: {
        branchId: branchId ?? null,
        rows: withBalances,
        memberGrandTotal: Number(withBalances.reduce((t, r) => t + r.memberTotal, 0).toFixed(2)),
        breakCount: withBalances.filter((r) => r.difference !== null && Math.abs(r.difference) > 0.005).length,
      },
    };
  }

  /**
   * The Subsidiary Daybook: one day's member movement under a single head.
   *
   * The main Day Book shows the day in ledger terms — head, amount, voucher.
   * This shows the same day in member terms — which account, whose, how much
   * — which is what a branch actually checks its cash against at close.
   */
  async subsidiaryDayBook(
    bankId: string,
    user: UserEntity,
    opts: { glAccountId: string; date: string; branchId?: string },
  ) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");

    const head = await this.accountRepo.findOne({
      where: { id: opts.glAccountId, bankId, deletedAt: IsNull() },
      relations: ['group'],
    });
    if (!head) {
      throw new CodedNotFoundException('LEDGER.HEAD_NOT_FOUND', 'That ledger head was not found.');
    }

    const q = this.dataSource
      .getRepository(TransactionEntity)
      .createQueryBuilder('t')
      .innerJoin(AccountEntity, 'acc', 'acc.id = t."accountId"')
      .leftJoin('acc.customer', 'cust')
      .where('t."bankId" = :bankId', { bankId })
      .andWhere('t.deleted_at IS NULL')
      .andWhere('t."valueDate" = :d', { d: opts.date });
    scopeAccountsToHead(q, 'acc', head, await productsWithOwnHead(this.dataSource.manager, bankId));
    if (opts.branchId) q.andWhere('acc."branchId" = :b', { b: opts.branchId });

    const rows = await q
      .select([
        't.id AS "transactionId"',
        't.type AS "type"',
        't.amount AS "amount"',
        't."runningBalanceSnapshot" AS "balanceAfter"',
        't.note AS "note"',
        't."transactionNumber" AS "transactionNumber"',
        't.channel AS "channel"',
        't."valueDate" AS "valueDate"',
        'acc."accountNumber" AS "accountNumber"',
        'acc.id AS "accountId"',
        'cust."firstName" AS "firstName"',
        'cust."lastName" AS "lastName"',
      ])
      .orderBy('t."valueDate"', 'ASC')
      .addOrderBy('t."transactionNumber"', 'ASC')
      .limit(1000)
      .getRawMany();

    const credit = rows.filter((r) => String(r.type).toUpperCase() === 'CREDIT');
    const debit = rows.filter((r) => String(r.type).toUpperCase() === 'DEBIT');
    const sum = (xs: any[]) => Number(xs.reduce((t, x) => t + Number(x.amount || 0), 0).toFixed(2));

    return {
      success: true,
      data: {
        head: this.headSummary(head),
        date: opts.date,
        rows: rows.map((r) => ({
          ...r,
          amount: Number(Number(r.amount).toFixed(2)),
          memberName: `${r.firstName ?? ''} ${r.lastName ?? ''}`.trim(),
        })),
        creditTotal: sum(credit),
        debitTotal: sum(debit),
        count: rows.length,
      },
    };
  }

  // ── helpers ──────────────────────────────────────────────────────────

  private async ledgerBalance(glAccountId: string): Promise<number> {
    const row = await this.lineRepo
      .createQueryBuilder('l')
      .select('COALESCE(SUM(l.credit - l.debit), 0)', 'bal')
      .where('l."glAccountId" = :id', { id: glAccountId })
      .andWhere('l.deleted_at IS NULL')
      .getRawOne<{ bal: string }>();
    return Number(Number(row?.bal ?? 0).toFixed(2));
  }

  private headSummary(head: GlAccountEntity) {
    return {
      glAccountId: head.id,
      code: head.code,
      nameEn: head.nameEn,
      nameKn: head.nameKn,
      kind: head.kind,
      controlAccountType: head.controlAccountType,
      groupType: head.group?.type ?? null,
      groupNameEn: head.group?.nameEn ?? null,
      groupNameKn: head.group?.nameKn ?? null,
    };
  }
}
