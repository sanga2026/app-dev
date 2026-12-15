import { Entity, Column, Index } from 'typeorm';
import { BaseBankingEntity } from '../../../common/entities/base-banking.entity';

export enum PeriodType {
  DAY = 'DAY',
  MONTH = 'MONTH',
  YEAR = 'YEAR',
}

/**
 * A closed accounting period — and, by being one, the lock that stops
 * anything being posted back into it.
 *
 * One table doing both jobs on purpose. The alternative is a `lockedUpTo`
 * date on a settings row, which is simpler to read but throws away the thing
 * an auditor actually asks for: WHO closed the books on that date, WHEN, what
 * the year's profit was, and whether anyone reopened it afterwards. A lock
 * that cannot answer "who locked this and why" is not much of a control.
 *
 * The lock test is therefore a query, not a field: an entry date is closed if
 * any un-reopened close covers it. Reopening writes `isReopened` rather than
 * deleting the row, so a year that was closed, reopened and closed again
 * leaves all three facts in the record.
 *
 * The financial year runs 1 April to 31 March, matching the society's books.
 */
@Entity('ledger_period_closes')
export class LedgerPeriodCloseEntity extends BaseBankingEntity {
  @Index()
  @Column({ type: 'uuid' })
  bankId: string;

  @Column({ type: 'varchar', length: 10 })
  periodType: PeriodType;

  @Index()
  @Column({ type: 'date' })
  fromDate: string;

  /** Inclusive. Everything on or before this date is locked. */
  @Index()
  @Column({ type: 'date' })
  toDate: string;

  /**
   * The year's surplus at the moment of closing, recorded here rather than
   * recomputed later — a reopened-and-reposted year would otherwise silently
   * change what the closed accounts said.
   */
  @Column({
    type: 'numeric', precision: 18, scale: 2, nullable: true,
    transformer: { to: (v: any) => v, from: (v: any) => (v == null ? null : parseFloat(v)) },
  })
  netProfit: number | null;

  /** The appropriation entry a year-end close posts, moving the surplus into
   *  reserves. Null for a day or month close, which move no money. */
  @Column({ type: 'uuid', nullable: true })
  appropriationEntryId: string | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  notes: string | null;

  @Index()
  @Column({ type: 'boolean', default: false })
  isReopened: boolean;

  @Column({ type: 'uuid', nullable: true })
  reopenedBy: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  reopenedAt: Date | null;

  /** Never optional in practice — reopening closed books is the kind of act
   *  that has to carry its justification with it. */
  @Column({ type: 'varchar', length: 300, nullable: true })
  reopenReason: string | null;
}
