import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In } from 'typeorm';
import {
  SystemLogEntity,
  SystemLogStatus,
  SystemLogActivity,
  SYSTEM_LOG_STATUSES,
} from './entities/system-log.entity';
import { NotificationsService } from '../notifications/notifications.service';
import { GlobalSettingsService } from '../global-settings/global-settings.service';
import { SystemLoggingService } from './system-logging.service';
import {
  SYSTEM_LOG_CAPTURE_KEY,
  normaliseCapture,
  SystemLogCapture,
} from './system-log-capture';
import { BankEntity } from '../banks/entities/bank.entity';
import { BranchEntity } from '../branches/entities/branch.entity';
import { UserEntity } from '../users/entities/user.entity';
import { TenantScope, ScopeLevel } from '../../common/utils/tenant-scope.util';
import {
  CodedNotFoundException,
  CodedBadRequestException,
  CodedForbiddenException,
} from '../../common/utils/coded-exception.util';

// The list/detail endpoints show WHERE a log occurred to a human viewer —
// bankId/branchId alone are raw UUIDs with no meaning to anyone reading this
// page, so every response attaches the resolved names alongside them. Never
// a real relation on SystemLogEntity itself (see that entity's own doc
// comment on why bankId/branchId stay plain, unconstrained columns), so this
// is a batched lookup rather than a join.
export type SystemLogWithNames = SystemLogEntity & {
  bankName: string | null;
  branchName: string | null;
};

export interface SystemLogFilters {
  severity?: string;
  status?: string;
  /** 'me', 'none' or a platform user's id. */
  assignee?: string;
  category?: string;
  resolved?: boolean;
  bankId?: string;
  branchId?: string;
  dateFrom?: string;
  dateTo?: string;
  search?: string;
  limit?: number;
  offset?: number;
}

/**
 * Backs the System Logs pages. Who sees which rows (TenantScope level):
 *  - PLATFORM: every bank's and branch's entries plus platform-wide ones
 *    (bankId null), optionally narrowed to one bank or branch.
 *  - BANK: that bank's entries only (bank-level and all its branches),
 *    optionally narrowed to one of its branches.
 *  - BRANCH: that branch's entries only.
 * Platform-wide entries (start-up, database, scheduled jobs, unauthenticated
 * requests) carry server internals and belong to the platform team alone.
 *
 * The platform team works entries like tickets: status, assignee, notes and
 * history. Bank and branch viewers read status and resolution notes only.
 */
@Injectable()
export class SystemLogsService {
  constructor(
    @InjectRepository(SystemLogEntity)
    private readonly repo: Repository<SystemLogEntity>,
    @InjectRepository(BankEntity)
    private readonly bankRepo: Repository<BankEntity>,
    @InjectRepository(BranchEntity)
    private readonly branchRepo: Repository<BranchEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    private readonly notifications: NotificationsService,
    private readonly globalSettings: GlobalSettingsService,
    private readonly systemLogging: SystemLoggingService,
  ) {}

  // One batched lookup per list() call, never one query per row — dedupes
  // to the actual distinct bankIds/branchIds present in this page's results.
  private async attachNames(
    logs: SystemLogEntity[],
  ): Promise<SystemLogWithNames[]> {
    const bankIds = [...new Set(logs.map((l) => l.bankId).filter((id): id is string => !!id))];
    const branchIds = [...new Set(logs.map((l) => l.branchId).filter((id): id is string => !!id))];
    const [banks, branches] = await Promise.all([
      bankIds.length ? this.bankRepo.find({ where: { id: In(bankIds) }, select: ['id', 'name'] }) : [],
      branchIds.length ? this.branchRepo.find({ where: { id: In(branchIds) }, select: ['id', 'name'] }) : [],
    ]);
    const bankNames = new Map<string, string>(banks.map((b): [string, string] => [b.id, b.name]));
    const branchNames = new Map<string, string>(branches.map((b): [string, string] => [b.id, b.name]));
    return logs.map((log) => ({
      ...log,
      bankName: log.bankId ? (bankNames.get(log.bankId) ?? null) : null,
      branchName: log.branchId ? (branchNames.get(log.branchId) ?? null) : null,
    }));
  }

  private applyScope(
    qb: ReturnType<Repository<SystemLogEntity>['createQueryBuilder']>,
    user: UserEntity,
  ) {
    const scope = TenantScope.getScopeLevel(user);
    if (scope === ScopeLevel.BANK) {
      qb.andWhere('log.bankId = :scopeBankId', { scopeBankId: user.bankId });
    } else if (scope === ScopeLevel.BRANCH) {
      qb.andWhere('log.bankId = :scopeBankId AND log.branchId = :scopeBranchId', {
        scopeBankId: user.bankId,
        scopeBranchId: user.branchId,
      });
    }
    return scope;
  }

