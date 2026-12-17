import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/**
 * One line per life event of a bank or branch: onboarded, deployed,
 * suspended (and why), reactivated, moved to an office server, licence
 * issued. Insert-only; nothing ever edits or deletes a row. Read by the
 * platform (customer history, analytics) and by the bank's own admin for
 * their bank.
 */
@Entity('tenant_lifecycle_events')
@Index(['bankId', 'createdAt'])
export class TenantLifecycleEventEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'bank_id' })
  bankId: string;

  @Column({ type: 'uuid', name: 'branch_id', nullable: true })
  branchId: string | null;

  @Column({ type: 'varchar', length: 40 })
  action: string;

  @Column({ type: 'varchar', length: 40, name: 'reason_code', nullable: true })
  reasonCode: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  note: string | null;

  /** Null = done by the system (e.g. automatic suspension for non-payment). */
  @Column({ type: 'uuid', name: 'actor_id', nullable: true })
  actorId: string | null;

  @Column({ type: 'varchar', length: 200, name: 'actor_name', nullable: true })
  actorName: string | null;

  @Column({ type: 'jsonb', nullable: true })
  details: Record<string, unknown> | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;
}
