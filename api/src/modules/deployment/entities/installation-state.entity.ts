import { Column, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

/**
 * Facts about this installation as a whole (not about any one bank): the
 * licence file, when it first started, the last update check, the last
 * off-site backup copy. One row per key. No bankId, no row-level security
 * (RLS tier D) — see docs/on-premise.md.
 */
@Entity('installation_state')
export class InstallationStateEntity {
  @PrimaryColumn({ type: 'varchar', length: 60 })
  key: string;

  @Column({ type: 'jsonb' })
  value: any;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
