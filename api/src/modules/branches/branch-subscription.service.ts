import { Injectable, Logger, HttpException } from '@nestjs/common';
import { SubscriptionBillingService, SettleResult } from '../banks/subscription-billing.service';
import {
  CodedNotFoundException,
  CodedInternalServerErrorException,
  CodedBadRequestException,
} from '../../common/utils/coded-exception.util';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { BranchSubscriptionEntity } from './entities/branch-subscription.entity';
import { BranchEntity } from './entities/branch.entity';
import { BillingCycle } from '../banks/entities/bank-subscription.entity';
import { SubscriptionPlanEntity } from '../banks/entities/subscription-plan.entity';
import {
  SubscriptionPaymentEntity,
  SubscriptionPaymentType,
} from '../banks/entities/subscription-payment.entity';
import { RecordPaymentDto } from '../banks/dto/record-payment.dto';
import {
  addBillingCycleMonths,
  BankSubscriptionService,
  BILLING_CYCLE_MONTHS,
} from '../banks/bank-subscription.service';
import { getErrorMessage } from '../../common/utils/error-handler.util';
import { codedMessage } from '../../common/utils/coded-message.util';

/**
 * BRANCH SUBSCRIPTION (BILLING) SERVICE
 *
 * The branch-level counterpart to BankSubscriptionService — see
 * BranchSubscriptionEntity's class comment for why this exists as its own
 * smaller entity/service rather than reusing the bank one directly. Reuses
 * BankSubscriptionService's resolvePromotionSnapshot() and the shared
 * addBillingCycleMonths()/BILLING_CYCLE_MONTHS helpers rather than
 * duplicating that math — both were already written generically enough
 * (resolvePromotionSnapshot takes a bare `{ basePriceMonthly }`, not a
 * bank-specific type) to work unchanged here.
 *
 * Deliberately has no usage/overage/charge-vs-cap machinery at all — see
 * the entity's own comment. `calculateCharge()` here is just base fee ×
 * cycle months, less any promotion discount; no overage component exists
 * because no per-branch usage metering exists.
 */
/** Separate branch plans are retired; branches are covered by the bank's plan. */
const BRANCH_PLANS_OFFERED = false;

@Injectable()
export class BranchSubscriptionService {
  private readonly logger = new Logger(BranchSubscriptionService.name);

  constructor(
    @InjectRepository(BranchSubscriptionEntity)
    private readonly subscriptionRepo: Repository<BranchSubscriptionEntity>,
    @InjectRepository(SubscriptionPlanEntity)
    private readonly planRepo: Repository<SubscriptionPlanEntity>,
    @InjectRepository(SubscriptionPaymentEntity)
    private readonly paymentRepo: Repository<SubscriptionPaymentEntity>,
    @InjectRepository(BranchEntity)
    private readonly branchRepo: Repository<BranchEntity>,
    private readonly bankSubscriptionService: BankSubscriptionService,
    private readonly billing: SubscriptionBillingService,
  ) {}

  private async assertActivePlan(
    planId: string,
  ): Promise<SubscriptionPlanEntity> {
    const plan = await this.planRepo.findOne({ where: { id: planId } });
    if (!plan) throw new CodedNotFoundException('SUBSCRIPTION_PLANS.NOT_FOUND', 'Subscription plan not found.');
    if (!plan.isActive)
      throw new CodedBadRequestException(
        'BILLING.PLAN_RETIRED',
        `Plan '${plan.name}' has been retired and is no longer available for new subscriptions.`,
        { name: plan.name },
      );
    return plan;
  }

