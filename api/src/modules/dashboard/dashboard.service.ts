import { BusinessClock } from '../../common/business-date/business-clock';
import { computeAccrualToDate } from '../loans/loan-interest.util';
import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { UserEntity } from '../users/entities/user.entity';
import { HierarchyLevel } from '../users/enums/hierarchy-level.enum';
import { BankSubscriptionService } from '../banks/bank-subscription.service';
import {
  CodedBadRequestException,
  CodedForbiddenException,
} from '../../common/utils/coded-exception.util';

/** Map period code → SQL interval + bucket + label format */
const PERIOD_CONFIG: Record<
  string,
  { interval: string; bucket: string; labelFmt: string; points: number }
> = {
  '1D': { interval: '1 day', bucket: 'hour', labelFmt: 'HH24:MI', points: 24 },
  '1W': { interval: '7 days', bucket: 'day', labelFmt: 'DD Mon', points: 7 },
  '1M': { interval: '1 month', bucket: 'day', labelFmt: 'DD Mon', points: 31 },
  '3M': {
    interval: '3 months',
    bucket: 'week',
    labelFmt: 'DD Mon',
    points: 13,
  },
  '6M': {
    interval: '6 months',
    bucket: 'month',
    labelFmt: 'Mon YY',
    points: 6,
  },
  '1Y': { interval: '1 year', bucket: 'month', labelFmt: 'Mon YY', points: 12 },
  '2Y': {
    interval: '2 years',
    bucket: 'month',
    labelFmt: 'Mon YY',
    points: 24,
  },
  '3Y': {
    interval: '3 years',
    bucket: 'quarter',
    labelFmt: 'Mon YY',
    points: 12,
  },
};

/**
 * Resolved range a chart query actually runs against — either a preset period
 * (NOW() - INTERVAL '...', zero bind params, matches prior behavior exactly)
 * or an explicit custom from/to range (always parameterized — dates are the
 * one piece of this whole file that can be arbitrary user input, so unlike
 * the whitelisted period/bucket/labelFmt strings, these are never
 * string-interpolated into SQL). `dateWhere(col)` takes the column
 * expression to compare (different series alias the transactions table
 * differently — `created_at` vs `t.created_at`).
 */
/** Member deposit accounts - what the society OWES its members. */
export const DEPOSIT_TYPES = ['SAVINGS', 'SAVINGS_BASIC', 'CURRENT', 'FIXED_DEPOSIT', 'RECURRING_DEPOSIT', 'PIGMY', 'NRE_SAVINGS', 'NRO_SAVINGS'];
export const DEPOSIT_TYPES_SQL = DEPOSIT_TYPES.map((t) => `'${t}'`).join(', ');

/**
 * The four product types the platform delivers (Products → New product).
 * Every product a bank makes is one of these, so the dashboard groups by them.
 */
export const PRODUCT_FAMILIES = {
  SAVINGS_CURRENT: ['SAVINGS', 'SAVINGS_BASIC', 'CURRENT', 'NRE_SAVINGS', 'NRO_SAVINGS'],
  // Pigmy: a savings-type account paid into daily at the member's door (Pigmy
  // Collect app). It has its own card so the branch sees the door-step money
  // apart from counter savings; never with term deposits (2026-12-24).
  PIGMY: ['PIGMY'],
  TERM_DEPOSIT: ['FIXED_DEPOSIT', 'RECURRING_DEPOSIT'],
  SHARE: ['SHARE'],
} as const;
export type ProductFamily = keyof typeof PRODUCT_FAMILIES | 'LOAN';
export const sqlList = (types: readonly string[]) => types.map((t) => `'${t}'`).join(', ');
/** Account types of a deposit-side family, or null for an unknown key. */
export function familyTypes(family?: string | null): readonly string[] | null {
  return family && family in PRODUCT_FAMILIES ? PRODUCT_FAMILIES[family as keyof typeof PRODUCT_FAMILIES] : null;
}

export interface RangeCfg {
  bucket: string;
  labelFmt: string;
  points: number;
  dateWhere: (col: string) => string;
  /** SQL for the range's first and last instant (uses dateParams). */
  startSql: string;
  endSql: string;
  dateParams: string[];
}

/**
 * The period's first and last calendar day as SQL (uses cfg.dateParams),
 * for DATE columns such as valueDate and entryDate. A custom range arrives
 * as UTC midnight / UTC end-of-day (see resolveRangeCfg), so its days are
 * read in UTC — in IST the "to" bound (23:59:59Z) is already the next
 * morning. Presets are instants of local time (midnight today, NOW()) and
 * are read locally. The cash table and the deposit flow both use this, so
 * "1W" covers the same days in both.
 */
export function periodDays(cfg: RangeCfg): { start: string; end: string } {
  const custom = cfg.dateParams.length === 2;
  const asDay = (sql: string) => (custom ? `((${sql}) AT TIME ZONE 'UTC')::date` : `(${sql})::date`);
  return { start: asDay(cfg.startSql), end: asDay(cfg.endSql) };
}

/**
 * How each passbook entry of a deposit account counts in the deposit flow.
 * Shared by balanceSummary() and the drill-down lists so the tiles and the
 * lists behind them always agree. Older interest postings carry no
 * interestComponent, so the note is checked too.
 */
// Every test is NULL-safe: an entry with no note or channel must still land
// in exactly one bucket ("NOT (NULL ILIKE …)" is NULL, which drops the row).
const NOTE = `COALESCE(t.note, '')`;
const CHANNEL = `COALESCE(t.channel::text, '')`;
export const FLOW_IS_INTEREST = `(t."interestComponent" IS NOT NULL OR ${NOTE} ILIKE 'Interest credited%' OR ${NOTE} ILIKE 'Interest reversed%' OR ${NOTE} ILIKE 'Premature closure interest%')`;
const FLOW_LOAN_NOTE = `(${CHANNEL} = 'SYSTEM' AND ${NOTE} ILIKE 'Loan disburs%')`;
export const FLOW_IS_LOAN_IN = `(t.type = 'CREDIT' AND ${FLOW_LOAN_NOTE} AND NOT ${FLOW_IS_INTEREST})`;
export const FLOW_IS_DEPOSITED = `(t.type = 'CREDIT' AND NOT ${FLOW_IS_INTEREST} AND NOT ${FLOW_LOAN_NOTE})`;
export const FLOW_IS_WITHDRAWN = `(t.type = 'DEBIT' AND ${CHANNEL} <> 'SYSTEM' AND NOT ${FLOW_IS_INTEREST})`;
export const FLOW_IS_CHARGE = `(t.type = 'DEBIT' AND ${CHANNEL} = 'SYSTEM' AND NOT ${FLOW_IS_INTEREST})`;

