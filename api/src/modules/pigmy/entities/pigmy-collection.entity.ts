import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

/**
 * One door-step pigmy collection. The money is the linked CREDIT
 * transaction; this row says who collected it and when. Insert-only.
 */
@Entity('pigmy_collections')
export class PigmyCollectionEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' }) bankId: string;
  @Column({ type: 'uuid' }) branchId: string;
  @Column({ type: 'uuid' }) accountId: string;
  @Column({ type: 'uuid' }) customerId: string;
  @Column({ type: 'uuid' }) transactionId: string;

  @Column({ type: 'numeric', precision: 18, scale: 2 })
  amount: string;

  /** The phone's own id for this collection: a resend with the same id returns the first result. */
  @Column({ type: 'varchar', length: 64 })
  clientRef: string;

  /** When the agent took the money (the phone's clock; earlier than posting if it was offline). */
  @Column({ type: 'timestamptz' })
  collectedAt: Date;

  @Column({ type: 'uuid' }) collectedBy: string;

  @Column({ type: 'varchar', length: 200, nullable: true })
  collectedByName: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  note: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
