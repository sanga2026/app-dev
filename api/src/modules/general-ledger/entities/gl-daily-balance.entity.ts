import { Entity, Column, PrimaryGeneratedColumn, Index } from 'typeorm';

/**
 * One head's movement on one day.
 *
 * A derived rollup, not a second set of books: every figure here is the sum
 * of journal lines that remain the only source of truth. It exists because
 * summing 3.9 million lines to draw a balance sheet measured 5.5 seconds,
 * while summing the same money as ~66,000 daily rows measured 61 ms — the
 * same answer, ninety times faster, because a year of one head's postings
 * collapses to 365 rows.
 *
 * Deliberately MOVEMENT, not a running balance. A running balance has to
 * cascade: one back-dated entry rewrites every later day for that head, and
 * this app allows back-dated value dates (a voucher entered today for
 * yesterday's business belongs in yesterday's book). Movement touches only
 * the day it belongs to, so a back-dated posting is a single upsert and can
 * never leave later days stale.
 *
 * No audit columns: a cache has no history worth keeping, and it can be
 * rebuilt from the journal at any time.
 */
@Entity('gl_daily_balances')
@Index('UQ_gdb_head_day', ['bankId', 'glAccountId', 'date'], { unique: true })
@Index('IDX_gdb_bank_date', ['bankId', 'date'])
export class GlDailyBalanceEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  bankId: string;

  /**
   * Whose books this movement belongs to. NULL is head office's own.
   *
   * Part of the grain, not a filter: the society's software runs one
   * installation per branch, so a branch statement has to be as cheap to draw
   * as a bank-wide one. A bank-wide figure is these rows summed across
   * branches.
   */
  @Column('uuid', { nullable: true })
  branchId: string | null;

  @Column('uuid')
  glAccountId: string;

  /** The entry's VALUE date, matching journal_entries.entryDate. */
  @Column({ type: 'date' })
  date: string;

  @Column('decimal', { precision: 18, scale: 2, default: 0 })
  debit: number;

  @Column('decimal', { precision: 18, scale: 2, default: 0 })
  credit: number;
}
