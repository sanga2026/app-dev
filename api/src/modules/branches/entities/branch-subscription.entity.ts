import { Entity, Column, Index, OneToOne, ManyToOne, JoinColumn } from 'typeorm';
import { BaseBankingEntity } from '../../../common/entities/base-banking.entity';
import { BranchEntity } from './branch.entity';
import { SubscriptionPlanEntity } from '../../banks/entities/subscription-plan.entity';
import { BillingCycle } from '../../banks/entities/bank-subscription.entity';
import type { ReminderStage } from '../../banks/entities/bank-subscription.entity';

/**
 * THE BRANCH SUBSCRIPTION (BILLING) RECORD
 *
 * One row per branch — the branch-level counterpart to
 * BankSubscriptionEntity, introduced so each newly onboarded branch can
 * carry its own plan/billing-cycle/due-date/payment-gate independent of its
 * bank's own subscription (a bank might be on an ANNUAL plan while a brand
 * new branch under it starts on MONTHLY, for instance).
 *
 * Deliberately a MUCH smaller snapshot than BankSubscriptionEntity: only
 * `basePriceMonthly` is copied from the catalog plan (what this branch owes
 * per cycle) — none of the included-usage-cap/overage-price fields
 * (includedReadsPerMonth, overagePricePerRead, etc.) are duplicated here.
 * This is a deliberate scope decision, not an oversight: usage metering and
 * overage billing remain a BANK-level aggregate concern (see
 * BankSubscriptionService.getUsageByBranch()'s own doc comment — per-branch
 * usage is already visible as a transparency estimate there). Building a
 * second, parallel per-branch usage-cap-enforcement engine was explicitly
 * out of scope for what this entity exists to solve: plan selection +
 * billing-cycle due dates + a payment gate blocking branch activation.
 *
 * `planId` is kept for reference/display only, exactly like
 * BankSubscriptionEntity's — never read for pricing math.
 */
@Entity('branch_subscriptions')
export class BranchSubscriptionEntity extends BaseBankingEntity {
  // One subscription per branch — enforced at the DB level so a race
  // between two concurrent "assign plan" calls can never leave a branch
  // with two rows, same reasoning as BankSubscriptionEntity.bankId.
  @Index({ unique: true })
  @Column({ type: 'uuid' })
  branchId: string;

  @OneToOne(() => BranchEntity)
  @JoinColumn({ name: 'branchId' })
  branch: BranchEntity;

  // Denormalized for convenient bank-wide queries (e.g. "every branch
  // subscription under this bank") without a join through branches — never
  // the tenant-isolation source of truth, branchId always is.
  @Index()
  @Column({ type: 'uuid' })
  bankId: string;

  @Column({ type: 'uuid' })
  planId: string;

