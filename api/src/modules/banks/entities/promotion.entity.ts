import { Entity, Column, Index } from 'typeorm';
import { BaseBankingEntity } from '../../../common/entities/base-banking.entity';
import { BillingCycle } from './bank-subscription.entity';

export enum PromotionDiscountType {
  PERCENTAGE = 'PERCENTAGE',
  FLAT_AMOUNT = 'FLAT_AMOUNT',
}

/**
 * THE PROMOTIONS CATALOG
 *
 * Replaces what used to be a hardcoded BILLING_CYCLE_DISCOUNTS constant
 * (a flat 5%/15% off for Quarterly/Annual, baked into code) with a
 * Platform-Owner-managed table — the business can now run time-boxed
 * campaigns, code-gated offers, or adjust/retire the standing cycle
 * incentive without a deploy. See BankSubscriptionService.resolveForSubscribe
 * (via PromotionsService) for how one gets picked at subscribe/change-plan
 * time and BankSubscriptionEntity's promotion* snapshot columns for why the
 * RESULT is frozen onto the subscription rather than read live — identical
 * reasoning to why SubscriptionPlanEntity's pricing is snapshotted too.
 *
 * Two ways a promotion applies:
 *  - `autoApply: true` — the "always-on incentive" kind (e.g. "commit to
 *    Annual, save 15%"). The best-matching active one for the chosen cycle
 *    is applied automatically, no code needed. This is what replicates
 *    today's cycle-discount behavior as data instead of code (see the
 *    08-promotions seed for the two default rows that preserve it).
 *  - `autoApply: false` — a marketing campaign requiring the bank/admin to
 *    explicitly enter `code` at subscribe/change-plan time (e.g.
 *    "LAUNCH2026"). An invalid/expired/ineligible code is rejected
 *    outright, never silently ignored.
 *
 * Discounts only ever apply to the BASE fee for the cycle, never metered
 * overage — same principle the old cycle discount already followed (never
 * discount pay-as-you-go usage, only the committed base).
 */
@Entity('promotions')
export class PromotionEntity extends BaseBankingEntity {
  @Column({ type: 'varchar', length: 100 })
  name: string; // e.g. "Annual Commitment Discount", "Festive Launch Offer"

  @Index({ unique: true })
  @Column({ type: 'varchar', length: 50 })
  code: string; // e.g. "ANNUAL15", "LAUNCH2026" — always stored uppercase

  @Column({ type: 'varchar', length: 500, nullable: true })
  description: string | null;

  @Column({
    type: 'enum',
    enum: PromotionDiscountType,
    default: PromotionDiscountType.PERCENTAGE,
  })
  discountType: PromotionDiscountType;

  // PERCENTAGE: 0-100, applied against the cycle's base fee. FLAT_AMOUNT: a
  // rupee amount, applied once against the cycle's base fee (never scaled
  // again per month — "₹5,000 off" means ₹5,000 off the bill, not per
  // month of the cycle).
  @Column({ type: 'decimal', precision: 12, scale: 2 })
  discountValue: number;

  // null = eligible for every billing cycle; otherwise a specific subset
  // (e.g. only QUARTERLY, or only ANNUAL).
  @Column({ type: 'jsonb', nullable: true })
  applicableBillingCycles: BillingCycle[] | null;

  @Column({ type: 'boolean', default: false })
  autoApply: boolean;

  /** Only with autoApply: existing branches without an offer get it at
   *  their next bill, not just new sign-ups and plan changes. */
  @Column({ type: 'boolean', default: false })
  forExisting: boolean;

  @Column({ type: 'timestamptz', nullable: true })
  validFrom: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  validUntil: Date | null;

  // Soft-disable rather than delete — a bank already snapshotted onto a
  // retired promotion keeps its terms (see BankSubscriptionEntity), the
  // same pattern SubscriptionPlanEntity.isActive already established.
  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  /** ALL = any bank; SELECTED = only the banks in bankIds. */
  @Column({ type: 'varchar', length: 10, default: 'ALL' })
  audience: 'ALL' | 'SELECTED';

  @Column({ type: 'jsonb', nullable: true })
  bankIds: string[] | null;

  /** Total uses allowed across all banks and branches; null = no limit. */
  @Column({ type: 'integer', nullable: true })
  maxRedemptions: number | null;

  /** How many bills get the discount; null = while the plan lasts. */
  @Column({ type: 'integer', nullable: true })
  durationCycles: number | null;
}
