import { Injectable, Logger, HttpException } from '@nestjs/common';
import { SubscriptionBillingService, SettleResult, localDay } from '../banks/subscription-billing.service';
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
import { branchPlanTerms, cycleBaseOf } from '../banks/plan-terms.util';
import { CORE_PLAN_FEATURES, OPTIONAL_PLAN_FEATURES, featuresLeftOut } from '../feature-access/constants/plan-features.constant';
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
/** Each branch has its own plan (docs/plans.md); the bank itself has none. */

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
        bankId,
        { branchId },
      );
    const subscription = this.subscriptionRepo.create({
      branchId,
      bankId,
      ...branchPlanTerms(plan, billingCycle),
      ...promotionSnapshot,
      subscribedAt,
      nextBillingDate: addBillingCycleMonths(subscribedAt, billingCycle),
      lastReminderStage: null,
      lastReminderSentAt: null,
      createdBy: requesterId,
      updatedBy: requesterId,
    });
    const saved = await this.subscriptionRepo.save(subscription);
    await this.bankSubscriptionService.noteOfferUse(promotionSnapshot, { bankId, branchId, kind: 'BRANCH', newCustomer: true, billingCycle, userId: requesterId });
    return saved;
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
  /**
   * Add an offer to a branch's plan between plan changes. It counts from the
   * branch's next bill. The platform can replace an offer already there; the
   * bank (head office or the branch manager) can only add one when the branch
   * has none. One use per branch, and the offer's own rules (frequency, banks,
   * uses allowed) still apply.
   */
  async applyOffer(branchId: string, bankId: string, code: string, reason: string | null, actor: { id: string; platform: boolean }) {
    const sub = await this.subscriptionRepo.findOne({ where: { branchId, bankId } });
    if (!sub) throw new CodedNotFoundException('BILLING.NO_SUBSCRIPTION_RECORD', 'This branch has no plan yet.');
    const clean = (code ?? '').trim().toUpperCase();
    if (!clean) throw new CodedBadRequestException('PROMOTIONS.CODE_REQUIRED', 'Type the offer code.');
    if (sub.promotionId && !actor.platform) {
      throw new CodedBadRequestException('PROMOTIONS.ALREADY_ON_OFFER',
        `This branch already has the offer '${sub.promotionName ?? sub.promotionCode}'. Only the platform team can replace it.`,
        { name: sub.promotionName ?? sub.promotionCode ?? '' });
    }
    if (actor.platform && (!reason || reason.trim().length < 5)) {
      throw new CodedBadRequestException('PROMOTIONS.REASON_REQUIRED', 'Give a reason of at least 5 letters.');
    }
    if (sub.promotionCode && sub.promotionCode.toUpperCase() === clean) {
      throw new CodedBadRequestException('PROMOTIONS.SAME_OFFER', 'This branch is already on that offer.');
    }
    const snap = await this.bankSubscriptionService.resolvePromotionSnapshot(
      { basePriceMonthly: sub.basePriceMonthly, cyclePrice: (sub as any).cyclePrice ?? null }, sub.billingCycle, clean, bankId, { branchId });
    const before = sub.promotionName ?? sub.promotionCode;
    Object.assign(sub, snap, { updatedBy: actor.id });
    delete (sub as any).updater; delete (sub as any).creator;
    await this.subscriptionRepo.save(sub);
    await this.bankSubscriptionService.promotionsServiceRef().recordRedemption({
      promotionId: snap.promotionId, bankId, branchId, kind: 'BRANCH', newCustomer: false,
      discountPerBill: Number(snap.promotionDiscountAmount) || 0, billingCycle: sub.billingCycle,
      userId: actor.id, source: 'APPLIED', reason: reason?.trim() || null,
    });
    const branch = await this.branchRepo.findOne({ where: { id: branchId } });
    const amount = Number(snap.promotionDiscountAmount).toFixed(2);
    const bills = snap.promotionCyclesLeft ? ` for ${snap.promotionCyclesLeft} bill(s)` : '';
    await this.bankSubscriptionService.tellOfferChange(bankId, branchId,
      `Offer added: ${snap.promotionName} for ${branch?.name ?? 'the branch'}`,
      `₹${amount} off each bill${bills}, from the next bill.${before ? ` It replaces '${before}'.` : ''}${reason ? ` Reason: ${reason.trim()}` : ''}`, actor.id);
    return {
      success: true,
      ...codedMessage('PROMOTIONS.APPLIED', `Offer '${snap.promotionName}' added. It counts from the next bill.`, { name: snap.promotionName ?? '' }),
      data: { promotionCode: snap.promotionCode, promotionName: snap.promotionName, promotionDiscountAmount: snap.promotionDiscountAmount, promotionCyclesLeft: snap.promotionCyclesLeft },
    };
  }

  /** Take the offer off a branch's plan from its next bill (platform team only). Bills already raised keep their discount. */
  async removeOffer(branchId: string, bankId: string, reason: string, actorId: string) {
    const sub = await this.subscriptionRepo.findOne({ where: { branchId, bankId } });
    if (!sub) throw new CodedNotFoundException('BILLING.NO_SUBSCRIPTION_RECORD', 'This branch has no plan yet.');
    if (!sub.promotionId) throw new CodedBadRequestException('PROMOTIONS.NO_OFFER', 'This branch has no offer to remove.');
    if (!reason || reason.trim().length < 5) throw new CodedBadRequestException('PROMOTIONS.REASON_REQUIRED', 'Give a reason of at least 5 letters.');
    const name = sub.promotionName ?? sub.promotionCode;
    Object.assign(sub, { promotionId: null, promotionCode: null, promotionName: null, promotionDiscountAmount: 0, promotionCyclesLeft: null, updatedBy: actorId });
    delete (sub as any).updater; delete (sub as any).creator;
    await this.subscriptionRepo.save(sub);
    const branch = await this.branchRepo.findOne({ where: { id: branchId } });
    await this.bankSubscriptionService.tellOfferChange(bankId, branchId,
      `Offer removed: ${name} for ${branch?.name ?? 'the branch'}`,
      `From the next bill the branch pays its plan's full price. Bills already raised keep their discount. Reason: ${reason.trim()}`, actorId);
    return { success: true, ...codedMessage('PROMOTIONS.REMOVED', `Offer '${name}' removed. The next bill is at full price.`, { name: name ?? '' }) };
  }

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
        method: (dto as any).gateway ? 'GATEWAY' : (dto.method ?? 'OTHER'),
        gateway: (dto as any).gateway ?? null,
        gatewayPaymentId: (dto as any).gatewayPaymentId ?? null,
        gatewayOrderId: (dto as any).gatewayOrderId ?? null,
        createdBy: requesterId,
        updatedBy: requesterId,
      });
      const savedPayment = await this.paymentRepo.save(payment);
      let settlement: SettleResult | null = null;

      // The deposit counts as collected once the deposits paid reach the
      // branch's onboarding deposit (any amount when none was set).
      const depositsPaid = dto.paymentType === SubscriptionPaymentType.INITIAL_DEPOSIT
        ? Number((await this.paymentRepo.createQueryBuilder('p').select('COALESCE(SUM(p.amount), 0)', 's')
            .where('p.branchId = :branchId AND p.paymentType = :t', { branchId, t: SubscriptionPaymentType.INITIAL_DEPOSIT })
            .getRawOne<{ s: string }>())?.s ?? 0)
        : 0;
      const fee = subscription.onboardingFee === null || subscription.onboardingFee === undefined ? 0 : Number(subscription.onboardingFee);
      if (
        dto.paymentType === SubscriptionPaymentType.INITIAL_DEPOSIT &&
        !subscription.initialDepositCollectedAt &&
        depositsPaid + 0.004 >= fee
      ) {
        subscription.initialDepositCollectedAt = savedPayment.paymentDate;
        subscription.depositReminderStage = null;
        subscription.updatedBy = requesterId;
        await this.subscriptionRepo.save(subscription);
        // The deposit was the reason this branch stopped: start it again,
        // unless a bill is overdue as well.
        const branch = await this.branchRepo.findOne({ where: { id: branchId } });
        const billsOverdue = new Date() >= new Date(subscription.nextBillingDate)
          || (await this.billing.outstandingOverdue(bankId, branchId, subscription));
        if (branch?.suspendedForNonPaymentAt && !billsOverdue) {
          branch.isActive = true;
          branch.suspendedForNonPaymentAt = null;
          branch.updatedBy = requesterId;
          await this.branchRepo.save(branch);
          settlement = { advanced: 0, reactivated: true, outstanding: 0, credit: 0 } as SettleResult;
          this.logger.log(`[BRANCH_REACTIVATED_ON_DEPOSIT]: branch ${branchId} started again — its deposit is paid.`);
        }
      } else if (dto.paymentType === SubscriptionPaymentType.RECURRING) {
        // Allocated against the branch's bills — see
        // BankSubscriptionService.recordPayment().
        settlement = await this.billing.settle(
          { kind: 'BRANCH', sub: subscription },
          new Date(),
          requesterId,
          undefined,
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
    const branch = await this.branchRepo.findOne({ where: { id: branchId }, select: ['id', 'isActive', 'suspendedForNonPaymentAt'] });
    const deposit = await this.depositDue(sub, !!branch?.isActive || !!branch?.suspendedForNonPaymentAt);
    const status = await this.bankSubscriptionService.buildPaymentStatus({
        bankId, branchId,
        planName: sub.plan?.name ?? '',
        billingCycle: sub.billingCycle,
        nextBillingDate: sub.nextBillingDate,
        // A branch pays its plan's fixed fee for the cycle; messages and
        // other use are billed on the bank's own subscription.
        charge: { total: priced.total, isEstimate: false, base: priced.base, messageCharge: 0, overage: 0, discount: priced.discount },
        suspended: !!branch?.suspendedForNonPaymentAt,
      });
    return { success: true, data: { ...status, deposit } };
  }

  /** The onboarding deposit still owed by a running branch, with its pay-by
   * date and the day the branch stops if it stays unpaid (docs/plans.md).
   * Null when nothing is owed, or the branch has not started yet (it cannot
   * start before paying). */
  private async depositDue(sub: BranchSubscriptionEntity, running: boolean) {
    const fee = sub.onboardingFee == null ? 0 : Number(sub.onboardingFee);
    if (!(fee > 0) || sub.initialDepositCollectedAt || !running) return null;
    const [row] = await this.paymentRepo.manager.query(
      `SELECT COALESCE(SUM(amount), 0)::float AS s FROM subscription_payments
        WHERE "branchId" = $1 AND "paymentType" = 'INITIAL_DEPOSIT' AND deleted_at IS NULL`, [sub.branchId]);
    const paid = Number(row?.s ?? 0);
    const owed = Math.round(Math.max(0, fee - paid) * 100) / 100;
    if (owed <= 0.004) return null;
    const due = sub.depositDueDate ? localDay(sub.depositDueDate) : localDay(new Date(sub.nextBillingDate));
    const { graceDays } = await this.bankSubscriptionService.reminderDays();
    const stopOn = new Date(due); stopOn.setDate(stopOn.getDate() + Math.max(graceDays, 1));
    const today = localDay(new Date());
    const daysUntilDue = Math.round((due.getTime() - today.getTime()) / 86400000);
    return { fee, paid, owed, dueDate: due, daysUntilDue, overdue: daysUntilDue < 0, stopOn };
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

      // A switch whose day has come applies before the page shows the plan.
      if (subscription.pendingTerms && await this.applyPendingIfDue(subscription, new Date()).catch((e) => {
        this.logger.warn(`[BRANCH_PLAN_SWITCH_APPLY] ${branchId}: ${getErrorMessage(e)}`); return false;
      })) {
        return this.getForBranch(branchId);
      }
      const charge = this.calculateCharge(subscription);
      const pt = subscription.pendingTerms as any;
      const pendingPlan = pt ? await this.planRepo.findOne({ where: { id: pt.planId }, select: ['id', 'name', 'code'] }) : null;
      const pending = pt ? {
        planId: pt.planId, planName: pendingPlan?.name ?? '', billingCycle: pt.billingCycle,
        from: subscription.pendingFrom, requestedAt: subscription.pendingRequestedAt,
        cycleTotal: Math.max(0, cycleBaseOf(pt) - Number(pt.promotionDiscountAmount ?? 0)),
      } : null;
      return { success: true, data: { subscription, charge, pending } };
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

  /**
   * The branch's own plan as every user of the branch (and head office)
   * may see it: price for its frequency, next due date, deposit, users,
   * message prices and features (docs/plans.md). Null when the branch has
   * no plan of its own (its bank is still on a bank-level plan).
   */
  async summary(branchId: string, bankId: string) {
    const s = await this.subscriptionRepo.findOne({ where: { branchId }, relations: ['plan'] });
    if (!s) return null;
    const months = BILLING_CYCLE_MONTHS[s.billingCycle] ?? 1;
    const [n] = await this.paymentRepo.manager.query(
      `SELECT (SELECT COUNT(*)::int FROM users u WHERE u."branchId" = $1 AND u."isActive" = true AND u.deleted_at IS NULL) AS users,
              (SELECT COALESCE(SUM(p.amount), 0)::float FROM subscription_payments p
                WHERE p."branchId" = $1 AND p."paymentType" = 'INITIAL_DEPOSIT' AND p.deleted_at IS NULL) AS "depositPaid"`, [branchId]);
    const left = new Set(featuresLeftOut(s.features));
    const fee = s.onboardingFee === null || s.onboardingFee === undefined ? null : Number(s.onboardingFee);
    return {
      planName: s.plan?.name ?? '', planCode: s.plan?.code ?? '',
      billingCycle: s.billingCycle, months,
      cyclePrice: cycleBaseOf(s as any),
      discount: Number(s.promotionDiscountAmount) || 0,
      subscribedAt: s.subscribedAt, nextBillingDate: s.nextBillingDate,
      paymentTermsDays: s.paymentTermsDays ?? 0,
      perBranchTerms: !!s.termsSnapshotAt,
      deposit: { amount: fee, paid: Number(n?.depositPaid ?? 0), collected: !!s.initialDepositCollectedAt, collectedAt: s.initialDepositCollectedAt },
      users: {
        used: Number(n?.users ?? 0),
        included: s.includedUsersPerBranch ?? null, max: s.maxUsersPerBranch ?? null,
        pricePerMonth: Number(s.overagePricePerUser) || 0,
      },
      messages: {
        sms: { price: Number(s.pricePerSms) || 0, freePerMonth: s.includedSmsPerMonth ?? 0 },
        whatsapp: { price: Number(s.pricePerWhatsapp) || 0, freePerMonth: s.includedWhatsappPerMonth ?? 0 },
        email: { price: Number(s.pricePerEmail) || 0, freePerMonth: s.includedEmailsPerMonth ?? 0 },
      },
      features: {
        core: CORE_PLAN_FEATURES,
        optional: OPTIONAL_PLAN_FEATURES.map((f) => ({ ...f, included: !left.has(f.key) })),
      },
      bankId,
    };
  }

  /** Every branch of a bank with its plan and what it owes (for head office). */
  async listForBank(bankId: string) {
    const rows: any[] = await this.paymentRepo.manager.query(
      `SELECT b.id AS "branchId", b.name, b."branchCode", b."isActive", b."suspendedForNonPaymentAt",
              s.id AS "subId", p.name AS "planName", p."billingModel", s."billingCycle", s."nextBillingDate", s."initialDepositCollectedAt",
              s."onboardingFee"::float AS "depositAmount", s."paymentTermsDays", s."paymentExtendedUntil",
              s."promotionId", s."promotionCode", s."promotionName", s."promotionDiscountAmount"::float AS "promotionDiscountAmount", s."promotionCyclesLeft",
              (SELECT COALESCE(SUM(y.amount - COALESCE(y."refundedAmount", 0)), 0)::float FROM subscription_payments y
                WHERE y."branchId" = b.id AND y.deleted_at IS NULL) AS paid,
              (SELECT row_to_json(z) FROM (SELECT y."paymentDate" AS date, y.amount::float AS amount, y.method, y.gateway
                 FROM subscription_payments y WHERE y."branchId" = b.id AND y.deleted_at IS NULL
                 ORDER BY y."paymentDate" DESC, y.created_at DESC LIMIT 1) z) AS "lastPayment",
              (SELECT COALESCE(SUM(x."totalAmount" - x."amountPaid"), 0)::float FROM subscription_bills x
                WHERE x."branchId" = b.id AND x.deleted_at IS NULL AND x.status <> 'PAID') AS owed,
              (SELECT MIN(x."periodEnd") FROM subscription_bills x
                WHERE x."branchId" = b.id AND x.deleted_at IS NULL AND x.status <> 'PAID') AS "oldestUnpaid"
         FROM branches b
         LEFT JOIN branch_subscriptions s ON s."branchId" = b.id AND s.deleted_at IS NULL
         LEFT JOIN subscription_plans p ON p.id = s."planId"
        WHERE b."bankId" = $1 AND b.deleted_at IS NULL
        ORDER BY b.name`, [bankId]);
    const today = new Date(); today.setHours(0, 0, 0, 0);
    return rows.map((r) => {
      const owed = Math.round(Number(r.owed ?? 0) * 100) / 100;
      // Pay by: the oldest unpaid bill's period end plus the branch's payment
      // terms, or a later date the platform granted (same rule as reminders).
      let payBy: Date | null = null;
      if (owed > 0 && r.oldestUnpaid) {
        payBy = new Date(new Date(r.oldestUnpaid).getTime() + Number(r.paymentTermsDays ?? 0) * 86400000);
        if (r.paymentExtendedUntil && new Date(r.paymentExtendedUntil) > payBy) payBy = new Date(r.paymentExtendedUntil);
      }
      const overdue = !!payBy && payBy.getTime() < today.getTime();
      return {
        ...r,
        owed,
        paid: Math.round(Number(r.paid ?? 0) * 100) / 100,
        payBy,
        overdue,
        state: !r.subId ? 'NO_PLAN' : r.suspendedForNonPaymentAt ? 'SUSPENDED'
          : !r.initialDepositCollectedAt ? 'DEPOSIT_DUE' : overdue ? 'OVERDUE' : owed > 0 ? 'OWES' : 'PAID_UP',
      };
    });
  }

  /**
   * The billing notice at the top of every screen (docs/plans.md): for branch
   * staff, their own branch when it is stopped, overdue or due within 7 days;
   * for head office, every branch that is stopped or overdue.
   */
  async alertFor(bankId: string, branchId: string | null) {
    const rows = (await this.listForBank(bankId)).filter((r) => !branchId || r.branchId === branchId);
    const soon = new Date(); soon.setHours(0, 0, 0, 0); soon.setDate(soon.getDate() + 7);
    return rows
      .filter((r) => r.state === 'SUSPENDED' || r.state === 'OVERDUE' || (branchId && r.owed > 0 && r.payBy && new Date(r.payBy) <= soon))
      .map((r) => ({ branchId: r.branchId, name: r.name, branchCode: r.branchCode, state: r.state, owed: r.owed, payBy: r.payBy,
        suspendedAt: r.suspendedForNonPaymentAt }));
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
    when: 'NOW' | 'RENEWAL' = 'RENEWAL',
  ) {
    try {
      const plan = await this.assertActivePlan(planId);
      const existing = await this.subscriptionRepo.findOne({
        where: { branchId },
        relations: ['creator', 'updater'],
      });
      const previousPromotionId = existing?.promotionId ?? null;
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
      if (existing && existing.planId === plan.id && existing.billingCycle === effectiveCycle && !promoCode) {
        throw new CodedBadRequestException('BILLING.SAME_PLAN_BRANCH', 'The branch is already on this plan and billing frequency.');
      }
      const promotionSnapshot =
        await this.bankSubscriptionService.resolvePromotionSnapshot(
          plan,
          effectiveCycle,
          promoCode,
          bankId,
          { branchId, current: existing ?? null },
        );

      // The deposit stays what the branch agreed when it opened.
      const terms = branchPlanTerms(plan, effectiveCycle);
      if (existing) terms.onboardingFee = existing.onboardingFee ?? terms.onboardingFee;

      // "When this period ends": the current plan runs to the end of the
      // period it is in (already paid for or billed), the new one from then.
      if (existing && when === 'RENEWAL' && subscribedAt < new Date(existing.nextBillingDate)) {
        existing.pendingTerms = { ...terms, ...promotionSnapshot } as any;
        existing.pendingFrom = new Date(existing.nextBillingDate);
        existing.pendingRequestedBy = requesterId;
        existing.pendingRequestedAt = subscribedAt;
        existing.updatedBy = requesterId;
        delete (existing as any).updater;
        delete (existing as any).creator;
        delete (existing as any).plan;
        const saved = await this.subscriptionRepo.save(existing);
        await this.bankSubscriptionService.noteOfferUse(promotionSnapshot, {
          bankId, branchId, kind: 'BRANCH', newCustomer: false, billingCycle: effectiveCycle, userId: requesterId, previousPromotionId,
        });
        const date = saved.pendingFrom!.toISOString().slice(0, 10);
        this.logger.log(`[BRANCH_PLAN_SWITCH_PLANNED]: branch ${branchId} -> ${plan.code} (${effectiveCycle}) from ${date} by ${requesterId}`);
        return {
          success: true,
          ...codedMessage('BILLING.PLAN_SWITCH_PLANNED', `${plan.name} starts on ${date}, when the current period ends.`, { planName: plan.name, date }),
          data: saved,
        };
      }

      Object.assign(subscription, {
        pendingTerms: null, pendingFrom: null, pendingRequestedBy: null, pendingRequestedAt: null,
        ...terms,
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
      await this.bankSubscriptionService.noteOfferUse(promotionSnapshot, {
        bankId, branchId, kind: 'BRANCH', newCustomer: !existing, billingCycle: effectiveCycle, userId: requesterId, previousPromotionId,
      });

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

  /** Drop a plan change planned for the end of the period. */
  async cancelPendingSwitch(branchId: string, requesterId: string) {
    const sub = await this.subscriptionRepo.findOne({ where: { branchId } });
    if (!sub?.pendingTerms) {
      throw new CodedBadRequestException('BILLING.NO_PLANNED_SWITCH', 'There is no planned plan change to cancel.');
    }
    sub.pendingTerms = null;
    sub.pendingFrom = null;
    sub.pendingRequestedBy = null;
    sub.pendingRequestedAt = null;
    sub.updatedBy = requesterId;
    await this.subscriptionRepo.save(sub);
    this.logger.log(`[BRANCH_PLAN_SWITCH_CANCELLED]: branch ${branchId} by ${requesterId}`);
    return { success: true, ...codedMessage('BILLING.PLAN_SWITCH_CANCELLED', 'The planned plan change is cancelled. The current plan carries on.') };
  }

  /**
   * Apply a planned switch whose day has come (page load, the daily billing
   * run). The period that ended is billed on the old plan first; the next
   * period is the new plan's first.
   */
  applyPendingIfDue(sub: BranchSubscriptionEntity, now: Date): Promise<boolean> {
    return this.billing.applyBranchPendingIfDue(sub, now);
  }

  /** Base tier fee (less the snapshotted promotion discount) — no overage
   * component, see class comment for why. */
  public calculateCharge(subscription: BranchSubscriptionEntity) {
    const cycle = subscription.billingCycle;
    const months = BILLING_CYCLE_MONTHS[cycle];

    const cycleBaseBeforeDiscount = cycleBaseOf(subscription as any);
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
