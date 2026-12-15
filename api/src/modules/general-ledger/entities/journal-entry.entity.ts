import { Entity, Column, Index, OneToMany } from 'typeorm';
import { BaseBankingEntity } from '../../../common/entities/base-banking.entity';
import { JournalLineEntity } from './journal-line.entity';

/** Where the entry came from. Automatic postings carry the event that
 *  produced them so any figure on a statement can be traced back to the
 *  customer transaction that caused it — the drill-down the legacy print
 *  previews cannot do. */
export enum JournalSource {
  AUTO = 'AUTO',
  MANUAL = 'MANUAL',
  OPENING = 'OPENING',
  REVERSAL = 'REVERSAL',
}

/** Mirrors the legacy voucher classes. RECEIPT/PAYMENT are the cash-book
 *  pair that the Receipt & Payment report slices on; CONTRA is cash moved
 *  between the society's own accounts (till to bank); JOURNAL is everything
 *  that touches no cash. */
export enum VoucherType {
  RECEIPT = 'RECEIPT',
  PAYMENT = 'PAYMENT',
  JOURNAL = 'JOURNAL',
  CONTRA = 'CONTRA',
}

@Entity('journal_entries')
export class JournalEntryEntity extends BaseBankingEntity {
  @Index()
  @Column({ type: 'uuid' })
  bankId: string;

  /** Books are kept per branch and consolidate at head office, which is how
   *  a cooperative society of this size actually operates. */
  @Index()
  @Column({ type: 'uuid', nullable: true })
  branchId: string | null;

  /** Bank-wide unique reference, e.g. JV-2026-000173. */
  @Index()
  @Column({ type: 'varchar', length: 30, nullable: true })
  entryNumber: string | null;

  /**
   * The Day Book's "Doc No" — restarts at 1 each day per branch, because
   * that is what staff read out to each other and what the printed day book
   * shows. Distinct from entryNumber, which never repeats.
   */
  @Column({ type: 'int', nullable: true })
  docNo: number | null;

  /**
   * Value date, not posting timestamp. A voucher entered today for
   * yesterday's business belongs in yesterday's Day Book, and every report
   * in the legacy system is driven by this date rather than by created_at.
   */
  @Index()
  @Column({ type: 'date' })
  entryDate: string;

  @Column({ type: 'varchar', length: 20, default: VoucherType.JOURNAL })
  voucherType: VoucherType;

  @Column({ type: 'varchar', length: 20, default: JournalSource.AUTO })
  source: JournalSource;

  /** The domain event, e.g. 'LOAN_DISBURSEMENT', 'DEPOSIT_INTEREST'. */
  @Index()
  @Column({ type: 'varchar', length: 60, nullable: true })
  sourceType: string | null;

  /** The row that caused it — a loan application, an account, a run. */
  @Index()
  @Column({ type: 'uuid', nullable: true })
  sourceId: string | null;

  /** The customer-facing posting this entry accounts for, when there is one.
   *  This is the link that makes "which transaction produced this figure"
   *  answerable in one hop. */
  @Index()
  @Column({ type: 'uuid', nullable: true })
  transactionId: string | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  narration: string | null;

  @Column({ type: 'varchar', length: 400, nullable: true })
  narrationKn: string | null;

  /** Denormalised sum of the debit side, equal by construction to the credit
   *  side (enforced by a deferred DB constraint, not by application code).
   *  Kept so a Day Book listing never has to aggregate lines to show totals. */
  @Column({
    type: 'numeric', precision: 18, scale: 2, default: 0,
    transformer: { to: (v: any) => v, from: (v: any) => parseFloat(v) },
  })
  totalAmount: number;

  /**
   * Journals are append-only. A mistake is corrected by a reversing entry
   * that cites the original, so the trail shows both what happened and what
   * was believed at the time — the same pattern transaction reversal already
   * uses on the customer side.
   */
  @Index()
  @Column({ type: 'uuid', nullable: true })
  reversalOfEntryId: string | null;

  @Column({ type: 'boolean', default: false })
  isReversed: boolean;

  @Column({ type: 'varchar', length: 300, nullable: true })
  reversalReason: string | null;

  @OneToMany(() => JournalLineEntity, (l) => l.entry, { cascade: ['insert'] })
  lines: JournalLineEntity[];
}
