import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { UserEntity } from '../../users/entities/user.entity';

export type SystemLogSeverity = 'CRITICAL' | 'ERROR' | 'WARNING' | 'INFO';
export type SystemLogCategory =
  | 'API_ERROR'
  | 'BUSINESS_LOGIC'
  | 'DATABASE'
  | 'EXTERNAL_SERVICE'
  | 'SCHEDULED_JOB'
  | 'STARTUP_SHUTDOWN'
  | 'SYSTEM';

/** Where the platform team is with an entry. RESOLVED and IGNORED are closed;
 * a repeat of an IGNORED entry is counted on it and stays ignored. */
export type SystemLogStatus = 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'IGNORED';
export const SYSTEM_LOG_STATUSES: SystemLogStatus[] = ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'IGNORED'];

/** One step in an entry's history (assigned, status changed, note added). */
export interface SystemLogActivity {
  at: string;
  byId: string | null;
  byName: string | null;
  action: 'ASSIGNED' | 'UNASSIGNED' | 'STATUS' | 'NOTE';
  from?: string | null;
  to?: string | null;
  note?: string | null;
}

export interface SystemLogBreadcrumb {
  step: string;
  at: string; // ISO timestamp
  data?: Record<string, any>;
}

/**
 * The one durable record of "something broke" across the whole app —
 * distinct from DataAuditLogEntity (a compliance trail of successful
 * mutations) and from InterestCreditingRunEntity's own per-account error
 * array (stays local to that one job's history; this table only reflects a
 * whole-run catastrophic failure, not each skipped account).
 *
 * Written by SystemLoggingService.logError() — either directly by a
 * try/catch in a high-value flow (richer `operation`/`breadcrumbs`), or as
 * the safety net by SystemLogExceptionFilter for anything else that would
 * otherwise just become a bare 500 with nothing recorded. bankId/branchId
 * null means a platform-wide/global event (visible to every tenant, not
 * just Platform Owner) — see SystemLogsService's tenant-scoped list query.
 */
@Entity('system_logs')
export class SystemLogEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ type: 'varchar', length: 10 })
  severity: SystemLogSeverity;

  @Index()
  @Column({ type: 'varchar', length: 20 })
  category: SystemLogCategory;

  @Column({ type: 'varchar', length: 500 })
  message: string;

  @Column({ type: 'text', nullable: true })
  reason: string | null;

  @Column({ type: 'text', nullable: true })
  stackTrace: string | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  operation: string | null;

  @Index()
  @Column({ type: 'uuid', nullable: true })
  bankId: string | null;

  @Index()
  @Column({ type: 'uuid', nullable: true })
  branchId: string | null;

  @Column({ type: 'uuid', nullable: true })
  userId: string | null;

  // Who was authenticated when this fired, if anyone (many system logs are
  // unauthenticated/background-job failures with no actor at all). Never
  // shown to a bank/branch viewer if it was a Platform Owner — see
  // AuditIdentityInterceptor's ACTOR_KEYS.
  @ManyToOne(() => UserEntity, { nullable: true })
  @JoinColumn({ name: 'userId' })
  actor: UserEntity;

  @Column({ type: 'varchar', length: 10, nullable: true })
  httpMethod: string | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  path: string | null;

  @Column({ type: 'int', nullable: true })
  statusCode: number | null;

  @Column({ type: 'varchar', length: 45, nullable: true })
  ipAddress: string | null;

  @Column({ type: 'jsonb', nullable: true })
  context: Record<string, any> | null;

  @Column({ type: 'jsonb', nullable: true })
  breadcrumbs: SystemLogBreadcrumb[] | null;

  @Index()
  @Column({ type: 'boolean', default: false })
  resolved: boolean;

  @Column({ type: 'uuid', nullable: true })
  resolvedBy: string | null;

  @ManyToOne(() => UserEntity, { nullable: true })
  @JoinColumn({ name: 'resolvedBy' })
  resolver: UserEntity;

  @Column({ type: 'timestamptz', nullable: true })
  resolvedAt: Date | null;

  @Column({ type: 'text', nullable: true })
  resolutionNotes: string | null;

  @Column({ type: 'varchar', length: 20, default: 'OPEN' })
  status: SystemLogStatus;

  @Column({ type: 'uuid', nullable: true })
  assigneeId: string | null;

  @ManyToOne(() => UserEntity, { nullable: true })
  @JoinColumn({ name: 'assigneeId' })
  assignee: UserEntity;

  @Column({ type: 'timestamptz', nullable: true })
  assignedAt: Date | null;

  /** Same problem, same place → same fingerprint; a repeat bumps
   * `occurrences` and `lastSeenAt` on the open entry instead of a new row. */
  @Column({ type: 'varchar', length: 64, nullable: true })
  fingerprint: string | null;

  @Column({ type: 'int', default: 1 })
  occurrences: number;

  @Column({ type: 'timestamptz', nullable: true })
  lastSeenAt: Date | null;

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  activity: SystemLogActivity[];

  @Index()
  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
