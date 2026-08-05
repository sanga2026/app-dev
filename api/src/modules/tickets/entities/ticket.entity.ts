import { Entity, Column, Index, ManyToOne, JoinColumn } from 'typeorm';
import { BaseBankingEntity } from '../../../common/entities/base-banking.entity';
import { BankEntity } from '../../banks/entities/bank.entity';
import { BranchEntity } from '../../branches/entities/branch.entity';
import { UserEntity } from '../../users/entities/user.entity';

export enum TicketCategory {
  TECHNICAL_ISSUE = 'TECHNICAL_ISSUE',
  ACCOUNT_ACCESS = 'ACCOUNT_ACCESS',
  DATA_CORRECTION = 'DATA_CORRECTION',
  BILLING = 'BILLING',
  COMPLIANCE = 'COMPLIANCE',
  FEATURE_REQUEST = 'FEATURE_REQUEST',
  OTHER = 'OTHER',
}

export enum TicketPriority {
  LOW = 'LOW',
  MEDIUM = 'MEDIUM',
  HIGH = 'HIGH',
  URGENT = 'URGENT',
}

export enum TicketStatus {
  OPEN = 'OPEN',
  IN_PROGRESS = 'IN_PROGRESS',
  WAITING_ON_REPORTER = 'WAITING_ON_REPORTER',
  RESOLVED = 'RESOLVED',
  CLOSED = 'CLOSED',
}

export interface TicketAttachment {
  url: string;
  filename: string;
  mimeType: string;
  size: number;
  uploadedAt: string;
  uploadedBy: string;
}

/**
 * A support ticket a bank/branch-level tenant raises to the platform team —
 * the B2B support channel between an operating bank and BankingOS itself.
 * Deliberately separate from the retail CUSTOMER-facing world: a bank's own
 * end customers never see or create these.
 */
@Entity('support_tickets')
export class TicketEntity extends BaseBankingEntity {
  @Index()
  @Column({ type: 'uuid' })
  bankId: string;

  @ManyToOne(() => BankEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'bankId' })
  bank: BankEntity;

  // Null = a bank-wide issue, not specific to one branch.
  @Index()
  @Column({ type: 'uuid', nullable: true })
  branchId: string | null;

  @ManyToOne(() => BranchEntity, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'branchId' })
  branch: BranchEntity | null;

  @Column({ type: 'varchar', length: 150 })
  title: string;

  @Column({ type: 'text' })
  description: string;

  @Index()
  @Column({ type: 'enum', enum: TicketCategory, default: TicketCategory.OTHER })
  category: TicketCategory;

  @Index()
  @Column({
    type: 'enum',
    enum: TicketPriority,
    default: TicketPriority.MEDIUM,
  })
  priority: TicketPriority;

  @Index()
  @Column({ type: 'enum', enum: TicketStatus, default: TicketStatus.OPEN })
  status: TicketStatus;

  // Set at creation from priority (see TICKET_SLA_HOURS) — a fixed response-time
  // commitment, not recalculated if priority changes later (matches how a real
  // SLA clock works: it starts the moment the ticket was actually filed at that
  // priority).
  @Column({ type: 'timestamptz' })
  slaDueAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  resolvedAt: Date | null;

  // Which platform team member is actively handling this — null until picked up.
  @Column({ type: 'uuid', nullable: true })
  assignedToUserId: string | null;

  @ManyToOne(() => UserEntity, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'assignedToUserId' })
  assignedTo: UserEntity | null;

  @Column({ type: 'jsonb', default: [] })
  attachments: TicketAttachment[];
}
