import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
} from 'typeorm';

// A persisted record of one LoanReminderService.run() sweep — mirrors
// BillingReminderRunEntity's exact shape/fan-out (see that file's own class
// comment): one platform-total row (bankId = null) plus one row per bank
// that actually had an overdue loan touched, all sharing one runBatchId.
// Tier C (bankId nullable) — same tier as billing_reminder_runs/
// interest_crediting_runs/deposit_renewal_runs, see rls-table-tiers.const.ts.
@Entity('loan_reminder_runs')
export class LoanReminderRunEntity {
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
  loansChecked: number;

  // Customer emails actually sent (excludes loans skipped for having no
  // customer email on file — those still count toward loansChecked and show
  // up in errors[] instead).
  @Column({ type: 'int', default: 0 })
  remindersSent: number;

  // Distinct staff in-app notifications fired across every loan this run
  // touched — a separate counter from remindersSent since one loan can
  // notify several branch staff at once.
  @Column({ type: 'int', default: 0 })
  staffNotified: number;

  @Column({ type: 'jsonb', default: [] })
  errors: { id: string; message: string }[];

  @Column({ type: 'jsonb', default: [] })
  details: LoanReminderRunDetailItem[];
}

export interface LoanReminderRunDetailItem {
  bankId: string;
  bankName: string | null;
  loanId: string;
  loanNumber: string | null;
  accountId: string;
  customerName: string | null;
  riskBucket: string;
  daysOverdue: number;
  emailSent: boolean;
  staffNotifiedCount: number;
}
