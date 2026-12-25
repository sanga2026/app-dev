import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { UserEntity } from '../users/entities/user.entity';
import { CodedBadRequestException } from '../../common/utils/coded-exception.util';
import {
  DashboardService,
  DEPOSIT_TYPES,
  DEPOSIT_TYPES_SQL,
  resolveRangeCfg,
  RangeCfg,
  periodDays,
  FLOW_IS_CHARGE,
  FLOW_IS_DEPOSITED,
  FLOW_IS_INTEREST,
  FLOW_IS_LOAN_IN,
  FLOW_IS_WITHDRAWN,
  familyTypes,
  sqlList,
} from './dashboard.service';

/** How a column is shown on the breakdown page. */
type ColumnKind = 'text' | 'money' | 'date' | 'number' | 'type' | 'code';

export interface BreakdownColumn {
  key: string;
  /** i18n key under BREAKDOWN.COL. */
  label: string;
  kind: ColumnKind;
}

/** Another place in the app where the same figure can be confirmed. */
export interface CrossCheck {
  /** i18n key under BREAKDOWN.CHECK. */
  label: string;
  params?: Record<string, string | number>;
  amount: number;
  matches: boolean;
  /** Portal route + query params to open it. */
  route: string[];
  query?: Record<string, string>;
  /** A head-count rather than money — shown without ₹. */
  isCount?: boolean;
}

/** One term of a figure that is computed from others (start balance, ratio). */
export interface FormulaTerm {
  label: string;
  sign: '+' | '-' | '=' | '÷' | '×';
  amount: number;
  /** Breakdown key that explains this term, if any. */
  key?: string;
  keyParams?: Record<string, string>;
}

/** Which slice of the rows was asked for, and what matched. */
export interface BreakdownPage {
  offset: number;
  limit: number;
  search: string;
  /** Rows matching the search (all rows when there is no search). */
  matchCount: number;
  /** Sum of the sum column over every matching row, not just this page. */
  matchSum: number | null;
  hasMore: boolean;
}

export interface Breakdown {
  key: string;
  title: string;
  titleParams?: Record<string, string | number>;
  /** The figure the dashboard tile shows — every row together adds up to it. */
  total: number;
  totalIsPercent?: boolean;
  /** The total is a head-count, not money. */
  totalIsCount?: boolean;
  /** Every row behind the figure (unfiltered). */
  count: number;
  /** This page of rows only. */
  rows: any[];
  page: BreakdownPage | null;
  columns: BreakdownColumn[];
  sumColumn?: string;
  formula?: FormulaTerm[];
  crossChecks: CrossCheck[];
  period?: { label: string; from: string | null; to: string | null };
}

interface Paging { offset: number; limit: number; search: string }

const MAX_LIMIT = 200;
const r2 = (n: number) => Number(Number(n).toFixed(2));

/**
 * "How did the dashboard get this number?" — every tile on the branch and
 * bank dashboards opens one of these: the rows behind the figure (paged, like
 * every other list in the app), a total that equals the tile, and the other
 * places in the app (ledger head, reconciliation) where the same figure can
 * be confirmed. The queries use the SAME conditions as DashboardService, so
 * the totals cannot drift apart. The total and count always cover ALL rows;
 * only the rows themselves come a page at a time.
 */
