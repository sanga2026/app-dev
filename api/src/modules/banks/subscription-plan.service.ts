import { Injectable, Logger, HttpException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import {
  SubscriptionPlanEntity,
  BillingModel,
} from './entities/subscription-plan.entity';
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
  ) {}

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
  private normalizeFields(
    dto: CreateSubscriptionPlanDto | UpdateSubscriptionPlanDto,
  ) {
    if (dto.billingModel === BillingModel.PAY_AS_YOU_GO) {
      return {
        ...dto,
        includedBranches: 0,
        includedUsers: 0,
        includedConcurrentSessions: 0,
        includedReadsPerMonth: 0,
        includedWritesPerMonth: 0,
        includedWorkflowActionsPerMonth: 0,
      };
    }
    if (dto.billingModel === BillingModel.CUSTOM) {
      return {
        ...dto,
        includedBranches: UNLIMITED_CAP,
        includedUsers: UNLIMITED_CAP,
        includedConcurrentSessions: UNLIMITED_CAP,
        includedReadsPerMonth: UNLIMITED_CAP,
        includedWritesPerMonth: UNLIMITED_CAP,
        includedWorkflowActionsPerMonth: UNLIMITED_CAP,
        overagePricePerBranch: 0,
        overagePricePerUser: 0,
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
      order: { basePriceMonthly: 'ASC' },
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
      const plan = this.planRepo.create({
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
      const { applyMessagePricesToSubscribers, ...planDto } = dto;
      const normalized = this.normalizeFields({
        ...planDto,
        billingModel: planDto.billingModel ?? plan.billingModel,
      });
      const merged = this.planRepo.merge(plan, {
        ...normalized,
        updatedBy: requesterId,
      });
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

      return {
        success: true,
        ...(applyMessagePricesToSubscribers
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
