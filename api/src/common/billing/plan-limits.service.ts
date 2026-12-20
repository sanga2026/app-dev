import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { CodedConflictException, CodedForbiddenException } from '../utils/coded-exception.util';

/**
 * The bank's plan limits for branches and users (docs/plans.md).
 *
 *  - includedBranches / includedUsers: covered by the plan price.
 *  - above that: each extra is charged every month (overagePricePer*), and a
 *    new branch above the included number also costs the plan's one-time
 *    branch setup fee, added to the bank's next bill.
 *  - maxBranches / maxUsers: the most allowed; beyond that the bank has to
 *    change plan first.
 *
 * Banks without a subscription (none yet, or platform-internal) are not
 * limited here; the onboarding flow always creates one.
 */
@Injectable()
export class PlanLimitsService {
  private readonly logger = new Logger(PlanLimitsService.name);
  constructor(private readonly dataSource: DataSource) {}

  /** The bank's plan terms and what it uses now. */
  async usage(bankId: string) {
    const [row] = await this.dataSource.query(
      `SELECT s.id, s."includedBranches", s."maxBranches", s."overagePricePerBranch"::float AS "branchPrice",
              COALESCE(s."branchSetupFee", 0)::float AS "branchSetupFee",
              s."includedUsers", s."maxUsers", s."overagePricePerUser"::float AS "userPrice",
              s."includedUsersPerBranch", s."maxUsersPerBranch",
              (SELECT COUNT(*)::int FROM users u WHERE u."bankId" = s."bankId" AND u.deleted_at IS NULL AND u."isActive" = true AND u."branchId" IS NULL) AS "bankUsersUsed",
              (SELECT COALESCE(MAX(c), 0)::int FROM (SELECT COUNT(*) c FROM users u WHERE u."bankId" = s."bankId" AND u.deleted_at IS NULL AND u."isActive" = true AND u."branchId" IS NOT NULL GROUP BY u."branchId") x) AS "busiestBranchUsers",
              s."onboardingFee"::float AS "onboardingFee", s."initialDepositCollectedAt",
              p.name AS "planName",
              (SELECT COUNT(*)::int FROM branches b WHERE b."bankId" = s."bankId" AND b.deleted_at IS NULL) AS "branchesUsed",
              (SELECT COUNT(*)::int FROM users u WHERE u."bankId" = s."bankId" AND u.deleted_at IS NULL AND u."isActive" = true) AS "usersUsed",
              (SELECT COALESCE(SUM(pay.amount), 0)::float FROM subscription_payments pay
                 WHERE pay."bankId" = s."bankId" AND pay."branchId" IS NULL AND pay."paymentType" = 'INITIAL_DEPOSIT' AND pay.deleted_at IS NULL) AS "depositPaid",
              (SELECT COALESCE(SUM((c->>'amount')::numeric), 0)::float FROM jsonb_array_elements(COALESCE(s."pendingCharges", '[]'::jsonb)) c) AS "chargesWaiting"
         FROM bank_subscriptions s LEFT JOIN subscription_plans p ON p.id = s."planId"
        WHERE s."bankId" = $1 AND s.deleted_at IS NULL AND s."convertedAt" IS NULL`, [bankId]);
    if (!row) return null;
    const n = (v: any) => (v === null || v === undefined ? null : Number(v));
    return {
      subscriptionId: row.id as string,
      planName: row.planName as string,
      branches: {
        used: Number(row.branchesUsed), included: Number(row.includedBranches ?? 0), max: n(row.maxBranches),
        pricePerMonth: Number(row.branchPrice ?? 0), setupFee: Number(row.branchSetupFee ?? 0),
      },
      users: {
        used: Number(row.usersUsed), included: Number(row.includedUsers ?? 0), max: n(row.maxUsers),
        pricePerMonth: Number(row.userPrice ?? 0),
        // By level (NULL per-branch = older single pool over all users).
        byLevel: row.includedUsersPerBranch !== null && row.includedUsersPerBranch !== undefined,
        bankUsed: Number(row.bankUsersUsed ?? 0),
        perBranch: n(row.includedUsersPerBranch),
        maxPerBranch: n(row.maxUsersPerBranch),
        busiestBranch: Number(row.busiestBranchUsers ?? 0),
        // Users the plan price covers right now: bank allowance + each branch's.
        allowance: row.includedUsersPerBranch !== null && row.includedUsersPerBranch !== undefined
          ? Number(row.includedUsers ?? 0) + Number(row.includedUsersPerBranch) * Number(row.branchesUsed)
          : Number(row.includedUsers ?? 0),
      },
      deposit: {
        amount: n(row.onboardingFee), paid: Number(row.depositPaid ?? 0), collected: !!row.initialDepositCollectedAt,
      },
      chargesWaiting: Number(row.chargesWaiting ?? 0),
    };
  }

  /** What adding one more branch would mean: allowed?, and the charges. */
  async branchQuote(bankId: string) {
    const u = await this.usage(bankId);
    if (!u) return null;
    const next = u.branches.used + 1;
    const atMax = u.branches.max !== null && u.branches.used >= u.branches.max;
    const extra = next > u.branches.included;
    // The first branch (head office) is covered by the onboarding deposit:
    // no setup fee and nothing to accept for it.
    const firstBranch = next === 1;
    const setupFee = extra && !firstBranch ? u.branches.setupFee : 0;
    const monthly = extra ? u.branches.pricePerMonth : 0;
    return {
      ...u,
      next,
      allowed: !atMax,
      extra,
      setupFee,
      monthly,
      needsConsent: extra && !firstBranch && (setupFee > 0 || monthly > 0),
    };
  }

