import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

/**
 * The wording of one message (see message-catalog.ts) on one channel in one
 * language.
 *
 * bankId NULL = from the platform. Rows with a `code` were delivered with
 * the platform: their wording never changes (the platform may only fill in
 * the SMS/WhatsApp provider's template id and switch them off). Banks copy a
 * template and change the copy, or write their own; which one goes out is
 * chosen in MessageTemplateDefaultEntity.
 */
@Entity('message_templates')
@Index('IDX_message_templates_bank_event', ['bankId', 'eventKey', 'channel'])
export class MessageTemplateEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', nullable: true })
  bankId: string | null;

  @Column({ type: 'varchar', length: 80, nullable: true })
  code: string | null;

  @Column({ type: 'varchar', length: 60 })
  eventKey: string;

  @Column({ type: 'varchar', length: 10 })
  channel: 'EMAIL' | 'SMS' | 'WHATSAPP' | 'IN_APP';

  @Column({ type: 'varchar', length: 5, default: 'en' })
  language: string;

  @Column({ type: 'varchar', length: 150 })
  name: string;

  /** Email only. */
  @Column({ type: 'varchar', length: 200, nullable: true })
  subject: string | null;

  @Column({ type: 'text' })
  body: string;

  /** SMS: the provider's id for the DLT-approved template. WhatsApp: the
   * Meta-approved template name. Empty = not registered yet. */
  @Column({ type: 'varchar', length: 120, nullable: true })
  providerTemplateId: string | null;

  /** The platform's choice for this message, channel and language. */
  @Column({ type: 'boolean', default: false })
  isDefault: boolean;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  @Column({ type: 'uuid', nullable: true })
  copiedFromId: string | null;

  @Column({ type: 'uuid', nullable: true })
  createdById: string | null;

  @Column({ type: 'uuid', nullable: true })
  updatedById: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
