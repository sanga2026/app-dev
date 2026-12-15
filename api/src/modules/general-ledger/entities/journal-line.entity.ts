import { Entity, Column, Index, ManyToOne, JoinColumn } from 'typeorm';
import { BaseBankingEntity } from '../../../common/entities/base-banking.entity';
import { JournalEntryEntity } from './journal-entry.entity';
import { GlAccountEntity } from './gl-account.entity';

/**
 * One side of a double entry.
 *
 * Debit and credit are kept as two non-negative columns rather than one
 * signed amount. It costs a column and buys three things that matter here:
 * the Day Book and Trial Balance print Dr and Cr as separate columns and can
 * select them without a CASE; "sum of debits equals sum of credits" is a
 * constraint a database can check directly; and a line can never be
 * ambiguously zero-signed. This is also how the legacy system stores it,
 * which keeps a side-by-side comparison during migration honest.
 */
@Entity('journal_lines')
export class JournalLineEntity extends BaseBankingEntity {
  @Index()
  @Column({ type: 'uuid' })
  bankId: string;

  @Index()
  @Column({ type: 'uuid' })
  entryId: string;

  @ManyToOne(() => JournalEntryEntity, (e) => e.lines, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'entryId' })
  entry: JournalEntryEntity;

  @Index()
  @Column({ type: 'uuid' })
  glAccountId: string;

  @ManyToOne(() => GlAccountEntity, { nullable: false })
  @JoinColumn({ name: 'glAccountId' })
  glAccount: GlAccountEntity;

  @Column({
    type: 'numeric', precision: 18, scale: 2, default: 0,
    transformer: { to: (v: any) => v, from: (v: any) => parseFloat(v) },
  })
  debit: number;

  @Column({
    type: 'numeric', precision: 18, scale: 2, default: 0,
    transformer: { to: (v: any) => v, from: (v: any) => parseFloat(v) },
  })
  credit: number;

  /**
   * The member account this line is FOR, on a control head. This is what
   * makes the ledger reconcilable: the control balance is the sum of its
   * lines, and the subsidiary balance is the sum of the accounts named here,
   * so a break can be traced to a member rather than just reported as a
   * number.
   */
  @Index()
  @Column({ type: 'uuid', nullable: true })
  accountId: string | null;

  /** Day Book "Particular" — the member's name or the payee, in whichever
   *  language it was captured. Denormalised on purpose: a printed day book
   *  from 2019 must still read correctly after the member is renamed. */
  @Column({ type: 'varchar', length: 250, nullable: true })
  particular: string | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  remarks: string | null;

  /** Print order within the entry, so the debit side reads before its
   *  credits exactly as it was composed. */
  @Column({ type: 'int', default: 0 })
  lineOrder: number;
}