  /**
   * Before creating a branch. Refuses beyond the plan's maximum; above the
   * included number with a charge, requires `accepted` (the screen shows
   * the charges and the bank ticks to accept them).
   */
  async assertBranchAllowed(bankId: string, accepted: boolean) {
    const q = await this.branchQuote(bankId);
    if (!q) return null;
    if (!q.allowed) {
      throw new CodedForbiddenException('PLAN.BRANCH_LIMIT',
        `Your plan ${q.planName} allows up to ${q.branches.max} branches. Change plan to open more.`,
        { plan: q.planName, max: q.branches.max ?? 0 });
    }
    if (q.needsConsent && !accepted) {
      throw new CodedConflictException('PLAN.BRANCH_CHARGES_CONFIRM',
        `This branch is above the ${q.branches.included} included in your plan. It costs ₹${q.setupFee} once (on your next bill) and ₹${q.monthly} a month. Please accept the charges to continue.`,
        { included: q.branches.included, setupFee: q.setupFee, monthly: q.monthly });
    }
    return q;
  }

  /** After the branch is saved: its one-time setup fee goes on the next bill. */
  async recordBranchSetup(bankId: string, quote: Awaited<ReturnType<PlanLimitsService['branchQuote']>>, branch: { id: string; name: string }, userId: string | null) {
    if (!quote || !quote.extra || !(quote.setupFee > 0)) return;
    const charge = { code: 'BRANCH_SETUP', amount: quote.setupFee, branchId: branch.id, branchName: branch.name, at: new Date().toISOString(), byUserId: userId };
    await this.dataSource.query(
      `UPDATE bank_subscriptions SET "pendingCharges" = COALESCE("pendingCharges", '[]'::jsonb) || $2::jsonb WHERE id = $1`,
      [quote.subscriptionId, JSON.stringify([charge])]);
    this.logger.log(`[BRANCH_SETUP_FEE] bank ${bankId} branch ${branch.name} ₹${quote.setupFee} added to the next bill`);
  }

  /**
   * Before adding or re-activating a user: refuse beyond the plan's maximum.
   * By level: a head-office user counts against "most bank-level users", a
   * branch user against "most users per branch". Older single pool: all
   * active users against "most users".
   */
  async assertUserAllowed(bankId: string | null | undefined, branchId?: string | null) {
    if (!bankId) return;
    const u = await this.usage(bankId);
    if (!u) {
      // Plans per branch (docs/plans.md): a branch's users against its own
      // plan's "most users per branch"; head office is not limited.
      if (!branchId) return;
      const [b] = await this.dataSource.query(
        `SELECT s."maxUsersPerBranch" AS max, p.name AS plan,
                (SELECT COUNT(*)::int FROM users x WHERE x."branchId" = s."branchId" AND x.deleted_at IS NULL AND x."isActive" = true) AS used
           FROM branch_subscriptions s LEFT JOIN subscription_plans p ON p.id = s."planId"
          WHERE s."branchId" = $1 AND s.deleted_at IS NULL`, [branchId]);
      if (b && b.max !== null && b.max !== undefined && Number(b.used) >= Number(b.max)) {
        throw new CodedForbiddenException('PLAN.BRANCH_USER_LIMIT',
          `This branch's plan ${b.plan ?? ''} allows up to ${b.max} users. Switch off a user you no longer need, or change the branch's plan.`,
          { plan: b.plan ?? '', max: Number(b.max) });
      }
      return;
    }
    if (!u.users.byLevel) {
      if (u.users.max !== null && u.users.used >= u.users.max) {
        throw new CodedForbiddenException('PLAN.USER_LIMIT',
          `Your plan ${u.planName} allows up to ${u.users.max} active users. Switch off a user you no longer need, or change plan.`,
          { plan: u.planName, max: u.users.max });
      }
      return;
    }
    if (!branchId) {
      if (u.users.max !== null && u.users.bankUsed >= u.users.max) {
        throw new CodedForbiddenException('PLAN.BANK_USER_LIMIT',
          `Your plan ${u.planName} allows up to ${u.users.max} head-office users. Switch off one you no longer need, or change plan.`,
          { plan: u.planName, max: u.users.max });
      }
      return;
    }
    if (u.users.maxPerBranch === null) return;
    const [{ n: inBranch }] = await this.dataSource.query(
      `SELECT COUNT(*)::int AS n FROM users WHERE "branchId" = $1 AND deleted_at IS NULL AND "isActive" = true`, [branchId]);
    if (Number(inBranch) >= u.users.maxPerBranch) {
      throw new CodedForbiddenException('PLAN.BRANCH_USER_LIMIT',
        `Your plan ${u.planName} allows up to ${u.users.maxPerBranch} users in each branch. Switch off one you no longer need in this branch, or change plan.`,
        { plan: u.planName, max: u.users.maxPerBranch });
    }
  }
}
