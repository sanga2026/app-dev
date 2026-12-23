import { Entity, Column, Index } from 'typeorm';
import { BaseBankingEntity } from '../../../common/entities/base-banking.entity';

export enum SubscriptionBillStatus {
  OPEN = 'OPEN',
  PARTIALLY_PAID = 'PARTIALLY_PAID',
  PAID = 'PAID',
}

/** One priced line of a bill — what the bank is being charged for and how it was worked out. */
export interface SubscriptionBillLine {
  /** BASE | DISCOUNT | BRANCHES | USERS | READS | WRITES | WORKFLOW */
  code: string;
  quantity: number;
  /** How much of `quantity` the plan includes for this period. */
  included: number;
  /** Units beyond what's included that are charged for. */
  chargeable: number;
  unitPrice: number;
  amount: number;
  /** Months the unit price is charged for (branches and users above the plan). */
  months?: number;
  /** What a one-time line is for, e.g. the branch name for BRANCH_SETUP. */
  note?: string;
}

/**
 * The bill for ONE billing period of a bank's (or a branch's) subscription.
 *
 * Before bills existed, the amount owed was never recorded anywhere: the
 * subscription screen showed a live estimate off the current calendar
 * month's usage, a pay-as-you-go month's usage vanished when the month
 * turned, and any recurring payment — of any size — advanced the cycle and
 * lifted a non-payment suspension. A bill fixes the figure at the end of a
 * period, from the usage actually logged between `usageFrom` and
 * `usageTo`, and payments are allocated against it until it is PAID.
 *
 * `periodStart`/`periodEnd` are the cycle (periodEnd = the due date);
 * `usageFrom`/`usageTo` are the exact window whose usage was counted. They
 * differ only when a bill is raised early (a payment taken before the due
 * date) — the next bill then counts from this bill's `usageTo`, so no
 * metered call is ever billed twice or dropped.
 */
@Entity('subscription_bills')
@Index('IDX_subscription_bills_bank', ['bankId'])
@Index('IDX_subscription_bills_branch', ['branchId'])
export class SubscriptionBillEntity extends BaseBankingEntity {
  @Column({ type: 'uuid' })
  bankId: string;

  /** Null for the bank's own subscription; set for a branch subscription. */
  @Column({ type: 'uuid', nullable: true })
  branchId: string | null;

  @Column({ type: 'varchar', length: 30, unique: true })
  billNumber: string;

  @Column({ type: 'timestamptz' })
  periodStart: Date;

  /** The due date — this cycle's nextBillingDate. */
  @Column({ type: 'timestamptz' })
  periodEnd: Date;

  @Column({ type: 'timestamptz' })
  usageFrom: Date;

  @Column({ type: 'timestamptz' })
  usageTo: Date;

  @Column({ type: 'varchar', length: 100 })
  planName: string;

  @Column({ type: 'varchar', length: 20 })
  billingModel: string;

  @Column({ type: 'varchar', length: 20 })
  billingCycle: string;

  @Column({ type: 'jsonb', default: () => `'[]'` })
  lines: SubscriptionBillLine[];

  @Column({ type: 'decimal', precision: 12, scale: 2, default: 0 })
  baseAmount: number;

  @Column({ type: 'decimal', precision: 12, scale: 2, default: 0 })
  discountAmount: number;

  /** The offer that gave this bill's discount (null = none). */
  @Column({ type: 'uuid', nullable: true })
  promotionId: string | null;

  @Column({ type: 'decimal', precision: 12, scale: 2, default: 0 })
  overageAmount: number;

  @Column({ type: 'decimal', precision: 12, scale: 2 })
  totalAmount: number;

  @Column({ type: 'decimal', precision: 12, scale: 2, default: 0 })
  amountPaid: number;

  @Column({ type: 'varchar', length: 20, default: SubscriptionBillStatus.OPEN })
  status: SubscriptionBillStatus;

  @Column({ type: 'timestamptz', nullable: true })
  paidAt: Date | null;
}
