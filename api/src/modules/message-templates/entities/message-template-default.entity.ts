import { Column, Entity, PrimaryGeneratedColumn, Unique, UpdateDateColumn } from 'typeorm';

/** The template a bank sends for one message, channel and language. */
@Entity('message_template_defaults')
@Unique('UQ_message_template_defaults_choice', ['bankId', 'eventKey', 'channel', 'language'])
export class MessageTemplateDefaultEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  bankId: string;

  @Column({ type: 'varchar', length: 60 })
  eventKey: string;

  @Column({ type: 'varchar', length: 10 })
  channel: string;

  @Column({ type: 'varchar', length: 5 })
  language: string;

  @Column({ type: 'uuid' })
  templateId: string;

  @Column({ type: 'uuid', nullable: true })
  updatedById: string | null;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