@Injectable()
export class DashboardBreakdownService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly dashboard: DashboardService,
  ) {}

  async breakdown(
    user: UserEntity,
    key: string,
    q: {
      period?: string; from?: string; to?: string; bankId?: string; branchId?: string;
      type?: string; family?: string; bucket?: string; limit?: string; offset?: string; search?: string; status?: string;
    },
  ): Promise<Breakdown> {
    const scope = await this.dashboard.resolveViewScope(user, q.bankId, q.branchId);
    if (!scope.bankId) {
      throw new CodedBadRequestException('DASHBOARD.BREAKDOWN_NEEDS_BANK', 'Choose a bank to see how this figure is made up.');
    }
    const bankId = scope.bankId;
    const branchId = scope.branchId;
    const cfg = resolveRangeCfg(q.period ?? '1M', q.from, q.to);
    const limit = Math.min(MAX_LIMIT, Math.max(1, Number.parseInt(q.limit ?? '', 10) || 25));
    const offset = Math.max(0, Number.parseInt(q.offset ?? '', 10) || 0);
    const pg: Paging = { limit, offset, search: String(q.search ?? '').trim().slice(0, 100) };
    switch (key) {
      case 'DEPOSITS': return this.deposits(bankId, branchId, pg, q.type, q.family);
      case 'SHARE_CAPITAL': return this.deposits(bankId, branchId, pg, 'SHARE');
      case 'LOANS': return this.loans(bankId, branchId, pg, false, null);
      case 'OVERDUE': return this.loans(bankId, branchId, pg, true, q.bucket ?? null);
      case 'CASH': return this.cashHead(bankId, branchId, pg);
      case 'AT_BANKS': return this.bankHeads(bankId, branchId);
      case 'CD_RATIO': return this.cdRatio(bankId, branchId);
      case 'LEDGER': return this.ledgerCheck(bankId, branchId);
      case 'FLOW_PAID_IN': return this.flow(bankId, branchId, cfg, q, pg, 'PAID_IN');
      case 'FLOW_INTEREST': return this.flow(bankId, branchId, cfg, q, pg, 'INTEREST');
      case 'FLOW_TAKEN_OUT': return this.flow(bankId, branchId, cfg, q, pg, 'TAKEN_OUT');
      case 'FLOW_LOANS_IN': return this.flow(bankId, branchId, cfg, q, pg, 'LOANS_IN');
      case 'FLOW_CHARGES': return this.flow(bankId, branchId, cfg, q, pg, 'CHARGES');
      case 'FLOW_START': return this.flowStart(bankId, branchId, cfg, q);
      case 'LOANS_GIVEN': return this.loansGiven(bankId, branchId, cfg, q, pg);
      case 'LOANS_RECOVERED': return this.loansRecovered(bankId, branchId, cfg, q, pg);
      case 'NEW_CUSTOMERS': return this.newCustomers(bankId, branchId, cfg, q, pg);
      case 'LOAN_PIPELINE': return this.loanPipeline(bankId, branchId, cfg, q, pg, !!user.branchId);
      case 'TICKETS': return this.tickets(bankId, branchId, cfg, q, pg);
      case 'ACCOUNT_MIX': return this.accountMix(bankId, branchId, q, pg, !!user.branchId);
      case 'KYC': return this.kyc(bankId, branchId, q, pg, !!user.branchId);
      default:
        throw new CodedBadRequestException('DASHBOARD.BREAKDOWN_UNKNOWN', `No breakdown called ${key}.`, { key });
    }
  }

  /**
   * One page of a row query, searched and ordered on the server. `inner` is
   * the full row SELECT (no ORDER/LIMIT); search and order refer to its
   * OUTPUT column names, so every list pages and searches the same way.
   */
  private async paged(
    inner: string,
    params: any[],
    pg: Paging,
    opts: { order: string; searchCols: string[]; sumCol?: string },
  ): Promise<{ rows: any[]; page: BreakdownPage }> {
    const p = [...params];
    let where = 'TRUE';
    if (pg.search && opts.searchCols.length) {
      p.push(`%${pg.search.replace(/[\\%_]/g, (c) => '\\' + c)}%`);
      const n = p.length;
      where = '(' + opts.searchCols.map((c) => `COALESCE(x."${c}"::text, '') ILIKE $${n}`).join(' OR ') + ')';
    }
    const [agg] = await this.dataSource.query(
      `SELECT COUNT(*) AS n${opts.sumCol ? `, COALESCE(SUM(x."${opts.sumCol}"), 0) AS s` : ''}
         FROM (${inner}) x WHERE ${where}`,
      p,
    );
    p.push(pg.limit, pg.offset);
    const rows = await this.dataSource.query(
      `SELECT * FROM (${inner}) x WHERE ${where} ORDER BY ${opts.order}
        LIMIT $${p.length - 1} OFFSET $${p.length}`,
      p,
    );
    const matchCount = Number(agg.n);
    return {
      rows,
      page: {
        offset: pg.offset,
        limit: pg.limit,
        search: pg.search,
        matchCount,
        matchSum: opts.sumCol ? r2(agg.s) : null,
        hasMore: pg.offset + rows.length < matchCount,
      },
    };
  }

  // ── Position (today) ────────────────────────────────────────────────────

  private async deposits(bankId: string, branchId: string | null, pg: Paging, type?: string, family?: string): Promise<Breakdown> {
    const fam = familyTypes(family);
    if (family && !fam) {
      throw new CodedBadRequestException('DASHBOARD.BREAKDOWN_BAD_TYPE', 'Unknown deposit type.', { type: family });
    }
    if (family === 'SHARE') type = 'SHARE';
    const isShare = type === 'SHARE';
    if (type && !isShare && !DEPOSIT_TYPES.includes(type)) {
      throw new CodedBadRequestException('DASHBOARD.BREAKDOWN_BAD_TYPE', 'Unknown deposit type.', { type });
    }
    const p: any[] = [bankId];
    let where = `a."bankId" = $1 AND a.deleted_at IS NULL AND a.status <> 'CLOSED'`;
    if (branchId) { p.push(branchId); where += ` AND a."branchId" = $${p.length}`; }
    if (type) { p.push(type); where += ` AND a."accountType" = $${p.length}`; }
    else where += ` AND a."accountType" IN (${fam ? sqlList(fam) : DEPOSIT_TYPES_SQL})`;
    const [agg] = await this.dataSource.query(
      `SELECT COUNT(*) AS n, COALESCE(SUM(a."currentBalance"), 0) AS s FROM accounts a WHERE ${where}`, p,
    );
    const { rows, page } = await this.paged(
      `SELECT a.id AS "accountId", a."branchId", a."accountNumber", a."accountType" AS type,
              TRIM(CONCAT(c."firstName", ' ', c."lastName")) AS member, c.id AS "customerId",
              ap."productName" AS product, a."openedAt" AS "openedOn", a.status, a."currentBalance"::float8 AS balance
         FROM accounts a
         LEFT JOIN customers c ON c.id = a."customerId"
         LEFT JOIN account_products ap ON ap.id = a."productId"
        WHERE ${where}`,
      p, pg,
      { order: 'x.balance DESC, x."accountNumber"', searchCols: ['accountNumber', 'member', 'product'], sumCol: 'balance' },
    );
    const total = r2(agg.s);
    const types = type ? [type] : fam ? [...fam] : DEPOSIT_TYPES;
    const crossChecks = await this.controlHeadChecks(bankId, branchId, types, total, 'CREDIT');
    return {
      key: isShare ? 'SHARE_CAPITAL' : 'DEPOSITS',
      title: isShare ? 'SHARE_CAPITAL' : type ? 'DEPOSITS_OF_TYPE' : fam ? 'DEPOSITS_OF_FAMILY' : 'DEPOSITS',
      titleParams: type ? { type } : fam ? { family: family! } : undefined,
      total,
      count: +agg.n,
      rows,
      page,
      sumColumn: 'balance',
      columns: [
        { key: 'accountNumber', label: 'ACCOUNT', kind: 'text' },
        { key: 'member', label: 'MEMBER', kind: 'text' },
        { key: 'type', label: 'TYPE', kind: 'type' },
        { key: 'product', label: 'PRODUCT', kind: 'text' },
        { key: 'openedOn', label: 'OPENED', kind: 'date' },
        { key: 'balance', label: 'BALANCE', kind: 'money' },
      ],
      crossChecks,
    };
  }

  private async loans(bankId: string, branchId: string | null, pg: Paging, overdueOnly: boolean, bucket: string | null): Promise<Breakdown> {
    const p: any[] = [bankId];
    let where = `l."bankId" = $1 AND l.status = 'DISBURSED' AND l.deleted_at IS NULL`;
    if (branchId) { p.push(branchId); where += ` AND l."branchId" = $${p.length}`; }
    if (overdueOnly) {
      where += ` AND l."dueDate" < NOW() AND l."principalOutstanding" > 0`;
      if (bucket === 'd1_30') where += ` AND NOW() - l."dueDate" < INTERVAL '31 days'`;
      else if (bucket === 'd31_90') where += ` AND NOW() - l."dueDate" >= INTERVAL '31 days' AND NOW() - l."dueDate" < INTERVAL '91 days'`;
      else if (bucket === 'd90plus') where += ` AND NOW() - l."dueDate" >= INTERVAL '91 days'`;
    }
    const [agg] = await this.dataSource.query(
      `SELECT COUNT(*) AS n, COALESCE(SUM(l."principalOutstanding"), 0) AS s FROM loan_applications l WHERE ${where}`, p,
    );
    const { rows, page } = await this.paged(
      `SELECT l.id AS "loanId", l."loanAccountId" AS "accountId", l."branchId", l."loanNumber",
              TRIM(CONCAT(c."firstName", ' ', c."lastName")) AS member, c.id AS "customerId",
              l."disbursedAt" AS "disbursedOn", l."disbursedAmount"::float8 AS disbursed, l."dueDate" AS "dueOn",
              GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (NOW() - l."dueDate")) / 86400))::int AS "daysLate",
              l."principalOutstanding"::float8 AS principal, l."interestOutstanding"::float8 AS interest
         FROM loan_applications l
         LEFT JOIN customers c ON c.id = l."customerId"
        WHERE ${where}`,
      p, pg,
      {
        order: overdueOnly ? 'x."dueOn" ASC, x."loanNumber"' : 'x.principal DESC, x."loanNumber"',
        searchCols: ['loanNumber', 'member'], sumCol: 'principal',
      },
    );
    const total = r2(agg.s);
    const columns: BreakdownColumn[] = [
      { key: 'loanNumber', label: 'LOAN', kind: 'text' },
      { key: 'member', label: 'MEMBER', kind: 'text' },
      { key: 'disbursedOn', label: 'DISBURSED_ON', kind: 'date' },
      { key: 'disbursed', label: 'DISBURSED', kind: 'money' },
      { key: 'dueOn', label: 'DUE_ON', kind: 'date' },
    ];
    if (overdueOnly) columns.push({ key: 'daysLate', label: 'DAYS_LATE', kind: 'number' });
    columns.push({ key: 'interest', label: 'INTEREST_DUE', kind: 'money' }, { key: 'principal', label: 'PRINCIPAL', kind: 'money' });
    const loanTypes = await this.loanControlTypes(bankId);
    return {
      key: overdueOnly ? 'OVERDUE' : 'LOANS',
      title: overdueOnly ? (bucket ? `OVERDUE_${bucket.toUpperCase()}` : 'OVERDUE') : 'LOANS',
      total,
      count: +agg.n,
      rows,
      page,
      sumColumn: 'principal',
      columns,
      crossChecks: overdueOnly ? [] : await this.controlHeadChecks(bankId, branchId, loanTypes, total, 'DEBIT'),
    };
  }

  /** Cash in Hand: every journal line on the head, with the running balance. */
  private async cashHead(bankId: string, branchId: string | null, pg: Paging): Promise<Breakdown> {
    const [head] = await this.dataSource.query(
      `SELECT id, "nameEn" FROM gl_accounts WHERE "bankId" = $1 AND "systemKey" = 'CASH_IN_HAND' AND deleted_at IS NULL LIMIT 1`, [bankId],
    );
    if (!head) return this.empty('CASH');
    return this.headLines(bankId, branchId, [head.id], 'CASH', pg, [
      { label: 'LEDGER_HEAD', params: { head: head.nameEn }, route: ['/ledger'], query: { tab: 'SCHEDULES', head: head.id, view: 'DETAILS' } },
      { label: 'CASH_BANK_TAB', route: ['/ledger'], query: { tab: 'CASH_BANK' } },
    ]);
  }

  /** Balances held at other banks: each bank head with its balance (a handful of rows — not paged). */
  private async bankHeads(bankId: string, branchId: string | null): Promise<Breakdown> {
    const p: any[] = [bankId];
    const eb = branchId ? (p.push(branchId), `AND e."branchId" = $2`) : '';
    const rows = await this.dataSource.query(
      `SELECT g.id AS "headId", g."nameEn" AS head, g.code,
              COALESCE(SUM(l.debit - l.credit), 0) AS balance
         FROM gl_accounts g
         LEFT JOIN journal_lines l ON l."glAccountId" = g.id AND l.deleted_at IS NULL
         LEFT JOIN journal_entries e ON e.id = l."entryId" AND e.deleted_at IS NULL ${eb}
        WHERE g."bankId" = $1 AND g.deleted_at IS NULL
          AND (g."systemKey" = 'BANK_BALANCE' OR g."counterpartyRole" = 'BALANCE')
          AND (e.id IS NOT NULL OR l.id IS NULL)
        GROUP BY g.id, g."nameEn", g.code ORDER BY 4 DESC`,
      p,
    );
    const total = r2(rows.reduce((s: number, r: any) => s + Number(r.balance), 0));
    return {
      key: 'AT_BANKS',
      title: 'AT_BANKS',
      total,
      count: rows.length,
      rows: rows.map((r: any) => ({ ...r, balance: +r.balance })),
      page: null,
      sumColumn: 'balance',
      columns: [
        { key: 'code', label: 'CODE', kind: 'text' },
        { key: 'head', label: 'LEDGER_HEAD', kind: 'text' },
        { key: 'balance', label: 'BALANCE', kind: 'money' },
      ],
      crossChecks: [
        { label: 'CASH_BANK_TAB', amount: total, matches: true, route: ['/ledger'], query: { tab: 'CASH_BANK' } },
      ],
    };
  }

  private async cdRatio(bankId: string, branchId: string | null): Promise<Breakdown> {
    const pos = await this.dashboard.positionSummary(bankId, branchId);
    const ratio = pos.creditDepositRatio ?? 0;
    return {
      key: 'CD_RATIO',
      title: 'CD_RATIO',
      total: ratio,
      totalIsPercent: true,
      count: 0,
      rows: [],
      page: null,
      columns: [],
      formula: [
        { label: 'LOANS', sign: '=', amount: pos.loans.principal, key: 'LOANS' },
        { label: 'DEPOSITS', sign: '÷', amount: pos.deposits.total, key: 'DEPOSITS' },
        { label: 'TIMES_100', sign: '×', amount: 100 },
      ],
      crossChecks: [],
    };
  }

  /** Member accounts vs the ledger, head by head (one row per control head — not paged). */
  private async ledgerCheck(bankId: string, branchId: string | null): Promise<Breakdown> {
    const p: any[] = [bankId];
    const ab = branchId ? (p.push(branchId), `AND a."branchId" = $2`) : '';
    const eb = branchId ? `AND e."branchId" = $2` : '';
    const sub = await this.dataSource.query(
      `SELECT a."accountType" AS type, COALESCE(SUM(a."currentBalance"), 0) AS bal
         FROM accounts a WHERE a."bankId" = $1 ${ab} AND a.deleted_at IS NULL GROUP BY 1`, p,
    );
    const gl = await this.dataSource.query(
      `SELECT g.id AS "headId", g."nameEn" AS head, g."controlAccountType" AS type,
              COALESCE(SUM(l.debit - l.credit), 0) AS bal
         FROM gl_accounts g
         JOIN journal_lines l ON l."glAccountId" = g.id AND l.deleted_at IS NULL
         JOIN journal_entries e ON e.id = l."entryId" AND e.deleted_at IS NULL ${eb}
        WHERE g."bankId" = $1 AND g."controlAccountType" IS NOT NULL AND g.deleted_at IS NULL
        GROUP BY 1, 2, 3`,
      p,
    );
    const subBy = new Map<string, number>(sub.map((r: any) => [r.type, Number(r.bal)]));
    const rows = gl.map((g: any) => {
      const credit = DEPOSIT_TYPES.includes(g.type) || g.type === 'SHARE';
      const ledger = r2(credit ? -Number(g.bal) : Number(g.bal));
      const members = r2(subBy.get(g.type) ?? 0);
      return { headId: g.headId, head: g.head, type: g.type, ledger, members, difference: r2(ledger - members) };
    }).sort((a: any, b: any) => Math.abs(b.ledger) - Math.abs(a.ledger));
    const diff = r2(rows.reduce((s: number, r: any) => s + Math.abs(r.difference), 0));
    return {
      key: 'LEDGER',
      title: 'LEDGER',
      total: diff,
      count: rows.length,
      rows,
      page: null,
      sumColumn: 'difference',
      columns: [
        { key: 'head', label: 'LEDGER_HEAD', kind: 'text' },
        { key: 'type', label: 'TYPE', kind: 'type' },
        { key: 'members', label: 'MEMBER_ACCOUNTS', kind: 'money' },
        { key: 'ledger', label: 'LEDGER', kind: 'money' },
        { key: 'difference', label: 'DIFFERENCE', kind: 'money' },
      ],
      crossChecks: [{ label: 'RECONCILIATION_TAB', amount: diff, matches: true, route: ['/ledger'], query: { tab: 'RECONCILIATION' } }],
    };
  }

  // ── Period (deposits over the chosen range) ─────────────────────────────

  private async flow(
    bankId: string, branchId: string | null, cfg: RangeCfg, q: any, pg: Paging,
    which: 'PAID_IN' | 'LOANS_IN' | 'INTEREST' | 'TAKEN_OUT' | 'CHARGES',
  ): Promise<Breakdown> {
    const params: any[] = [...cfg.dateParams, bankId];
    const days = periodDays(cfg);
    const where: string[] = [
      `t."valueDate" BETWEEN ${days.start} AND ${days.end}`, `t.deleted_at IS NULL`,
      `a."accountType" IN (${familyTypes(q.family) ? sqlList(familyTypes(q.family)!) : DEPOSIT_TYPES_SQL})`, `a."bankId" = $${params.length}`,
    ];
    if (branchId) { params.push(branchId); where.push(`a."branchId" = $${params.length}`); }
    // Exactly the three buckets DashboardService.balanceSummary() sums.
    where.push({
      PAID_IN: FLOW_IS_DEPOSITED, LOANS_IN: FLOW_IS_LOAN_IN, INTEREST: FLOW_IS_INTEREST,
      TAKEN_OUT: FLOW_IS_WITHDRAWN, CHARGES: FLOW_IS_CHARGE,
    }[which]);
    const signed = which === 'INTEREST' ? `CASE WHEN t.type = 'CREDIT' THEN t.amount ELSE -t.amount END` : `t.amount`;
    const [agg] = await this.dataSource.query(
      `SELECT COUNT(*) AS n, COALESCE(SUM(${signed}), 0) AS s
         FROM transactions t JOIN accounts a ON a.id = t."accountId" WHERE ${where.join(' AND ')}`, params,
    );
    const { rows, page } = await this.paged(
      `SELECT t.id, t."valueDate" AS "valueDate", t.created_at AS "enteredAt", t."transactionNumber" AS ref,
              a.id AS "accountId", a."branchId", a."accountNumber", a."accountType" AS type,
              TRIM(CONCAT(c."firstName", ' ', c."lastName")) AS member, t.channel, t.note,
              (${signed})::float8 AS amount
         FROM transactions t JOIN accounts a ON a.id = t."accountId"
         LEFT JOIN customers c ON c.id = a."customerId"
        WHERE ${where.join(' AND ')}`,
      params, pg,
      { order: 'x."valueDate" DESC, x."enteredAt" DESC', searchCols: ['ref', 'accountNumber', 'member', 'note', 'channel'], sumCol: 'amount' },
    );
    const title = `FLOW_${which}`;
    return {
      key: `FLOW_${which}`,
      title,
      total: r2(agg.s),
      count: +agg.n,
      rows,
      page,
      sumColumn: 'amount',
      columns: [
        { key: 'valueDate', label: 'DATE', kind: 'date' },
        { key: 'ref', label: 'REF', kind: 'text' },
        { key: 'accountNumber', label: 'ACCOUNT', kind: 'text' },
        { key: 'member', label: 'MEMBER', kind: 'text' },
        { key: 'note', label: 'NOTE', kind: 'text' },
        { key: 'channel', label: 'CHANNEL', kind: 'text' },
        { key: 'amount', label: 'AMOUNT', kind: 'money' },
      ],
      crossChecks: [],
      period: this.periodOf(q),
    };
  }

  /** Deposits at the start of the period: worked out from today's balance back. */
  private async flowStart(bankId: string, branchId: string | null, cfg: RangeCfg, q: any): Promise<Breakdown> {
    const b = await this.dashboard.balanceSummary(cfg, bankId, branchId, familyTypes(q.family));
    const future = b.afterPeriod;
    const formula: FormulaTerm[] = [
      { label: 'DEPOSITS_NOW', sign: '=', amount: r2(b.closingBalance + b.afterPeriod), key: 'DEPOSITS' },
      { label: 'LESS_PAID_IN', sign: '-', amount: b.depositedInPeriod, key: 'FLOW_PAID_IN' },
      { label: 'LESS_LOANS_IN', sign: '-', amount: b.loanProceedsInPeriod, key: 'FLOW_LOANS_IN' },
      { label: 'LESS_INTEREST', sign: '-', amount: b.interestInPeriod, key: 'FLOW_INTEREST' },
      { label: 'ADD_TAKEN_OUT', sign: '+', amount: b.withdrawnInPeriod, key: 'FLOW_TAKEN_OUT' },
      { label: 'ADD_CHARGES', sign: '+', amount: b.chargesInPeriod, key: 'FLOW_CHARGES' },
    ];
    if (Math.abs(future) >= 0.01) formula.splice(1, 0, { label: 'LESS_FUTURE_DATED', sign: '-', amount: future });
    return {
      key: 'FLOW_START',
      title: 'FLOW_START',
      total: b.openingBalance,
      count: 0,
      rows: [],
      page: null,
      columns: [],
      formula,
      crossChecks: [],
      period: this.periodOf(q),
    };
  }

  private async loansGiven(bankId: string, branchId: string | null, cfg: RangeCfg, q: any, pg: Paging): Promise<Breakdown> {
    const params: any[] = [...cfg.dateParams, bankId];
    const where = [cfg.dateWhere('l."disbursedAt"'), `l.status IN ('DISBURSED', 'CLOSED')`, `l.deleted_at IS NULL`, `l."bankId" = $${params.length}`];
    if (branchId) { params.push(branchId); where.push(`l."branchId" = $${params.length}`); }
    const [agg] = await this.dataSource.query(
      `SELECT COUNT(*) AS n, COALESCE(SUM(l."disbursedAmount"), 0) AS s FROM loan_applications l WHERE ${where.join(' AND ')}`, params,
    );
    const { rows, page } = await this.paged(
      `SELECT l.id AS "loanId", l."loanAccountId" AS "accountId", l."branchId", l."loanNumber",
              TRIM(CONCAT(c."firstName", ' ', c."lastName")) AS member, l."disbursedAt" AS "disbursedOn",
              l.status, l."disbursedAmount"::float8 AS amount
         FROM loan_applications l LEFT JOIN customers c ON c.id = l."customerId"
        WHERE ${where.join(' AND ')}`,
      params, pg,
      { order: 'x."disbursedOn" DESC, x."loanNumber"', searchCols: ['loanNumber', 'member', 'status'], sumCol: 'amount' },
    );
    return {
      key: 'LOANS_GIVEN', title: 'LOANS_GIVEN', total: r2(agg.s), count: +agg.n, rows, page, sumColumn: 'amount',
      columns: [
        { key: 'disbursedOn', label: 'DISBURSED_ON', kind: 'date' },
        { key: 'loanNumber', label: 'LOAN', kind: 'text' },
        { key: 'member', label: 'MEMBER', kind: 'text' },
        { key: 'status', label: 'STATUS', kind: 'code' },
        { key: 'amount', label: 'AMOUNT', kind: 'money' },
      ],
      crossChecks: [], period: this.periodOf(q),
    };
  }

  private async loansRecovered(bankId: string, branchId: string | null, cfg: RangeCfg, q: any, pg: Paging): Promise<Breakdown> {
    const params: any[] = [...cfg.dateParams, bankId];
    const where = [cfg.dateWhere('t."valueDate"'), `t.deleted_at IS NULL`, `t.type = 'DEBIT'`,
      `t."reversalOfTransactionId" IS NULL`, `t.reversed = false`, `l."bankId" = $${params.length}`];
    if (branchId) { params.push(branchId); where.push(`l."branchId" = $${params.length}`); }
    const [agg] = await this.dataSource.query(
      `SELECT COUNT(*) AS n, COALESCE(SUM(t.amount), 0) AS s
         FROM transactions t JOIN loan_applications l ON l."loanAccountId" = t."accountId" WHERE ${where.join(' AND ')}`, params,
    );
    const { rows, page } = await this.paged(
      `SELECT t.id, t."valueDate" AS "valueDate", t.created_at AS "enteredAt", t."transactionNumber" AS ref, l."loanNumber",
              l."loanAccountId" AS "accountId", l."branchId",
              TRIM(CONCAT(c."firstName", ' ', c."lastName")) AS member,
              t."principalComponent"::float8 AS principal, t."interestComponent"::float8 AS interest,
              -- A closure collected in whole rupees takes a few paise more
              -- than principal + interest; shown so each row adds up.
              (t.amount - COALESCE(t."principalComponent", 0) - COALESCE(t."interestComponent", 0))::float8 AS rounding,
              t.amount::float8 AS amount
         FROM transactions t JOIN loan_applications l ON l."loanAccountId" = t."accountId"
         LEFT JOIN customers c ON c.id = l."customerId"
        WHERE ${where.join(' AND ')}`,
      params, pg,
      { order: 'x."valueDate" DESC, x."enteredAt" DESC', searchCols: ['ref', 'loanNumber', 'member'], sumCol: 'amount' },
    );
    return {
      key: 'LOANS_RECOVERED', title: 'LOANS_RECOVERED', total: r2(agg.s), count: +agg.n, rows, page, sumColumn: 'amount',
      columns: [
        { key: 'valueDate', label: 'DATE', kind: 'date' },
        { key: 'ref', label: 'REF', kind: 'text' },
        { key: 'loanNumber', label: 'LOAN', kind: 'text' },
        { key: 'member', label: 'MEMBER', kind: 'text' },
        { key: 'principal', label: 'PRINCIPAL', kind: 'money' },
        { key: 'interest', label: 'INTEREST', kind: 'money' },
        { key: 'rounding', label: 'ROUNDING', kind: 'money' },
        { key: 'amount', label: 'AMOUNT', kind: 'money' },
      ],
      crossChecks: [], period: this.periodOf(q),
    };
  }

  /** Members who joined in the period — the Customer Growth chart's points, one by one. */
  private async newCustomers(bankId: string, branchId: string | null, cfg: RangeCfg, q: any, pg: Paging): Promise<Breakdown> {
    const params: any[] = [...cfg.dateParams, bankId];
    const where = [cfg.dateWhere('c.created_at'), `c.deleted_at IS NULL`, `c."bankId" = $${params.length}`];
    if (branchId) { params.push(branchId); where.push(`c."branchId" = $${params.length}`); }
    const [agg] = await this.dataSource.query(
      `SELECT COUNT(*) AS n FROM customers c WHERE ${where.join(' AND ')}`, params,
    );
    const { rows, page } = await this.paged(
      `SELECT c.id AS "customerId", c."branchId", c."customerNumber",
              TRIM(CONCAT(c."firstName", ' ', c."lastName")) AS member,
              c.created_at AS "joinedOn", c."kycStatus" AS kyc
         FROM customers c WHERE ${where.join(' AND ')}`,
      params, pg,
      { order: 'x."joinedOn" DESC, x."customerNumber"', searchCols: ['customerNumber', 'member', 'kyc'] },
    );
    return {
      key: 'NEW_CUSTOMERS', title: 'NEW_CUSTOMERS', total: +agg.n, count: +agg.n, rows, page,
      columns: [
        { key: 'joinedOn', label: 'JOINED_ON', kind: 'date' },
        { key: 'customerNumber', label: 'CUSTOMER_NO', kind: 'text' },
        { key: 'member', label: 'MEMBER', kind: 'text' },
        { key: 'kyc', label: 'KYC', kind: 'code' },
      ],
      crossChecks: [], period: this.periodOf(q), totalIsCount: true,
    } as Breakdown;
  }

  /** A status/type code from the query string, kept to plain letters so it can be bound safely. */
  private code(v?: string): string | null {
    const c = String(v ?? '').trim().toUpperCase();
    return /^[A-Z_]{1,40}$/.test(c) ? c : null;
  }

  /**
   * Loan Pipeline: applications CREATED in the period, optionally of one
   * status — exactly what the donut counts (DashboardService.loanPipelineSeries).
   */
  private async loanPipeline(bankId: string, branchId: string | null, cfg: RangeCfg, q: any, pg: Paging, branchUser: boolean): Promise<Breakdown> {
    const params: any[] = [...cfg.dateParams, bankId];
    const where = [cfg.dateWhere('l.created_at'), `l.deleted_at IS NULL`, `l."bankId" = $${params.length}`];
    if (branchId) { params.push(branchId); where.push(`l."branchId" = $${params.length}`); }
    const status = this.code(q.status);
    if (status) { params.push(status); where.push(`l.status = $${params.length}`); }
    const [agg] = await this.dataSource.query(
      `SELECT COUNT(*) AS n FROM loan_applications l WHERE ${where.join(' AND ')}`, params,
    );
    const { rows, page } = await this.paged(
      `SELECT l.id AS "loanId", l."branchId", l."loanNumber", l.created_at AS "appliedOn",
              TRIM(CONCAT(c."firstName", ' ', c."lastName")) AS member, l."loanType" AS product,
              l.status, l."loanAmount"::float8 AS amount
         FROM loan_applications l LEFT JOIN customers c ON c.id = l."customerId"
        WHERE ${where.join(' AND ')}`,
      params, pg,
      { order: 'x."appliedOn" DESC, x."loanNumber"', searchCols: ['loanNumber', 'member', 'status', 'product'], sumCol: 'amount' },
    );
    const listQuery: Record<string, string> = status ? { status } : {};
    return {
      key: 'LOAN_PIPELINE', title: status ? 'LOAN_PIPELINE_OF' : 'LOAN_PIPELINE', titleParams: status ? { status } : undefined,
      total: +agg.n, count: +agg.n, totalIsCount: true, rows, page,
      columns: [
        { key: 'appliedOn', label: 'APPLIED_ON', kind: 'date' },
        { key: 'loanNumber', label: 'LOAN', kind: 'text' },
        { key: 'member', label: 'MEMBER', kind: 'text' },
        { key: 'product', label: 'PRODUCT', kind: 'code' },
        { key: 'status', label: 'STATUS', kind: 'code' },
        { key: 'amount', label: 'AMOUNT_ASKED', kind: 'money' },
      ],
      crossChecks: [{
        label: 'LOAN_LIST', amount: +agg.n, matches: true, isCount: true,
        route: [branchUser ? '/branch/loans' : '/loans'], query: { ...listQuery, ...(branchId && !branchUser ? { branchId } : {}) },
      }],
      period: this.periodOf(q),
    } as Breakdown;
  }

  /** Support tickets RAISED in the period, optionally of one status — the Support Tickets donut. */
  private async tickets(bankId: string, branchId: string | null, cfg: RangeCfg, q: any, pg: Paging): Promise<Breakdown> {
    const params: any[] = [...cfg.dateParams, bankId];
    const where = [cfg.dateWhere('t.created_at'), `t.deleted_at IS NULL`, `t."bankId" = $${params.length}`];
    if (branchId) { params.push(branchId); where.push(`t."branchId" = $${params.length}`); }
    const status = this.code(q.status);
    if (status) { params.push(status); where.push(`t.status = $${params.length}`); }
    const [agg] = await this.dataSource.query(`SELECT COUNT(*) AS n FROM support_tickets t WHERE ${where.join(' AND ')}`, params);
    const { rows, page } = await this.paged(
      `SELECT t.id AS "ticketId", t."ticketNumber", t.title, t.priority, t.status, t.created_at AS "raisedOn"
         FROM support_tickets t WHERE ${where.join(' AND ')}`,
      params, pg,
      { order: 'x."raisedOn" DESC', searchCols: ['ticketNumber', 'title', 'status', 'priority'] },
    );
    return {
      key: 'TICKETS', title: status ? 'TICKETS_OF' : 'TICKETS', titleParams: status ? { status } : undefined,
      total: +agg.n, count: +agg.n, totalIsCount: true, rows, page,
      columns: [
        { key: 'raisedOn', label: 'RAISED_ON', kind: 'date' },
        { key: 'ticketNumber', label: 'TICKET', kind: 'text' },
        { key: 'title', label: 'SUBJECT', kind: 'text' },
        { key: 'priority', label: 'PRIORITY', kind: 'code' },
        { key: 'status', label: 'STATUS', kind: 'code' },
      ],
      crossChecks: [{ label: 'TICKET_LIST', amount: +agg.n, matches: true, isCount: true, route: ['/tickets'], query: status ? { status } : {} }],
      period: this.periodOf(q),
    } as Breakdown;
  }

  /** Account Mix: accounts not closed, by product type — today, not tied to the period. */
  private async accountMix(bankId: string, branchId: string | null, q: any, pg: Paging, branchUser: boolean): Promise<Breakdown> {
    const params: any[] = [bankId];
    const where = [`a."bankId" = $1`, `a.status <> 'CLOSED'`, `a.deleted_at IS NULL`];
    if (branchId) { params.push(branchId); where.push(`a."branchId" = $${params.length}`); }
    const type = this.code(q.type);
    if (type) { params.push(type); where.push(`a."accountType" = $${params.length}`); }
    const [agg] = await this.dataSource.query(`SELECT COUNT(*) AS n FROM accounts a WHERE ${where.join(' AND ')}`, params);
    const { rows, page } = await this.paged(
      `SELECT a.id AS "accountId", a."branchId", a."accountNumber", a."accountType" AS type,
              TRIM(CONCAT(c."firstName", ' ', c."lastName")) AS member, a.status, a."openedAt" AS opened,
              a."currentBalance"::float8 AS balance
         FROM accounts a LEFT JOIN customers c ON c.id = a."customerId"
        WHERE ${where.join(' AND ')}`,
      params, pg,
      { order: 'x.opened DESC NULLS LAST, x."accountNumber"', searchCols: ['accountNumber', 'member', 'status'] },
    );
    return {
      key: 'ACCOUNT_MIX', title: type ? 'ACCOUNT_MIX_OF' : 'ACCOUNT_MIX', titleParams: type ? { type } : undefined,
      total: +agg.n, count: +agg.n, totalIsCount: true, rows, page,
      columns: [
        { key: 'accountNumber', label: 'ACCOUNT', kind: 'text' },
        { key: 'member', label: 'MEMBER', kind: 'text' },
        { key: 'type', label: 'TYPE', kind: 'type' },
        { key: 'status', label: 'STATUS', kind: 'code' },
        { key: 'opened', label: 'OPENED', kind: 'date' },
        { key: 'balance', label: 'BALANCE', kind: 'money' },
      ],
      crossChecks: branchUser ? [{
        label: 'ACCOUNT_LIST', amount: +agg.n, matches: true, isCount: true, route: ['/branch/accounts'], query: type ? { type } : {},
      }] : [],
    } as Breakdown;
  }

  /** KYC Overview: active members by KYC status — today, not tied to the period. */
  private async kyc(bankId: string, branchId: string | null, q: any, pg: Paging, branchUser: boolean): Promise<Breakdown> {
    const params: any[] = [bankId];
    const where = [`c."bankId" = $1`, `c.is_active = true`];
    if (branchId) { params.push(branchId); where.push(`c."branchId" = $${params.length}`); }
    const status = this.code(q.status);
    if (status) { params.push(status); where.push(`c."kycStatus" = $${params.length}`); }
    const [agg] = await this.dataSource.query(`SELECT COUNT(*) AS n FROM customers c WHERE ${where.join(' AND ')}`, params);
    const { rows, page } = await this.paged(
      `SELECT c.id AS "customerId", c."branchId", c."customerNumber",
              TRIM(CONCAT(c."firstName", ' ', c."lastName")) AS member, c."kycStatus" AS kyc,
              c.created_at AS "joinedOn", c."kycVerifiedAt" AS "verifiedOn"
         FROM customers c WHERE ${where.join(' AND ')}`,
      params, pg,
      { order: 'x."joinedOn" DESC', searchCols: ['customerNumber', 'member', 'kyc'] },
    );
    return {
      key: 'KYC', title: status ? 'KYC_OF' : 'KYC', titleParams: status ? { status } : undefined,
      total: +agg.n, count: +agg.n, totalIsCount: true, rows, page,
      columns: [
        { key: 'customerNumber', label: 'CUSTOMER_NO', kind: 'text' },
        { key: 'member', label: 'MEMBER', kind: 'text' },
        { key: 'kyc', label: 'KYC', kind: 'code' },
        { key: 'joinedOn', label: 'JOINED_ON', kind: 'date' },
        { key: 'verifiedOn', label: 'VERIFIED_ON', kind: 'date' },
      ],
      crossChecks: branchUser ? [{
        label: 'CUSTOMER_LIST', amount: +agg.n, matches: true, isCount: true, route: ['/branch/customers'], query: status ? { kycStatus: status } : {},
      }] : [],
    } as Breakdown;
  }

  // ── Helpers ─────────────────────────────────────────────────────────────

  /** Ledger lines on the given heads, newest first, each with the balance after it. */
  private async headLines(
    bankId: string, branchId: string | null, headIds: string[], key: string, pg: Paging,
    checks: Array<Omit<CrossCheck, 'amount' | 'matches'>>,
  ): Promise<Breakdown> {
    const p: any[] = [bankId, headIds];
    const eb = branchId ? (p.push(branchId), `AND e."branchId" = $3`) : '';
    const [agg] = await this.dataSource.query(
      `SELECT COUNT(*) AS n, COALESCE(SUM(l.debit - l.credit), 0) AS s
         FROM journal_lines l JOIN journal_entries e ON e.id = l."entryId" AND e.deleted_at IS NULL
        WHERE e."bankId" = $1 AND l."glAccountId" = ANY($2) AND l.deleted_at IS NULL ${eb}`, p,
    );
    // The running balance is computed over ALL lines before paging, so it is
    // right on every page.
    const { rows, page } = await this.paged(
      `SELECT e.id AS "entryId", e."entryDate" AS "entryDate", e."entryNumber" AS ref, e.narration,
              l.debit::float8 AS debit, l.credit::float8 AS credit,
              ROUND(SUM(l.debit - l.credit) OVER (ORDER BY e."entryDate", e.created_at, l.id), 2)::float8 AS running,
              e.created_at AS "enteredAt"
         FROM journal_lines l JOIN journal_entries e ON e.id = l."entryId" AND e.deleted_at IS NULL
        WHERE e."bankId" = $1 AND l."glAccountId" = ANY($2) AND l.deleted_at IS NULL ${eb}`,
      p, pg,
      { order: 'x."entryDate" DESC, x."enteredAt" DESC', searchCols: ['ref', 'narration'] },
    );
    const total = r2(agg.s);
    return {
      key,
      title: key,
      total,
      count: +agg.n,
      rows,
      page,
      columns: [
        { key: 'entryDate', label: 'DATE', kind: 'date' },
        { key: 'ref', label: 'ENTRY', kind: 'text' },
        { key: 'narration', label: 'NARRATION', kind: 'text' },
        { key: 'debit', label: 'IN', kind: 'money' },
        { key: 'credit', label: 'OUT', kind: 'money' },
        { key: 'running', label: 'BALANCE_AFTER', kind: 'money' },
      ],
      crossChecks: checks.map((c) => ({ ...c, amount: total, matches: true })),
    };
  }

  /**
   * The ledger control head(s) for these account types, with their balance —
   * "the same figure, in the books". One check per head, opening that head's
   * schedule in the ledger.
   */
  private async controlHeadChecks(
    bankId: string, branchId: string | null, types: string[], subTotal: number, side: 'CREDIT' | 'DEBIT',
  ): Promise<CrossCheck[]> {
    const p: any[] = [bankId, types];
    const eb = branchId ? (p.push(branchId), `AND e."branchId" = $3`) : '';
    const heads = await this.dataSource.query(
      `SELECT g.id, g."nameEn" AS name,
              COALESCE(SUM(l.debit - l.credit) FILTER (WHERE e.id IS NOT NULL), 0) AS bal
         FROM gl_accounts g
         LEFT JOIN journal_lines l ON l."glAccountId" = g.id AND l.deleted_at IS NULL
         LEFT JOIN journal_entries e ON e.id = l."entryId" AND e.deleted_at IS NULL ${eb}
        WHERE g."bankId" = $1 AND g."controlAccountType" = ANY($2) AND g.deleted_at IS NULL
        GROUP BY g.id, g."nameEn"`,
      p,
    );
    const signed = (b: number) => r2(side === 'CREDIT' ? -b : b);
    const all = r2(heads.reduce((s: number, h: any) => s + signed(Number(h.bal)), 0));
    const out: CrossCheck[] = heads
      .filter((h: any) => Math.abs(Number(h.bal)) >= 0.005)
      .map((h: any) => ({
        label: 'LEDGER_HEAD', params: { head: h.name }, amount: signed(Number(h.bal)), matches: true,
        route: ['/ledger'], query: { tab: 'SCHEDULES', head: h.id },
      }));
    out.unshift({
      label: 'LEDGER_TOTAL', amount: all, matches: Math.abs(all - subTotal) < 0.01,
      route: ['/ledger'], query: { tab: 'RECONCILIATION' },
    });
    return out;
  }

  private async loanControlTypes(bankId: string): Promise<string[]> {
    const rows = await this.dataSource.query(
      `SELECT DISTINCT "controlAccountType" AS t FROM gl_accounts
        WHERE "bankId" = $1 AND "controlAccountType" IS NOT NULL AND deleted_at IS NULL`, [bankId],
    );
    return rows.map((r: any) => r.t).filter((t: string) => !DEPOSIT_TYPES.includes(t) && t !== 'SHARE');
  }

  private periodOf(q: any) {
    return { label: q.from && q.to ? 'CUSTOM' : (q.period ?? '1M'), from: q.from ?? null, to: q.to ?? null };
  }

  private empty(key: string): Breakdown {
    return { key, title: key, total: 0, count: 0, rows: [], page: null, columns: [], crossChecks: [] };
  }
}
