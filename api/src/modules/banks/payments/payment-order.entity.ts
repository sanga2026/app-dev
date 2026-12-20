import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

/** One online checkout attempt (docs/payments.md). CREATED → PAID or FAILED. */
@Entity('payment_orders')
export class PaymentOrderEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  bankId: string;

  /** INITIAL_DEPOSIT or RECURRING, as for a payment the platform records. */
  @Column({ type: 'varchar', length: 20 })
  paymentType: string;

  @Column({ type: 'decimal', precision: 12, scale: 2, transformer: { to: (v: number) => v, from: (v: string) => Number(v) } })
  amount: number;

  @Column({ type: 'varchar', length: 3, default: 'INR' })
  currency: string;

  @Column({ type: 'varchar', length: 20 })
  provider: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  providerOrderId: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  providerPaymentId: string | null;

  /** CREATED, PAID, FAILED */
  @Column({ type: 'varchar', length: 20, default: 'CREATED' })
  status: string;

  @Column({ type: 'varchar', length: 300, nullable: true })
  failureReason: string | null;

  /** The subscription payment recorded once the gateway confirmed it. */
  @Column({ type: 'uuid', nullable: true })
  paymentId: string | null;

  @Column({ type: 'uuid', nullable: true })
  createdBy: string | null;

  /** How the payer chose to pay: UPI, CREDIT_CARD, DEBIT_CARD, NETBANKING, WALLET. */
  @Column({ type: 'varchar', length: 20, nullable: true })
  payMode: string | null;

  /** The branch whose bill this pays (null = the bank's own bill). */
  @Column({ type: 'uuid', nullable: true })
  branchId: string | null;

  /** The branch whose user paid, or null for head office. */
  @Column({ type: 'uuid', nullable: true })
  payerBranchId: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  paidAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
