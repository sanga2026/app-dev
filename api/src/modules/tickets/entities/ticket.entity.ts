import { Entity, Column, Index, ManyToOne, JoinColumn } from 'typeorm';
import { BaseBankingEntity } from '../../../common/entities/base-banking.entity';
import { BankEntity } from '../../banks/entities/bank.entity';
import { BranchEntity } from '../../branches/entities/branch.entity';
import { UserEntity } from '../../users/entities/user.entity';

// Was a fixed Postgres enum — now a platform-managed reference list
// (ReferenceListKey.TICKET_CATEGORY, see reference-data module) since
// nothing in the codebase branches on a specific category value (confirmed
// in the 2026-08 dropdown audit), unlike TicketPriority/TicketStatus below.
// Kept as a plain string on the column; these constants are only the
// values the platform ships with by default, not an exhaustive set — a
// Platform Owner can add more via Reference Data without a code change.
export const DEFAULT_TICKET_CATEGORIES = [
  'TECHNICAL_ISSUE',
  'ACCOUNT_ACCESS',
  'DATA_CORRECTION',
  'BILLING',
  'COMPLIANCE',
  'FEATURE_REQUEST',
  'OTHER',
] as const;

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
/** `ticketNumber` (a plain platform-wide sequence — see the
 * AddTicketNumber migration's own doc comment) formatted the one way it's
 * ever shown to a human: `TKT-000123`. Single source of truth so the
 * picker, the grants table, and the tickets screen itself can never
 * disagree on the format. */
export function formatTicketNumber(ticketNumber: number): string {
  return `TKT-${String(ticketNumber).padStart(6, '0')}`;
}

@Entity('support_tickets')
export class TicketEntity extends BaseBankingEntity {
  // Platform-wide sequence, DB-generated (see the AddTicketNumber
  // migration) — never set by application code, always present after
  // insert. Display via formatTicketNumber(), never the raw int.
  @Index({ unique: true })
  @Column({ type: 'int' })
  ticketNumber: number;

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
  @Column({ type: 'varchar', length: 50, default: 'OTHER' })
  category: string;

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
  // Filtered by workload-aware auto-assign (open-ticket count per assignee)
  // and any "my assigned tickets" view.
  @Index()
  @Column({ type: 'uuid', nullable: true })
  assignedToUserId: string | null;

  @ManyToOne(() => UserEntity, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'assignedToUserId' })
  assignedTo: UserEntity | null;

  @Column({ type: 'jsonb', default: [] })
  attachments: TicketAttachment[];

  /** When the platform team first answered the customer (not internal notes). */
  @Column({ type: 'timestamptz', nullable: true })
  firstResponseAt: Date | null;

  /** Last reply, note or status change — lists sort by it. */
  @Column({ type: 'timestamptz', nullable: true })
  lastActivityAt: Date | null;
}

/** Statuses grouped for the list filter. */
export const TICKET_ACTIVE_STATUSES = [TicketStatus.OPEN, TicketStatus.IN_PROGRESS, TicketStatus.WAITING_ON_REPORTER];
export const TICKET_DONE_STATUSES = [TicketStatus.RESOLVED, TicketStatus.CLOSED];