export function resolveRangeCfg(period: string, from?: string, to?: string): RangeCfg {
  if (from && to) {
    const fromDate = new Date(from);
    const toDate = new Date(to);
    if (
      !isNaN(fromDate.getTime()) &&
      !isNaN(toDate.getTime()) &&
      fromDate.getTime() <= toDate.getTime()
    ) {
      // Custom range is inclusive of the whole "to" day, not just midnight.
      // Both `from`/`to` arrive as plain "YYYY-MM-DD" strings, which `Date`
      // parses as UTC midnight — the end-of-day bump must stay in UTC too
      // (setHours() uses the server's LOCAL timezone and would silently
      // truncate the range by the UTC offset, e.g. cutting off the last
      // ~5.5 hours of "today" on a server running in IST).
      const endOfDay = new Date(toDate);
      endOfDay.setUTCHours(23, 59, 59, 999);
      const days = (endOfDay.getTime() - fromDate.getTime()) / 86400000;

      let bucket: string, labelFmt: string, points: number;
      if (days <= 2) {
        bucket = 'hour';
        labelFmt = 'HH24:MI';
        points = Math.max(1, Math.ceil(days * 24));
      } else if (days <= 60) {
        bucket = 'day';
        labelFmt = 'DD Mon';
        points = Math.max(1, Math.ceil(days));
      } else if (days <= 400) {
        bucket = 'week';
        labelFmt = 'DD Mon';
        points = Math.max(1, Math.ceil(days / 7));
      } else {
        bucket = 'quarter';
        labelFmt = 'Mon YY';
        points = Math.max(1, Math.ceil(days / 90));
      }

      return {
        bucket,
        labelFmt,
        points,
        dateWhere: (col: string) => `${col} >= $1 AND ${col} <= $2`,
        startSql: '$1::timestamptz',
        endSql: '$2::timestamptz',
        dateParams: [fromDate.toISOString(), endOfDay.toISOString()],
      };
    }
  }

  // '1D' means literally "today" (midnight so far, hour-by-hour) — not a
  // rolling last-24-hours window like every other preset. Needs its own
  // explicit boundary rather than `NOW() - INTERVAL '1 day'`: setHours(0,0,0,0)
  // is safe here (unlike the custom-range path above) because it's applied
  // directly to `new Date()` — a real instant, local to this process — not to
  // a UTC-midnight-parsed date string, so there's no local/UTC boundary to
  // mismatch.
  if (period === '1D') {
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    return {
      bucket: 'hour',
      labelFmt: 'HH24:MI',
      points: 24,
      // Cast, not text: compared with a DATE column (valueDate) the bare
      // ISO string "…T18:30Z" was read as yesterday's date, so "today"
      // quietly included all of yesterday.
      dateWhere: (col: string) => `${col} >= $1::timestamptz`,
      startSql: '$1::timestamptz',
      endSql: 'NOW()',
      dateParams: [todayStart.toISOString()],
    };
  }

  const cfg = PERIOD_CONFIG[period] ?? PERIOD_CONFIG['1M'];
  return {
    bucket: cfg.bucket,
    labelFmt: cfg.labelFmt,
    points: cfg.points,
    dateWhere: (col: string) => `${col} >= NOW() - INTERVAL '${cfg.interval}'`,
    startSql: `NOW() - INTERVAL '${cfg.interval}'`,
    endSql: 'NOW()',
    dateParams: [],
  };
}

