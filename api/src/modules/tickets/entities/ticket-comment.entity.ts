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

  // Denormalized from ticket.bankId — Tier E in the RLS design (see
  // AddBankIdToDerivedTables migration's doc comment): RLS needs bankId
  // directly on the row to filter without a per-row subquery against the
  // parent. Always set from ticket.bankId at creation, never independently.
  @Index()
  @Column({ type: 'uuid' })
  bankId: string;

  @Column({ type: 'text' })
  message: string;

  @Column({ type: 'jsonb', default: [] })
  attachments: TicketAttachment[];

  // Platform-only note, never surfaced to the reporting bank/branch — for
  // internal handoff context ("waiting on infra team", "duplicate of #123").
  @Column({ type: 'boolean', default: false })
  isInternalNote: boolean;

  /** Which side wrote it. An internal note is seen only by its own side:
   * PLATFORM notes never reach the bank, BANK notes never reach the
   * platform. NULL on rows written before sides existed (an internal note
   * then was always the platform's). */
  @Column({ type: 'varchar', length: 10, nullable: true })
  noteSide: TicketNoteSide | null;

  /** MESSAGE: someone wrote it. EVENT: the system recorded a status,
   * priority or assignment change. */
  @Column({ type: 'varchar', length: 20, default: 'MESSAGE' })
  kind: 'MESSAGE' | 'EVENT';
}

export type TicketNoteSide = 'PLATFORM' | 'BANK';