  // dateFrom/dateTo feed straight into a TypeORM query — an unvalidated
  // garbage string would otherwise reach Postgres as an uncaught
  // "invalid input syntax for type timestamp" 500 (the same class of bug
  // found and fixed across Reports/Billing this review round).
  private assertValidDateString(
    value: string | undefined,
    fieldName: string,
  ): void {
    if (!value) return;
    if (Number.isNaN(new Date(value).getTime())) {
      throw new CodedBadRequestException('SYSTEM_LOGS.INVALID_DATE', `${fieldName} must be a valid date.`, { fieldName });
    }
  }

  /** The viewer's scope plus the page's filters. The header chips use the
   *  same bank/branch/date/kind/search filters as the list, so a chip's
   *  count is what the list shows after clicking it (status, severity and
   *  assignee are what the chips themselves pick). */
  private applyFilters(
    qb: ReturnType<Repository<SystemLogEntity>['createQueryBuilder']>,
    user: UserEntity,
    filters: SystemLogFilters,
    forChips = false,
  ) {
    const scope = this.applyScope(qb, user);

    // Platform viewers may narrow to one bank or branch; a bank viewer to one
    // of its own branches (applyScope already holds them to their bank). A
    // branch viewer is already held to their branch.
    if (scope === ScopeLevel.PLATFORM) {
      if (filters.branchId)
        qb.andWhere('log.branchId = :fBranchId', { fBranchId: filters.branchId });
      else if (filters.bankId === 'platform')
        qb.andWhere('log.bankId IS NULL');
      else if (filters.bankId)
        qb.andWhere('log.bankId = :fBankId', { fBankId: filters.bankId });
    } else if (scope === ScopeLevel.BANK && filters.branchId) {
      if (filters.branchId === 'bank') qb.andWhere('log.branchId IS NULL');
      else qb.andWhere('log.branchId = :fBranchId', { fBranchId: filters.branchId });
    }

    if (!forChips && filters.status) {
      const list = filters.status === 'ACTIVE' ? ['OPEN', 'IN_PROGRESS']
        : filters.status === 'CLOSED' ? ['RESOLVED', 'IGNORED']
        : filters.status.split(',').filter((x) => (SYSTEM_LOG_STATUSES as string[]).includes(x));
      if (!list.length) throw new CodedBadRequestException('SYSTEM_LOGS.INVALID_STATUS', 'Unknown status filter.');
      qb.andWhere('log.status IN (:...statuses)', { statuses: list });
    }
    if (!forChips && filters.assignee && scope === ScopeLevel.PLATFORM) {
      if (filters.assignee === 'none') qb.andWhere('log.assigneeId IS NULL');
      else qb.andWhere('log.assigneeId = :fAssignee', { fAssignee: filters.assignee === 'me' ? user.id : filters.assignee });
    }

    if (!forChips && filters.severity)
      qb.andWhere('log.severity = :severity', { severity: filters.severity });
    if (filters.category)
      qb.andWhere('log.category = :category', { category: filters.category });
    if (filters.resolved != null)
      qb.andWhere('log.resolved = :resolved', { resolved: filters.resolved });
    // A grouped entry counts in the range when it was last seen in it (or
    // first seen, before grouping existed) — not only on its first day.
    if (filters.dateFrom)
      qb.andWhere('COALESCE(log.lastSeenAt, log.createdAt) >= :dateFrom', { dateFrom: filters.dateFrom });
    if (filters.dateTo)
      qb.andWhere('log.createdAt <= :dateTo', { dateTo: filters.dateTo });
    if (filters.search) {
      qb.andWhere(
        '(log.message ILIKE :search OR log.reason ILIKE :search OR log.operation ILIKE :search)',
        {
          search: `%${filters.search}%`,
        },
      );
    }
  }

