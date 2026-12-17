import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

export type MessageLogStatus = 'SENT' | 'QUEUED' | 'FAILED' | 'SKIPPED';

/**
 * One row per message per channel: what went out, what waits to be sent
 * again, and what was not sent and why. Counts SMS/WhatsApp/email for the
 * bank's bill. Never holds the text itself (it can carry a password) and
 * only the last digits of a phone number.
 *
 * RLS tier F: written from background work after the request has ended;
 * reads are limited to the bank in the service.
 */
@Entity('message_log')
@Index('IDX_message_log_bank_created', ['bankId', 'createdAt'])
export class MessageLogEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', nullable: true })
  bankId: string | null;

  @Column({ type: 'uuid', nullable: true })
  branchId: string | null;

  @Column({ type: 'varchar', length: 60 })
  eventKey: string;

  @Column({ type: 'varchar', length: 10 })
  channel: string;

  @Column({ type: 'varchar', length: 120, nullable: true })
  recipient: string | null;

  @Column({ type: 'varchar', length: 5, nullable: true })
  language: string | null;

  @Column({ type: 'uuid', nullable: true })
  templateId: string | null;

  @Column({ type: 'varchar', length: 10 })
  status: MessageLogStatus;

  @Column({ type: 'varchar', length: 300, nullable: true })
  reason: string | null;

  /** SMS parts (each part is charged); 1 for email and WhatsApp. */
  @Column({ type: 'int', default: 1 })
  parts: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  sentAt: Date | null;
}
