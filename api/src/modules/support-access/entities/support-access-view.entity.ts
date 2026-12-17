import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

export type SupportAccessViewKind = 'ENTER' | 'VIEW' | 'CHANGE' | 'DENIED' | 'EXIT';

/**
 * One page or record a platform user opened inside a bank while in support
 * view (see SupportAccessService.enter()). Insert-only; the bank sees these
 * on the request. Holds the address that was opened, never the data itself.
 */
@Entity('support_access_views')
@Index(['grantId', 'createdAt'])
@Index(['bankId', 'createdAt'])
export class SupportAccessViewEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  grantId: string;

  @Column({ type: 'uuid' })
  bankId: string;

  @Column({ type: 'uuid' })
  userId: string;

  @Column({ type: 'varchar', length: 10, default: 'VIEW' })
  kind: SupportAccessViewKind;

  @Column({ type: 'varchar', length: 8, default: 'GET' })
  method: string;

  @Column({ type: 'varchar', length: 500, default: '' })
  path: string;

  @Column({ type: 'varchar', length: 60, default: '' })
  resource: string;

  @Column({ type: 'varchar', length: 80, nullable: true })
  recordId: string | null;

  @Column({ type: 'int', default: 200 })
  statusCode: number;

  @Column({ type: 'varchar', length: 45, nullable: true })
  ipAddress: string | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;
}
