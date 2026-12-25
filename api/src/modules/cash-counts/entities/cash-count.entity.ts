import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

/**
 * One count of a branch's cash drawer, note by note.
 *
 * Insert-only: nothing updates or deletes a row. `bookBalance` is the Cash in
 * Hand ledger balance at the moment of counting, so the difference shown later
 * is exactly what the counter saw, even after more cash is posted.
 */
@Entity('cash_counts')
export class CashCountEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  bankId: string;

  @Column({ type: 'uuid' })
  branchId: string;

  /** The branch's working date the count belongs to (YYYY-MM-DD). */
  @Column({ type: 'date' })
  countDate: string;

  /** Pieces per denomination, e.g. { "N500": 12, "C10": 4 }. */
  @Column({ type: 'jsonb', default: () => `'{}'::jsonb` })
  denominations: Record<string, number>;

  @Column({ type: 'numeric', precision: 18, scale: 2 })
  countedTotal: string;

  @Column({ type: 'numeric', precision: 18, scale: 2 })
  bookBalance: string;

  /** countedTotal − bookBalance: above zero is excess cash, below is a shortage. */
  @Column({ type: 'numeric', precision: 18, scale: 2 })
  difference: string;

  @Column({ type: 'varchar', length: 500, nullable: true })
  note: string | null;

  @Column({ type: 'uuid' })
  countedBy: string;

  /** Copied at save time, so the sheet still reads right if the user is renamed. */
  @Column({ type: 'varchar', length: 200, nullable: true })
  countedByName: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
