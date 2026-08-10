import {
  Injectable,
  Logger,
  NotFoundException,
  HttpException,
  InternalServerErrorException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import {
  BankSubscriptionEntity,
  BillingCycle,
} from './entities/bank-subscription.entity';
import { SubscriptionPlanEntity } from './entities/subscription-plan.entity';
import { UsageLogEntity } from './entities/usage-log.entity';
import { BankEntity } from './entities/bank.entity';
import { BranchEntity } from '../branches/entities/branch.entity';
import { UserEntity } from '../users/entities/user.entity';
import {
  ApiCallTier,
  classifyAction,
} from './constants/api-call-tiers.constant';
import { PromotionsService } from './promotion.service';
import { PromotionDiscountType } from './entities/promotion.entity';
import { getErrorMessage } from '../../common/utils/error-handler.util';

const BILLING_CYCLE_MONTHS: Record<BillingCycle, number> = {
  [BillingCycle.MONTHLY]: 1,
  [BillingCycle.QUARTERLY]: 3,
  [BillingCycle.ANNUAL]: 12,
};

/** Shared by both this service (setting the first due date) and
 * BillingReminderService (rolling it forward once the DUE_TODAY reminder
 * fires) — kept as one exported function so the two never drift apart on
 * how "a cycle" is measured. */
export function addBillingCycleMonths(from: Date, cycle: BillingCycle): Date {
  const next = new Date(from);
  next.setMonth(next.getMonth() + BILLING_CYCLE_MONTHS[cycle]);
  return next;
}

export interface UsageCounts {
  branches: number;
  users: number;
  reads: number;
  writes: number;
  workflowActions: number;
}

export interface UsageBreakdownRow {
  resource: string;
  action: string;
  tier: ApiCallTier;
  count: number;
}

export interface BranchUsageRow {
  branchId: string | null;
  branchName: string | null;
  reads: number;
  writes: number;
  workflowActions: number;
  total: number;
  // Estimated share of this cycle's usage-tier overage attributable to this
  // branch — see getUsageByBranch()'s doc comment for how it's apportioned.
  // Always 0 for a bank with no overage yet (all usage still within cap).
  estimatedCost: number;
}

export interface UsageTrendPoint {
  date: string; // 'YYYY-MM-DD'
  reads: number;
  writes: number;
  workflowActions: number;
}

export interface BillingProgress {
  chargedSoFar: number;
  projectedTotal: number;
  pendingAdditional: number;
  cycleStart: Date;
  cycleEnd: Date;
  daysElapsed: number;
  daysTotal: number;
  percentElapsed: number;
}

export interface PlatformBankBillingRow {
  bankId: string;
  bankName: string;
  isActive: boolean;
  hasSubscription: boolean;
  planName: string | null;
  planCode: string | null;
  billingCycle: BillingCycle | null;
  chargedSoFar: number;
  projectedTotal: number;
  usage: UsageCounts;
}

export interface PlatformBillingOverview {
  // Platform-wide totals — always computed over EVERY bank regardless of
  // search/pagination, so the KPI cards never shift as the admin searches
  // or scrolls (matches how every other list page's summary tiles work).
  totalBanks: number;
  banksWithSubscription: number;
  totalChargedSoFar: number;
  totalProjectedRevenue: number;
  // The current page of the (optionally search-filtered) per-bank table.
  banks: PlatformBankBillingRow[];
  // How many banks match the current search (before pagination) — what
  // app-record-count's "X of Y" should show, distinct from totalBanks.
  filteredTotal: number;
}

/**
 * BANK SUBSCRIPTION (BILLING) SERVICE
 *
 * Owns the pricing/plan side of a bank's lifecycle — kept separate from
 * BanksService so that "what does this tenant's institutional profile
 * look like" and "what are we charging this tenant" remain independently
 * testable and independently permission-gated (see BanksController: plan
 * changes require the caller to be a platform user, never the tenant's
 * own Bank Admin — a tenant should never be able to grant itself a
 * cheaper bill or unlock caps it hasn't paid for).
 */
@Injectable()
export class BankSubscriptionService {
  private readonly logger = new Logger(BankSubscriptionService.name);

  constructor(
    @InjectRepository(BankSubscriptionEntity)
    private readonly subscriptionRepo: Repository<BankSubscriptionEntity>,
    @InjectRepository(SubscriptionPlanEntity)
    private readonly planRepo: Repository<SubscriptionPlanEntity>,
    @InjectRepository(UsageLogEntity)
    private readonly usageLogRepo: Repository<UsageLogEntity>,
    @InjectRepository(BranchEntity)
    private readonly branchRepo: Repository<BranchEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    @InjectRepository(BankEntity)
    private readonly bankRepo: Repository<BankEntity>,
    private readonly promotionsService: PromotionsService,
  ) {}

  private async assertActivePlan(
    planId: string,
  ): Promise<SubscriptionPlanEntity> {
    const plan = await this.planRepo.findOne({ where: { id: planId } });
    if (!plan) throw new NotFoundException('Subscription plan not found.');
    if (!plan.isActive)
      throw new BadRequestException(
        `Plan '${plan.name}' has been retired and is no longer available for new subscriptions.`,
      );
    return plan;
  }

  /**
   * Resolves and snapshots a promotion for a given plan+cycle — shared by
   * createForBank(), changePlan(), AND BillingReminderService's cycle
   * rollover (see that service — it re-resolves fresh on every renewal
   * rather than carrying the old snapshot forward, since a promotion's
   * validity window may have lapsed since the last cycle started, or a
   * better one may since have started). Returns the fields to spread onto
   * the subscription row; `discountAmount` of 0 with all-null promo fields
   * when nothing applies (the common case for a plan/cycle with no active
   * promotion).
   *
   * Takes `{ basePriceMonthly }` rather than a full SubscriptionPlanEntity
   * so it works equally at subscribe time (a live catalog plan) and at
   * renewal time (the subscription's OWN already-snapshotted base price —
   * renewal never re-reads the catalog, only re-picks the discount).
   */
  public async resolvePromotionSnapshot(
    plan: { basePriceMonthly: number },
    billingCycle: BillingCycle,
    promoCode?: string | null,
  ) {
    const months = BILLING_CYCLE_MONTHS[billingCycle];
    const cycleBase = Number(plan.basePriceMonthly) * months;
    const promotion = await this.promotionsService.resolveForSubscribe(
      billingCycle,
      cycleBase,
      promoCode,
    );
    if (!promotion) {
      return {
        promotionId: null,
        promotionCode: null,
        promotionName: null,
        promotionDiscountAmount: 0,
      };
    }
    const rawAmount =
      promotion.discountType === PromotionDiscountType.PERCENTAGE
        ? cycleBase * (Number(promotion.discountValue) / 100)
        : Number(promotion.discountValue);
    return {
      promotionId: promotion.id,
      promotionCode: promotion.code,
      promotionName: promotion.name,
      promotionDiscountAmount:
        Math.round(Math.min(rawAmount, cycleBase) * 100) / 100,
    };
  }

  /**
   * Called once, from BanksService.onboardTenant(), immediately after the
   * bank row is saved. Snapshots the catalog's current terms for the
   * chosen plan onto a dedicated row — see BankSubscriptionEntity's class
   * comment for why this is a snapshot rather than a live FK to the
   * catalog.
   */
  async createForBank(
    bankId: string,
    planId: string,
    billingCycle: BillingCycle,
    requesterId: string,
    promoCode?: string | null,
  ): Promise<BankSubscriptionEntity> {
    const plan = await this.assertActivePlan(planId);
    const subscribedAt = new Date();
    const promotionSnapshot = await this.resolvePromotionSnapshot(
      plan,
      billingCycle,
      promoCode,
    );
    const subscription = this.subscriptionRepo.create({
      bankId,
      planId: plan.id,
      billingCycle,
      ...this.snapshotFields(plan),
      ...promotionSnapshot,
      subscribedAt,
      nextBillingDate: addBillingCycleMonths(subscribedAt, billingCycle),
      lastReminderStage: null,
      lastReminderSentAt: null,
      createdBy: requesterId,
      updatedBy: requesterId,
    });
    return this.subscriptionRepo.save(subscription);
  }

  private snapshotFields(plan: SubscriptionPlanEntity) {
    return {
      billingModel: plan.billingModel,
      basePriceMonthly: plan.basePriceMonthly,
      includedBranches: plan.includedBranches,
      includedUsers: plan.includedUsers,
      includedConcurrentSessions: plan.includedConcurrentSessions,
      includedReadsPerMonth: plan.includedReadsPerMonth,
      includedWritesPerMonth: plan.includedWritesPerMonth,
      includedWorkflowActionsPerMonth: plan.includedWorkflowActionsPerMonth,
      overagePricePerBranch: plan.overagePricePerBranch,
      overagePricePerUser: plan.overagePricePerUser,
      overagePricePerRead: plan.overagePricePerRead,
      overagePricePerWrite: plan.overagePricePerWrite,
      overagePricePerWorkflowAction: plan.overagePricePerWorkflowAction,
    };
  }

  /**
   * Returns the bank's current subscription terms alongside its LIVE usage
   * — this calendar month's Read/Write/Workflow-action call counts, queried
   * fresh every call straight off usage_logs, never cached — and the
   * resulting estimated charge for the current billing cycle. This is the
   * single source of truth the frontend's Subscription tab renders.
   */
  async getForBank(bankId: string) {
    try {
      const subscription = await this.subscriptionRepo.findOne({
        where: { bankId },
        relations: ['plan', 'creator', 'updater'],
      });
      if (!subscription) {
        throw new NotFoundException(
          'No subscription record found for this bank. It may predate the subscription feature or was onboarded via the raw /banks create path.',
        );
      }

      const usage = await this.getCurrentMonthUsage(bankId);
      const charge = this.calculateCharge(subscription, usage);

      return { success: true, data: { subscription, usage, charge } };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(
        `[SUBSCRIPTION_FETCH_ERROR]: ${getErrorMessage(error)}`,
      );
      throw new InternalServerErrorException(
        'Failed to load subscription details.',
      );
    }
  }

  private monthStart(): Date {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  }

  /**
   * Read/Write/Workflow-action counts for the CURRENT calendar month
   * (month-to-date, not a rolling 30 days), summed straight from
   * usage_logs — every request UsageMeterInterceptor logged, across every
   * resource, bucketed into one of the 3 pricing tiers by classifyAction().
   * This is what makes "every feature is metered" literally true: nothing
   * here needs updating when a new resource/controller is added, unlike
   * the old per-feature counters this replaced.
   */
  private async getCurrentMonthUsage(bankId: string): Promise<UsageCounts> {
    const monthStart = this.monthStart();

    const [branches, users, tierCounts] = await Promise.all([
      this.branchRepo.count({ where: { bankId } }),
      this.userRepo.count({ where: { bankId } }),
      this.usageLogRepo
        .createQueryBuilder('u')
        .select('u.action', 'action')
        .addSelect('COUNT(*)', 'count')
        .where('u.bankId = :bankId', { bankId })
        .andWhere('u.createdAt >= :monthStart', { monthStart })
        .groupBy('u.action')
        .getRawMany<{ action: string; count: string }>(),
    ]);

    const tallies: Record<ApiCallTier, number> = {
      READ: 0,
      WRITE: 0,
      WORKFLOW: 0,
    };
    for (const row of tierCounts) {
      tallies[classifyAction(row.action)] += Number(row.count);
    }

    return {
      branches,
      users,
      reads: tallies.READ,
      writes: tallies.WRITE,
      workflowActions: tallies.WORKFLOW,
    };
  }

  /**
   * TRANSPARENCY REPORTING: full resource × action breakdown for a bank
   * (optionally scoped to one branch), current month by default. This is
   * what the Subscription tab's "usage by feature" view renders — it's
   * strictly more granular than what pricing actually uses (the 3 tiers),
   * by design: a bank should be able to see exactly how much of its bill
   * came from chat vs loans vs accounting, even though the PRICE only
   * cares about the read/write/workflow split.
   */
  async getUsageBreakdown(
    bankId: string,
    branchId?: string,
  ): Promise<UsageBreakdownRow[]> {
    const monthStart = this.monthStart();
    const query = this.usageLogRepo
      .createQueryBuilder('u')
      .select('u.resource', 'resource')
      .addSelect('u.action', 'action')
      .addSelect('COUNT(*)', 'count')
      .where('u.bankId = :bankId', { bankId })
      .andWhere('u.createdAt >= :monthStart', { monthStart });
    if (branchId) query.andWhere('u.branchId = :branchId', { branchId });
    query.groupBy('u.resource').addGroupBy('u.action').orderBy('count', 'DESC');

    const rows = await query.getRawMany<{
      resource: string;
      action: string;
      count: string;
    }>();
    return rows.map((r) => ({
      resource: r.resource,
      action: r.action,
      tier: classifyAction(r.action),
      count: Number(r.count),
    }));
  }

  /**
   * BANK-LEVEL DRILL-DOWN: per-branch usage totals this month, so a Bank
   * Admin can see which of their branches is actually driving the bill
   * (e.g. "Koramangala branch alone is 40% of our workflow-action usage").
   * Calls with no branchId (bank-level staff — no branch context) are
   * grouped under a null-branch row, labeled on the frontend rather than
   * dropped, since they're still billable usage.
   *
   * Also attaches an `estimatedCost` per branch — this cycle's usage-tier
   * overage (reads/writes/workflow only; branch/user overage is a
   * headcount metric, not attributable to per-branch call activity)
   * apportioned by each branch's own weighted call value (using the same
   * per-call overage rates the bank is actually charged, not raw call
   * counts — a workflow-action call costs far more than a read, so a
   * branch heavy on approvals is attributed more cost than one heavy on
   * reads even at equal call volume). This is a transparency ESTIMATE, not
   * a real per-branch invoice line: overage is billed at the BANK level
   * against the bank's shared caps, no branch has its own cap.
   */
  async getUsageByBranch(bankId: string): Promise<BranchUsageRow[]> {
    const monthStart = this.monthStart();
    const rows = await this.usageLogRepo
      .createQueryBuilder('u')
      .select('u.branchId', 'branchId')
      .addSelect('u.action', 'action')
      .addSelect('COUNT(*)', 'count')
      .where('u.bankId = :bankId', { bankId })
      .andWhere('u.createdAt >= :monthStart', { monthStart })
      .groupBy('u.branchId')
      .addGroupBy('u.action')
      .getRawMany<{ branchId: string | null; action: string; count: string }>();

    const branchIds = [
      ...new Set(
        rows.map((r) => r.branchId).filter((id): id is string => !!id),
      ),
    ];
    const branches = branchIds.length
      ? await this.branchRepo.find({
          where: branchIds.map((id) => ({ id })),
          select: ['id', 'name'],
        })
      : [];
    const branchNameById = new Map(branches.map((b) => [b.id, b.name]));

    const byBranch = new Map<string, BranchUsageRow>();
    for (const row of rows) {
      const key = row.branchId ?? '__none__';
      if (!byBranch.has(key)) {
        byBranch.set(key, {
          branchId: row.branchId,
          branchName: row.branchId
            ? (branchNameById.get(row.branchId) ?? 'Unknown branch')
            : null,
          reads: 0,
          writes: 0,
          workflowActions: 0,
          total: 0,
          estimatedCost: 0,
        });
      }
      const entry = byBranch.get(key)!;
      const count = Number(row.count);
      const tier = classifyAction(row.action);
      if (tier === 'READ') entry.reads += count;
      else if (tier === 'WRITE') entry.writes += count;
      else entry.workflowActions += count;
      entry.total += count;
    }

    const subscription = await this.subscriptionRepo.findOne({
      where: { bankId },
    });
    if (subscription) {
      const usage = await this.getCurrentMonthUsage(bankId);
      const overageFor = (used: number, included: number, unitPrice: number) =>
        Math.max(0, used - included) * Number(unitPrice);
      const bankUsageOverage =
        overageFor(
          usage.reads,
          subscription.includedReadsPerMonth,
          subscription.overagePricePerRead,
        ) +
        overageFor(
          usage.writes,
          subscription.includedWritesPerMonth,
          subscription.overagePricePerWrite,
        ) +
        overageFor(
          usage.workflowActions,
          subscription.includedWorkflowActionsPerMonth,
          subscription.overagePricePerWorkflowAction,
        );

      const branchValue = (row: BranchUsageRow) =>
        row.reads * Number(subscription.overagePricePerRead) +
        row.writes * Number(subscription.overagePricePerWrite) +
        row.workflowActions *
          Number(subscription.overagePricePerWorkflowAction);
      const totalValue = [...byBranch.values()].reduce(
        (sum, r) => sum + branchValue(r),
        0,
      );

      if (bankUsageOverage > 0 && totalValue > 0) {
        for (const row of byBranch.values()) {
          row.estimatedCost =
            Math.round(
              bankUsageOverage * (branchValue(row) / totalValue) * 100,
            ) / 100;
        }
      }
    }

    return [...byBranch.values()].sort((a, b) => b.total - a.total);
  }

  /**
   * Daily call-volume series (Reads/Writes/Workflow) for the last `days`
   * days, dense-filled so a day with zero activity still appears as a
   * 0-valued point rather than a gap — powers the usage trend chart.
   * Deliberately NOT a "cost per day" series: overage is only meaningful
   * once CUMULATIVE monthly usage crosses a cap, so a daily $ breakdown
   * would misleadingly imply overage accrues evenly day-to-day. Call
   * volume trends are still genuinely useful for spotting spikes/patterns,
   * and the $ framing stays where it's actually correct: the cycle-level
   * KPI cards (see getBillingProgress()).
   */
  async getUsageTrend(
    bankId: string,
    days: number,
    branchId?: string,
  ): Promise<UsageTrendPoint[]> {
    const since = new Date();
    since.setDate(since.getDate() - (days - 1));
    since.setHours(0, 0, 0, 0);

    const query = this.usageLogRepo
      .createQueryBuilder('u')
      .select('DATE(u."createdAt")', 'day')
      .addSelect('u.action', 'action')
      .addSelect('COUNT(*)', 'count')
      .where('u.bankId = :bankId', { bankId })
      .andWhere('u.createdAt >= :since', { since });
    if (branchId) query.andWhere('u.branchId = :branchId', { branchId });
    query
      .groupBy('DATE(u."createdAt")')
      .addGroupBy('u.action')
      .orderBy('DATE(u."createdAt")', 'ASC');

    const rows = await query.getRawMany<{
      day: string;
      action: string;
      count: string;
    }>();

    const byDay = new Map<
      string,
      { reads: number; writes: number; workflowActions: number }
    >();
    for (const row of rows) {
      const key =
        typeof row.day === 'string'
          ? row.day.slice(0, 10)
          : new Date(row.day).toISOString().slice(0, 10);
      if (!byDay.has(key))
        byDay.set(key, { reads: 0, writes: 0, workflowActions: 0 });
      const entry = byDay.get(key)!;
      const tier = classifyAction(row.action);
      const count = Number(row.count);
      if (tier === 'READ') entry.reads += count;
      else if (tier === 'WRITE') entry.writes += count;
      else entry.workflowActions += count;
    }

    const series: UsageTrendPoint[] = [];
    const cursor = new Date(since);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    while (cursor <= today) {
      const key = cursor.toISOString().slice(0, 10);
      const entry = byDay.get(key) ?? {
        reads: 0,
        writes: 0,
        workflowActions: 0,
      };
      series.push({ date: key, ...entry });
      cursor.setDate(cursor.getDate() + 1);
    }
    return series;
  }

  /**
   * "How much have we actually accrued this cycle vs. what will the full
   * cycle likely cost" — the monetary counterpart to the usage-vs-cap
   * progress bars. `chargedSoFar` is the base fee (owed regardless of
   * usage timing, so counted in full from day 1) plus overage from ACTUAL
   * usage-to-date, unprojected. `projectedTotal` reuses calculateCharge()'s
   * existing cycle-length projection. `pendingAdditional` is the gap
   * between them — for a MONTHLY cycle this is always ~0 (no projection
   * multiplier applies when cycleMonths=1, so "so far" already IS "the
   * cycle total"); for QUARTERLY/ANNUAL it's the forecasted remainder
   * still expected to accrue before the cycle closes.
   */
  async getBillingProgress(bankId: string): Promise<BillingProgress> {
    const subscription = await this.subscriptionRepo.findOne({
      where: { bankId },
    });
    if (!subscription) {
      throw new NotFoundException(
        'No subscription record found for this bank.',
      );
    }
    const usage = await this.getCurrentMonthUsage(bankId);
    const charge = this.calculateCharge(subscription, usage);
    const months = BILLING_CYCLE_MONTHS[subscription.billingCycle];

    const chargedSoFar = this.computeChargedSoFar(subscription, usage);
    const projectedTotal = charge.total;
    const pendingAdditional = Math.max(0, projectedTotal - chargedSoFar);

    const cycleEnd = subscription.nextBillingDate;
    const cycleStart = new Date(cycleEnd);
    cycleStart.setMonth(cycleStart.getMonth() - months);

    const now = new Date();
    const dayMs = 24 * 60 * 60 * 1000;
    const daysTotal = Math.max(
      1,
      Math.round((cycleEnd.getTime() - cycleStart.getTime()) / dayMs),
    );
    const daysElapsed = Math.min(
      daysTotal,
      Math.max(0, Math.round((now.getTime() - cycleStart.getTime()) / dayMs)),
    );

    return {
      chargedSoFar: Math.round(chargedSoFar * 100) / 100,
      projectedTotal: Math.round(projectedTotal * 100) / 100,
      pendingAdditional: Math.round(pendingAdditional * 100) / 100,
      cycleStart,
      cycleEnd,
      daysElapsed,
      daysTotal,
      percentElapsed: Math.min(
        100,
        Math.round((daysElapsed / daysTotal) * 100),
      ),
    };
  }

  /**
   * "So far" half of getBillingProgress()'s chargedSoFar/projectedTotal
   * split — the base fee (owed in full from day 1 regardless of usage
   * timing) plus overage from ACTUAL usage-to-date, unprojected. Shared
   * with getPlatformBillingOverview() so the per-bank number on the
   * platform-wide overview always agrees with what that bank's own
   * Subscription tab shows — both read off the exact same formula.
   */
  private computeChargedSoFar(
    subscription: BankSubscriptionEntity,
    usage: UsageCounts,
  ): number {
    const charge = this.calculateCharge(subscription, usage);
    // charge.base already accounts for the snapshotted promotion discount
    // and is NOT usage-dependent, so it's identical whether "so far" or
    // "projected" — only the overage portion differs between the two.
    const overageFor = (used: number, included: number, unitPrice: number) =>
      Math.max(0, used - included) * Number(unitPrice);
    const branchUserOverage =
      overageFor(
        usage.branches,
        subscription.includedBranches,
        subscription.overagePricePerBranch,
      ) +
      overageFor(
        usage.users,
        subscription.includedUsers,
        subscription.overagePricePerUser,
      );
    const unprojectedUsageOverage =
      overageFor(
        usage.reads,
        subscription.includedReadsPerMonth,
        subscription.overagePricePerRead,
      ) +
      overageFor(
        usage.writes,
        subscription.includedWritesPerMonth,
        subscription.overagePricePerWrite,
      ) +
      overageFor(
        usage.workflowActions,
        subscription.includedWorkflowActionsPerMonth,
        subscription.overagePricePerWorkflowAction,
      );
    return charge.base + branchUserOverage + unprojectedUsageOverage;
  }

  /**
   * PLATFORM-WIDE ROLLUP: every bank's current plan, live usage, and
   * charged-so-far/projected figures in one call — powers the platform
   * Billing overview page (Super Admin/Support only, see
   * BanksController.getPlatformBillingOverview()'s isPlatformUser guard).
   *
   * Deliberately NOT a loop of getForBank()/getBillingProgress() per bank
   * (which would be N+4 queries for N banks) — instead 4 queries total
   * (all banks, all subscriptions+plans, branch counts grouped by bank,
   * user counts grouped by bank, usage-log tier counts grouped by bank)
   * and the per-bank charge math happens in memory off those maps. Banks
   * that predate the subscription feature (no row yet) are still listed,
   * flagged `hasSubscription: false`, so a platform owner can see the gap
   * rather than have them silently vanish from the report.
   */
  async getPlatformBillingOverview(
    limit = 20,
    offset = 0,
    search?: string,
  ): Promise<PlatformBillingOverview> {
    const monthStart = this.monthStart();

    const [banks, subscriptions, branchCounts, userCounts, tierCounts] =
      await Promise.all([
        this.bankRepo.find({ select: ['id', 'name', 'isActive'] }),
        this.subscriptionRepo.find({ relations: ['plan'] }),
        this.branchRepo
          .createQueryBuilder('b')
          .select('b.bankId', 'bankId')
          .addSelect('COUNT(*)', 'count')
          .groupBy('b.bankId')
          .getRawMany<{ bankId: string; count: string }>(),
        this.userRepo
          .createQueryBuilder('u')
          .select('u.bankId', 'bankId')
          .addSelect('COUNT(*)', 'count')
          .where('u.bankId IS NOT NULL')
          .groupBy('u.bankId')
          .getRawMany<{ bankId: string; count: string }>(),
        this.usageLogRepo
          .createQueryBuilder('u')
          .select('u.bankId', 'bankId')
          .addSelect('u.action', 'action')
          .addSelect('COUNT(*)', 'count')
          .where('u.bankId IS NOT NULL')
          .andWhere('u.createdAt >= :monthStart', { monthStart })
          .groupBy('u.bankId')
          .addGroupBy('u.action')
          .getRawMany<{ bankId: string; action: string; count: string }>(),
      ]);

    const branchCountByBank = new Map(
      branchCounts.map((r) => [r.bankId, Number(r.count)]),
    );
    const userCountByBank = new Map(
      userCounts.map((r) => [r.bankId, Number(r.count)]),
    );

    const usageTiersByBank = new Map<
      string,
      { reads: number; writes: number; workflowActions: number }
    >();
    for (const row of tierCounts) {
      if (!usageTiersByBank.has(row.bankId))
        usageTiersByBank.set(row.bankId, {
          reads: 0,
          writes: 0,
          workflowActions: 0,
        });
      const entry = usageTiersByBank.get(row.bankId)!;
      const tier = classifyAction(row.action);
      const count = Number(row.count);
      if (tier === 'READ') entry.reads += count;
      else if (tier === 'WRITE') entry.writes += count;
      else entry.workflowActions += count;
    }

    const subscriptionByBank = new Map(subscriptions.map((s) => [s.bankId, s]));

    let totalChargedSoFar = 0;
    let totalProjectedRevenue = 0;
    let banksWithSubscription = 0;

    const rows: PlatformBankBillingRow[] = banks.map((bank) => {
      const tiers = usageTiersByBank.get(bank.id) ?? {
        reads: 0,
        writes: 0,
        workflowActions: 0,
      };
      const usage: UsageCounts = {
        branches: branchCountByBank.get(bank.id) ?? 0,
        users: userCountByBank.get(bank.id) ?? 0,
        reads: tiers.reads,
        writes: tiers.writes,
        workflowActions: tiers.workflowActions,
      };

      const subscription = subscriptionByBank.get(bank.id);
      if (!subscription) {
        return {
          bankId: bank.id,
          bankName: bank.name,
          isActive: bank.isActive,
          hasSubscription: false,
          planName: null,
          planCode: null,
          billingCycle: null,
          chargedSoFar: 0,
          projectedTotal: 0,
          usage,
        };
      }

      banksWithSubscription++;
      const charge = this.calculateCharge(subscription, usage);
      const chargedSoFar =
        Math.round(this.computeChargedSoFar(subscription, usage) * 100) / 100;
      totalChargedSoFar += chargedSoFar;
      totalProjectedRevenue += charge.total;

      return {
        bankId: bank.id,
        bankName: bank.name,
        isActive: bank.isActive,
        hasSubscription: true,
        planName: subscription.plan?.name ?? null,
        planCode: subscription.plan?.code ?? null,
        billingCycle: subscription.billingCycle,
        chargedSoFar,
        projectedTotal: charge.total,
        usage,
      };
    });

    rows.sort((a, b) => b.projectedTotal - a.projectedTotal);

    // Search narrows the TABLE only — the KPI cards above stay platform-
    // wide (computed over `rows`/`banks` before this filter), matching how
    // search behaves on every other list page in the app.
    const q = search?.trim().toLowerCase();
    const filteredRows = q
      ? rows.filter(
          (r) =>
            r.bankName.toLowerCase().includes(q) ||
            (r.planName ?? '').toLowerCase().includes(q),
        )
      : rows;

    return {
      totalBanks: banks.length,
      banksWithSubscription,
      totalChargedSoFar: Math.round(totalChargedSoFar * 100) / 100,
      totalProjectedRevenue: Math.round(totalProjectedRevenue * 100) / 100,
      banks: filteredRows.slice(offset, offset + limit),
      filteredTotal: filteredRows.length,
    };
  }

  /**
   * Upgrades/downgrades a bank onto a different plan — or, for a bank that
   * predates the subscription feature (onboarded before this table
   * existed, so it has no row yet), assigns it one for the first time.
   * Either way re-snapshots pricing from the CURRENT catalog (so a plan
   * change always picks up today's terms for the new tier, unlike the
   * untouched original subscription which keeps its original terms until
   * changed) and lets the billing cycle be updated in the same call.
   */
  async changePlan(
    bankId: string,
    planId: string,
    billingCycle: BillingCycle | undefined,
    requesterId: string,
    promoCode?: string | null,
  ) {
    try {
      const plan = await this.assertActivePlan(planId);
      const existing = await this.subscriptionRepo.findOne({
        where: { bankId },
        relations: ['creator', 'updater'],
      });
      const subscription =
        existing ??
        this.subscriptionRepo.create({ bankId, createdBy: requesterId });
      const effectiveCycle =
        billingCycle ?? subscription.billingCycle ?? BillingCycle.MONTHLY;
      const subscribedAt = new Date();
      const promotionSnapshot = await this.resolvePromotionSnapshot(
        plan,
        effectiveCycle,
        promoCode,
      );

      Object.assign(subscription, {
        planId: plan.id,
        billingCycle: effectiveCycle,
        ...this.snapshotFields(plan),
        ...promotionSnapshot,
        subscribedAt,
        // Changing plan/cycle restarts the due-date clock and the
        // reminder sequence — the old cycle's countdown no longer applies
        // once the terms themselves changed.
        nextBillingDate: addBillingCycleMonths(subscribedAt, effectiveCycle),
        lastReminderStage: null,
        lastReminderSentAt: null,
        updatedBy: requesterId,
      });
      // Same relation-vs-scalar staleness as Banks/Branches (see
      // banks.service.ts/branches.service.ts) -- a stale `updater` relation
      // still attached from the findOne() above would otherwise win over
      // the updatedBy scalar just set.
      delete (subscription as any).updater;
      const saved = await this.subscriptionRepo.save(subscription);

      this.logger.log(
        `[SUBSCRIPTION_PLAN_CHANGED]: bank ${bankId} moved to plan ${plan.code} by ${requesterId}`,
      );

      return {
        success: true,
        message: `Subscription plan updated to ${plan.name}.`,
        data: saved,
      };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(
        `[SUBSCRIPTION_CHANGE_ERROR]: ${getErrorMessage(error)}`,
      );
      throw new InternalServerErrorException(
        'Failed to change subscription plan.',
      );
    }
  }

  /**
   * base tier fee (less the snapshotted promotion discount, see
   * promotionDiscountAmount / resolvePromotionSnapshot()) + per-unit
   * overage for whatever usage exceeds the tier's included caps, projected
   * across the cycle's month count.
   *
   * The overage projection is an ESTIMATE for quarterly/annual cycles: it
   * takes this month's actual metered overage and multiplies it by the
   * cycle length, rather than summing 3/12 months of real historical
   * snapshots (this app has no invoice/usage-history engine yet — that
   * would be a genuinely separate project: recurring invoice generation,
   * payment gateway integration, dunning). Branches/users don't need this
   * caveat since those are point-in-time counts, not monthly accumulations.
   */
  public calculateCharge(
    subscription: BankSubscriptionEntity,
    usage: UsageCounts,
  ) {
    const cycle = subscription.billingCycle;
    const months = BILLING_CYCLE_MONTHS[cycle];

    const cycleBaseBeforeDiscount =
      Number(subscription.basePriceMonthly) * months;
    const discountAmount = Math.min(
      Number(subscription.promotionDiscountAmount) || 0,
      cycleBaseBeforeDiscount,
    );
    const base = cycleBaseBeforeDiscount - discountAmount;

    const overageFor = (used: number, included: number, unitPrice: number) =>
      Math.max(0, used - included) * Number(unitPrice);

    // Branch/user overage is a point-in-time snapshot (doesn't accumulate
    // monthly), so it's charged once per cycle, not multiplied by months.
    const branchUserOverage =
      overageFor(
        usage.branches,
        subscription.includedBranches,
        subscription.overagePricePerBranch,
      ) +
      overageFor(
        usage.users,
        subscription.includedUsers,
        subscription.overagePricePerUser,
      );

    // Read/Write/Workflow-action calls DO accumulate monthly, so for a
    // multi-month cycle this month's overage rate is projected across the
    // full cycle length (see method comment for why this is an estimate,
    // not a real historical sum).
    const monthlyUsageOverage =
      overageFor(
        usage.reads,
        subscription.includedReadsPerMonth,
        subscription.overagePricePerRead,
      ) +
      overageFor(
        usage.writes,
        subscription.includedWritesPerMonth,
        subscription.overagePricePerWrite,
      ) +
      overageFor(
        usage.workflowActions,
        subscription.includedWorkflowActionsPerMonth,
        subscription.overagePricePerWorkflowAction,
      );
    const projectedUsageOverage = monthlyUsageOverage * months;

    const totalOverage = branchUserOverage + projectedUsageOverage;

    return {
      base: Math.round(base * 100) / 100,
      overage: Math.round(totalOverage * 100) / 100,
      total: Math.round((base + totalOverage) * 100) / 100,
      cycleMonths: months,
      discountAmount: Math.round(discountAmount * 100) / 100,
      promotionCode: subscription.promotionCode,
      promotionName: subscription.promotionName,
      isEstimate: months > 1,
    };
  }
}
