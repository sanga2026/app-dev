import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
} from 'typeorm';

// A persisted record of one DepositRenewalService.run() — same three-tier
// fan-out (platform-total / per-bank / per-branch rows sharing one
// runBatchId) as InterestCreditingRunEntity; see that file for the full
// rationale. Kept as its own dedicated table (not folded into
// interest_crediting_runs) because renewal is a dedicated job with its own
// schedule and its own "which accounts are even eligible" rule (only FD/RD
// accounts whose product has autoRenewalEnabled), not a superset/subset of
// interest crediting.
@Entity('deposit_renewal_runs')
export class DepositRenewalRunEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ type: 'uuid', nullable: true })
  runBatchId: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  runAt: Date;

  @Column({ type: 'varchar', length: 10 })
  triggeredBy: 'CRON' | 'MANUAL';

  @Column({ type: 'uuid', nullable: true })
  triggeredByUserId: string | null;

  @Index()
  @Column({ type: 'uuid', nullable: true })
  bankId: string | null;

  @Index()
  @Column({ type: 'uuid', nullable: true })
  branchId: string | null;

  @Column({ type: 'int', default: 0 })
  maturedAccountsChecked: number;

  @Column({ type: 'int', default: 0 })
  accountsRenewed: number;

  @Column({
    type: 'numeric',
    precision: 18,
    scale: 2,
    default: 0,
    transformer: { to: (v: any) => v, from: (v: any) => parseFloat(v) },
  })
  totalInterestRealized: number;

  @Column({ type: 'jsonb', default: [] })
  errors: { id: string; message: string }[];

  // Per-account line items this row's scope actually renewed — lets the
  // System Jobs detail view show which deposit renewed to what rate/date,
  // not just the aggregate count.
  @Column({ type: 'jsonb', default: [] })
  details: DepositRenewalRunDetailItem[];
}

export interface DepositRenewalRunDetailItem {
  id: string;
  reference: string; // accountNumber
  accountType: string;
  oldInterestRate: number | null;
  newInterestRate: number;
  oldMaturityDate: string;
  newMaturityDate: string;
  interestRealized: number;
  balanceAfter: number;
  customerName?: string | null;
  /** For links from Run details (2026-12-24). */
  bankId?: string | null;
  branchId?: string | null;
}