  @ManyToOne(() => SubscriptionPlanEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'planId' })
  plan: SubscriptionPlanEntity;

  @Column({ type: 'enum', enum: BillingCycle, default: BillingCycle.MONTHLY })
  billingCycle: BillingCycle;

  // --- Pricing snapshot — see class comment for why this is intentionally
  // just the base fee, not the full cap/overage set BankSubscriptionEntity
  // carries. ---
  @Column({ type: 'decimal', precision: 12, scale: 2 })
  basePriceMonthly: number;

  // --- Promotion snapshot — same mechanics as BankSubscriptionEntity's,
  // resolved via the same BankSubscriptionService.resolvePromotionSnapshot()
  // (that method takes a generic { basePriceMonthly } shape specifically so
  // both entities can share it without duplicating the resolution logic). ---
  @Column({ type: 'uuid', nullable: true })
  promotionId: string | null;

  @Column({ type: 'varchar', length: 50, nullable: true })
  promotionCode: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  promotionName: string | null;

  @Column({ type: 'decimal', precision: 12, scale: 2, default: 0 })
  promotionDiscountAmount: number;

  /** Bills still to get the offer's discount; null = no limit. */
  @Column({ type: 'integer', nullable: true })
  promotionCyclesLeft: number | null;

  @Column({ type: 'timestamptz' })
  subscribedAt: Date;

  // --- Due-date reminders (BillingReminderService now sweeps both this
  // table and bank_subscriptions in one run) — same semantics as
  // BankSubscriptionEntity.nextBillingDate/lastReminderStage/
  // lastReminderSentAt; see that entity's doc comments. ---
  @Column({ type: 'timestamptz' })
  nextBillingDate: Date;

  /** A plan change asked for at the end of the current period: the new
   *  terms, copied from the plan when it was asked for. */
  @Column({ type: 'jsonb', nullable: true })
  pendingTerms: Record<string, any> | null;

  /** When that change takes effect (the current period's end). */
  @Column({ type: 'timestamptz', nullable: true })
  pendingFrom: Date | null;

  @Column({ type: 'uuid', nullable: true })
  pendingRequestedBy: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  pendingRequestedAt: Date | null;

  @Column({ type: 'varchar', length: 20, nullable: true })
  lastReminderStage: ReminderStage | null;

  @Column({ type: 'timestamptz', nullable: true })
  lastReminderSentAt: Date | null;

  // --- Deposit gate — set the FIRST time an INITIAL_DEPOSIT payment is
  // recorded for this branch (BranchSubscriptionService.recordPayment()),
  // never cleared afterwards. This is what BranchesService's
  // deploy-checklist SUBSCRIPTION_DEPOSIT item reads before a branch can be
  // activated — "each newly onboarded branch must pay before becoming
  // operational" is enforced here, exactly mirroring the bank-level gate. ---
  @Column({ type: 'timestamptz', nullable: true })
  initialDepositCollectedAt: Date | null;

  // --- Unpaid deposit on a live branch (docs/plans.md): the pay-by date
  // ('YYYY-MM-DD'), set once by the reminder job to the branch's bill date,
  // and the deposit's own reminder de-duplication. ---
  @Column({ type: 'date', nullable: true })
  depositDueDate: string | null;

  @Column({ type: 'varchar', length: 20, nullable: true })
  depositReminderStage: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  depositReminderSentAt: Date | null;

  // --- The branch's own copy of its plan's terms (docs/plans.md), taken
  // when the plan is chosen, so a later price change on the plan never
  // changes what this branch already agreed to. ---
  /** The frequency's own price (null = monthly price x months). */
  @Column({ type: 'decimal', precision: 12, scale: 2, nullable: true, transformer: { to: (v: number | null) => v, from: (v: string | null) => (v === null ? null : Number(v)) } })
  cyclePrice: number | null;

  /** Optional features the plan includes (null = all). */
  @Column({ type: 'jsonb', nullable: true })
  features: string[] | null;

  @Column({ type: 'int', nullable: true })
  includedUsersPerBranch: number | null;

  @Column({ type: 'int', nullable: true })
  maxUsersPerBranch: number | null;

  @Column({ type: 'decimal', precision: 12, scale: 2, default: 0 })
  overagePricePerUser: number;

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

  /** The one-time onboarding deposit this branch pays before it opens. */
  @Column({ type: 'decimal', precision: 12, scale: 2, nullable: true, transformer: { to: (v: number | null) => v, from: (v: string | null) => (v === null ? null : Number(v)) } })
  onboardingFee: number | null;

  /** When the terms above were copied (null = a branch from before this). */
  @Column({ type: 'timestamptz', nullable: true })
  termsSnapshotAt: Date | null;

  /** Days the branch has to pay after a period ends. */
  @Column({ type: 'int', default: 0 })
  paymentTermsDays: number;

  /** A later pay-by date the platform granted for the current bill. */
  @Column({ type: 'timestamptz', nullable: true })
  paymentExtendedUntil: Date | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  paymentExtensionReason: string | null;
}
