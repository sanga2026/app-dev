import { Entity, Column, Index, ManyToOne, JoinColumn } from 'typeorm';
import { BaseBankingEntity } from '../../../common/entities/base-banking.entity';
import { TicketEntity, TicketAttachment } from './ticket.entity';

@Entity('support_ticket_comments')
export class TicketCommentEntity extends BaseBankingEntity {
  @Index()
  @Column({ type: 'uuid' })
  ticketId: string;

  @ManyToOne(() => TicketEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'ticketId' })
  ticket: TicketEntity;

  @Column({ type: 'text' })
  message: string;

  @Column({ type: 'jsonb', default: [] })
  attachments: TicketAttachment[];

  // Platform-only note, never surfaced to the reporting bank/branch — for
  // internal handoff context ("waiting on infra team", "duplicate of #123").
  @Column({ type: 'boolean', default: false })
  isInternalNote: boolean;
}
