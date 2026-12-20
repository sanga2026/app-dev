import { Entity, Column, Index, ManyToOne, JoinColumn } from 'typeorm';
import { BaseBankingEntity } from '../../../common/entities/base-banking.entity';
import { BankEntity } from './bank.entity';
import { BranchEntity } from '../../branches/entities/branch.entity';

/**
 * INITIAL_DEPOSIT is the one-time payment that must be recorded before a
 * bank is ever allowed to deploy (see BanksService.getDeployChecklist()'s
 * SUBSCRIPTION_DEPOSIT check) — the platform's "we've been paid, this
 * tenant can go live" gate. It is a non-refundable onboarding fee: once
 * collected it is never returned, and it is never credited/deducted
 * against any later RECURRING billing cycle — the two payment types are
 * accounted for completely independently (see
 * BankSubscriptionService.recordPayment()). RECURRING covers every
 * payment after that, following the plan's own billing-cycle due dates
 * (BankSubscriptionEntity.nextBillingDate) — this app has no
 * payment-gateway integration (see BillingReminderService's doc comment),
 * so recording one is how platform staff confirm a payment received
 * outside the system actually happened.
 */
export enum SubscriptionPaymentType {
  INITIAL_DEPOSIT = 'INITIAL_DEPOSIT',
  RECURRING = 'RECURRING',
}

/**
 * A RECORD that money was actually received from a bank for its
 * subscription. Manually entered by platform staff (there is no live
 * payment-processing transaction behind this — see the type doc comment
 * above) — this is the ledger BanksService.getDeployChecklist() and
 * BillingReminderService's overdue-nagging both defer to for "has this
 * bank actually paid," closing the exact gap BillingReminderService's own
 * class comment flags ("if a real payment gateway/invoicing flow is ever
 * built, this is the piece that would need replacing").
 */
@Entity('subscription_payments')
export class SubscriptionPaymentEntity extends BaseBankingEntity {
  @Index()
  @Column({ type: 'uuid' })
  bankId: string;

  @ManyToOne(() => BankEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'bankId' })
  bank: BankEntity;

  // Null = this is a BANK-level payment (against bank_subscriptions). Set
  // (alongside bankId, which stays the owning bank either way) = this is a
  // BRANCH-level payment (against branch_subscriptions) — see
  // BranchSubscriptionEntity's class comment for why branches got their own
  // independent plan/payment gate. One shared ledger table for both scopes
  // rather than a second payments table, exactly like how this table
  // already carries every bank's payments in one place.
  @Index()
  @Column({ type: 'uuid', nullable: true })
  branchId: string | null;

  @ManyToOne(() => BranchEntity, { onDelete: 'CASCADE', nullable: true })
  @JoinColumn({ name: 'branchId' })
  branch: BranchEntity | null;

  @Column({ type: 'enum', enum: SubscriptionPaymentType })
  paymentType: SubscriptionPaymentType;

  @Column({ type: 'decimal', precision: 12, scale: 2 })
  amount: number;

  // When the payment was actually received — defaults to now at record
  // time, but kept as its own field (not just createdAt) so a payment
  // received a few days ago can still be logged accurately today.
  @Column({ type: 'timestamptz' })
  paymentDate: Date;

  @Column({ type: 'varchar', length: 100, nullable: true })
  referenceNumber: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  notes: string | null;

  /** Which bills this payment paid, and how much of each (RECURRING only).
   * What is not allocated is an advance held for the next bill. */
  @Column({ type: 'jsonb', nullable: true })
  allocations: { billId: string; billNumber: string; amount: number }[] | null;

  /** Given back to the bank so far (refunds done or in progress). Never more than the unused part. */
  @Column({ type: 'decimal', precision: 12, scale: 2, default: 0 })
  refundedAmount: number;

  /** How the money came: CASH, UPI, BANK_TRANSFER, CHEQUE, GATEWAY (online) or OTHER. */
  @Column({ type: 'varchar', length: 20, default: 'OTHER' })
  method: string;

  /** Online payments: which gateway, and its own payment and order ids. */
  @Column({ type: 'varchar', length: 20, nullable: true })
  gateway: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  gatewayPaymentId: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  gatewayOrderId: string | null;
}