  async list(
    user: UserEntity,
    filters: SystemLogFilters,
  ): Promise<{ data: SystemLogWithNames[]; total: number }> {
    this.assertValidDateString(filters.dateFrom, 'dateFrom');
    this.assertValidDateString(filters.dateTo, 'dateTo');
    const qb = this.repo
      .createQueryBuilder('log')
      .leftJoinAndSelect('log.actor', 'actor')
      .leftJoinAndSelect('log.resolver', 'resolver')
      .leftJoinAndSelect('log.assignee', 'assignee');
    this.applyFilters(qb, user, filters);

    qb.orderBy('COALESCE(log.lastSeenAt, log.createdAt)', 'DESC')
      .addOrderBy('log.id', 'DESC')
      .limit(filters.limit ?? 20)
      .offset(filters.offset ?? 0);

    const [data, total] = await qb.getManyAndCount();
    const named = await this.attachNames(data);
    return { data: named.map((l) => this.forViewer(l, user)), total };
  }

  async getOne(id: string, user: UserEntity): Promise<SystemLogWithNames> {
    const log = await this.repo.findOne({
      where: { id },
      relations: ['actor', 'resolver', 'assignee'],
    });
    if (!log) throw new CodedNotFoundException('SYSTEM_LOGS.ENTRY_NOT_FOUND', 'Log entry not found.');
    this.assertVisible(log, user);
    const [withNames] = await this.attachNames([log]);
    return this.forViewer(withNames, user);
  }

  /** Bank and branch viewers see where the platform team is (status and the
   * resolution note), never who on the platform team or their working notes. */
  private forViewer(log: SystemLogWithNames, user: UserEntity): SystemLogWithNames {
    if (TenantScope.isPlatformUser(user)) return log;
    const out: any = { ...log, activity: [], assigneeId: null, assignee: null, resolvedBy: null, resolver: null };
    if (log.actor && !log.actor.bankId) out.actor = null;
    return out;
  }

  /** Role allows "Work on" (system-logs: update). */
  private static canWork(u: UserEntity): boolean {
    return (u.role as any)?.permissions?.['system-logs']?.update === true;
  }

  private assertPlatform(user: UserEntity) {
    if (!TenantScope.isPlatformUser(user)) {
      throw new CodedForbiddenException('SYSTEM_LOGS.PLATFORM_ONLY', 'Only the platform team works on system logs.');
    }
  }

  private nameOf(u: Partial<UserEntity> | null | undefined): string | null {
    if (!u) return null;
    return [u.firstName, u.lastName].filter(Boolean).join(' ') || u.email || null;
  }

  private async load(id: string, user: UserEntity): Promise<SystemLogEntity> {
    const log = await this.repo.findOne({ where: { id } });
    if (!log) throw new CodedNotFoundException('SYSTEM_LOGS.ENTRY_NOT_FOUND', 'Log entry not found.');
    this.assertVisible(log, user);
    return log;
  }

  private step(user: UserEntity, a: Omit<SystemLogActivity, 'at' | 'byId' | 'byName'>): SystemLogActivity {
    return { at: new Date().toISOString(), byId: user.id, byName: this.nameOf(user), ...a };
  }

  /** Kept for the older "Mark resolved" button: same as setting RESOLVED. */
  async resolve(id: string, user: UserEntity, resolutionNotes?: string): Promise<SystemLogWithNames> {
    return this.setStatus(id, user, 'RESOLVED', resolutionNotes);
  }

  async setStatus(id: string, user: UserEntity, status: string, note?: string | null): Promise<SystemLogWithNames> {
    this.assertPlatform(user);
    if (!(SYSTEM_LOG_STATUSES as string[]).includes(status)) {
      throw new CodedBadRequestException('SYSTEM_LOGS.INVALID_STATUS', 'Unknown status.');
    }
    const next = status as SystemLogStatus;
    const text = (note ?? '').trim().slice(0, 2000) || null;
    if ((next === 'RESOLVED' || next === 'IGNORED') && !text) {
      throw new CodedBadRequestException('SYSTEM_LOGS.NOTE_REQUIRED', 'Write what was done (or why it is ignored) before closing it.');
    }
    const log = await this.load(id, user);
    if (log.status === next && !text) return this.getOne(id, user);
    const from = log.status;
    log.status = next;
    log.resolved = next === 'RESOLVED' || next === 'IGNORED';
    if (log.resolved) {
      log.resolvedBy = user.id;
      log.resolvedAt = new Date();
      log.resolutionNotes = text;
    } else {
      log.resolvedBy = null;
      log.resolvedAt = null;
    }
    // Starting work on an unassigned entry takes it.
    if (next === 'IN_PROGRESS' && !log.assigneeId) {
      log.assigneeId = user.id;
      log.assignedAt = new Date();
      log.activity = [...(log.activity ?? []), this.step(user, { action: 'ASSIGNED', to: this.nameOf(user) })];
    }
    log.activity = [...(log.activity ?? []), this.step(user, { action: 'STATUS', from, to: next, note: text })];
    await this.repo.save(log);
    return this.getOne(id, user);
  }

