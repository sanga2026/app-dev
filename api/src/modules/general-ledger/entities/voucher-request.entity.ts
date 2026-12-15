import {
  Entity, Column, ManyToOne, JoinColumn, Index,
} from 'typeorm';
import { BaseBankingEntity } from '../../../common/entities/base-banking.entity';
import { UserEntity } from '../../users/entities/user.entity';
import { VoucherType } from './journal-entry.entity';

export enum VoucherRequestStatus {
  PENDING = 'PENDING',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
  /** Withdrawn by whoever raised it, before anyone acted on it. */
  CANCELLED = 'CANCELLED',
}

/**
 * A manual voucher waiting for a second pair of eyes.
 *
 * Deliberately NOT a journal entry with a status column. The journal is the
 * books: everything in it is real, posted money, and every report reads it
 * without asking whether each row counts. Parking unapproved vouchers there
 * would mean every present and future query had to remember to filter them
 * out, and the one that forgets quietly puts money nobody authorised onto a
 * balance sheet. So a request lives here, holding its proposed lines as data,
 * and only becomes a journal entry when somebody approves it.
 *
 * The lines are stored as JSON rather than rows for the same reason: they are
 * a *proposal*, not postings, and the balanced-or-rejected trigger on
 * journal_lines should never see them.
 */
@Entity('voucher_requests')
@Index(['bankId', 'status'])
@Index(['bankId', 'requestNumber'], { unique: true })
export class VoucherRequestEntity extends BaseBankingEntity {
  @Column('uuid')
  bankId: string;

  @Column('uuid', { nullable: true })
  branchId: string | null;

  /** Human reference for the queue: VR-<FY>-<seq>, per bank. */
  @Column({ length: 30 })
  requestNumber: string;

  @Column({ type: 'varchar', length: 20, default: VoucherType.PAYMENT })
  voucherType: VoucherType;

  /** Value date of the voucher being proposed, not the date it was raised. */
  @Column({ type: 'date' })
  entryDate: string;

  @Column({ type: 'text', nullable: true })
  narration: string | null;

  @Column({ type: 'text', nullable: true })
  narrationKn: string | null;

  /**
   * The proposed lines, exactly as the maker entered them:
   * `{ glAccountId, debit, credit, particular, remarks }`.
   */
  @Column({ type: 'jsonb' })
  lines: Array<{
    glAccountId: string;
    debit?: number;
    credit?: number;
    particular?: string | null;
    remarks?: string | null;
  }>;

  /** Sum of the debit side, for the queue's list view and threshold checks. */
  @Column('decimal', { precision: 18, scale: 2, default: 0 })
  totalAmount: number;

  @Column({ type: 'varchar', length: 20, default: VoucherRequestStatus.PENDING })
  status: VoucherRequestStatus;

  /** The journal entry this became, once approved. */
  @Column('uuid', { nullable: true })
  postedEntryId: string | null;

  @Column('uuid', { nullable: true })
  decidedBy: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  decidedAt: Date | null;

  /** Required to reject — the maker has to be told what to fix. */
  @Column({ type: 'text', nullable: true })
  decisionReason: string | null;

  @ManyToOne(() => UserEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'created_by' })
  maker?: UserEntity;

  @ManyToOne(() => UserEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'decidedBy' })
  checker?: UserEntity;
}
