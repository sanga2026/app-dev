import {
  Entity,
  Column,
  Index,
  OneToOne,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { BaseBankingEntity } from '../../../common/entities/base-banking.entity';
import { BankEntity } from './bank.entity';
import {
  SubscriptionPlanEntity,
  BillingModel,
} from './subscription-plan.entity';

/** Where a subscription is in its due-date reminder sequence — see
 * BillingReminderService. Resets to null every time nextBillingDate rolls
 * forward to a new cycle, so the same T-7/T-1/DUE_TODAY sequence repeats
 * each period rather than only ever firing once. */
export type ReminderStage = 'T_MINUS_7' | 'T_MINUS_1' | 'DUE_TODAY' | 'OVERDUE';

/**
 * How often a bank is billed. Longer commitments are typically discounted
 * via an active PromotionEntity (see PromotionsService.resolveForSubscribe)
 * rather than a hardcoded percentage — the discount that actually applied
 * is snapshotted below (promotionId/promotionDiscountAmount), same
 * reasoning as every other pricing term on this entity.
 */
export enum BillingCycle {
  MONTHLY = 'MONTHLY',
  QUARTERLY = 'QUARTERLY',
  HALF_YEARLY = 'HALF_YEARLY',
  ANNUAL = 'ANNUAL',
}

/**
 * THE BANK SUBSCRIPTION (BILLING) RECORD
 *
 * One row per bank, capturing which catalog plan it's on and the exact
 * pricing that plan was subscribed at. Deliberately a SNAPSHOT of
 * SubscriptionPlanEntity's values at subscribe/upgrade time
 * (basePriceMonthly, includedBranches, etc.) rather than reading the
 * catalog live on every charge calculation — standard SaaS billing
 * practice: if the platform later changes what a plan costs or includes,
 * banks already subscribed keep the terms they signed up under until
 * they're explicitly migrated (via BankSubscriptionService.changePlan(),
 * which re-snapshots from the CURRENT catalog state).
 *
 * `planId` is kept purely for reference/display ("which named plan are
 * they nominally on") — it is NEVER read for pricing math, only the
 * snapshot columns below are.
 */
export interface PendingCharge {
  code: 'BRANCH_SETUP';
  amount: number;
  branchId: string;
  branchName: string;
  at: string;
  byUserId?: string | null;
}

@Entity('bank_subscriptions')
export class BankSubscriptionEntity extends BaseBankingEntity {
  // One active subscription per bank — enforced at the DB level, not just
  // in application code, so a race between two concurrent "upgrade plan"
  // requests can never leave a bank with two subscription rows.
  @Index({ unique: true })
  @Column({ type: 'uuid' })
  bankId: string;

  @OneToOne(() => BankEntity, (bank) => bank.subscription)
  @JoinColumn({ name: 'bankId' })
  bank: BankEntity;

  @Column({ type: 'uuid' })
  planId: string;

  @ManyToOne(() => SubscriptionPlanEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'planId' })
  plan: SubscriptionPlanEntity;

  @Column({ type: 'enum', enum: BillingCycle, default: BillingCycle.MONTHLY })
  billingCycle: BillingCycle;

  @Column({ type: 'enum', enum: BillingModel, default: BillingModel.TIERED })
  billingModel: BillingModel;

  // --- Pricing snapshot (copied from SubscriptionPlanEntity at
  // subscribe/upgrade time — see class comment above for why) ---

  @Column({ type: 'decimal', precision: 12, scale: 2 })
  basePriceMonthly: number;

  @Column({ type: 'int' })
  includedBranches: number;

  @Column({ type: 'int' })
  includedUsers: number;

  @Column({ type: 'int' })
  includedConcurrentSessions: number;

  // Every 'read' / write / workflow-action call this month, any resource —
  // see api-call-tiers.constant.ts for the full rationale and exactly
  // which PermissionActions land in each tier.
  @Column({ type: 'int', default: 0 })
  includedReadsPerMonth: number;

  @Column({ type: 'int', default: 0 })
  includedWritesPerMonth: number;

  @Column({ type: 'int', default: 0 })
  includedWorkflowActionsPerMonth: number;

  // Per-unit price charged for each unit beyond the included caps above —
  // this is what lets the flat tier fee scale with how much a bank
  // actually uses the platform, without needing a full usage-metering
  // billing engine. Branches/users meter "how big is this tenant";
  // read/write/workflow-action calls meter "how hard are they driving the
  // backend" — see SubscriptionPlanEntity's class comment.
  @Column({ type: 'decimal', precision: 12, scale: 2, default: 0 })
  overagePricePerBranch: number;

  @Column({ type: 'decimal', precision: 12, scale: 2, default: 0 })
  overagePricePerUser: number;

  @Column({ type: 'decimal', precision: 12, scale: 4, default: 0 })
  overagePricePerRead: number;

  @Column({ type: 'decimal', precision: 12, scale: 4, default: 0 })
  overagePricePerWrite: number;

  @Column({ type: 'decimal', precision: 12, scale: 4, default: 0 })
  overagePricePerWorkflowAction: number;

  // --- Messages on the bill: included each month, then a price each
  // (see message_log; zero = free). ---
  @Column({ type: 'int', default: 0 })
  includedSmsPerMonth: number;

  @Column({ type: 'int', default: 0 })
  includedWhatsappPerMonth: number;

  @Column({ type: 'int', default: 0 })
  includedEmailsPerMonth: number;

  @Column({ type: 'decimal', precision: 12, scale: 4, default: 0 })
  pricePerSms: number;

  @Column({ type: 'decimal', precision: 12, scale: 4, default: 0 })
  pricePerWhatsapp: number;

  @Column({ type: 'decimal', precision: 12, scale: 4, default: 0 })
  pricePerEmail: number;

  // --- Promotion snapshot (resolved + frozen at subscribe/change-plan time
  // by PromotionsService.resolveForSubscribe() — see that method's doc
  // comment for auto-apply vs. code-entry resolution). All nullable/zero
  // since most subscriptions may have no applicable promotion at all. ---
  @Column({ type: 'uuid', nullable: true })
  promotionId: string | null;

  @Column({ type: 'varchar', length: 50, nullable: true })
  promotionCode: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  promotionName: string | null;

  // The computed ₹ amount off this cycle's base fee — frozen at
  // subscribe/change-plan time so a later edit or retirement of the
  // promotion itself never silently changes what this bank is charged.
  @Column({ type: 'decimal', precision: 12, scale: 2, default: 0 })
  promotionDiscountAmount: number;

  /** Bills still to get the offer's discount; null = no limit. */
  @Column({ type: 'integer', nullable: true })
  promotionCyclesLeft: number | null;

  @Column({ type: 'timestamptz' })
  subscribedAt: Date;

  // --- Due-date reminders (BillingReminderService) ---
  // This app has no invoicing/payment-collection system — nextBillingDate
  // is purely a recurring REMINDER marker, not a real invoice due date.
  // It's computed at subscribe/changePlan time as subscribedAt + the
  // billing cycle's month count, and auto-advances by one cycle every
  // time the DUE_TODAY reminder fires (see BillingReminderService) —
  // there is no "mark as paid" step, so treat this as "when to nudge
  // someone to pay," not as accounts-receivable bookkeeping.
  @Column({ type: 'timestamptz' })
  nextBillingDate: Date;

  @Column({ type: 'varchar', length: 20, nullable: true })
  lastReminderStage: ReminderStage | null;

  @Column({ type: 'timestamptz', nullable: true })
  lastReminderSentAt: Date | null;

  // --- Plan features and planned switch (docs/plans.md) ---

  /** The optional features this bank's plan includes, copied when it
   * subscribed. NULL = every optional feature. */
  @Column({ type: 'jsonb', nullable: true })
  features: string[] | null;

  /** The plan's full price for this bank's billing frequency, copied when
   * it subscribed. NULL = basePriceMonthly x months. */
  @Column({ type: 'decimal', precision: 12, scale: 2, nullable: true })
  cyclePrice: number | null;

  /** A switch the bank asked for at the end of the current period: the new
   * terms, already copied from the plan when it was asked for. */
  @Column({ type: 'jsonb', nullable: true })
  pendingTerms: Record<string, any> | null;

  /** When the planned switch takes effect (the current period's end). */
  @Column({ type: 'timestamptz', nullable: true })
  pendingFrom: Date | null;

  @Column({ type: 'uuid', nullable: true })
  pendingRequestedBy: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  pendingRequestedAt: Date | null;

  // --- Plan limits and one-time fees (copied from the plan, docs/plans.md) ---
  @Column({ type: 'int', nullable: true })
  maxBranches: number | null;

  @Column({ type: 'int', nullable: true })
  maxUsers: number | null;

  /** Days the bank has to pay after a period ends (0 = on the day). */
  @Column({ type: 'int', default: 0 })
  paymentTermsDays: number;

  /** The bank-level plan ends here; from then each branch is on its own plan (docs/plans.md). */
  @Column({ type: 'timestamptz', nullable: true })
  endsAt: Date | null;

  /** When the branches were moved onto their own plans. */
  @Column({ type: 'timestamptz', nullable: true })
  convertedAt: Date | null;

  /** The payment gateway's customer id for this bank (the gateway keeps saved cards, never us). */
  @Column({ type: 'varchar', length: 100, nullable: true })
  gatewayCustomerId: string | null;

  /** A later pay-by date the platform granted for the current bill; cleared once paid. */
  @Column({ type: 'timestamptz', nullable: true })
  paymentExtendedUntil: Date | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  paymentExtensionReason: string | null;

  @Column({ type: 'uuid', nullable: true })
  paymentExtendedBy: string | null;

  /** Users each branch gets in the plan price; NULL = older single pool (all users against includedUsers). */
  @Column({ type: 'int', nullable: true })
  includedUsersPerBranch: number | null;

  /** The most active users one branch may have; NULL = no limit. */
  @Column({ type: 'int', nullable: true })
  maxUsersPerBranch: number | null;

  /** Deposit to go live. NULL = subscribed before deposits had an amount (any deposit counts). */
  @Column({ type: 'decimal', precision: 12, scale: 2, nullable: true, transformer: { to: (v: any) => v, from: (v: any) => (v === null ? null : Number(v)) } })
  onboardingFee: number | null;

  @Column({ type: 'decimal', precision: 12, scale: 2, nullable: true, transformer: { to: (v: any) => v, from: (v: any) => (v === null ? null : Number(v)) } })
  branchSetupFee: number | null;

  /**
   * One-time charges (e.g. a new branch's setup fee) waiting for the next
   * bill. Written only by SQL (appended when a branch opens, removed when
   * billed), never by an entity save, so a stale copy can't wipe or repeat one.
   */
  @Column({ type: 'jsonb', nullable: true, insert: false, update: false })
  pendingCharges: PendingCharge[] | null;

  // --- Deposit gate (SubscriptionPaymentEntity is the full payment
  // ledger — see that entity's class comment) ---
  // Set the FIRST time an INITIAL_DEPOSIT payment is recorded for this
  // bank (BankSubscriptionService.recordPayment()) and never cleared
  // afterwards, even if the subscription is later changed — "the deposit
  // was collected" is a permanent fact about this bank's onboarding, not
  // something a plan change should ever reset. This is the field
  // BanksService.getDeployChecklist()'s SUBSCRIPTION_DEPOSIT item reads:
  // a bank cannot deploy until this is non-null.
  @Column({ type: 'timestamptz', nullable: true })
  initialDepositCollectedAt: Date | null;
}
