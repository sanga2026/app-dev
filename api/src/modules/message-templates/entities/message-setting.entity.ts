import { Column, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

/**
 * A message switched on or off for one channel. No row = on (every message
 * is on for a new bank). bankId NULL = the platform's switch, for every bank.
 */
@Entity('message_settings')
export class MessageSettingEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', nullable: true })
  bankId: string | null;

  @Column({ type: 'varchar', length: 60 })
  eventKey: string;

  @Column({ type: 'varchar', length: 10 })
  channel: string;

  @Column({ type: 'boolean' })
  enabled: boolean;

  @Column({ type: 'uuid', nullable: true })
  updatedById: string | null;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
