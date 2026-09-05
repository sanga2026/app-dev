import { Entity, Column, ManyToOne, JoinColumn, Index } from 'typeorm';
import { BaseBankingEntity } from '../../../common/entities/base-banking.entity';
import { LoanApplicationEntity } from './loan-application.entity';

/**
 * One row per overdue-loan reminder actually sent — whether by the
 * LoanReminderService cron sweep or a staff member's manual "Send Reminder"
 * button on account-detail. This is the per-account history the
 * account-detail page's risk banner reads (LoanReminderService
 * .getLastReminder()) to show "last sent on X" and let staff decide whether
 * a retrigger is warranted, rather than firing blind.
 *
 * `channel` is a plain varchar (not a real Postgres enum), same convention
 * as LoanSettlementAdjustmentEntity.mode/LoanAuditLogEntity.action —
 * deliberately EMAIL-only for now but built to grow (SMS/push/WhatsApp)
 * without a schema migration: a new channel is just a new string value and
 * a new send implementation in LoanReminderService, this table's shape
 * never needs to change for it.
 *
 * Tier A (bankId NOT NULL, no platform escape hatch) — same tier as
 * loan_settlement_adjustments, for the same reason: real per-customer
 * financial-contact history, not platform-shared data.
 */
@Entity('loan_reminder_logs')
export class LoanReminderLogEntity extends BaseBankingEntity {
  @Index()
  @Column({ type: 'uuid', nullable: false })
  bankId: string;

  @Index()
  @Column({ type: 'uuid', nullable: false })
  branchId: string;

  @Index()
  @Column({ type: 'uuid', nullable: false })
  accountId: string;

  @Index()
  @Column({ type: 'uuid', nullable: false })
  loanApplicationId: string;

  @ManyToOne(() => LoanApplicationEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'loanApplicationId' })
  loan: LoanApplicationEntity;

  // Snapshot of the SMA-0/1/2/Substandard/Doubtful bucket AT SEND TIME (see
  // loan-risk.util.ts) — never re-derived later, so a reminder sent while a
  // loan was SMA-1 still reads as SMA-1 in history even after the loan
  // progresses (or gets settled) afterward.
  @Column({ type: 'varchar', length: 20 })
  riskBucket: string;

  @Column({ type: 'int' })
  daysOverdue: number;

  @Column({ type: 'varchar', length: 20, default: 'EMAIL' })
  channel: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  recipientEmail: string | null;

  // False when the customer has no email on file, or the send itself
  // failed (see errorMessage) — the row is still written either way so
  // "last attempted" stays visible, not just "last successful".
  @Column({ type: 'boolean', default: false })
  emailSent: boolean;

  @Column({ type: 'int', default: 0 })
  staffNotifiedCount: number;

  @Column({ type: 'text', nullable: true })
  errorMessage: string | null;

  @Column({ type: 'varchar', length: 10 })
  triggeredBy: 'CRON' | 'MANUAL';
}