  /** Cheap existence/deposit check — used exclusively by
   * BranchesService.getDeployChecklist() to enforce "a plan is mandatory,
   * and its initial deposit must be collected, before a branch can be
   * activated." Mirrors BankSubscriptionService.getDepositStatus() exactly. */
  async getDepositStatus(
    branchId: string,
  ): Promise<{ hasSubscription: boolean; depositCollected: boolean }> {
    const subscription = await this.subscriptionRepo.findOne({
      where: { branchId },
      select: ['id', 'initialDepositCollectedAt'],
    });
    return {
      hasSubscription: !!subscription,
      depositCollected: !!subscription?.initialDepositCollectedAt,
    };
  }

  /** Called once, from BranchesService.create(), immediately after the
   * branch row is saved — a branch cannot be onboarded without choosing a
   * plan, so this always runs as part of that same request. If it throws,
   * the caller is responsible for a compensating delete of the just-created
   * branch row (see BranchesService.create()'s own comment on why this
   * isn't wrapped in a DB transaction). */
  async createForBranch(
    branchId: string,
    bankId: string,
    planId: string,
    billingCycle: BillingCycle,
    requesterId: string,
    promoCode?: string | null,
  ): Promise<BranchSubscriptionEntity> {
    const plan = await this.assertActivePlan(planId);
    const subscribedAt = new Date();
    const promotionSnapshot =
      await this.bankSubscriptionService.resolvePromotionSnapshot(
        plan,
        billingCycle,
        promoCode,
      );
    const subscription = this.subscriptionRepo.create({
      branchId,
      bankId,
      planId: plan.id,
      billingCycle,
      basePriceMonthly: plan.basePriceMonthly,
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

  /**
   * Compensating action for BranchesService.create() — if a LATER
   * onboarding step (manager provisioning) fails after this subscription
   * row was already created, the whole branch gets rolled back and this
   * needs to go with it. No payments exist to clean up alongside it:
   * createForBranch() never creates one itself (see recordPayment()'s own
   * doc comment — payment collection is always a separate, later, manual
   * action).
   */
  async deleteForBranch(branchId: string): Promise<void> {
    await this.subscriptionRepo.delete({ branchId });
  }

  /** Records that money was actually received from a branch — mirrors
   * BankSubscriptionService.recordPayment() exactly, see that method's doc
   * comment. Sets both bankId (the owning bank, for bank-wide payment
   * queries) and branchId on the ledger row. */
  async recordPayment(
    branchId: string,
    bankId: string,
    dto: RecordPaymentDto,
    requesterId: string,
  ) {
    try {
      const subscription = await this.subscriptionRepo.findOne({
        where: { branchId },
      });
      if (!subscription) {
        throw new CodedBadRequestException(
          'BILLING.NO_SUBSCRIPTION_YET_BRANCH',
          'This branch has no subscription plan yet — assign a plan before recording a payment.',
        );
      }

      const payment = this.paymentRepo.create({
        bankId,
        branchId,
        paymentType: dto.paymentType,
        amount: dto.amount,
        paymentDate: dto.paymentDate ? new Date(dto.paymentDate) : new Date(),
        referenceNumber: dto.referenceNumber ?? null,
        notes: dto.notes ?? null,
        createdBy: requesterId,
        updatedBy: requesterId,
      });
      const savedPayment = await this.paymentRepo.save(payment);
      let settlement: SettleResult | null = null;

      if (
        dto.paymentType === SubscriptionPaymentType.INITIAL_DEPOSIT &&
        !subscription.initialDepositCollectedAt
      ) {
        subscription.initialDepositCollectedAt = savedPayment.paymentDate;
        subscription.updatedBy = requesterId;
        await this.subscriptionRepo.save(subscription);
      } else if (dto.paymentType === SubscriptionPaymentType.RECURRING) {
        // Allocated against the branch's bills — see
        // BankSubscriptionService.recordPayment().
        settlement = await this.billing.settle(
          { kind: 'BRANCH', sub: subscription },
          new Date(),
          requesterId,
          async (sub) => Object.assign(sub, await this.bankSubscriptionService.resolvePromotionSnapshot(sub, sub.billingCycle)),
        );
        if (settlement.reactivated) {
          this.logger.log(`[BRANCH_REACTIVATED_ON_PAYMENT]: branch ${branchId} reactivated — its overdue bills are paid.`);
        }
      }

      this.logger.log(
        `[BRANCH_SUBSCRIPTION_PAYMENT_RECORDED]: branch ${branchId} — ${dto.paymentType} of ${dto.amount} by ${requesterId}`,
      );

      return {
        success: true,
        ...codedMessage('BILLING.PAYMENT_RECORDED', 'Payment recorded.'),
        data: savedPayment,
        settlement,
      };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(
        `[BRANCH_SUBSCRIPTION_PAYMENT_ERROR]: ${getErrorMessage(error)}`,
      );
      throw new CodedInternalServerErrorException('BILLING.PAYMENT_RECORD_FAILED', 'Failed to record payment.');
    }
  }

  /** Paginated payment history for a branch — mirrors
   * BankSubscriptionService.listPayments() exactly. */
  async listPayments(
    branchId: string,
    options: { search?: string; limit?: number; offset?: number } = {},
  ): Promise<{ payments: SubscriptionPaymentEntity[]; total: number }> {
    const { search, limit = 10, offset = 0 } = options;

    const query = this.paymentRepo
      .createQueryBuilder('payment')
      .leftJoinAndSelect('payment.creator', 'creator')
      .where('payment.branchId = :branchId', { branchId });

    if (search?.trim()) {
      query.andWhere(
        '(payment.referenceNumber ILIKE :search OR payment.notes ILIKE :search)',
        { search: `%${search.trim()}%` },
      );
    }

    const [payments, total] = await query
      .orderBy('payment.paymentDate', 'DESC')
      .take(limit)
      .skip(offset)
      .getManyAndCount();

    return { payments, total };
  }

  /** Current subscription terms + computed charge for a branch — the
   * single source of truth the frontend's branch Subscription tab renders.
   * No usage/overage component (see class comment) — `charge.total` is
   * simply the cycle's base fee less any promotion discount. */
  /** "Your bill" for one branch — same card and rules as the bank's. */
  async getPaymentStatus(branchId: string, bankId: string) {
    const sub = await this.subscriptionRepo.findOne({ where: { branchId }, relations: ['plan'] });
    if (!sub) {
      throw new CodedNotFoundException(
        'BILLING.NO_SUBSCRIPTION_RECORD_BRANCH',
        'No subscription record found for this branch.',
      );
    }
    const priced = this.billing.priceBranch(sub);
    const branch = await this.branchRepo.findOne({ where: { id: branchId }, select: ['id', 'suspendedForNonPaymentAt'] });
    return {
      success: true,
      data: await this.bankSubscriptionService.buildPaymentStatus({
        bankId, branchId,
        planName: sub.plan?.name ?? '',
        billingCycle: sub.billingCycle,
        nextBillingDate: sub.nextBillingDate,
        // A branch pays its plan's fixed fee for the cycle; messages and
        // other use are billed on the bank's own subscription.
        charge: { total: priced.total, isEstimate: false, base: priced.base, messageCharge: 0, overage: 0, discount: priced.discount },
        suspended: !!branch?.suspendedForNonPaymentAt,
      }),
    };
  }

  async getForBranch(branchId: string) {
    try {
      const subscription = await this.subscriptionRepo.findOne({
        where: { branchId },
        relations: ['plan', 'creator', 'updater'],
      });
      if (!subscription) {
        throw new CodedNotFoundException(
          'BILLING.NO_SUBSCRIPTION_RECORD_BRANCH',
          'No subscription record found for this branch.',
        );
      }

      const charge = this.calculateCharge(subscription);
      return { success: true, data: { subscription, charge } };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(
        `[BRANCH_SUBSCRIPTION_FETCH_ERROR]: ${getErrorMessage(error)}`,
      );
      throw new CodedInternalServerErrorException(
        'BILLING.SUBSCRIPTION_FETCH_FAILED',
        'Failed to load subscription details.',
      );
    }
  }

  /** Upgrades/downgrades a branch onto a different plan — mirrors
   * BankSubscriptionService.changePlan() exactly, minus the cap/overage
   * snapshot fields that don't exist on this entity. */
  async changePlan(
    branchId: string,
    bankId: string,
    planId: string,
    billingCycle: BillingCycle | undefined,
    requesterId: string,
    promoCode?: string | null,
  ) {
    // Separate branch plans are retired (docs/plans.md): a branch already
    // on one keeps paying it, but no branch can be put on one or moved.
    if (!BRANCH_PLANS_OFFERED) throw new CodedBadRequestException('BILLING.BRANCH_PLANS_RETIRED',
      "Branches are covered by the bank's plan: it includes a number of branches and prices each extra one. Separate branch plans are no longer offered.");
    try {
      const plan = await this.assertActivePlan(planId);
      const existing = await this.subscriptionRepo.findOne({
        where: { branchId },
        relations: ['creator', 'updater'],
      });
      const subscription =
        existing ??
        this.subscriptionRepo.create({
          branchId,
          bankId,
          createdBy: requesterId,
        });
      const effectiveCycle =
        billingCycle ?? subscription.billingCycle ?? BillingCycle.MONTHLY;
      const subscribedAt = new Date();
      const promotionSnapshot =
        await this.bankSubscriptionService.resolvePromotionSnapshot(
          plan,
          effectiveCycle,
          promoCode,
        );

      Object.assign(subscription, {
        planId: plan.id,
        billingCycle: effectiveCycle,
        basePriceMonthly: plan.basePriceMonthly,
        ...promotionSnapshot,
        subscribedAt,
        // Back-to-back with the branch's last bill — see the bank version.
        nextBillingDate: await this.billing.dueDateAfterChange(bankId, branchId, existing ?? null, effectiveCycle, subscribedAt),
        lastReminderStage: null,
        lastReminderSentAt: null,
        updatedBy: requesterId,
      });
      // Same relation-vs-scalar staleness the bank/branch services already
      // guard against elsewhere — see BankSubscriptionService.changePlan().
      delete (subscription as any).updater;
      const saved = await this.subscriptionRepo.save(subscription);

      this.logger.log(
        `[BRANCH_SUBSCRIPTION_PLAN_CHANGED]: branch ${branchId} moved to plan ${plan.code} by ${requesterId}`,
      );

      return {
        success: true,
        ...codedMessage('BILLING.PLAN_CHANGED', `Subscription plan updated to ${plan.name}.`, { planName: plan.name }),
        data: saved,
      };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(
        `[BRANCH_SUBSCRIPTION_CHANGE_ERROR]: ${getErrorMessage(error)}`,
      );
      throw new CodedInternalServerErrorException(
        'BILLING.PLAN_CHANGE_FAILED',
        'Failed to change subscription plan.',
      );
    }
  }

  /** Base tier fee (less the snapshotted promotion discount) — no overage
   * component, see class comment for why. */
  public calculateCharge(subscription: BranchSubscriptionEntity) {
    const cycle = subscription.billingCycle;
    const months = BILLING_CYCLE_MONTHS[cycle];

    const cycleBaseBeforeDiscount =
      Number(subscription.basePriceMonthly) * months;
    const discountAmount = Math.min(
      Number(subscription.promotionDiscountAmount) || 0,
      cycleBaseBeforeDiscount,
    );
    const total = cycleBaseBeforeDiscount - discountAmount;

    return {
      base: Math.round(total * 100) / 100,
      total: Math.round(total * 100) / 100,
      cycleMonths: months,
      discountAmount: Math.round(discountAmount * 100) / 100,
      promotionCode: subscription.promotionCode,
      promotionName: subscription.promotionName,
    };
  }
}
