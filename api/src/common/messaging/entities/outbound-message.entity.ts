import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

export type OutboundChannel = 'EMAIL' | 'SMS' | 'WHATSAPP';
export type OutboundStatus = 'PENDING' | 'SENT' | 'GAVE_UP';

/**
 * An email/SMS/WhatsApp that could not be sent when it was due (no
 * internet, provider down). Sent again by OutboundQueueService until it
 * goes through or is too old. RLS tier F: written from background jobs,
 * read only by the platform/system pages.
 */
@Entity('outbound_messages')
@Index('IDX_outbound_messages_due', ['status', 'nextAttemptAt'])
export class OutboundMessageEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', nullable: true })
  bankId: string | null;

  @Column({ type: 'uuid', nullable: true })
  userId: string | null;

  @Column({ type: 'varchar', length: 10 })
  channel: OutboundChannel;

  @Column({ type: 'varchar', length: 200 })
  recipient: string;

  @Column({ type: 'varchar', length: 300, nullable: true })
  subject: string | null;

  @Column({ type: 'text' })
  text: string;

  @Column({ type: 'text', nullable: true })
  html: string | null;

  /** SMS template (DLT) details, when the channel needs one. */
  @Column({ type: 'jsonb', nullable: true })
  template: any;

  @Column({ type: 'varchar', length: 100 })
  operation: string;

  @Column({ type: 'varchar', length: 10, default: 'PENDING' })
  status: OutboundStatus;

  @Column({ type: 'int', default: 0 })
  attempts: number;

  @Column({ type: 'timestamptz' })
  nextAttemptAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  sentAt: Date | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  lastError: string | null;

  /** The message_log row to mark SENT when this finally goes out. */
  @Column({ type: 'uuid', nullable: true })
  messageLogId: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