  async assign(id: string, user: UserEntity, assigneeId: string | null): Promise<SystemLogWithNames> {
    this.assertPlatform(user);
    const log = await this.load(id, user);
    let assignee: UserEntity | null = null;
    if (assigneeId) {
      assignee = await this.userRepo.findOne({ where: { id: assigneeId, isActive: true }, relations: ['role'] });
      if (!assignee || assignee.bankId || assignee.branchId || !SystemLogsService.canWork(assignee)) {
        throw new CodedBadRequestException('SYSTEM_LOGS.ASSIGNEE_NOT_PLATFORM', 'Assign it to someone on the platform team whose role can work on System Logs.');
      }
    }
    if ((log.assigneeId ?? null) === (assigneeId ?? null)) return this.getOne(id, user);
    const prev = log.assigneeId ? await this.userRepo.findOne({ where: { id: log.assigneeId } }) : null;
    log.assigneeId = assignee?.id ?? null;
    log.assignedAt = assignee ? new Date() : null;
    log.activity = [...(log.activity ?? []), this.step(user, assignee
      ? { action: 'ASSIGNED', from: this.nameOf(prev), to: this.nameOf(assignee) }
      : { action: 'UNASSIGNED', from: this.nameOf(prev) })];
    await this.repo.save(log);
    if (assignee && assignee.id !== user.id) {
      await this.notifications.notify(assignee.id, {
        type: 'SYSTEM_LOG_ASSIGNED',
        alert: 'INAPP_SYSTEM_LOG_ASSIGNED',
        title: 'A system log was assigned to you',
        message: `${this.nameOf(user)} assigned you: ${log.message.slice(0, 160)}`,
        link: `/system-logs?log=${log.id}`,
        values: { 'alert.by': this.nameOf(user) ?? '', 'alert.reason': log.message.slice(0, 160), 'alert.ref': log.severity },
      }, user.id);
    }
    return this.getOne(id, user);
  }

  async addNote(id: string, user: UserEntity, note: string): Promise<SystemLogWithNames> {
    this.assertPlatform(user);
    const text = (note ?? '').trim().slice(0, 2000);
    if (!text) throw new CodedBadRequestException('SYSTEM_LOGS.NOTE_EMPTY', 'Write a note first.');
    const log = await this.load(id, user);
    log.activity = [...(log.activity ?? []), this.step(user, { action: 'NOTE', note: text })];
    await this.repo.save(log);
    return this.getOne(id, user);
  }

