import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  Index,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { UserEntity } from '../../users/entities/user.entity';
import { BankEntity } from '../../banks/entities/bank.entity';
import { BranchEntity } from '../../branches/entities/branch.entity';
import { TicketEntity } from '../../tickets/entities/ticket.entity';

export type SupportAccessGrantStatus = 'PENDING' | 'APPROVED' | 'DENIED' | 'REVOKED' | 'EXPIRED';
export type SupportAccessGrantScope = 'READ_ONLY' | 'READ_WRITE';

/**
 * ONE ROW = one time-boxed, audited exception letting a platform-scoped
 * user (no bankId/branchId) reach one bank's PLATFORM_RESTRICTED_RESOURCES
 * (customers/accounting/loans/reports/etc — see the const's own doc
 * comment) for a specific reason, for a bounded window. This is the ONLY
 * mechanism that can grant that access — PermissionsGuard's deny list
 * checks for an ACTIVE (status='APPROVED', unexpired) row here, nothing
 * else can substitute.
 *
 * Two modes, switched by the `REQUIRE_BANK_APPROVAL_FOR_SUPPORT_ACCESS`
 * global setting (default off): self-service (a grant is created directly
 * as APPROVED — the original Phase-1 shape) or bank-approval-required (a
 * grant is created as PENDING and does nothing until a bank-tier user of
 * the target bank calls approve()/deny() — see SupportAccessService). Only
 * PENDING -> APPROVED starts the real access window; see
 * `requestedDurationMinutes` below for why.
 *
 * `status` transitions: PENDING -> APPROVED (approve()) or PENDING ->
 * DENIED (deny()) or PENDING -> EXPIRED (left unapproved past its
 * approval-deadline expiresAt); APPROVED -> REVOKED (revoke()) or APPROVED
 * -> EXPIRED (lazily flipped the next time it's read past expiresAt — see
 * SupportAccessService.reflectExpiry()). Never re-activated once
 * DENIED/REVOKED/EXPIRED; a new need creates a new row.
 */
@Entity('support_access_grants')
@Index(['bankId', 'status'])
@Index(['requestedByUserId', 'status'])
export class SupportAccessGrantEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  bankId: string;

  @ManyToOne(() => BankEntity, { nullable: false })
  @JoinColumn({ name: 'bankId' })
  bank: BankEntity;

  // Null = bank-wide (the original shape — a bank-level decider, typically
  // Bank Admin, approves). Set = this request is about ONE branch's data
  // specifically; only that branch's own manager-tier staff can decide it
  // (see SupportAccessService.assertDecider()) — routes branch-level
  // investigations to the people who actually run that branch instead of
  // bottlenecking every request through the Bank Admin.
  @Column({ type: 'uuid', nullable: true })
  branchId: string | null;

  @ManyToOne(() => BranchEntity, { nullable: true })
  @JoinColumn({ name: 'branchId' })
  branch: BranchEntity | null;

  @Column({ type: 'uuid' })
  requestedByUserId: string;

  @ManyToOne(() => UserEntity, { nullable: false })
  @JoinColumn({ name: 'requestedByUserId' })
  requestedBy: UserEntity;

  @Column({ type: 'text' })
  reason: string;

  // The real ticket this request is about — required for every new grant
  // (CreateSupportAccessGrantDto.ticketId), searchable/selectable from the
  // requester's own bank-scoped ticket list rather than typed freely.
  // Nullable at the column level only because older rows predate this link
  // (see AddSupportAccessTicketLink migration).
  @Column({ type: 'uuid', nullable: true })
  ticketId: string | null;

  @ManyToOne(() => TicketEntity, { nullable: true })
  @JoinColumn({ name: 'ticketId' })
  ticket: TicketEntity | null;

  // Server-derived snapshot of the linked ticket at request time — "TKT-
  // 000123 — <title>", never client-supplied — so every existing read path
  // (grants table, notifications) keeps a human-readable reference without
  // an extra join.
  @Column({ type: 'varchar', length: 180, nullable: true })
  ticketReference: string | null;

  // Subset of PLATFORM_RESTRICTED_RESOURCES — stored as text[] rather than a
  // second join table since a grant's resource list never needs its own
  // independent lifecycle (it's fixed at creation, only the grant itself is
  // revoked/expires as a whole).
  @Column({ type: 'text', array: true })
  resources: string[];

  @Column({ type: 'varchar', length: 20, default: 'READ_ONLY' })
  scope: SupportAccessGrantScope;

  @Column({ type: 'varchar', length: 20, default: 'APPROVED' })
  status: SupportAccessGrantStatus;

  // What the requester actually asked for (capped at 60 at creation). While
  // PENDING, `expiresAt` below is the APPROVAL DEADLINE, not the access
  // window — approve() recomputes expiresAt as now + this value, so a
  // grant that sat waiting for sign-off doesn't lose usable time from it.
  @Column({ type: 'int', default: 60 })
  requestedDurationMinutes: number;

  @Column({ type: 'timestamptz' })
  expiresAt: Date;

  @Column({ type: 'uuid', nullable: true })
  decidedByUserId: string | null;

  @ManyToOne(() => UserEntity, { nullable: true })
  @JoinColumn({ name: 'decidedByUserId' })
  decidedBy: UserEntity | null;

  @Column({ type: 'timestamptz', nullable: true })
  decidedAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  revokedAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  revokedByUserId: string | null;

  @ManyToOne(() => UserEntity, { nullable: true })
  @JoinColumn({ name: 'revokedByUserId' })
  revokedBy: UserEntity | null;

  // The bank's own words when it approved or refused the request.
  @Column({ type: 'varchar', length: 500, nullable: true })
  decisionNote: string | null;

  // First time the platform user opened the bank's screens under this
  // request (support view), the last page they opened, and how many pages.
  @Column({ type: 'timestamptz', nullable: true })
  enteredAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  lastActivityAt: Date | null;

  @Column({ type: 'int', default: 0 })
  viewCount: number;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
