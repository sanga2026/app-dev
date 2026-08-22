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
interface RangeCfg {
  bucket: string;
  labelFmt: string;
  points: number;
  dateWhere: (col: string) => string;
  dateParams: string[];
}

function resolveRangeCfg(period: string, from?: string, to?: string): RangeCfg {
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
      dateWhere: (col: string) => `${col} >= $1`,
      dateParams: [todayStart.toISOString()],
    };
  }

  const cfg = PERIOD_CONFIG[period] ?? PERIOD_CONFIG['1M'];
  return {
    bucket: cfg.bucket,
    labelFmt: cfg.labelFmt,
    points: cfg.points,
    dateWhere: (col: string) => `${col} >= NOW() - INTERVAL '${cfg.interval}'`,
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
      this.bankSubscriptionService.getPlatformBillingOverview(),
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
      revenue: {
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
  private async resolveViewScope(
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
      this.balanceSummary(cfg, bankId, null),
      this.loanPipelineSeries(cfg, bankId, null),
      this.ticketBreakdownSeries(cfg, bankId, null),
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
      this.balanceSummary(cfg, bankId, branchId),
      this.loanPipelineSeries(cfg, bankId, branchId),
      this.ticketBreakdownSeries(cfg, bankId, branchId),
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

    const bucketExpr =
      cfg.bucket === 'quarter'
        ? `DATE_TRUNC('quarter', created_at)`
        : `DATE_TRUNC('${cfg.bucket}', created_at)`;

    const rows = await this.dataSource.query(
      `SELECT TO_CHAR(${bucketExpr}, '${cfg.labelFmt}') as label,
              ${bucketExpr} as bucket_ts,
              COUNT(*) as count
       FROM customers
       WHERE ${where.join(' AND ')}
       GROUP BY bucket_ts ORDER BY bucket_ts`,
      params,
    );
    return rows.map((r: any) => ({ label: r.label, count: +r.count }));
  }

  /** Loan amount disbursed per bucket */
  private async loanDisbursedSeries(
    cfg: RangeCfg,
    bankId: string | null,
    branchId: string | null,
  ) {
    const params: any[] = [...cfg.dateParams];
    const where: string[] = [
      cfg.dateWhere('created_at'),
      `status = 'DISBURSED'`,
      `deleted_at IS NULL`,
    ];
    if (bankId) {
      where.push(`"bankId" = $${params.length + 1}`);
      params.push(bankId);
    }
    if (branchId) {
      where.push(`"branchId" = $${params.length + 1}`);
      params.push(branchId);
    }

    const bucketExpr =
      cfg.bucket === 'quarter'
        ? `DATE_TRUNC('quarter', created_at)`
        : `DATE_TRUNC('${cfg.bucket}', created_at)`;

    const rows = await this.dataSource.query(
      `SELECT TO_CHAR(${bucketExpr}, '${cfg.labelFmt}') as label,
              ${bucketExpr} as bucket_ts,
              COUNT(*) as count,
              COALESCE(SUM("loanAmount"), 0) as amount
       FROM loan_applications
       WHERE ${where.join(' AND ')}
       GROUP BY bucket_ts ORDER BY bucket_ts`,
      params,
    );
    return rows.map((r: any) => ({
      label: r.label,
      count: +r.count,
      amount: +r.amount,
    }));
  }

  /** Credit vs Debit transaction volume per bucket */
  private async txnVolumeSeries(
    cfg: RangeCfg,
    bankId: string | null,
    branchId: string | null,
  ) {
    const params: any[] = [...cfg.dateParams];
    const whereBase: string[] = [
      cfg.dateWhere('t.created_at'),
      `t.deleted_at IS NULL`,
    ];

    let joinClause = '';
    if (bankId || branchId) {
      joinClause = `JOIN accounts a ON t."accountId" = a.id JOIN customers c ON a."customerId" = c.id`;
      if (bankId) {
        whereBase.push(`c."bankId" = $${params.length + 1}`);
        params.push(bankId);
      }
      if (branchId) {
        whereBase.push(`c."branchId" = $${params.length + 1}`);
        params.push(branchId);
      }
    }

    const bucketExpr =
      cfg.bucket === 'quarter'
        ? `DATE_TRUNC('quarter', t.created_at)`
        : `DATE_TRUNC('${cfg.bucket}', t.created_at)`;
    // One bucket-width step past the start — the exclusive upper bound a
    // click-through filter uses to select exactly this bucket's rows, no
    // matter which granularity (hour/day/week/month/quarter) is active.
    const bucketEndExpr = `${bucketExpr} + INTERVAL '1 ${cfg.bucket}'`;

    const rows = await this.dataSource.query(
      `SELECT TO_CHAR(${bucketExpr}, '${cfg.labelFmt}') as label,
              ${bucketExpr} as bucket_ts,
              ${bucketEndExpr} as bucket_end,
              t.type,
              COUNT(*) as count,
              COALESCE(SUM(t.amount), 0) as amount
       FROM transactions t ${joinClause}
       WHERE ${whereBase.join(' AND ')}
       GROUP BY bucket_ts, bucket_end, t.type ORDER BY bucket_ts, t.type`,
      params,
    );

    // Merge CREDIT/DEBIT into the same bucket entry — keyed by the actual
    // timestamp (not the formatted label), since two different buckets can
    // legitimately render the same label text at coarser granularities.
    const merged: Record<string, any> = {};
    for (const r of rows) {
      const key = r.bucket_ts;
      if (!merged[key]) {
        merged[key] = {
          label: r.label,
          bucketStart: new Date(r.bucket_ts).toISOString(),
          bucketEnd: new Date(r.bucket_end).toISOString(),
          credit: 0,
          debit: 0,
          creditAmt: 0,
          debitAmt: 0,
        };
      }
      if (r.type === 'CREDIT') {
        merged[key].credit = +r.count;
        merged[key].creditAmt = +r.amount;
      }
      if (r.type === 'DEBIT') {
        merged[key].debit = +r.count;
        merged[key].debitAmt = +r.amount;
      }
    }
    return Object.values(merged).sort((a: any, b: any) =>
      a.bucketStart.localeCompare(b.bucketStart),
    );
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

  /** Opening and closing balance for the period */
  private async balanceSummary(
    cfg: RangeCfg,
    bankId: string | null,
    branchId: string | null,
  ) {
    const whereAcc: string[] = [`a.deleted_at IS NULL`];
    const params: any[] = [];
    if (bankId) {
      whereAcc.push(`a."bankId" = $${params.length + 1}`);
      params.push(bankId);
    }
    if (branchId) {
      whereAcc.push(`a."branchId" = $${params.length + 1}`);
      params.push(branchId);
    }

    // Closing balance = sum of all current balances
    const [closing] = await this.dataSource.query(
      `SELECT COALESCE(SUM(a."currentBalance"), 0) as total FROM accounts a WHERE ${whereAcc.join(' AND ')}`,
      params,
    );

    // Net change in period = sum of CREDIT - sum of DEBIT in period
    const txnParams: any[] = [...cfg.dateParams];
    const txnWhere: string[] = [
      cfg.dateWhere('t.created_at'),
      `t.deleted_at IS NULL`,
    ];
    let joinClause = '';
    if (bankId || branchId) {
      joinClause = `JOIN accounts a ON t."accountId" = a.id JOIN customers c ON a."customerId" = c.id`;
      if (bankId) {
        txnWhere.push(`c."bankId" = $${txnParams.length + 1}`);
        txnParams.push(bankId);
      }
      if (branchId) {
        txnWhere.push(`c."branchId" = $${txnParams.length + 1}`);
        txnParams.push(branchId);
      }
    }

    const netRows = await this.dataSource.query(
      `SELECT t.type, COALESCE(SUM(t.amount), 0) as total
       FROM transactions t ${joinClause}
       WHERE ${txnWhere.join(' AND ')}
       GROUP BY t.type`,
      txnParams,
    );

    let creditInPeriod = 0,
      debitInPeriod = 0;
    for (const r of netRows) {
      if (r.type === 'CREDIT') creditInPeriod = +r.total;
      if (r.type === 'DEBIT') debitInPeriod = +r.total;
    }
    const closingBalance = +closing.total;
    const netChange = creditInPeriod - debitInPeriod;
    const openingBalance = closingBalance - netChange;

    return {
      openingBalance,
      closingBalance,
      creditInPeriod,
      debitInPeriod,
      netChange,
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
        `SELECT COUNT(*) as count FROM banks WHERE "isActive" = true`,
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
    return {
      scope: 'PLATFORM_OWNER',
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
        `SELECT COUNT(*) as count FROM accounts a JOIN customers c ON a."customerId" = c.id WHERE c."bankId" = $1`,
        [bankId],
      ),
      this.dataSource.query(
        `SELECT status, COUNT(*) as count FROM loan_applications WHERE "bankId" = $1 GROUP BY status`,
        [bankId],
      ),
      this.dataSource.query(
        `SELECT br.id, br.name,
          (SELECT COUNT(*) FROM customers c WHERE c."branchId" = br.id AND c.is_active) as customers,
          (SELECT COUNT(*) FROM loan_applications l WHERE l."branchId" = br.id) as loans
         FROM branches br WHERE br."bankId" = $1 AND br."isActive" = true ORDER BY customers DESC LIMIT 8`,
        [bankId],
      ),
      // Scoped to is_active = true to match totalCustomers above — same reasoning as the platform-scope query.
      this.dataSource.query(
        `SELECT "kycStatus", COUNT(*) as count FROM customers WHERE "bankId" = $1 AND is_active = true GROUP BY "kycStatus"`,
        [bankId],
      ),
      this.dataSource.query(
        `SELECT a."accountType", COUNT(*) as count FROM accounts a JOIN customers c ON a."customerId" = c.id WHERE c."bankId" = $1 GROUP BY a."accountType" ORDER BY count DESC`,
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
        `SELECT COUNT(*) as count FROM accounts a JOIN customers c ON a."customerId" = c.id WHERE c."branchId" = $1`,
        [branchId],
      ),
      this.dataSource.query(
        `SELECT COUNT(*) as count FROM loan_applications WHERE "bankId" = $1 AND "branchId" = $2`,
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
        `SELECT a."accountType", COUNT(*) as count FROM accounts a JOIN customers c ON a."customerId" = c.id WHERE c."branchId" = $1 GROUP BY a."accountType" ORDER BY count DESC`,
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
