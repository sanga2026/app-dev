import { Column, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

/** How a bank's messages look and which language they go out in. */
@Entity('message_preferences')
export class MessagePreferenceEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', unique: true })
  bankId: string;

  /** 'BRANCH' = the branch's own language (its data-entry language). */
  @Column({ type: 'varchar', length: 6, default: 'BRANCH' })
  language: string;

  /** Name at the top of emails; empty = the bank's name. */
  @Column({ type: 'varchar', length: 120, nullable: true })
  senderName: string | null;

  @Column({ type: 'varchar', length: 7, nullable: true })
  accentColor: string | null;

  /** Line at the bottom of emails. */
  @Column({ type: 'varchar', length: 300, nullable: true })
  emailFooter: string | null;

  @Column({ type: 'uuid', nullable: true })
  updatedById: string | null;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
