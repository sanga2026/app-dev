import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
} from 'typeorm';

// A persisted record of one InterestCreditingService.run() — otherwise this
// job's activity only ever existed in server console logs, invisible to
// anyone without direct server access. The job itself always runs
// platform-wide (every bank/branch, every time — selectively skipping a
// branch would mean some customers stop earning credited interest while
// others don't, which isn't a real banking practice), but its RESULTS are
// broken down for reporting: every run persists THREE tiers of rows sharing
// the same runBatchId —
//   1. one platform-total row   (bankId = null,   branchId = null)
//   2. one row per bank touched (bankId = X,      branchId = null)
//   3. one row per branch touched (bankId = X,    branchId = Y)
// — so the history view can filter straight to any of the three tiers with
// a simple WHERE clause instead of aggregating at query time.
@Entity('interest_crediting_runs')
export class InterestCreditingRunEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  // Groups the platform/bank/branch rows produced by one single execution
  // of run() together — they share this but each has its own createdAt-ish
  // runAt (all effectively the same instant, just not byte-identical).
  // Nullable purely so `synchronize: true` can ADD this column onto an
  // already-populated table without a backfill migration — run() always
  // sets it, so in practice it's never actually null for a new row.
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
  depositAccountsChecked: number;

  @Column({ type: 'int', default: 0 })
  depositAccountsCredited: number;

  @Column({
    type: 'numeric',
    precision: 18,
    scale: 2,
    default: 0,
    transformer: { to: (v: any) => v, from: (v: any) => parseFloat(v) },
  })
  totalDepositInterestCredited: number;

  @Column({ type: 'int', default: 0 })
  loansChecked: number;

  @Column({ type: 'int', default: 0 })
  loansAccrued: number;

  @Column({
    type: 'numeric',
    precision: 18,
    scale: 2,
    default: 0,
    transformer: { to: (v: any) => v, from: (v: any) => parseFloat(v) },
  })
  totalLoanInterestAccrued: number;

  @Column({ type: 'jsonb', default: [] })
  errors: { id: string; message: string }[];

  // Per-account/per-loan line items actually credited/accrued by this row's
  // scope (platform row = everything; bank row = that bank's; branch row =
  // that branch's) — same fan-out as errors above. Lets the System Jobs
  // detail view answer "which accounts got how much" instead of only the
  // aggregate count/total, without a second table.
  @Column({ type: 'jsonb', default: [] })
  details: InterestCreditingRunDetailItem[];
}

export interface InterestCreditingRunDetailItem {
  type: 'DEPOSIT' | 'LOAN';
  id: string;
  reference: string; // accountNumber for deposits, loanNumber (or id) for loans
  accountType?: string; // deposit accounts only
  interestRate?: number | null;
  interestFrequency?: string | null; // deposit payout freq / loan accrual freq
  balanceAfter?: number; // new currentBalance (deposits) / new interestOutstanding (loans)
  amount: number;
  customerName?: string | null;
  /** For links from Run details (2026-12-24): the account (deposit, or the
   *  loan's own account), the loan, and the interest transaction's reference. */
  accountId?: string | null;
  loanId?: string | null;
  txnReference?: string | null;
  bankId?: string | null;
  branchId?: string | null;
}
