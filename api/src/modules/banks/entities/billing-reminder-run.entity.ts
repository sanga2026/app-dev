import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
} from 'typeorm';
import { ReminderStage } from './bank-subscription.entity';

// A persisted record of one BillingReminderService.run() — mirrors
// InterestCreditingRunEntity/DepositRenewalRunEntity's shape (see those
// files' own class comments for the full reasoning), scaled down to this
// job's actual shape: billing reminders have no per-branch concept (a
// reminder targets a bank's own Bank Admins/Branch Managers as a group, not
// a specific branch), so this only fans out TWO tiers, not three —
//   1. one platform-total row (bankId = null)
//   2. one row per bank actually notified (bankId = X)
// — sharing one runBatchId per execution, same query-by-WHERE-clause
// reasoning as the other two run-history tables.
@Entity('billing_reminder_runs')
export class BillingReminderRunEntity {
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

  @Column({ type: 'int', default: 0 })
  subscriptionsChecked: number;

  @Column({ type: 'int', default: 0 })
  remindersSent: number;

  @Column({ type: 'jsonb', default: [] })
  errors: { id: string; message: string }[];

  // Per-bank line items — which stage fired and how many people got
  // notified for it, same tier fan-out as errors (platform row = every
  // bank's items; a bank row = just that bank's).
  @Column({ type: 'jsonb', default: [] })
  details: BillingReminderRunDetailItem[];
}

export interface BillingReminderRunDetailItem {
  bankId: string;
  bankName: string | null;
  // Set only when this line item is for one of the bank's BRANCH
  // subscriptions (see BranchSubscriptionEntity) rather than the bank's own
  // — both fold into the same per-bank Run row (see
  // BillingReminderService.run()'s own comment on why branch activity
  // wasn't given its own three-tier fan-out).
  branchId?: string | null;
  branchName?: string | null;
  stage: ReminderStage;
  recipientCount: number;
}
