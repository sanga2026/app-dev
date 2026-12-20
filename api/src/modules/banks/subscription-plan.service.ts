import { CodedBadRequestException } from '../../common/utils/coded-exception.util';
import { Injectable, Logger, HttpException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import {
  SubscriptionPlanEntity,
  BillingModel,
} from './entities/subscription-plan.entity';
import { BankSubscriptionEntity } from './entities/bank-subscription.entity';
import { planTerms } from './plan-terms.util';
import { CORE_PLAN_FEATURES, OPTIONAL_PLAN_FEATURES } from '../feature-access/constants/plan-features.constant';
import { CreateSubscriptionPlanDto } from './dto/create-subscription-plan.dto';
import { UpdateSubscriptionPlanDto } from './dto/update-subscription-plan.dto';
import { getErrorMessage } from '../../common/utils/error-handler.util';
import { codedMessage } from '../../common/utils/coded-message.util';
import {
  CodedNotFoundException,
  CodedConflictException,
  CodedInternalServerErrorException,
} from '../../common/utils/coded-exception.util';

// Stand-in for "no meaningful cap" on a CUSTOM plan — large enough that no
// realistic tenant ever crosses it (same convention PLATINUM already used
// for its own caps), rather than modeling a separate nullable "unlimited"
// flag that every consumer of these fields would have to special-case.
const UNLIMITED_CAP = 999_999_999;

/**
 * PLATFORM SUBSCRIPTION PLAN CATALOG SERVICE
 *
 * CRUD for the plan catalog itself (SubscriptionPlanEntity) — distinct
 * from BankSubscriptionService, which handles what a specific bank is
 * actually subscribed/billed against. Every route here is Platform-Owner-only
 * (see SubscriptionPlansController) since plan pricing is a platform
 * business decision, never a tenant-level concern.
 */
@Injectable()
export class SubscriptionPlansService {
  private readonly logger = new Logger(SubscriptionPlansService.name);

  constructor(
    @InjectRepository(SubscriptionPlanEntity)
    private readonly planRepo: Repository<SubscriptionPlanEntity>,
    @InjectRepository(BankSubscriptionEntity)
    private readonly subRepo: Repository<BankSubscriptionEntity>,
  ) {}

  /** Every feature a plan can include, for the plan editor. */
  features() {
    return { success: true, data: { core: CORE_PLAN_FEATURES, optional: OPTIONAL_PLAN_FEATURES } };
  }

  /**
   * Who uses a plan: every bank on it, joining it (planned change to it) or
   * leaving it (planned change away), with its standing, plus the branches
   * still on an old branch plan of their own. Counts per standing come back
   * with every page so the filter chips always show the totals.
   *
   * Standing, first match wins: STOPPED (bank switched off), SUSPENDED
   * (unpaid), OVERDUE (an unpaid bill past its due date), SETTING_UP (not
   * live yet), ACTIVE.
   */
  async subscribers(planId: string, opts: { status?: string; search?: string; page?: number; limit?: number }) {
    await this.findOne(planId);
    const page = Math.max(1, Number(opts.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(opts.limit) || 25));
    const standing = `CASE
        WHEN b."isActive" = false THEN 'STOPPED'
        WHEN b."suspendedForNonPaymentAt" IS NOT NULL THEN 'SUSPENDED'
        WHEN EXISTS (SELECT 1 FROM subscription_bills sb WHERE sb."bankId" = b.id AND sb."branchId" IS NULL
                      AND sb.deleted_at IS NULL AND sb."totalAmount" > sb."amountPaid"
                      AND GREATEST(sb."periodEnd" + make_interval(days => s."paymentTermsDays"),
                                   COALESCE(s."paymentExtendedUntil", sb."periodEnd")) < now()) THEN 'OVERDUE'
        WHEN b."deploymentStatus" <> 'ACTIVE' THEN 'SETTING_UP'
        ELSE 'ACTIVE' END`;
    const base = `
      FROM bank_subscriptions s
      JOIN banks b ON b.id = s."bankId" AND b.deleted_at IS NULL
      WHERE s.deleted_at IS NULL AND (s."planId"::text = $1 OR s."pendingTerms"->>'planId' = $1)`;
    const rows = await this.subRepo.query(`
      SELECT * FROM (
        SELECT b.id AS "bankId", b.name, b.city, b."hostingModel", ${standing} AS standing,
               CASE WHEN s."planId"::text = $1 AND COALESCE(s."pendingTerms"->>'planId', $1) <> $1 THEN 'LEAVING'
                    WHEN s."planId"::text <> $1 THEN 'JOINING' ELSE 'ON_PLAN' END AS relation,
               s."billingCycle", s."subscribedAt", s."nextBillingDate", s."pendingFrom",
               s."pendingTerms"->>'billingCycle' AS "pendingCycle",
               (SELECT p.name FROM subscription_plans p WHERE p.id::text = s."pendingTerms"->>'planId') AS "pendingPlanName",
               (SELECT p.name FROM subscription_plans p WHERE p.id = s."planId") AS "currentPlanName",
               (SELECT COALESCE(SUM(sb."totalAmount" - sb."amountPaid"), 0)::float FROM subscription_bills sb
                 WHERE sb."bankId" = b.id AND sb."branchId" IS NULL AND sb.deleted_at IS NULL AND sb."totalAmount" > sb."amountPaid") AS unpaid,
               (SELECT COUNT(*)::int FROM branches br WHERE br."bankId" = b.id AND br.deleted_at IS NULL) AS branches
        ${base}) x
      WHERE ($2::text IS NULL OR x.standing = $2 OR x.relation = $2)
        AND ($3::text IS NULL OR x.name ILIKE '%' || $3 || '%' OR x.city ILIKE '%' || $3 || '%')
      ORDER BY CASE x.standing WHEN 'OVERDUE' THEN 0 WHEN 'SUSPENDED' THEN 1 ELSE 2 END, x.name
      LIMIT $4 OFFSET $5`,
      [planId, opts.status || null, opts.search?.trim() || null, limit, (page - 1) * limit]);
    const counts = await this.subRepo.query(`
      SELECT x.standing, x.relation, COUNT(*)::int AS n FROM (
        SELECT ${standing} AS standing,
               CASE WHEN s."planId"::text = $1 AND COALESCE(s."pendingTerms"->>'planId', $1) <> $1 THEN 'LEAVING'
                    WHEN s."planId"::text <> $1 THEN 'JOINING' ELSE 'ON_PLAN' END AS relation
        ${base}) x GROUP BY 1, 2`, [planId]);
    const byStanding: Record<string, number> = { ACTIVE: 0, SETTING_UP: 0, OVERDUE: 0, SUSPENDED: 0, STOPPED: 0 };
    let joining = 0, leaving = 0, onPlan = 0;
    for (const c of counts) {
      if (c.relation === 'JOINING') joining += c.n;
      else { onPlan += c.n; byStanding[c.standing] = (byStanding[c.standing] ?? 0) + c.n; if (c.relation === 'LEAVING') leaving += c.n; }
    }
    const filtered = await this.subRepo.query(`
      SELECT COUNT(*)::int AS n FROM (
        SELECT b.name, b.city, ${standing} AS standing,
               CASE WHEN s."planId"::text = $1 AND COALESCE(s."pendingTerms"->>'planId', $1) <> $1 THEN 'LEAVING'
                    WHEN s."planId"::text <> $1 THEN 'JOINING' ELSE 'ON_PLAN' END AS relation
        ${base}) x
      WHERE ($2::text IS NULL OR x.standing = $2 OR x.relation = $2)
        AND ($3::text IS NULL OR x.name ILIKE '%' || $3 || '%' OR x.city ILIKE '%' || $3 || '%')`,
      [planId, opts.status || null, opts.search?.trim() || null]);
    const [legacy] = await this.subRepo.query(`
      SELECT COUNT(*)::int AS n,
             COUNT(*) FILTER (WHERE br."suspendedForNonPaymentAt" IS NOT NULL)::int AS suspended
        FROM branch_subscriptions bs JOIN branches br ON br.id = bs."branchId" AND br.deleted_at IS NULL
       WHERE bs."planId"::text = $1 AND bs.deleted_at IS NULL`, [planId]);
    return {
      success: true,
      data: {
        rows, page, limit, total: filtered[0]?.n ?? 0,
        counts: { onPlan, joining, leaving, ...byStanding },
        branchPlans: { total: legacy?.n ?? 0, suspended: legacy?.suspended ?? 0 },
      },
    };
  }

  /**
   * Forces the included-cap/overage fields to match what `billingModel`
   * actually means, regardless of what the client submitted — the create/
   * edit form adapts which fields it SHOWS per model for a clean UX, but
   * this is the real enforcement point (per this app's standing rule that
   * core logic must live in the API, not be trusted from the client).
   *  - PAY_AS_YOU_GO: every included cap is 0 — usage is billed from the
   *    first unit at the submitted overage rates.
   *  - CUSTOM: every included cap is "unlimited" and every overage rate is
   *    0 — the negotiated `basePriceMonthly` IS the whole charge, no
   *    metering applies at all.
   *  - TIERED: whatever the caller actually submitted.
   */
  /** The most allowed can't be below what the plan includes. */
  private assertLimits(p: { includedBranches?: number; maxBranches?: number | null; includedUsers?: number; maxUsers?: number | null }) {
    if (p.maxBranches != null && p.includedBranches != null && p.includedBranches < UNLIMITED_CAP && p.maxBranches < p.includedBranches) {
      throw new CodedBadRequestException('SUBSCRIPTION_PLANS.MAX_BELOW_INCLUDED',
        'The most branches allowed cannot be fewer than the branches included.');
    }
    if (p.maxUsers != null && p.includedUsers != null && p.includedUsers < UNLIMITED_CAP && p.maxUsers < p.includedUsers) {
      throw new CodedBadRequestException('SUBSCRIPTION_PLANS.MAX_BELOW_INCLUDED',
        'The most users allowed cannot be fewer than the users included.');
    }
  }

  private normalizeFields(
    dto: CreateSubscriptionPlanDto | UpdateSubscriptionPlanDto,
  ) {
    if (dto.billingModel === BillingModel.PAY_AS_YOU_GO) {
      return {
        ...dto,
        includedBranches: 0,
        includedUsers: 0,
        includedUsersPerBranch: 0,
        includedConcurrentSessions: 0,
        includedReadsPerMonth: 0,
        includedWritesPerMonth: 0,
        includedWorkflowActionsPerMonth: 0,
      };
    }
    if (dto.billingModel === BillingModel.CUSTOM) {
      // A fixed price still covers a set number of branches and users:
      // those (and their extra prices) stay as the platform set them, so a
      // fixed ₹20,000 a year plan doesn't cover any number of branches.
      return {
        ...dto,
        includedConcurrentSessions: UNLIMITED_CAP,
        includedReadsPerMonth: UNLIMITED_CAP,
        includedWritesPerMonth: UNLIMITED_CAP,
        includedWorkflowActionsPerMonth: UNLIMITED_CAP,
        overagePricePerRead: 0,
        overagePricePerWrite: 0,
        overagePricePerWorkflowAction: 0,
      };
    }
    return dto;
  }

  /**
   * `activeOnly` is what the bank onboarding wizard and the "Change Plan"
   * picker both pass — a retired plan should never be offered to a NEW
   * subscriber, even though it stays fully valid for any bank already
   * snapshotted onto it (see BankSubscriptionEntity's FK, onDelete:
   * RESTRICT — a plan in use can never be removed out from under a bank).
   */
  async findAll(activeOnly = false) {
    const where = activeOnly ? { isActive: true } : {};
    const plans = await this.planRepo.find({
      where,
      order: { sortOrder: 'ASC', basePriceMonthly: 'ASC' },
    });
    return { success: true, data: plans };
  }

  async findOne(id: string) {
    const plan = await this.planRepo.findOne({ where: { id } });
    if (!plan) throw new CodedNotFoundException('SUBSCRIPTION_PLANS.NOT_FOUND', 'Subscription plan not found.');
    return { success: true, data: plan };
  }

  async create(dto: CreateSubscriptionPlanDto, requesterId: string) {
    try {
      const existing = await this.planRepo.findOne({
        where: { code: dto.code },
      });
      if (existing) {
        throw new CodedConflictException(
          'SUBSCRIPTION_PLANS.CODE_ALREADY_EXISTS',
          `A plan with code '${dto.code}' already exists.`,
          { code: dto.code },
        );
      }

      const normalized = this.normalizeFields(dto);
      this.assertLimits(normalized as any);
      const plan = this.planRepo.create({
        onboardingFee: 0,
        branchSetupFee: 0,
        ...normalized,
        isActive: true,
        createdBy: requesterId,
        updatedBy: requesterId,
      });
      const saved = await this.planRepo.save(plan);

      this.logger.log(`[PLAN_CREATED]: ${saved.code} by ${requesterId}`);
      return {
        success: true,
        ...codedMessage('SUBSCRIPTION_PLANS.CREATED', `Plan '${saved.name}' created.`, { name: saved.name }),
        data: saved,
      };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(`[PLAN_CREATE_ERROR]: ${getErrorMessage(error)}`);
      throw new CodedInternalServerErrorException(
        'SUBSCRIPTION_PLANS.CREATE_FAILED',
        'Failed to create subscription plan.',
      );
    }
  }

  async update(
    id: string,
    dto: UpdateSubscriptionPlanDto,
    requesterId: string,
  ) {
    try {
      const result = await this.findOne(id);
      const plan = result.data;

      // `code` is immutable after creation — see CreateSubscriptionPlanDto's
      // own doc comment for why. UpdateSubscriptionPlanDto deliberately
      // never declares it (plain PartialType, not OmitType — see its own
      // comment), so this is the actual enforcement point.
      if ((dto as any).code !== undefined && (dto as any).code !== plan.code) {
        throw new CodedConflictException(
          'SUBSCRIPTION_PLANS.CODE_IMMUTABLE',
          `Security Policy: A plan's code ('${plan.code}') cannot be changed after creation.`,
          { code: plan.code },
        );
      }

      // Normalize against the EFFECTIVE billing model — dto.billingModel is
      // only present if the caller is actually changing it; otherwise use
      // whatever the plan is already set to, so a plain "edit the price"
      // update doesn't accidentally reset an unrelated field's caps.
      const { applyMessagePricesToSubscribers, applyTermsToSubscribers, ...planDto } = dto;
      const normalized = this.normalizeFields({
        ...planDto,
        billingModel: planDto.billingModel ?? plan.billingModel,
      });
      const merged = this.planRepo.merge(plan, {
        ...normalized,
        updatedBy: requesterId,
      });
      this.assertLimits(merged as any);
      const saved = await this.planRepo.save(merged);

      let banksUpdated = 0;
      if (applyMessagePricesToSubscribers) {
        const r = await this.planRepo.manager.query(
          `UPDATE bank_subscriptions SET
             "includedSmsPerMonth" = $2, "includedWhatsappPerMonth" = $3, "includedEmailsPerMonth" = $4,
             "pricePerSms" = $5, "pricePerWhatsapp" = $6, "pricePerEmail" = $7,
             updated_by = $8, updated_at = now()
           WHERE "planId" = $1 AND deleted_at IS NULL`,
          [saved.id, saved.includedSmsPerMonth ?? 0, saved.includedWhatsappPerMonth ?? 0, saved.includedEmailsPerMonth ?? 0,
           saved.pricePerSms ?? 0, saved.pricePerWhatsapp ?? 0, saved.pricePerEmail ?? 0, requesterId],
        );
        banksUpdated = Number(Array.isArray(r) ? r[1] : 0) || 0;
      }

      // The plan's new features and prices for banks already on it: from
      // the end of each bank's current period, as a planned switch, so no
      // bank's current period changes under it. A bank that already planned
      // its own switch keeps that.
      let banksScheduled = 0;
      if (applyTermsToSubscribers) {
        const subs = await this.subRepo.find({ where: { planId: saved.id } });
        for (const sub of subs) {
          if (sub.pendingTerms) continue;
          sub.pendingTerms = {
            ...planTerms(saved, sub.billingCycle),
            promotionId: sub.promotionId, promotionCode: sub.promotionCode,
            promotionName: sub.promotionName, promotionDiscountAmount: sub.promotionDiscountAmount,
          };
          sub.pendingFrom = new Date(sub.nextBillingDate);
          sub.pendingRequestedBy = requesterId;
          sub.pendingRequestedAt = new Date();
          sub.updatedBy = requesterId;
          await this.subRepo.save(sub);
          banksScheduled++;
        }
      }

      return {
        success: true,
        banksScheduled,
        ...(applyTermsToSubscribers
          ? codedMessage('SUBSCRIPTION_PLANS.UPDATED_WITH_TERMS', `Plan '${saved.name}' updated. ${banksScheduled} bank(s) on this plan get the new features and prices when their current period ends.`, { name: saved.name, count: banksScheduled })
          : applyMessagePricesToSubscribers
          ? codedMessage('SUBSCRIPTION_PLANS.UPDATED_WITH_MESSAGES', `Plan '${saved.name}' updated. The new message prices now apply to ${banksUpdated} bank(s) on this plan, from their current bill period.`, { name: saved.name, count: banksUpdated })
          : codedMessage('SUBSCRIPTION_PLANS.UPDATED', `Plan '${saved.name}' updated. Existing subscribers keep their previously-snapshotted terms until moved to this plan again.`, { name: saved.name })),
        data: saved,
        banksUpdated,
      };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(`[PLAN_UPDATE_ERROR]: ${getErrorMessage(error)}`);
      throw new CodedInternalServerErrorException(
        'SUBSCRIPTION_PLANS.UPDATE_FAILED',
        'Failed to update subscription plan.',
      );
    }
  }

  async setActive(id: string, isActive: boolean, requesterId: string) {
    const result = await this.findOne(id);
    const plan = result.data;

    plan.isActive = isActive;
    plan.updatedBy = requesterId;
    const saved = await this.planRepo.save(plan);

    return {
      success: true,
      ...codedMessage(
        isActive ? 'SUBSCRIPTION_PLANS.ACTIVATED' : 'SUBSCRIPTION_PLANS.RETIRED',
        `Plan '${saved.name}' is now ${isActive ? 'available for new subscribers' : 'retired'}.`,
        { name: saved.name },
      ),
      data: saved,
    };
  }
}