  /**
   * Close every open entry that is the same problem as this one (same kind,
   * status code, operation and wording, numbers and quoted values aside) —
   * across banks — with one note. For a flood like rate-limit refusals.
   */
  async closeSimilar(id: string, user: UserEntity, status: string, note: string): Promise<{ closed: number }> {
    this.assertPlatform(user);
    if (status !== 'RESOLVED' && status !== 'IGNORED') {
      throw new CodedBadRequestException('SYSTEM_LOGS.INVALID_STATUS', 'Close as resolved or ignored.');
    }
    const text = (note ?? '').trim().slice(0, 2000);
    if (!text) throw new CodedBadRequestException('SYSTEM_LOGS.NOTE_REQUIRED', 'Write what was done (or why it is ignored) before closing it.');
    const log = await this.load(id, user);
    const pattern = (m: string) => m.toLowerCase()
      .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '<id>')
      .replace(/'[^']*'|"[^"]*"/g, '<v>')
      .replace(/\d+/g, '<n>');
    const step = JSON.stringify([this.step(user, { action: 'STATUS', from: 'OPEN', to: status, note: `${text} (closed with all entries like it)` })]);
    const res = await this.repo.query(
      `UPDATE system_logs
          SET status = $1, resolved = true, "resolvedBy" = $2, "resolvedAt" = now(), "resolutionNotes" = $3,
              activity = COALESCE(activity, '[]'::jsonb) || $4::jsonb
        WHERE status IN ('OPEN', 'IN_PROGRESS')
          AND severity = $5 AND category = $6
          AND "statusCode" IS NOT DISTINCT FROM $7
          AND regexp_replace(regexp_replace(regexp_replace(lower(message),
                '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}', '<id>', 'g'),
                '''[^'']*''|"[^"]*"', '<v>', 'g'),
                '[0-9]+', '<n>', 'g') = $8
        RETURNING id`,
      [status, user.id, text, step, log.severity, log.category, log.statusCode, pattern(log.message)],
    );
    const rows = Array.isArray(res?.[0]) ? res[0] : res;
    return { closed: Array.isArray(rows) ? rows.length : 0 };
  }

  /** Active platform-team members an entry can be assigned to. */
  async assignees(user: UserEntity) {
    this.assertPlatform(user);
    const users = await this.userRepo.createQueryBuilder('u')
      .leftJoinAndSelect('u.role', 'role')
      .where('u.bankId IS NULL AND u.branchId IS NULL AND u.isActive = true')
      .orderBy('u.firstName', 'ASC')
      .getMany();
    // Only people whose role can work on System Logs — anyone else could
    // neither open the entry nor receive the bell message about it.
    return users
      .filter((u) => SystemLogsService.canWork(u))
      .map((u) => ({ id: u.id, name: this.nameOf(u), email: u.email }));
  }

  /** Counts for the page header, in the viewer's own scope. */
  async summary(user: UserEntity, filters: SystemLogFilters = {} as SystemLogFilters) {
    this.assertValidDateString(filters.dateFrom, 'dateFrom');
    this.assertValidDateString(filters.dateTo, 'dateTo');
    const qb = this.repo.createQueryBuilder('log')
      .select('log.status', 'status')
      .addSelect('log.severity', 'severity')
      .addSelect('COUNT(*)::int', 'n')
      .addSelect(`COUNT(*) FILTER (WHERE log.assigneeId = :me)::int`, 'mine')
      .addSelect(`COUNT(*) FILTER (WHERE log.assigneeId IS NULL)::int`, 'unassigned')
      .setParameter('me', user.id)
      .groupBy('log.status')
      .addGroupBy('log.severity');
    this.applyFilters(qb, user, filters, true);
    const rows: { status: string; severity: string; n: number; mine: number; unassigned: number }[] = await qb.getRawMany();
    const open = rows.filter((r) => r.status === 'OPEN' || r.status === 'IN_PROGRESS');
    const sum = (list: typeof rows, f: (r: (typeof rows)[number]) => number) => list.reduce((a, r) => a + Number(f(r) || 0), 0);
    return {
      open: sum(rows.filter((r) => r.status === 'OPEN'), (r) => r.n),
      inProgress: sum(rows.filter((r) => r.status === 'IN_PROGRESS'), (r) => r.n),
      resolved: sum(rows.filter((r) => r.status === 'RESOLVED'), (r) => r.n),
      ignored: sum(rows.filter((r) => r.status === 'IGNORED'), (r) => r.n),
      openCritical: sum(open.filter((r) => r.severity === 'CRITICAL'), (r) => r.n),
      mine: TenantScope.isPlatformUser(user) ? sum(open, (r) => r.mine) : 0,
      unassigned: TenantScope.isPlatformUser(user) ? sum(open, (r) => r.unassigned) : 0,
    };
  }

  async getCapture(user: UserEntity): Promise<SystemLogCapture> {
    this.assertPlatform(user);
    return this.systemLogging.captureRules();
  }

  async setCapture(user: UserEntity, raw: unknown): Promise<SystemLogCapture> {
    this.assertPlatform(user);
    const rules = normaliseCapture(raw);
    const value = JSON.stringify(rules);
    const all = await this.globalSettings.getAllSettings();
    if (all[SYSTEM_LOG_CAPTURE_KEY] === undefined) {
      await this.globalSettings.createSetting({
        key: SYSTEM_LOG_CAPTURE_KEY, value, type: 'json' as any,
        description: 'What System Logs records: levels, kinds, routine refusals, and how long repeats are grouped.',
      } as any, user.id);
    } else {
      await this.globalSettings.updateSetting(SYSTEM_LOG_CAPTURE_KEY, { value } as any, user.id);
    }
    return this.systemLogging.captureRules();
  }

  /** 404s (not 403) when out of scope — same "don't confirm the row even
   * exists" convention InterestCreditingService.getRun()'s caller uses. */
  private assertVisible(log: SystemLogEntity, user: UserEntity): void {
    if (TenantScope.isPlatformUser(user)) return;
    const notFound = () => new CodedNotFoundException('SYSTEM_LOGS.ENTRY_NOT_FOUND', 'Log entry not found.');
    // Platform-wide entries belong to the platform team alone.
    if (log.bankId === null || log.bankId !== user.bankId) throw notFound();
    if (user.branchId && log.branchId !== user.branchId) throw notFound();
  }
}
