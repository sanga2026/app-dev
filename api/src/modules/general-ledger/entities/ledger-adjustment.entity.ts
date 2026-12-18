import { Entity, Column, Index, ManyToOne, JoinColumn } from 'typeorm';
import { BaseBankingEntity } from '../../../common/entities/base-banking.entity';
import { UserEntity } from '../../users/entities/user.entity';
import { VoucherType } from './journal-entry.entity';

export type LedgerAdjustmentAction = 'ADD' | 'CHANGE' | 'REMOVE';
export type LedgerAdjustmentStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';

export interface LedgerAdjustmentLine {
  glAccountId: string;
  debit?: number;
  credit?: number;
  particular?: string;
  remarks?: string;
}

/**
 * One year-end adjustment to a branch's books.
 *
 * ADD posts a new voucher into the year. CHANGE reverses an existing voucher
 * (on its own date) and posts the corrected one. REMOVE only reverses it.
 * The journal is never edited: this row names the entries the adjustment
 * wrote (reversalEntryId, postedEntryId) once it is approved.
 */
@Entity('ledger_adjustments')
@Index(['bankId', 'branchId', 'financialYear'])
export class LedgerAdjustmentEntity extends BaseBankingEntity {
  @Column('uuid')
  bankId: string;

  @Column('uuid')
  branchId: string;

  @Column({ length: 40 })
  adjustmentNumber: string;

  /** "2025-26" */
  @Column({ length: 9 })
  financialYear: string;

  @Column({ type: 'date' })
  fyStart: string;

  @Column({ type: 'date' })
  fyEnd: string;

  @Column({ type: 'varchar', length: 10 })
  action: LedgerAdjustmentAction;

  @Column('uuid', { nullable: true })
  originalEntryId: string | null;

  @Column({ type: 'varchar', length: 40, nullable: true })
  originalEntryNumber: string | null;

  @Column({ type: 'numeric', precision: 18, scale: 2, nullable: true })
  originalAmount: string | null;

  @Column({ type: 'date', nullable: true })
  originalDate: string | null;

  /** Date of the new or corrected voucher; the reversal keeps the original's date. */
  @Column({ type: 'date' })
  entryDate: string;

  @Column({ type: 'varchar', length: 20, default: VoucherType.JOURNAL })
  voucherType: VoucherType;

  @Column({ type: 'text', nullable: true })
  narration: string | null;

  @Column({ length: 500 })
  reason: string;

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  lines: LedgerAdjustmentLine[];

  @Column({ type: 'numeric', precision: 18, scale: 2, default: 0 })
  totalAmount: string;

  @Column({ type: 'varchar', length: 12 })
  status: LedgerAdjustmentStatus;

  @Column('uuid', { nullable: true })
  reversalEntryId: string | null;

  @Column('uuid', { nullable: true })
  postedEntryId: string | null;

  @Column('uuid', { nullable: true })
  decidedBy: string | null;

  @ManyToOne(() => UserEntity, { nullable: true })
  @JoinColumn({ name: 'decidedBy' })
  decider?: UserEntity | null;

  @Column({ type: 'timestamptz', nullable: true })
  decidedAt: Date | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  decisionNote: string | null;
}