@Injectable()
export class DashboardService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly bankSubscriptionService: BankSubscriptionService,
  ) {}

  async getStats(
    user: UserEntity,
    viewBankId?: string,
    viewBranchId?: string,
  ): Promise<Record<string, any>> {
    if (user.hierarchyLevel == null) return this.getCustomerStats(user.id);
    const scope = await this.resolveViewScope(user, viewBankId, viewBranchId);
    if (scope.branchId)
      return this.getBranchStats(scope.bankId!, scope.branchId, user.id);
    if (scope.bankId) return this.getBankAdminStats(scope.bankId);
    return this.getPlatformOwnerStats();
  }

  /** Time-series chart data with period filter — `from`/`to` (ISO date
   * strings), when both given and valid, override `period` with an explicit
   * custom range. `viewBankId`/`viewBranchId` are the platform/bank-level
   * drill-down override — see resolveViewScope. */
  async getCharts(
    user: UserEntity,
    period: string,
    from?: string,
    to?: string,
    viewBankId?: string,
    viewBranchId?: string,
  ): Promise<Record<string, any>> {
    const cfg = resolveRangeCfg(period, from, to);
    const scope = await this.resolveViewScope(user, viewBankId, viewBranchId);
    if (scope.branchId)
      return this.getBranchCharts(scope.bankId!, scope.branchId, cfg);
    if (scope.bankId) return this.getBankAdminCharts(scope.bankId, cfg);
    return this.getPlatformOwnerCharts(cfg);
  }

  /**
   * Platform-owner-only widget data: system health (job runs, error-log
   * volume, backend heartbeat), support-ticket flow, and platform revenue —
   * the three things a platform owner actually monitors day-to-day, as
   * opposed to per-bank/branch counts (already covered by getPlatformOwnerStats
   * above). Deliberately a SEPARATE endpoint rather than folded into
   * getPlatformOwnerStats(): that one is scope-shared plumbing every drill-down
   * level's stats() call touches, while this is platform-tier-only and would
   * just be dead weight computed-and-discarded for a Bank Admin/branch view.
   */
  async getPlatformPulse(user: UserEntity): Promise<Record<string, any>> {
    if (user.hierarchyLevel !== HierarchyLevel.L1_PLATFORM_OWNER) {
      throw new CodedForbiddenException(
        'DASHBOARD.PLATFORM_PULSE_ONLY',
        'Platform Pulse is only available to platform-tier roles.',
      );
    }
    // Revenue is for the billing team (and the owner) only.
    const seesMoney = (user.role?.permissions as any)?.['platform-billing']?.read === true;

    const [
      heartbeatRows,
      lastInterestRunRows,
      lastRenewalRunRows,
      logCounts24hRows,
      unresolvedRows,
      ticketStatusRows,
      ticketFlagRows,
      billingOverview,
    ] = await Promise.all([
      this.dataSource.query(
        `SELECT value FROM global_settings WHERE key = 'SYSTEM_HEARTBEAT_LAST_SEEN'`,
      ),
      // Platform-total row of the three-tier fan-out (bankId/branchId both
      // null) — see InterestCreditingRunEntity's own doc comment.
      this.dataSource.query(
        `SELECT "runAt", "depositAccountsCredited", "loansAccrued", errors
         FROM interest_crediting_runs
         WHERE "bankId" IS NULL AND "branchId" IS NULL
         ORDER BY "runAt" DESC LIMIT 1`,
      ),
      this.dataSource.query(
        `SELECT "runAt", "accountsRenewed", errors
         FROM deposit_renewal_runs
         WHERE "bankId" IS NULL AND "branchId" IS NULL
         ORDER BY "runAt" DESC LIMIT 1`,
      ),
      this.dataSource.query(
        `SELECT severity, COUNT(*) as count FROM system_logs
         WHERE "createdAt" >= NOW() - INTERVAL '24 hours'
         GROUP BY severity`,
      ),
      this.dataSource.query(
        `SELECT COUNT(*) as count FROM system_logs
         WHERE resolved = false AND severity IN ('CRITICAL','ERROR')`,
      ),
      this.dataSource.query(
        `SELECT status, COUNT(*) as count FROM support_tickets GROUP BY status`,
      ),
      this.dataSource.query(
        `SELECT
           COUNT(*) FILTER (WHERE status IN ('OPEN','IN_PROGRESS','WAITING_ON_REPORTER')) as open_count,
           COUNT(*) FILTER (WHERE status IN ('OPEN','IN_PROGRESS') AND "assignedToUserId" IS NULL) as unassigned_count
         FROM support_tickets`,
      ),
      seesMoney ? this.bankSubscriptionService.getPlatformBillingOverview() : Promise.resolve(null),
    ]);

    let heartbeatLastSeenAt: string | null = null;
    if (heartbeatRows[0]?.value) {
      try {
        heartbeatLastSeenAt = JSON.parse(heartbeatRows[0].value)?.lastSeenAt ?? null;
      } catch {
        heartbeatLastSeenAt = null;
      }
    }
    const heartbeatHealthy =
      !!heartbeatLastSeenAt &&
      Date.now() - new Date(heartbeatLastSeenAt).getTime() < 3 * 60 * 1000;

    const lastInterestRun = lastInterestRunRows[0]
      ? {
          runAt: lastInterestRunRows[0].runAt,
          creditedCount:
            +lastInterestRunRows[0].depositAccountsCredited +
            +lastInterestRunRows[0].loansAccrued,
          errorCount: (lastInterestRunRows[0].errors || []).length,
        }
      : null;

    const lastDepositRenewalRun = lastRenewalRunRows[0]
      ? {
          runAt: lastRenewalRunRows[0].runAt,
          renewedCount: +lastRenewalRunRows[0].accountsRenewed,
          errorCount: (lastRenewalRunRows[0].errors || []).length,
        }
      : null;

    return {
      systemHealth: {
        heartbeatLastSeenAt,
        heartbeatHealthy,
        lastInterestRun,
        lastDepositRenewalRun,
        logCounts24h: logCounts24hRows.reduce((a: any, r: any) => {
          a[r.severity] = +r.count;
          return a;
        }, {}),
        unresolvedCriticalCount: +(unresolvedRows[0]?.count ?? 0),
      },
      ticketFlow: {
        statusBreakdown: ticketStatusRows.reduce((a: any, r: any) => {
          a[r.status] = +r.count;
          return a;
        }, {}),
        openCount: +(ticketFlagRows[0]?.open_count ?? 0),
        unassignedCount: +(ticketFlagRows[0]?.unassigned_count ?? 0),
      },
      revenue: !billingOverview ? null : {
        totalBanks: billingOverview.totalBanks,
        banksWithSubscription: billingOverview.banksWithSubscription,
        totalChargedSoFar: billingOverview.totalChargedSoFar,
        totalProjectedRevenue: billingOverview.totalProjectedRevenue,
        // Real money + committed run-rate — see PlatformBillingOverview's
        // field comments on the backend. Added alongside (not replacing)
        // the two estimate fields above so the dashboard card can show the
        // real figure prominently without losing the estimate for context.
        totalCollected: billingOverview.totalCollected,
        mrr: billingOverview.mrr,
      },
    };
  }

  /**
   * Resolves which bank/branch a caller is actually allowed to view for
   * dashboard drill-down (Platform Owner → any bank, then any branch within
   * it; Bank Admin → any branch of their OWN bank only, never another
   * bank's; branch-level → no further drill-down, already the most granular
   * tier, any override is ignored). Returns `{bankId:null, branchId:null}`
   * only for a Platform Owner's own default (platform-wide aggregate) view.
   */
  async resolveViewScope(
    user: UserEntity,
    viewBankId?: string,
    viewBranchId?: string,
  ): Promise<{ bankId: string | null; branchId: string | null }> {
    if (user.hierarchyLevel === HierarchyLevel.L1_PLATFORM_OWNER) {
      if (viewBranchId) {
        if (!viewBankId)
          throw new CodedBadRequestException(
            'DASHBOARD.BANK_ID_REQUIRED_WITH_BRANCH',
            'bankId is required alongside branchId.',
          );
        await this.assertBranchBelongsToBank(viewBranchId, viewBankId);
        return { bankId: viewBankId, branchId: viewBranchId };
      }
      return { bankId: viewBankId ?? null, branchId: null };
    }
    if (user.hierarchyLevel === HierarchyLevel.L2_BANK_OWNER) {
      if (viewBranchId) {
        await this.assertBranchBelongsToBank(viewBranchId, user.bankId!);
        return { bankId: user.bankId!, branchId: viewBranchId };
      }
      return { bankId: user.bankId!, branchId: null };
    }
    // Branch-level (L3/L4): already fully scoped, no override possible.
    return { bankId: user.bankId!, branchId: user.branchId! };
  }

  private async assertBranchBelongsToBank(
    branchId: string,
    bankId: string,
  ): Promise<void> {
    const rows = await this.dataSource.query(
      `SELECT id FROM branches WHERE id = $1 AND "bankId" = $2`,
      [branchId, bankId],
    );
    if (rows.length === 0)
      throw new CodedForbiddenException(
        'DASHBOARD.BRANCH_BANK_MISMATCH',
        'That branch does not belong to the specified bank.',
      );
  }

  // ─── CHART HELPERS ────────────────────────────────────────────────────────

  /** `RangeCfg.dateWhere` is a function — NestJS's global ClassSerializerInterceptor
   * (class-transformer) invokes any function-valued response property with zero
   * arguments during serialization rather than dropping it, which previously leaked
   * a bogus "undefined >= NOW() - INTERVAL '...'" string into the API response.
   * Return only the plain, serializable fields the frontend actually needs. */
  private serializeRange(cfg: RangeCfg) {
    return { bucket: cfg.bucket, labelFmt: cfg.labelFmt, points: cfg.points };
  }

  private async getPlatformOwnerCharts(cfg: RangeCfg) {
    const [
      customerGrowth,
      loanDisbursed,
      txnVolume,
      balanceSummary,
      loanPipeline,
      ticketBreakdown,
    ] = await Promise.all([
      this.customerGrowthSeries(cfg, null, null),
      this.loanDisbursedSeries(cfg, null, null),
      this.txnVolumeSeries(cfg, null, null),
      this.balanceSummary(cfg, null, null),
      this.loanPipelineSeries(cfg, null, null),
      this.ticketBreakdownSeries(cfg, null, null),
    ]);
    return {
      period: this.serializeRange(cfg),
      customerGrowth,
      loanDisbursed,
      txnVolume,
      balanceSummary,
      loanPipeline,
      ticketBreakdown,
    };
  }

  private async getBankAdminCharts(bankId: string, cfg: RangeCfg) {
    const [
      customerGrowth,
      loanDisbursed,
      txnVolume,
      balanceSummary,
      loanPipeline,
      ticketBreakdown,
    ] = await Promise.all([
      this.customerGrowthSeries(cfg, bankId, null),
      this.loanDisbursedSeries(cfg, bankId, null),
      this.txnVolumeSeries(cfg, bankId, null),
      this.balanceSummary(cfg, bankId, null, null, true),
      this.loanPipelineSeries(cfg, bankId, null),
      this.ticketBreakdownSeries(cfg, bankId, null),
    ]);
    // Cash for the period is in the Ledger's day book; the dashboard shows
    // today's cash in the position cards, so no separate cash table here.
    const position = await this.positionSummary(bankId, null);
    return {
      period: this.serializeRange(cfg),
      position,
      customerGrowth,
      loanDisbursed,
      txnVolume,
      balanceSummary,
      loanPipeline,
      ticketBreakdown,
    };
  }

  private async getBranchCharts(
    bankId: string,
    branchId: string,
    cfg: RangeCfg,
  ) {
    const [
      customerGrowth,
      loanDisbursed,
      txnVolume,
      balanceSummary,
      loanPipeline,
      ticketBreakdown,
    ] = await Promise.all([
      this.customerGrowthSeries(cfg, bankId, branchId),
      this.loanDisbursedSeries(cfg, bankId, branchId),
      this.txnVolumeSeries(cfg, bankId, branchId),
      this.balanceSummary(cfg, bankId, branchId, null, true),
      this.loanPipelineSeries(cfg, bankId, branchId),
      this.ticketBreakdownSeries(cfg, bankId, branchId),
    ]);
    // Cash for the period is in the Ledger's day book; the dashboard shows
    // today's cash in the position cards, so no separate cash table here.
    const position = await this.positionSummary(bankId, branchId);
    return {
      period: this.serializeRange(cfg),
      position,
      customerGrowth,
      loanDisbursed,
      txnVolume,
      balanceSummary,
      loanPipeline,
      ticketBreakdown,
    };
  }

  /** Customer onboarding count per bucket */
  private async customerGrowthSeries(
    cfg: RangeCfg,
    bankId: string | null,
    branchId: string | null,
  ) {
    const params: any[] = [...cfg.dateParams];
    const where: string[] = [cfg.dateWhere('created_at'), `deleted_at IS NULL`];
    if (bankId) {
      where.push(`"bankId" = $${params.length + 1}`);
      params.push(bankId);
    }
    if (branchId) {
      where.push(`"branchId" = $${params.length + 1}`);
      params.push(branchId);
    }

    // Every bucket in the range, zero where nobody joined — so one busy day
    // still draws as a line against the quiet ones around it, instead of
    // "not enough data".
    const step = cfg.bucket === 'quarter' ? '3 months' : `1 ${cfg.bucket}`;
    const rows = await this.dataSource.query(
      `WITH b AS (
         SELECT generate_series(DATE_TRUNC('${cfg.bucket}', ${cfg.startSql}),
                                DATE_TRUNC('${cfg.bucket}', ${cfg.endSql}),
                                INTERVAL '${step}') AS bucket_ts
       ), c AS (
         SELECT DATE_TRUNC('${cfg.bucket}', created_at) AS bucket_ts, COUNT(*) AS count
           FROM customers WHERE ${where.join(' AND ')} GROUP BY 1
       )
       SELECT TO_CHAR(b.bucket_ts, '${cfg.labelFmt}') AS label, b.bucket_ts,
              b.bucket_ts + INTERVAL '${step}' AS bucket_end, COALESCE(c.count, 0) AS count
         FROM b LEFT JOIN c ON c.bucket_ts = b.bucket_ts ORDER BY b.bucket_ts`,
      params,
    );
    return rows.map((r: any) => ({
      label: r.label, count: +r.count,
      bucketStart: new Date(r.bucket_ts).toISOString(), bucketEnd: new Date(r.bucket_end).toISOString(),
    }));
  }

  /**
   * Every bucket of the range, as SQL, so a chart draws one point per hour /
   * day / month with zeros where nothing happened — a line you can read,
   * not scattered dots (one busy day used to draw as a lone point).
   */
  /** `sql` written against $1/$2 of the range, moved onto fresh copies appended to `params`. */
  private renumbered(cfg: RangeCfg, params: any[], sql: string): string {
    if (!cfg.dateParams.length) return sql;
    const base = params.length;
    params.push(...cfg.dateParams);
    return sql.replace(/\$(\d+)/g, (_m: string, n: string) => '$' + (base + Number(n)));
  }

  private bucketSeriesSql(cfg: RangeCfg, params: any[]): { step: string; sql: string } {
    const step = cfg.bucket === 'quarter' ? '3 months' : `1 ${cfg.bucket}`;
    // Its OWN copies of the range parameters. Postgres gives a parameter one
    // type per query: sharing $1 with "valueDate >= $1" made it a timestamp
    // there too (05:30 IST for a custom day), so every entry dated on the
    // first day of a custom range silently fell out of the chart.
    const base = params.length;
    params.push(...cfg.dateParams);
    const renum = (sql: string) => sql.replace(/\$(\d+)/g, (_m: string, n: string) => '$' + (base + Number(n)));
    return {
      step,
      sql: `SELECT generate_series(DATE_TRUNC('${cfg.bucket}', ${renum(cfg.startSql)}),
                                   DATE_TRUNC('${cfg.bucket}', ${renum(cfg.endSql)}),
                                   INTERVAL '${step}') AS bucket_ts`,
    };
  }

  /**
   * Loans given and recovered per bucket. Given = the amount actually paid
   * out (disbursedAmount), on the day it was paid out (disbursedAt) - closed
   * loans included, they were still lent. Recovered = what members repaid
   * on their loan accounts, by the date each payment was for. In the
   * one-day view a payment sits at the hour it was entered, since every
   * payment that day carries the same date.
   */
  private async loanDisbursedSeries(
    cfg: RangeCfg,
    bankId: string | null,
    branchId: string | null,
  ) {
    const params: any[] = [...cfg.dateParams];
    const lw: string[] = [cfg.dateWhere('l."disbursedAt"'), `l.status IN ('DISBURSED', 'CLOSED')`, `l.deleted_at IS NULL`];
    // Repayments are compared on a DATE column, loans paid out on a
    // timestamp. One shared $1 gets one type for the whole query, so the
    // repayments get their own copy of the range (see bucketSeriesSql).
    const tw: string[] = [this.renumbered(cfg, params, cfg.dateWhere('t."valueDate"')), `t.deleted_at IS NULL`, `t.type = 'DEBIT'`,
      `t."reversalOfTransactionId" IS NULL`, `t.reversed = false`];
    if (bankId) { params.push(bankId); lw.push(`l."bankId" = $${params.length}`); tw.push(`l."bankId" = $${params.length}`); }
    if (branchId) { params.push(branchId); lw.push(`l."branchId" = $${params.length}`); tw.push(`l."branchId" = $${params.length}`); }
    const paidAt = cfg.bucket === 'hour' ? 't.created_at' : 't."valueDate"';
    const { step, sql: series } = this.bucketSeriesSql(cfg, params);
    const rows = await this.dataSource.query(
      `WITH b AS (${series}),
       g AS (SELECT DATE_TRUNC('${cfg.bucket}', l."disbursedAt") AS bucket_ts,
                    COUNT(*) AS count, COALESCE(SUM(l."disbursedAmount"), 0) AS amount
               FROM loan_applications l WHERE ${lw.join(' AND ')} GROUP BY 1),
       r AS (SELECT DATE_TRUNC('${cfg.bucket}', ${paidAt}) AS bucket_ts, COUNT(*) AS count,
                    COALESCE(SUM(t.amount), 0) AS amount,
                    COALESCE(SUM(t."principalComponent"), 0) AS principal,
                    COALESCE(SUM(t."interestComponent"), 0) AS interest
               FROM transactions t JOIN loan_applications l ON l."loanAccountId" = t."accountId"
              WHERE ${tw.join(' AND ')} GROUP BY 1)
       SELECT TO_CHAR(b.bucket_ts, '${cfg.labelFmt}') AS label, b.bucket_ts,
              b.bucket_ts + INTERVAL '${step}' AS bucket_end,
              COALESCE(g.count, 0) AS count, COALESCE(g.amount, 0) AS amount,
              COALESCE(r.count, 0) AS repaid_count, COALESCE(r.amount, 0) AS repaid,
              COALESCE(r.principal, 0) AS principal, COALESCE(r.interest, 0) AS interest
         FROM b LEFT JOIN g ON g.bucket_ts = b.bucket_ts LEFT JOIN r ON r.bucket_ts = b.bucket_ts
        ORDER BY b.bucket_ts`,
      params,
    );
    return rows.map((r: any) => ({
      label: r.label,
      bucketStart: new Date(r.bucket_ts).toISOString(),
      bucketEnd: new Date(r.bucket_end).toISOString(),
      count: +r.count, amount: +r.amount,
      repaidCount: +r.repaid_count, repaid: +r.repaid,
      repaidPrincipal: +r.principal, repaidInterest: +r.interest,
    }));
  }

  /**
   * Money members paid in and took out of their deposit accounts, per
   * bucket, by the date each entry is for (a back-dated entry counts on its
   * own date). Staff-posted movements only: interest the system credits is
   * reported separately in the deposit summary, and loan accounts are not
   * deposits at all - mixing either in made this chart meaningless. In the
   * one-day view an entry sits at the hour it was entered.
   */
  private async txnVolumeSeries(
    cfg: RangeCfg,
    bankId: string | null,
    branchId: string | null,
  ) {
    const params: any[] = [...cfg.dateParams];
    const where: string[] = [
      // Same days as balanceSummary(), so the chart and the lines agree.
      `t."valueDate" BETWEEN ${periodDays(cfg).start} AND ${periodDays(cfg).end}`,
      `t.deleted_at IS NULL`,
      // Members' own deposits and withdrawals only - exactly the
      // "Deposited by members" / "Withdrawn by members" lines of
      // balanceSummary(). Loan money paid into savings, interest and fees
      // are their own lines there, not deposits or withdrawals.
      `(${FLOW_IS_DEPOSITED} OR ${FLOW_IS_WITHDRAWN})`,
      `a.deleted_at IS NULL`,
      `a."accountType" IN (${DEPOSIT_TYPES_SQL})`,
    ];
    if (bankId) { where.push(`a."bankId" = $${params.length + 1}`); params.push(bankId); }
    if (branchId) { where.push(`a."branchId" = $${params.length + 1}`); params.push(branchId); }
    const at = cfg.bucket === 'hour' ? 't.created_at' : 't."valueDate"';
    const { step, sql: series } = this.bucketSeriesSql(cfg, params);
    const rows = await this.dataSource.query(
      `WITH b AS (${series}),
       m AS (SELECT DATE_TRUNC('${cfg.bucket}', ${at}) AS bucket_ts,
                    COUNT(*) FILTER (WHERE ${FLOW_IS_DEPOSITED}) AS credit,
                    COUNT(*) FILTER (WHERE ${FLOW_IS_WITHDRAWN}) AS debit,
                    COALESCE(SUM(t.amount) FILTER (WHERE ${FLOW_IS_DEPOSITED}), 0) AS credit_amt,
                    COALESCE(SUM(t.amount) FILTER (WHERE ${FLOW_IS_WITHDRAWN}), 0) AS debit_amt
               FROM transactions t JOIN accounts a ON a.id = t."accountId"
              WHERE ${where.join(' AND ')} GROUP BY 1)
       SELECT TO_CHAR(b.bucket_ts, '${cfg.labelFmt}') AS label, b.bucket_ts,
              b.bucket_ts + INTERVAL '${step}' AS bucket_end,
              COALESCE(m.credit, 0) AS credit, COALESCE(m.debit, 0) AS debit,
              COALESCE(m.credit_amt, 0) AS credit_amt, COALESCE(m.debit_amt, 0) AS debit_amt
         FROM b LEFT JOIN m ON m.bucket_ts = b.bucket_ts ORDER BY b.bucket_ts`,
      params,
    );
    return rows.map((r: any) => ({
      label: r.label,
      bucketStart: new Date(r.bucket_ts).toISOString(),
      bucketEnd: new Date(r.bucket_end).toISOString(),
      credit: +r.credit, debit: +r.debit, creditAmt: +r.credit_amt, debitAmt: +r.debit_amt,
    }));
  }

  private addBucket(d: Date, bucket: string): Date {
    const x = new Date(d);
    if (bucket === 'day') x.setDate(x.getDate() + 1);
    else if (bucket === 'week') x.setDate(x.getDate() + 7);
    else if (bucket === 'month') x.setMonth(x.getMonth() + 1);
    else if (bucket === 'quarter') x.setMonth(x.getMonth() + 3);
    else x.setHours(x.getHours() + 1);
    return x;
  }

  private bucketLabel(d: Date | string, bucket: string): string {
    const x = new Date(d);
    const mon = x.toLocaleString('en-IN', { month: 'short' });
    if (bucket === 'month' || bucket === 'quarter') return `${mon} ${String(x.getFullYear()).slice(2)}`;
    return `${String(x.getDate()).padStart(2, '0')} ${mon}`;
  }

  /** Loan status breakdown for loans CREATED within the selected period —
   * deliberately period-scoped (unlike the all-time `loansByStatus` on
   * /dashboard/stats), so the Loan Pipeline chart actually reacts to the
   * period/custom-range filter like every other chart on this page. */
  private async loanPipelineSeries(
    cfg: RangeCfg,
    bankId: string | null,
    branchId: string | null,
  ) {
    const params: any[] = [...cfg.dateParams];
    const where: string[] = [cfg.dateWhere('created_at'), `deleted_at IS NULL`];
    if (bankId) {
      where.push(`"bankId" = $${params.length + 1}`);
      params.push(bankId);
    }
    if (branchId) {
      where.push(`"branchId" = $${params.length + 1}`);
      params.push(branchId);
    }

    const rows = await this.dataSource.query(
      `SELECT status, COUNT(*) as count FROM loan_applications WHERE ${where.join(' AND ')} GROUP BY status`,
      params,
    );
    return rows.reduce((a: any, r: any) => {
      a[r.status] = +r.count;
      return a;
    }, {});
  }

  /** Support ticket status breakdown for tickets CREATED within the selected
   * period. Tickets are the B2B channel a bank raises to the platform team —
   * at platform scope (bankId/branchId both null) this intentionally spans
   * every bank, since that's the queue the platform Support team works. */
  private async ticketBreakdownSeries(
    cfg: RangeCfg,
    bankId: string | null,
    branchId: string | null,
  ) {
    const params: any[] = [...cfg.dateParams];
    const where: string[] = [cfg.dateWhere('created_at'), `deleted_at IS NULL`];
    if (bankId) {
      where.push(`"bankId" = $${params.length + 1}`);
      params.push(bankId);
    }
    if (branchId) {
      where.push(`"branchId" = $${params.length + 1}`);
      params.push(branchId);
    }

    const rows = await this.dataSource.query(
      `SELECT status, COUNT(*) as count FROM support_tickets WHERE ${where.join(' AND ')} GROUP BY status`,
      params,
    );
    return rows.reduce((a: any, r: any) => {
      a[r.status] = +r.count;
      return a;
    }, {});
  }

  /**
   * Members' deposits over the period, so the tiles always add up:
   * opening + paid in + interest credited - taken out = closing. Deposit
   * accounts only (savings, current, FD, RD, pigmy); loans and share capital
   * are reported in the position summary instead - adding a loan balance to
   * a savings balance was the old figure's mistake.
   */
  async balanceSummary(
    cfg: RangeCfg,
    bankId: string | null,
    branchId: string | null,
    /** Limit to these account types (one product family); default: all member deposits. */
    types?: readonly string[] | null,
    /** Also return the same figures for each product family. */
    withFamilies = false,
  ): Promise<any> {
    const typesSql = types?.length ? sqlList(types) : DEPOSIT_TYPES_SQL;
    const scope: string[] = [`a.deleted_at IS NULL`, `a."accountType" IN (${typesSql})`];
    const sp: any[] = [];
    if (bankId) { scope.push(`a."bankId" = $${sp.length + 1}`); sp.push(bankId); }
    if (branchId) { scope.push(`a."branchId" = $${sp.length + 1}`); sp.push(branchId); }
    const [closing] = await this.dataSource.query(
      `SELECT COALESCE(SUM(a."currentBalance"), 0) AS total FROM accounts a WHERE ${scope.join(' AND ')}`,
      sp,
    );
    const params: any[] = [...cfg.dateParams];
    const days = periodDays(cfg);
    const where: string[] = [`t."valueDate" BETWEEN ${days.start} AND ${days.end}`, `t.deleted_at IS NULL`, `a."accountType" IN (${typesSql})`];
    if (bankId) { where.push(`a."bankId" = $${params.length + 1}`); params.push(bankId); }
    if (branchId) { where.push(`a."branchId" = $${params.length + 1}`); params.push(branchId); }
    const [m] = await this.dataSource.query(
      `SELECT
         COALESCE(SUM(CASE WHEN ${FLOW_IS_DEPOSITED} THEN t.amount END), 0) AS deposited,
         COALESCE(SUM(CASE WHEN ${FLOW_IS_LOAN_IN} THEN t.amount END), 0) AS loan_in,
         COALESCE(SUM(CASE WHEN ${FLOW_IS_WITHDRAWN} THEN t.amount END), 0) AS withdrawn,
         COALESCE(SUM(CASE WHEN ${FLOW_IS_CHARGE} THEN t.amount END), 0) AS charges,
         COALESCE(SUM(CASE WHEN ${FLOW_IS_INTEREST}
                           THEN CASE WHEN t.type = 'CREDIT' THEN t.amount ELSE -t.amount END END), 0) AS interest
         FROM transactions t JOIN accounts a ON a.id = t."accountId"
        WHERE ${where.join(' AND ')}`,
      params,
    );
    // Entries dated after the period's last day (later entries, or cheque
    // value dates ahead of today) are in today's balance but not in the
    // period: take them out so the closing figure is the balance on the
    // period's last day and opening + movements = closing.
    const [after] = await this.dataSource.query(
      `SELECT COALESCE(SUM(CASE WHEN t.type = 'CREDIT' THEN t.amount ELSE -t.amount END), 0) AS net
         FROM transactions t JOIN accounts a ON a.id = t."accountId"
        WHERE t."valueDate" > ${days.end} AND ${days.start} IS NOT NULL
          AND t.deleted_at IS NULL AND ${where.slice(2).join(' AND ')}`,
      params,
    );
    const r2 = (n: number) => Number(n.toFixed(2));
    const deposited = +m.deposited;
    const loanIn = +m.loan_in;
    const withdrawn = +m.withdrawn;
    const charges = +m.charges;
    const interest = +m.interest;
    const balanceToday = +closing.total;
    const closingBalance = r2(balanceToday - (+after.net));
    const netChange = deposited + loanIn + interest - withdrawn - charges;
    const openingBalance = r2(closingBalance - netChange);
    let byFamily: Record<string, any> | undefined;
    if (withFamilies) {
      byFamily = {};
      for (const [k, t] of Object.entries(PRODUCT_FAMILIES)) {
        byFamily[k] = await this.balanceSummary(cfg, bankId, branchId, t);
      }
    }
    return {
      ...(byFamily ? { byFamily } : {}),
      openingBalance,
      closingBalance,
      /** Members' own money in: cash, cheques, transfers. */
      depositedInPeriod: r2(deposited),
      /** Loan money the bank paid into members' deposit accounts. */
      loanProceedsInPeriod: r2(loanIn),
      interestInPeriod: r2(interest),
      /** Members taking money out: cash, cheques, transfers. */
      withdrawnInPeriod: r2(withdrawn),
      /** Taken by the bank: loan fees, share money and other charges. */
      chargesInPeriod: r2(charges),
      /** Older names, kept for callers: every credit and every debit except interest. */
      creditInPeriod: r2(deposited + loanIn),
      debitInPeriod: r2(withdrawn + charges),
      /** Entries dated after the period (only non-zero when it ends before today). */
      afterPeriod: r2(+after.net),
      netChange: r2(netChange),
    };
  }

  /**
   * Where the branch (or bank) stands right now, from the member accounts
   * AND the general ledger side by side - the figures a manager is asked
   * about first: deposits held, loans out, what is overdue, cash on hand.
   * `ledger` says whether the books agree with the member accounts.
   */
  async positionSummary(bankId: string, branchId: string | null) {
    const p: any[] = [bankId];
    if (branchId) p.push(branchId);
    const br = branchId ? `AND a."branchId" = $2` : '';
    const byType = await this.dataSource.query(
      `SELECT a."accountType" AS type, COUNT(*) AS count, COALESCE(SUM(a."currentBalance"), 0) AS balance
         FROM accounts a
        WHERE a."bankId" = $1 ${br} AND a.deleted_at IS NULL AND a.status <> 'CLOSED'
        GROUP BY 1 ORDER BY 3 DESC`,
      p,
    );
    const deposits = byType.filter((r: any) => DEPOSIT_TYPES.includes(r.type));
    const shares = byType.filter((r: any) => r.type === 'SHARE');
    // The same accounts by product, for the product-type cards.
    const byProduct = await this.dataSource.query(
      `SELECT a."accountType" AS type, a."productId" AS "productId", COALESCE(ap."productName", '') AS name,
              COUNT(*)::int AS count, COALESCE(SUM(a."currentBalance"), 0)::float8 AS balance
         FROM accounts a LEFT JOIN account_products ap ON ap.id = a."productId"
        WHERE a."bankId" = $1 ${br} AND a.deleted_at IS NULL AND a.status <> 'CLOSED'
        GROUP BY 1, 2, 3 ORDER BY 5 DESC`,
      p,
    );
    const lb = branchId ? `AND l."branchId" = $2` : '';
    const loanProducts = await this.dataSource.query(
      `SELECT l."productId" AS "productId", COALESCE(ap."productName", '') AS name,
              COUNT(*)::int AS count, COALESCE(SUM(l."principalOutstanding"), 0)::float8 AS balance
         FROM loan_applications l LEFT JOIN account_products ap ON ap.id = l."productId"
        WHERE l."bankId" = $1 ${lb} AND l.status = 'DISBURSED' AND l.deleted_at IS NULL
        GROUP BY 1, 2 ORDER BY 4 DESC`,
      p,
    );
    const loans = await this.dataSource.query(
      `SELECT l."principalOutstanding" AS p, l."interestOutstanding" AS i, l."dueDate" AS due,
              l."interestRate", l."lastInterestAccrualDate", l."interestAccrualFrequency",
              l."accrualTimingMode", l."penalInterestRate", l."interestCalculationMethod"
         FROM loan_applications l
        WHERE l."bankId" = $1 ${lb} AND l.status = 'DISBURSED' AND l.deleted_at IS NULL`,
      p,
    );
    const now = Date.now();
    const DAY = 86400000;
    const buckets = {
      d1_30: { count: 0, amount: 0 },
      d31_90: { count: 0, amount: 0 },
      d90plus: { count: 0, amount: 0 },
    };
    let overdueCount = 0;
    let overduePrincipal = 0;
    let principal = 0;
    let interest = 0;
    for (const l of loans) {
      const pr = +l.p || 0;
      principal += pr;
      // Interest owed today, every day charged — the same figure the loan's
      // own page shows, not only what the nightly job has posted so far.
      interest += pr > 0 || +l.i > 0
        ? computeAccrualToDate({
            principalOutstanding: pr, interestOutstanding: +l.i || 0, interestRate: l.interestRate,
            lastInterestAccrualDate: l.lastInterestAccrualDate, dueDate: l.due,
            interestAccrualFrequency: l.interestAccrualFrequency, accrualTimingMode: l.accrualTimingMode,
            penalInterestRate: l.penalInterestRate, interestCalculationMethod: l.interestCalculationMethod,
          } as any, BusinessClock.now(), { forClosure: true }).newInterestOutstanding
        : 0;
      if (l.due && new Date(l.due).getTime() < now && pr > 0) {
        const days = Math.floor((now - new Date(l.due).getTime()) / DAY);
        overdueCount++;
        overduePrincipal += pr;
        const b = days <= 30 ? buckets.d1_30 : days <= 90 ? buckets.d31_90 : buckets.d90plus;
        b.count++;
        b.amount = Number((b.amount + pr).toFixed(2));
      }
    }
    const eb = branchId ? `AND e."branchId" = $2` : '';
    const gl = await this.dataSource.query(
      `SELECT g."systemKey" AS key, g."controlAccountType" AS ctl, g."counterpartyRole" AS role,
              COALESCE(SUM(l.debit - l.credit), 0) AS bal
         FROM journal_lines l
         JOIN journal_entries e ON e.id = l."entryId" AND e.deleted_at IS NULL
         JOIN gl_accounts g ON g.id = l."glAccountId"
        WHERE e."bankId" = $1 ${eb} AND l.deleted_at IS NULL
        GROUP BY 1, 2, 3`,
      p,
    );
    const r2 = (n: number) => Number(n.toFixed(2));
    const hasBooks = gl.length > 0;
    // A branch's cash for the day, exactly as the ledger's day book counts it:
    // carried in, received, paid out, and what should be in the drawer now.
    let cashToday: { date: string; opening: number; receipts: number; payments: number; closing: number } | null = null;
    if (branchId && hasBooks) {
      const day = BusinessClock.today();
      const [c] = await this.dataSource.query(
        `SELECT COALESCE(SUM(CASE WHEN e."entryDate" < $3 THEN l.debit - l.credit END), 0) AS opening,
                COALESCE(SUM(CASE WHEN e."entryDate" = $3 THEN l.debit END), 0) AS receipts,
                COALESCE(SUM(CASE WHEN e."entryDate" = $3 THEN l.credit END), 0) AS payments
           FROM journal_lines l
           JOIN journal_entries e ON e.id = l."entryId" AND e.deleted_at IS NULL
           JOIN gl_accounts g ON g.id = l."glAccountId" AND g."systemKey" = 'CASH_IN_HAND'
          WHERE e."bankId" = $1 AND e."branchId" = $2 AND l.deleted_at IS NULL AND e."entryDate" <= $3`,
        [bankId, branchId, day],
      );
      const opening = r2(Number(c?.opening ?? 0));
      const receipts = r2(Number(c?.receipts ?? 0));
      const payments = r2(Number(c?.payments ?? 0));
      cashToday = { date: day, opening, receipts, payments, closing: r2(opening + receipts - payments) };
    }
    const sumGl = (f: (r: any) => boolean) =>
      r2(gl.filter(f).reduce((s: number, r: any) => s + Number(r.bal), 0));
    const cash = sumGl((r) => r.key === 'CASH_IN_HAND');
    const atBanks = sumGl((r) => r.key === 'BANK_BALANCE' || r.role === 'BALANCE');
    const depositTotal = r2(deposits.reduce((s: number, r: any) => s + Number(r.balance), 0));
    const shareTotal = r2(shares.reduce((s: number, r: any) => s + Number(r.balance), 0));
    const glDeposits = r2(-sumGl((r) => DEPOSIT_TYPES.includes(r.ctl)));
    const glLoans = sumGl((r) => !!r.ctl && !DEPOSIT_TYPES.includes(r.ctl) && r.ctl !== 'SHARE');
    const familyCard = (key: string, types: readonly string[]) => {
      const rows = byProduct.filter((r: any) => types.includes(r.type));
      return {
        key,
        accounts: rows.reduce((s: number, r: any) => s + r.count, 0),
        balance: r2(rows.reduce((s: number, r: any) => s + r.balance, 0)),
        products: rows.map((r: any) => ({ productId: r.productId, name: r.name, type: r.type, count: r.count, balance: r2(r.balance) })),
      };
    };
    const families = [
      ...Object.entries(PRODUCT_FAMILIES).map(([k, t]) => familyCard(k, t)),
      {
        key: 'LOAN',
        accounts: loans.length,
        balance: r2(principal),
        products: loanProducts.map((r: any) => ({ productId: r.productId, name: r.name, type: null, count: r.count, balance: r2(r.balance) })),
      },
    ];
    return {
      asOf: new Date().toISOString(),
      families,
      deposits: {
        total: depositTotal,
        accounts: deposits.reduce((s: number, r: any) => s + Number(r.count), 0),
        byType: deposits.map((r: any) => ({ type: r.type, count: +r.count, balance: r2(+r.balance) })),
      },
      shareCapital: {
        total: shareTotal,
        accounts: shares.reduce((s: number, r: any) => s + Number(r.count), 0),
      },
      loans: {
        count: loans.length,
        principal: r2(principal),
        interestDue: r2(interest),
        total: r2(principal + interest),
        overdue: { count: overdueCount, principal: r2(overduePrincipal), buckets },
      },
      cash: hasBooks ? { inHand: cash, atBanks, total: r2(cash + atBanks) } : null,
      cashToday,
      creditDepositRatio: depositTotal > 0 ? Number(((principal / depositTotal) * 100).toFixed(1)) : null,
      ledger: hasBooks
        ? {
            deposits: glDeposits,
            loans: glLoans,
            depositsMatch: Math.abs(glDeposits - depositTotal) < 0.01,
            loansMatch: Math.abs(glLoans - principal) < 0.01,
          }
        : null,
    };
  }

  // ─── EXISTING STATS (unchanged) ──────────────────────────────────────────

  private async getPlatformOwnerStats() {
    const [
      banks,
      activeBanks,
      users,
      branches,
      customers,
      accounts,
      loans,
      bankBreakdown,
      kycBreakdown,
      accountTypeBreakdown,
      monthlyGrowth,
    ] = await Promise.all([
      this.dataSource.query(`SELECT COUNT(*) as count FROM banks`),
      this.dataSource.query(
        // Deleted banks are left out, as on the Banks list.
        `SELECT COUNT(*) as count FROM banks WHERE "isActive" = true AND deleted_at IS NULL`,
      ),
      this.dataSource.query(
        `SELECT COUNT(*) as count FROM users WHERE "isActive" = true`,
      ),
      this.dataSource.query(
        `SELECT COUNT(*) as count FROM branches WHERE "isActive" = true`,
      ),
      this.dataSource.query(
        `SELECT COUNT(*) as count FROM customers WHERE is_active = true`,
      ),
      this.dataSource.query(`SELECT COUNT(*) as count FROM accounts`),
      this.dataSource.query(
        `SELECT status, COUNT(*) as count FROM loan_applications GROUP BY status`,
      ),
      this.dataSource.query(
        `SELECT b.id, b.name,
          (SELECT COUNT(*) FROM branches br WHERE br."bankId" = b.id AND br."isActive") as branches,
          (SELECT COUNT(*) FROM customers c WHERE c."bankId" = b.id AND c.is_active) as customers
        FROM banks b WHERE b."isActive" = true ORDER BY customers DESC LIMIT 8`,
      ),
      // Scoped to is_active = true to match totalCustomers above — otherwise
      // this pie chart's slices sum to a different total than the headline
      // "Total Customers" stat card on the same dashboard, which reads as
      // the numbers just being wrong rather than two different populations.
      this.dataSource.query(
        `SELECT "kycStatus", COUNT(*) as count FROM customers WHERE is_active = true GROUP BY "kycStatus"`,
      ),
      this.dataSource.query(
        `SELECT "accountType", COUNT(*) as count FROM accounts GROUP BY "accountType" ORDER BY count DESC`,
      ),
      this.dataSource.query(
        `SELECT TO_CHAR(DATE_TRUNC('month', created_at), 'Mon') as month,
                COUNT(*) as count
         FROM customers
         WHERE created_at >= NOW() - INTERVAL '7 months'
         GROUP BY DATE_TRUNC('month', created_at)
         ORDER BY DATE_TRUNC('month', created_at)`,
      ),
    ]);
    // Open tickets — the "Open tickets" tile; matches /tickets?status=OPEN
    // (a platform viewer's ticket list spans every bank).
    const openTickets = await this.dataSource.query(
      `SELECT COUNT(*) as count FROM support_tickets WHERE status = 'OPEN'`,
    );
    // The platform's own staff — what the Users list shows a platform viewer.
    const platformStaff = await this.dataSource.query(
      `SELECT COUNT(*) as count FROM users WHERE "bankId" IS NULL AND "isActive" = true AND deleted_at IS NULL`,
    );
    return {
      scope: 'PLATFORM_OWNER',
      openTickets: +openTickets[0].count,
      platformStaff: +platformStaff[0].count,
      totalBanks: +banks[0].count,
      activeBanks: +activeBanks[0].count,
      totalActiveUsers: +users[0].count,
      totalBranches: +branches[0].count,
      totalCustomers: +customers[0].count,
      totalAccounts: +accounts[0].count,
      loansByStatus: loans.reduce((a: any, r: any) => {
        a[r.status] = +r.count;
        return a;
      }, {}),
      bankBreakdown: bankBreakdown.map((b: any) => ({
        id: b.id,
        name: b.name,
        branches: +b.branches,
        customers: +b.customers,
      })),
      kycBreakdown: kycBreakdown.reduce((a: any, r: any) => {
        a[r.kycStatus] = +r.count;
        return a;
      }, {}),
      accountTypeBreakdown: accountTypeBreakdown.map((r: any) => ({
        type: r.accountType,
        count: +r.count,
      })),
      monthlyGrowth: monthlyGrowth.map((r: any) => ({
        month: r.month,
        count: +r.count,
      })),
    };
  }

  private async getBankAdminStats(bankId: string) {
    const [
      branches,
      customers,
      staff,
      accounts,
      loans,
      branchBreakdown,
      kycBreakdown,
      accountTypeBreakdown,
      monthlyGrowth,
    ] = await Promise.all([
      this.dataSource.query(
        `SELECT COUNT(*) as count FROM branches WHERE "bankId" = $1 AND "isActive" = true`,
        [bankId],
      ),
      this.dataSource.query(
        `SELECT COUNT(*) as count FROM customers WHERE "bankId" = $1 AND is_active = true`,
        [bankId],
      ),
      this.dataSource.query(
        `SELECT COUNT(*) as count FROM users WHERE "bankId" = $1 AND "isActive" = true`,
        [bankId],
      ),
      this.dataSource.query(
        `SELECT COUNT(*) as count FROM accounts a WHERE a."bankId" = $1 AND a.status = 'ACTIVE' AND a.deleted_at IS NULL`,
        [bankId],
      ),
      this.dataSource.query(
        `SELECT status, COUNT(*) as count FROM loan_applications WHERE "bankId" = $1 GROUP BY status`,
        [bankId],
      ),
      this.dataSource.query(
        // Per branch: members, what it holds for them, what it has lent out
        // and how much of that is overdue — the comparison a bank admin
        // actually makes between branches.
        `SELECT br.id, br.name,
          (SELECT COUNT(*) FROM customers c WHERE c."branchId" = br.id AND c.is_active) as customers,
          (SELECT COUNT(*) FROM loan_applications l WHERE l."branchId" = br.id AND l.status = 'DISBURSED') as loans,
          (SELECT COALESCE(SUM(a."currentBalance"), 0) FROM accounts a WHERE a."branchId" = br.id AND a.deleted_at IS NULL
             AND a."accountType" IN (${DEPOSIT_TYPES_SQL})) as deposits,
          (SELECT COALESCE(SUM(l."principalOutstanding"), 0) FROM loan_applications l WHERE l."branchId" = br.id AND l.status = 'DISBURSED') as "loansOutstanding",
          (SELECT COALESCE(SUM(l."principalOutstanding"), 0) FROM loan_applications l WHERE l."branchId" = br.id AND l.status = 'DISBURSED'
             AND l."dueDate" < NOW()) as overdue
         FROM branches br WHERE br."bankId" = $1 AND br."isActive" = true ORDER BY deposits DESC LIMIT 20`,
        [bankId],
      ),
      // Scoped to is_active = true to match totalCustomers above — same reasoning as the platform-scope query.
      this.dataSource.query(
        `SELECT "kycStatus", COUNT(*) as count FROM customers WHERE "bankId" = $1 AND is_active = true GROUP BY "kycStatus"`,
        [bankId],
      ),
      this.dataSource.query(
        `SELECT a."accountType", COUNT(*) as count FROM accounts a WHERE a."bankId" = $1 AND a.status <> 'CLOSED' AND a.deleted_at IS NULL GROUP BY a."accountType" ORDER BY count DESC`,
        [bankId],
      ),
      this.dataSource.query(
        `SELECT TO_CHAR(DATE_TRUNC('month', created_at), 'Mon') as month, COUNT(*) as count
         FROM customers WHERE "bankId" = $1 AND created_at >= NOW() - INTERVAL '7 months'
         GROUP BY DATE_TRUNC('month', created_at) ORDER BY DATE_TRUNC('month', created_at)`,
        [bankId],
      ),
    ]);
    return {
      scope: 'BANK_ADMIN',
      totalBranches: +branches[0].count,
      totalCustomers: +customers[0].count,
      totalStaff: +staff[0].count,
      totalAccounts: +accounts[0].count,
      loansByStatus: loans.reduce((a: any, r: any) => {
        a[r.status] = +r.count;
        return a;
      }, {}),
      branchBreakdown: branchBreakdown.map((b: any) => ({
        id: b.id,
        name: b.name,
        customers: +b.customers,
        loans: +b.loans,
        deposits: +b.deposits,
        loansOutstanding: +b.loansOutstanding,
        overdue: +b.overdue,
      })),
      kycBreakdown: kycBreakdown.reduce((a: any, r: any) => {
        a[r.kycStatus] = +r.count;
        return a;
      }, {}),
      accountTypeBreakdown: accountTypeBreakdown.map((r: any) => ({
        type: r.accountType,
        count: +r.count,
      })),
      monthlyGrowth: monthlyGrowth.map((r: any) => ({
        month: r.month,
        count: +r.count,
      })),
    };
  }

  private async getBranchStats(
    bankId: string,
    branchId: string,
    userId: string,
  ) {
    const [
      customers,
      accounts,
      loans,
      pending,
      isApprover,
      kycBreakdown,
      accountTypeBreakdown,
      monthlyGrowth,
    ] = await Promise.all([
      this.dataSource.query(
        `SELECT COUNT(*) as count FROM customers WHERE "bankId" = $1 AND "branchId" = $2 AND is_active = true`,
        [bankId, branchId],
      ),
      this.dataSource.query(
        // Open accounts only — the tile reads "Active accounts".
        `SELECT COUNT(*) as count FROM accounts a WHERE a."branchId" = $1 AND a.status = 'ACTIVE' AND a.deleted_at IS NULL`,
        [branchId],
      ),
      this.dataSource.query(
        // Live loans — money actually out with members. Closed and rejected
        // applications are history, not part of today's book.
        `SELECT COUNT(*) as count FROM loan_applications WHERE "bankId" = $1 AND "branchId" = $2 AND status = 'DISBURSED'`,
        [bankId, branchId],
      ),
      this.dataSource.query(
        `SELECT COUNT(*) as count FROM loan_applications WHERE "bankId" = $1 AND "branchId" = $2 AND status = 'PENDING'`,
        [bankId, branchId],
      ),
      // Whether THIS viewer is a configured, active loan approver for this
      // branch — mirrors MakerCheckerService.getMyTasks()'s eligibility check.
      // Without this, the "pending approvals awaiting your action" banner
      // shows a branch-wide count to every branch user, even ones who have
      // no approver rights and whose My Tasks queue is (correctly) empty.
      this.dataSource.query(
        `SELECT COUNT(*) as count FROM loan_approval_limits WHERE "approverId" = $1 AND "branchId" = $2 AND "isActive" = true`,
        [userId, branchId],
      ),
      // Scoped to is_active = true to match totalCustomers above — same reasoning as the platform-scope query.
      this.dataSource.query(
        `SELECT "kycStatus", COUNT(*) as count FROM customers WHERE "branchId" = $1 AND is_active = true GROUP BY "kycStatus"`,
        [branchId],
      ),
      this.dataSource.query(
        `SELECT a."accountType", COUNT(*) as count FROM accounts a WHERE a."branchId" = $1 AND a.status <> 'CLOSED' AND a.deleted_at IS NULL GROUP BY a."accountType" ORDER BY count DESC`,
        [branchId],
      ),
      this.dataSource.query(
        `SELECT TO_CHAR(DATE_TRUNC('month', created_at), 'Mon') as month, COUNT(*) as count
           FROM customers WHERE "branchId" = $1 AND created_at >= NOW() - INTERVAL '7 months'
           GROUP BY DATE_TRUNC('month', created_at) ORDER BY DATE_TRUNC('month', created_at)`,
        [branchId],
      ),
    ]);
    return {
      scope: 'BRANCH',
      totalCustomers: +customers[0].count,
      totalAccounts: +accounts[0].count,
      totalLoans: +loans[0].count,
      pendingApprovals: +isApprover[0].count > 0 ? +pending[0].count : 0,
      kycBreakdown: kycBreakdown.reduce((a: any, r: any) => {
        a[r.kycStatus] = +r.count;
        return a;
      }, {}),
      accountTypeBreakdown: accountTypeBreakdown.map((r: any) => ({
        type: r.accountType,
        count: +r.count,
      })),
      monthlyGrowth: monthlyGrowth.map((r: any) => ({
        month: r.month,
        count: +r.count,
      })),
    };
  }

  private async getCustomerStats(userId: string) {
    const [accounts, loans] = await Promise.all([
      this.dataSource.query(
        `SELECT COUNT(*) as count FROM accounts WHERE "customerId" = $1`,
        [userId],
      ),
      this.dataSource.query(
        `SELECT status, COUNT(*) as count FROM loan_applications WHERE "makerId" = $1 GROUP BY status`,
        [userId],
      ),
    ]);
    return {
      scope: 'CUSTOMER',
      totalAccounts: +accounts[0].count,
      loansByStatus: loans.reduce((a: any, r: any) => {
        a[r.status] = +r.count;
        return a;
      }, {}),
    };
  }
}
