import { Injectable, Logger } from '@nestjs/common';
import { personName } from '../notifications/alert-values';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  TicketEntity,
  TicketPriority,
  TicketStatus,
  TICKET_ACTIVE_STATUSES,
  TICKET_DONE_STATUSES,
  formatTicketNumber,
} from './entities/ticket.entity';
import { TicketCommentEntity, TicketNoteSide } from './entities/ticket-comment.entity';
import { UserEntity } from '../users/entities/user.entity';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import { codedMessage } from '../../common/utils/coded-message.util';
import {
  CodedForbiddenException,
  CodedNotFoundException,
  CodedBadRequestException,
} from '../../common/utils/coded-exception.util';
import { CreateTicketDto } from './dto/create-ticket.dto';
import { UpdateTicketDto } from './dto/update-ticket.dto';
import { UpdateTicketStatusDto } from './dto/update-ticket-status.dto';
import { CreateTicketCommentDto } from './dto/create-ticket-comment.dto';
import { GlobalSettingsService } from '../global-settings/global-settings.service';
import { NotificationsService } from '../notifications/notifications.service';
import { SystemLoggingService } from '../system-logs/system-logging.service';
import { EntityChangeLogService } from '../../common/services/entity-change-log.service';
import { ReferenceValueService } from '../reference-data/reference-value.service';
import { ReferenceListKey } from '../reference-data/entities/reference-list-entry.entity';

// Response-time commitments — the SLA clock starts the moment a ticket is
// filed at that priority and never moves, even if priority changes later.
// Fallback only: a platform operator can override these live via the
// TICKET_SLA_HOURS global setting (a JSON object keyed by priority) —
// see resolveSlaHours() below. These defaults apply whenever that setting is
// unset, or missing/invalid for the specific priority being filed.
const DEFAULT_TICKET_SLA_HOURS: Record<TicketPriority, number> = {
  [TicketPriority.URGENT]: 4,
  [TicketPriority.HIGH]: 24,
  [TicketPriority.MEDIUM]: 72,
  [TicketPriority.LOW]: 168,
};

export interface TicketListFilters {
  status?: TicketStatus;
  priority?: TicketPriority;
  bankId?: string;
  /** Narrow to one specific branch's tickets — e.g. the support-access
   * request form's ticket picker once a branch has been chosen there. */
  branchId?: string;
  /** Narrow to bank-wide tickets only (branchId IS NULL) — the same
   * request form's ticket picker when only a bank (no branch) has been
   * chosen, so the justifying ticket can't be one filed against some
   * other, unrelated branch of that bank. Ignored if `branchId` is set. */
  bankLevelOnly?: boolean;
  search?: string;
  assignedToUserId?: string;
  unassigned?: boolean;
  /** ACTIVE (open, in progress, waiting) or DONE (resolved, closed). */
  statusGroup?: 'ACTIVE' | 'DONE';
  /** mine: platform → assigned to me; bank → raised by me. */
  view?: 'mine' | 'unassigned' | 'all';
  limit?: number;
  offset?: number;
}

/** Status names in each language, for bell messages. */
const STATUS_WORDS: Record<TicketStatus, { en: string; kn: string; hi: string }> = {
  [TicketStatus.OPEN]: { en: 'Open', kn: 'ತೆರೆದಿದೆ', hi: 'खुला' },
  [TicketStatus.IN_PROGRESS]: { en: 'In progress', kn: 'ಪ್ರಗತಿಯಲ್ಲಿ', hi: 'प्रगति में' },
  [TicketStatus.WAITING_ON_REPORTER]: { en: 'Waiting for your reply', kn: 'ನಿಮ್ಮ ಉತ್ತರಕ್ಕಾಗಿ ಕಾಯುತ್ತಿದೆ', hi: 'आपके उत्तर की प्रतीक्षा' },
  [TicketStatus.RESOLVED]: { en: 'Resolved', kn: 'ಪರಿಹರಿಸಲಾಗಿದೆ', hi: 'हल हुआ' },
  [TicketStatus.CLOSED]: { en: 'Closed', kn: 'ಮುಚ್ಚಲಾಗಿದೆ', hi: 'बंद' },
};

@Injectable()
export class TicketsService {
  private readonly logger = new Logger(TicketsService.name);

  constructor(
    @InjectRepository(TicketEntity)
    private readonly repo: Repository<TicketEntity>,
    @InjectRepository(TicketCommentEntity)
    private readonly commentRepo: Repository<TicketCommentEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    private readonly globalSettings: GlobalSettingsService,
    private readonly notificationsService: NotificationsService,
    private readonly systemLogging: SystemLoggingService,
    private readonly changeLogService: EntityChangeLogService,
    private readonly referenceValues: ReferenceValueService,
  ) {}

  /** Fire-and-forget System Log capture — mirrors the identical helper
   * already proven in BranchesService/RolesService/etc. */
  private logSecurityEvent(params: {
    message: string;
    operation: string;
    requester: UserEntity;
    context?: Record<string, unknown>;
  }): void {
    this.systemLogging
      .logError({
        severity: 'WARNING',
        category: 'BUSINESS_LOGIC',
        message: params.message,
        operation: params.operation,
        bankId: params.requester.bankId ?? null,
        branchId: params.requester.branchId ?? null,
        userId: params.requester.id,
        statusCode: 403,
        context: params.context,
      })
      .catch(() => {});
  }

  // Ticket statuses that still count against an agent's live workload — a
  // RESOLVED/CLOSED ticket no longer occupies their bandwidth.
  private static readonly OPEN_STATUSES = [
    TicketStatus.OPEN,
    TicketStatus.IN_PROGRESS,
    TicketStatus.WAITING_ON_REPORTER,
  ];

  /** Active ticket agents — any role carrying the `tickets.agent` matrix flag
   * (Support's seeded default; any bank-custom role can opt in), not a
   * hardcoded `roleType === 'SUPPORT'` check. Shared by autoAssign() and
   * getWorkload() so the two can never disagree about who counts as an agent.
   * Needs a query builder (not the plain repo API) to filter on the nested
   * JSONB permissions path. */
  private async getActiveTicketAgents(
    orderByFirstName = false,
  ): Promise<UserEntity[]> {
    const query = this.userRepo
      .createQueryBuilder('user')
      .leftJoinAndSelect('user.role', 'role')
      .where('user.isActive = true')
      .andWhere(`(role.permissions->'tickets'->>'agent') = 'true'`);
    if (orderByFirstName) query.orderBy('user.firstName', 'ASC');
    return query.getMany();
  }

  /** Open-ticket count per assignee, keyed by userId — shared by getWorkload()
   * (the reassignment picker) and autoAssign() (new-ticket routing) so the two
   * can never disagree about what "bandwidth" means. */
  private async openCountsByAssignee(): Promise<Map<string, number>> {
    const rows = await this.repo
      .createQueryBuilder('t')
      .select('t.assignedToUserId', 'userId')
      .addSelect('COUNT(*)', 'count')
      .where('t.assignedToUserId IS NOT NULL')
      .andWhere('t.status IN (:...statuses)', {
        statuses: TicketsService.OPEN_STATUSES,
      })
      .groupBy('t.assignedToUserId')
      .getRawMany<{ userId: string; count: string }>();
    return new Map(rows.map((r) => [r.userId, Number(r.count)]));
  }

  /** New tickets route themselves to whichever active Support agent currently
   * has the fewest open/in-progress tickets — "based on their bandwidth", per
   * the feature's whole point of taking assignment decisions off the platform
   * owner's plate. Silently no-ops if no Support agent exists yet (Super
   * Admin/whoever can assign manually once one is onboarded). */
  private async autoAssign(ticket: TicketEntity): Promise<void> {
    const agents = await this.getActiveTicketAgents();
    if (agents.length === 0) return;
    const counts = await this.openCountsByAssignee();
    const leastLoaded = agents.reduce((best, a) =>
      (counts.get(a.id) ?? 0) < (counts.get(best.id) ?? 0) ? a : best,
    );
    ticket.assignedToUserId = leastLoaded.id;
    await this.repo.save(ticket);
    // A platform-only step in the thread, so support can see how it got here.
    await this.commentRepo.save(this.commentRepo.create({
      ticketId: ticket.id,
      bankId: ticket.bankId,
      message: JSON.stringify({ e: 'ASSIGN', auto: true, from: null, to: `${leastLoaded.firstName} ${leastLoaded.lastName}`, by: null }),
      attachments: [],
      isInternalNote: true,
      noteSide: 'PLATFORM',
      kind: 'EVENT',
    }));
    await this.notifyAssignee(ticket, leastLoaded.id, null, 'assigned');
  }

  private async labelForUser(userId: string): Promise<string> {
    const user = await this.userRepo.findOne({ where: { id: userId } });
    return user ? `${user.firstName} ${user.lastName}` : 'a former agent';
  }

  private async resolveSlaHours(priority: TicketPriority): Promise<number> {
    const settings = await this.globalSettings.getAllSettings();
    const configured = settings['TICKET_SLA_HOURS'];
    const value =
      configured && typeof configured === 'object'
        ? Number(configured[priority])
        : NaN;
    return Number.isFinite(value) && value > 0
      ? value
      : DEFAULT_TICKET_SLA_HOURS[priority];
  }

  private assertViewAccess(ticket: TicketEntity, user: UserEntity): void {
    if (TenantScope.canManageTickets(user)) return;
    try {
      TenantScope.assertBankAccess(
        user,
        ticket.bankId,
        'a support ticket belonging to another institution',
      );
    } catch (error) {
      this.logSecurityEvent({
        message: `Tenant bypass attempt: ${user.email} tried to access a support ticket belonging to another institution.`,
        operation: 'TicketsService.assertViewAccess',
        requester: user,
        context: { ticketId: ticket.id, ticketBankId: ticket.bankId },
      });
      throw error;
    }
    if (!user.branchId) return;
    // Branch-tier viewer: only their own branch's tickets, or ones they personally filed.
    if (ticket.branchId !== user.branchId && ticket.createdBy !== user.id) {
      this.logSecurityEvent({
        message: `${user.email} tried to access a support ticket outside their own branch.`,
        operation: 'TicketsService.assertViewAccess',
        requester: user,
        context: { ticketId: ticket.id, ticketBranchId: ticket.branchId },
      });
      throw new CodedForbiddenException(
        'TICKETS.NOT_YOUR_BRANCH',
        'Access Denied: This ticket was not raised by your branch.',
      );
    }
  }

  async create(dto: CreateTicketDto, user: UserEntity): Promise<TicketEntity> {
    // 🛡️ SUGGESTED-VALUES GUARD — the category list is platform-curated, so
    // only a category the platform actually offers may be stored.
    await this.referenceValues.assertValid(
      ReferenceListKey.TICKET_CATEGORY, dto.category, { field: 'category' },
    );

    if (TenantScope.canManageTickets(user)) {
      throw new CodedForbiddenException(
        'TICKETS.PLATFORM_CANNOT_RAISE',
        'The platform team responds to tickets — raise one from a bank or branch account instead.',
      );
    }
    if (!user.bankId) {
      throw new CodedBadRequestException(
        'TICKETS.NOT_LINKED_TO_INSTITUTION',
        'Your account is not linked to an institution.',
      );
    }
    if (dto.branchId) {
      TenantScope.assertBranchAccess(
        user,
        user.bankId,
        dto.branchId,
        'that branch',
      );
    }

    const now = new Date();
    const slaHours = await this.resolveSlaHours(dto.priority);
    const slaDueAt = new Date(now.getTime() + slaHours * 60 * 60 * 1000);

    const ticket = this.repo.create({
      ...dto,
      branchId: dto.branchId ?? user.branchId ?? null,
      bankId: user.bankId,
      status: TicketStatus.OPEN,
      slaDueAt,
      attachments: dto.attachments ?? [],
      createdBy: user.id,
      lastActivityAt: now,
    });
    const saved = await this.repo.save(ticket);
    await this.autoAssign(saved);
    return saved;
  }

  async findAll(
    user: UserEntity,
    filters: TicketListFilters = {},
  ): Promise<{ data: TicketEntity[]; total: number }> {
    const query = this.repo
      .createQueryBuilder('ticket')
      .leftJoinAndSelect('ticket.bank', 'bank')
      .leftJoinAndSelect('ticket.branch', 'branch')
      .leftJoinAndSelect('ticket.assignedTo', 'assignedTo')
      .leftJoinAndSelect('ticket.creator', 'creator');

    if (filters.status)
      query.andWhere('ticket.status = :status', { status: filters.status });
    else if (filters.statusGroup)
      query.andWhere('ticket.status IN (:...groupStatuses)', {
        groupStatuses: filters.statusGroup === 'DONE' ? TICKET_DONE_STATUSES : TICKET_ACTIVE_STATUSES,
      });
    if (filters.priority)
      query.andWhere('ticket.priority = :priority', {
        priority: filters.priority,
      });
    if (filters.search) {
      // Title, or the ticket number ("TKT-000123" or just "123").
      const term = filters.search.trim();
      const num = Number(term.replace(/^tkt-?/i, ''));
      query.andWhere(
        Number.isInteger(num) && num > 0
          ? '(ticket.title ILIKE :search OR ticket.ticketNumber = :num)'
          : 'ticket.title ILIKE :search',
        { search: `%${term}%`, num },
      );
    }

    const platformScope = TenantScope.canManageTickets(user);
    if (platformScope) {
      if (filters.bankId)
        query.andWhere('ticket.bankId = :bankId', { bankId: filters.bankId });
    } else if (!user.bankId) {
      return { data: [], total: 0 };
    } else {
      query.andWhere('ticket.bankId = :bankId', { bankId: user.bankId });
    }

    if (filters.assignedToUserId)
      query.andWhere('ticket.assignedToUserId = :assignedToUserId', {
        assignedToUserId: filters.assignedToUserId,
      });
    if (filters.unassigned) query.andWhere('ticket.assignedToUserId IS NULL');
    if (filters.view === 'mine') {
      if (platformScope) query.andWhere('ticket.assignedToUserId = :me', { me: user.id });
      else query.andWhere('ticket.createdBy = :me', { me: user.id });
    } else if (filters.view === 'unassigned' && platformScope) {
      query.andWhere('ticket.assignedToUserId IS NULL');
    }

    if (filters.branchId) {
      query.andWhere('ticket.branchId = :filterBranchId', {
        filterBranchId: filters.branchId,
      });
    } else if (filters.bankLevelOnly) {
      query.andWhere('ticket.branchId IS NULL');
    }

    // Branch-tier: further narrow to their own branch or their own filings —
    // pushed into the SQL (not filtered in-memory after the fact) so
    // LIMIT/OFFSET/COUNT stay accurate for a branch-tier viewer's actual
    // visible set, not the pre-filter one.
    if (!platformScope && user.branchId) {
      query.andWhere(
        '(ticket.branchId = :branchId OR ticket.createdBy = :userId)',
        { branchId: user.branchId, userId: user.id },
      );
    }

    const [data, total] = await query
      // Plain columns only: with joins + skip/take TypeORM cannot order by an
      // expression. Every ticket gets lastActivityAt on create (old ones were
      // filled by the seed); NULLS LAST + createdAt covers any stragglers.
      .orderBy('ticket.lastActivityAt', 'DESC', 'NULLS LAST')
      .addOrderBy('ticket.createdAt', 'DESC')
      .addOrderBy('ticket.ticketNumber', 'DESC')
      .skip(filters.offset ?? 0)
      .take(filters.limit ?? 20)
      .getManyAndCount();

    return { data, total };
  }

  async findOne(id: string, user: UserEntity): Promise<TicketEntity> {
    const ticket = await this.repo.findOne({
      where: { id },
      relations: ['bank', 'branch', 'assignedTo', 'creator', 'updater'],
    });
    if (!ticket) throw new CodedNotFoundException('TICKETS.NOT_FOUND', `Ticket '${id}' not found.`, { id });
    this.assertViewAccess(ticket, user);
    await this.enterTicketBank(ticket, user);
    return ticket;
  }

  /** The comment table is locked to one bank at a time by the database. A
   * platform request starts with no bank, so its comment reads came back
   * empty and its replies were refused. Once access to this one ticket is
   * checked, the rest of the request works inside the ticket's own bank. The
   * setting lasts only until this request's transaction ends. */
  private async enterTicketBank(ticket: TicketEntity, user: UserEntity): Promise<void> {
    if (user.bankId || !ticket.bankId) return;
    await this.commentRepo.query(`SELECT set_config('app.current_bank_id', $1, true)`, [ticket.bankId]);
  }

  async update(
    id: string,
    dto: UpdateTicketDto,
    user: UserEntity,
  ): Promise<TicketEntity> {
    const ticket = await this.findOne(id, user);
    if (ticket.createdBy !== user.id) {
      throw new CodedForbiddenException(
        'TICKETS.NOT_TICKET_OWNER',
        'Only the person who raised this ticket can edit it.',
      );
    }
    if (ticket.status !== TicketStatus.OPEN) {
      throw new CodedForbiddenException(
        'TICKETS.NOT_EDITABLE',
        `This ticket is already ${ticket.status.toLowerCase().replace('_', ' ')} — add a comment instead of editing it.`,
        { status: ticket.status.toLowerCase().replace('_', ' ') },
      );
    }
    // branchId is fixed once filed; attachments only ever grow via the
    // comment thread — see UpdateTicketDto's own doc comment for why this
    // check lives here instead of an OmitType at the DTO layer.
    const lockedFields = (['branchId', 'attachments'] as const).filter(
      (field) =>
        (dto as any)[field] !== undefined &&
        JSON.stringify((dto as any)[field]) !== JSON.stringify(ticket[field]),
    );
    if (lockedFields.length > 0) {
      throw new CodedBadRequestException(
        'TICKETS.IMMUTABLE_FIELDS',
        `Security Policy: ${lockedFields.join(', ')} cannot be changed after the ticket is filed.`,
        { fields: lockedFields.join(', ') },
      );
    }
    const { branchId: _b, attachments: _a, ...editableFields } = dto as any;

    const trackedFields = Object.keys(editableFields).filter((f) => (editableFields as any)[f] !== undefined);
    const beforeSnapshot: Record<string, unknown> = {};
    for (const field of trackedFields) beforeSnapshot[field] = (ticket as any)[field];

    Object.assign(ticket, editableFields, { updatedBy: user.id });
    // findOne() above now loads the `updater` relation; left attached,
    // save() derives updated_by's FK from that STALE object instead of the
    // updatedBy scalar just set (same bug class fixed across Banks/Branches/
    // Roles/Customers/Accounts/AccountProducts/BankProducts).
    delete (ticket as any).updater;
    const saved = await this.repo.save(ticket);

    await this.changeLogService.record({
      resource: 'ticket',
      entityId: id,
      before: beforeSnapshot,
      after: editableFields,
      trackedFields,
      bankId: ticket.bankId,
      branchId: ticket.branchId,
      userId: user.id,
    });

    return saved;
  }

  async updateStatus(
    id: string,
    dto: UpdateTicketStatusDto,
    user: UserEntity,
  ): Promise<TicketEntity> {
    const ticket = await this.findOne(id, user);
    if (!TenantScope.canManageTickets(user)) {
      throw new CodedForbiddenException(
        'TICKETS.STATUS_CHANGE_PLATFORM_ONLY',
        "Only the platform support team can change a ticket's status or assignment.",
      );
    }
    const beforeStatus = { status: ticket.status, assignedToUserId: ticket.assignedToUserId };
    const from = ticket.status;
    ticket.status = dto.status;
    if (dto.assignedToUserId !== undefined)
      ticket.assignedToUserId = dto.assignedToUserId;
    ticket.resolvedAt =
      dto.status === TicketStatus.RESOLVED || dto.status === TicketStatus.CLOSED
        ? (ticket.resolvedAt ?? new Date())
        : null;
    ticket.updatedBy = user.id;
    ticket.lastActivityAt = new Date();
    if (dto.message?.trim() && !ticket.firstResponseAt) ticket.firstResponseAt = new Date();
    delete (ticket as any).updater;
    const saved = await this.repo.save(ticket);

    if (from !== dto.status) {
      await this.recordEvent(ticket, user, { e: 'STATUS', from, to: dto.status }, false);
    }
    if (dto.message?.trim()) {
      await this.commentRepo.save(this.commentRepo.create({
        ticketId: ticket.id, bankId: ticket.bankId, message: dto.message.trim(),
        isInternalNote: false, noteSide: 'PLATFORM', kind: 'MESSAGE', createdBy: user.id,
      }));
    }
    if (from !== dto.status || dto.message?.trim()) {
      await this.notificationsService.notify(ticket.createdBy, {
        type: 'TICKET_STATUS',
        title: 'Your ticket was updated',
        message: `"${ticket.title}" is now ${STATUS_WORDS[dto.status].en}.`,
        link: `/tickets/${ticket.id}`,
        alert: 'INAPP_TICKET_STATUS',
        values: { 'alert.by': TicketsService.nameForBank(user), 'alert.ticket': ticket.title, 'alert.status': STATUS_WORDS[dto.status] },
      }, user.id);
    }

    await this.changeLogService.record({
      resource: 'ticket',
      entityId: id,
      before: beforeStatus,
      after: { status: saved.status, assignedToUserId: saved.assignedToUserId },
      trackedFields: ['status', 'assignedToUserId'],
      bankId: ticket.bankId,
      branchId: ticket.branchId,
      userId: user.id,
    });

    return saved;
  }

  /** Dedicated assign/reassign — unlike updateStatus's optional assignedToUserId
   * passthrough, this is the workload-aware path the reassignment picker uses:
   * validates the target is actually an active Support agent and leaves a
   * visible in-thread note of who moved it and from/to whom (on top of the
   * existing audit-log interceptor's own record of the raw API call). */
  async assign(
    id: string,
    assignedToUserId: string | null,
    user: UserEntity,
  ): Promise<TicketEntity> {
    const ticket = await this.findOne(id, user);
    if (!TenantScope.canManageTickets(user)) {
      throw new CodedForbiddenException(
        'TICKETS.ASSIGN_PLATFORM_ONLY',
        'Only the platform support team can assign or reassign a ticket.',
      );
    }

    let newLabel = 'Unassigned';
    if (assignedToUserId) {
      const assignee = await this.userRepo.findOne({
        where: { id: assignedToUserId },
      });
      if (
        !assignee ||
        assignee.role?.permissions?.tickets?.agent !== true ||
        !assignee.isActive
      ) {
        throw new CodedBadRequestException(
          'TICKETS.NOT_ACTIVE_SUPPORT_AGENT',
          'That user is not an active Support agent.',
        );
      }
      newLabel = `${assignee.firstName} ${assignee.lastName}`;
    }

    const previousAssigneeId = ticket.assignedToUserId;
    if (previousAssigneeId === assignedToUserId) return ticket;

    const previousLabel = previousAssigneeId
      ? await this.labelForUser(previousAssigneeId)
      : 'Unassigned';
    ticket.assignedToUserId = assignedToUserId;
    ticket.updatedBy = user.id;
    delete (ticket as any).updater;
    // The loaded assignee relation wins over the plain id on save, so without
    // this an unassign showed in the thread but left the old agent in place.
    delete (ticket as any).assignedTo;
    const saved = await this.repo.save(ticket);

    await this.changeLogService.record({
      resource: 'ticket',
      entityId: id,
      before: { assignedToUserId: previousAssigneeId },
      after: { assignedToUserId },
      trackedFields: ['assignedToUserId'],
      bankId: ticket.bankId,
      branchId: ticket.branchId,
      userId: user.id,
    });

    await this.recordEvent(ticket, user, { e: 'ASSIGN', from: previousLabel === 'Unassigned' ? null : previousLabel, to: assignedToUserId ? newLabel : null }, true);
    await this.repo.update(ticket.id, { lastActivityAt: new Date() });
    if (assignedToUserId) await this.notifyAssignee(ticket, assignedToUserId, user, 'assigned');

    return saved;
  }

  /** Active Support agents with their current open/in-progress ticket count —
   * powers the reassignment picker so a manual reassign is an informed choice,
   * and reuses the same counting logic autoAssign() uses for new tickets. */
  async getWorkload(user: UserEntity): Promise<
    Array<{
      id: string;
      firstName: string;
      lastName: string;
      openCount: number;
    }>
  > {
    if (!TenantScope.canManageTickets(user)) {
      throw new CodedForbiddenException(
        'TICKETS.WORKLOAD_PLATFORM_ONLY',
        'Only the platform support team can view agent workload.',
      );
    }
    const agents = await this.getActiveTicketAgents(true);
    const counts = await this.openCountsByAssignee();
    return agents.map((a) => ({
      id: a.id,
      firstName: a.firstName,
      lastName: a.lastName,
      openCount: counts.get(a.id) ?? 0,
    }));
  }

  async remove(id: string, user: UserEntity): Promise<{ message: string }> {
    const ticket = await this.findOne(id, user);
    if (!TenantScope.canManageTickets(user)) {
      throw new CodedForbiddenException(
        'TICKETS.ONLY_PLATFORM_CAN_DELETE',
        'Only the platform team can delete a ticket.',
      );
    }
    await this.repo.remove(ticket);
    return codedMessage('TICKETS.DELETED', `Ticket '${ticket.title}' deleted.`, { title: ticket.title });
  }

  // ── Helpdesk workflow ─────────────────────────────────────────────────

  /** How the platform side is named to a bank: support agents by name, a
   * Platform Owner only as "the support team" (banks never learn which
   * owner acted). */
  private static nameForBank(user: UserEntity): string | { en: string; kn: string; hi: string } {
    return TenantScope.isPlatformRole(user.roleType)
      ? { en: 'The support team', kn: 'ಬೆಂಬಲ ತಂಡ', hi: 'सहायता टीम' }
      : personName(user);
  }

  private static sideOf(user: UserEntity): TicketNoteSide {
    return TenantScope.canManageTickets(user) ? 'PLATFORM' : 'BANK';
  }

  /** An internal note is seen only by the side that wrote it. Older internal
   * notes (no side recorded) were always the platform's. */
  private static canSee(c: TicketCommentEntity, side: TicketNoteSide): boolean {
    if (!c.isInternalNote) return true;
    return (c.noteSide ?? 'PLATFORM') === side;
  }

  /** A status, priority or assignment change in the thread. The message is
   * a small JSON record the screen turns into words in the viewer's
   * language. Assignment changes are kept internal to the platform. */
  private async recordEvent(ticket: TicketEntity, user: UserEntity, event: Record<string, unknown>, internal: boolean): Promise<void> {
    await this.commentRepo.save(this.commentRepo.create({
      ticketId: ticket.id,
      bankId: ticket.bankId,
      message: JSON.stringify({ ...event, by: personName(user) }),
      attachments: [],
      isInternalNote: internal,
      noteSide: TicketsService.sideOf(user),
      kind: 'EVENT',
      createdBy: user.id,
    }));
  }

  private async notifyAssignee(ticket: TicketEntity, assigneeId: string, by: UserEntity | null, why: 'assigned' | 'reply' | 'reopened' | 'closed'): Promise<void> {
    const bank = ticket.bank?.name ?? (await this.repo.manager.query(`SELECT name FROM banks WHERE id = $1`, [ticket.bankId]))[0]?.name ?? '';
    const ref = formatTicketNumber(ticket.ticketNumber);
    const alert = why === 'assigned' ? 'INAPP_TICKET_ASSIGNED' : 'INAPP_TICKET_CUSTOMER_UPDATE';
    const action = {
      reply: { en: 'replied on', kn: 'ಉತ್ತರಿಸಿದ್ದಾರೆ', hi: 'ने उत्तर दिया' },
      reopened: { en: 'reopened', kn: 'ಮತ್ತೆ ತೆರೆದಿದ್ದಾರೆ', hi: 'ने फिर से खोला' },
      closed: { en: 'closed', kn: 'ಮುಚ್ಚಿದ್ದಾರೆ', hi: 'ने बंद किया' },
      assigned: { en: 'assigned you', kn: 'ನಿಯೋಜಿಸಿದ್ದಾರೆ', hi: 'ने आपको सौंपा' },
    }[why];
    await this.notificationsService.notify(assigneeId, {
      type: why === 'assigned' ? 'TICKET_ASSIGNED' : 'TICKET_CUSTOMER_UPDATE',
      title: why === 'assigned' ? `Ticket ${ref} assigned to you` : `Update on ticket ${ref}`,
      message: `${by ? personName(by) : 'Auto-assignment'} ${action.en} "${ticket.title}" (${bank}).`,
      link: `/tickets/${ticket.id}`,
      alert,
      values: {
        'alert.by': by ? personName(by) : { en: 'Auto-assignment', kn: 'ಸ್ವಯಂ ನಿಯೋಜನೆ', hi: 'स्वतः असाइनमेंट' },
        'alert.ticket': ticket.title,
        'alert.ref': ref,
        'alert.bank': bank,
        'alert.action': action,
      },
    }, by?.id);
  }

  /** Platform: change priority. The response deadline set at filing stays. */
  async setPriority(id: string, priority: TicketPriority, user: UserEntity): Promise<TicketEntity> {
    const ticket = await this.findOne(id, user);
    if (!TenantScope.canManageTickets(user)) {
      throw new CodedForbiddenException('TICKETS.PRIORITY_PLATFORM_ONLY', "Only the platform support team can change a ticket's priority.");
    }
    if (ticket.priority === priority) return ticket;
    const from = ticket.priority;
    await this.repo.update(ticket.id, { priority, lastActivityAt: new Date(), updatedBy: user.id });
    await this.recordEvent(ticket, user, { e: 'PRIORITY', from, to: priority }, false);
    await this.changeLogService.record({
      resource: 'ticket', entityId: id, before: { priority: from }, after: { priority },
      trackedFields: ['priority'], bankId: ticket.bankId, branchId: ticket.branchId, userId: user.id,
    });
    return this.findOne(id, user);
  }

  /** Customer side: confirm a resolved ticket is done. */
  async closeByCustomer(id: string, user: UserEntity): Promise<TicketEntity> {
    const ticket = await this.findOne(id, user);
    if (TenantScope.canManageTickets(user)) {
      throw new CodedForbiddenException('TICKETS.CUSTOMER_ONLY', 'This is for the bank or branch that raised the ticket.');
    }
    if (ticket.status !== TicketStatus.RESOLVED) {
      throw new CodedBadRequestException('TICKETS.CLOSE_ONLY_RESOLVED', 'Only a resolved ticket can be closed.');
    }
    await this.repo.update(ticket.id, { status: TicketStatus.CLOSED, lastActivityAt: new Date(), updatedBy: user.id });
    await this.recordEvent(ticket, user, { e: 'STATUS', from: ticket.status, to: TicketStatus.CLOSED }, false);
    if (ticket.assignedToUserId) await this.notifyAssignee(ticket, ticket.assignedToUserId, user, 'closed');
    return this.findOne(id, user);
  }

  /** Customer side: the problem is back — reopen with a reason. */
  async reopenByCustomer(id: string, message: string, user: UserEntity): Promise<TicketEntity> {
    const ticket = await this.findOne(id, user);
    if (TenantScope.canManageTickets(user)) {
      throw new CodedForbiddenException('TICKETS.CUSTOMER_ONLY', 'This is for the bank or branch that raised the ticket.');
    }
    if (!TICKET_DONE_STATUSES.includes(ticket.status)) {
      throw new CodedBadRequestException('TICKETS.REOPEN_ONLY_DONE', 'Only a resolved or closed ticket can be reopened.');
    }
    const text = message?.trim();
    if (!text) throw new CodedBadRequestException('TICKETS.REOPEN_REASON', 'Say why the ticket needs another look.');
    await this.repo.update(ticket.id, { status: TicketStatus.IN_PROGRESS, resolvedAt: null, lastActivityAt: new Date(), updatedBy: user.id });
    await this.recordEvent(ticket, user, { e: 'STATUS', from: ticket.status, to: TicketStatus.IN_PROGRESS, reopened: true }, false);
    await this.commentRepo.save(this.commentRepo.create({
      ticketId: ticket.id, bankId: ticket.bankId, message: text, attachments: [],
      isInternalNote: false, noteSide: 'BANK', kind: 'MESSAGE', createdBy: user.id,
    }));
    if (ticket.assignedToUserId) await this.notifyAssignee(ticket, ticket.assignedToUserId, user, 'reopened');
    return this.findOne(id, user);
  }

  /** Counts for the tabs and header, in the viewer's own scope. */
  async summary(user: UserEntity) {
    const platform = TenantScope.canManageTickets(user);
    const qb = this.repo.createQueryBuilder('t')
      .select(`COUNT(*) FILTER (WHERE t.status IN (:...active))::int`, 'active')
      .addSelect(`COUNT(*)::int`, 'all')
      .addSelect(`COUNT(*) FILTER (WHERE t.status IN (:...active) AND t.slaDueAt < now())::int`, 'overdue')
      .addSelect(`COUNT(*) FILTER (WHERE t.status = 'WAITING_ON_REPORTER')::int`, 'waiting')
      .addSelect(`COUNT(*) FILTER (WHERE t.status = 'RESOLVED')::int`, 'resolved')
      .setParameter('active', TICKET_ACTIVE_STATUSES);
    if (platform) {
      qb.addSelect(`COUNT(*) FILTER (WHERE t.status IN (:...active) AND t.assignedToUserId = :me)::int`, 'mine')
        .addSelect(`COUNT(*) FILTER (WHERE t.status IN (:...active) AND t.assignedToUserId IS NULL)::int`, 'unassigned');
    } else {
      if (!user.bankId) return { active: 0, all: 0, overdue: 0, waiting: 0, resolved: 0, mine: 0, unassigned: 0 };
      qb.addSelect(`COUNT(*) FILTER (WHERE t.status IN (:...active) AND t.createdBy = :me)::int`, 'mine')
        .addSelect(`0::int`, 'unassigned')
        .where('t.bankId = :bankId', { bankId: user.bankId });
      if (user.branchId) qb.andWhere('(t.branchId = :branchId OR t.createdBy = :me)', { branchId: user.branchId });
    }
    qb.setParameter('me', user.id);
    const r = await qb.getRawOne();
    return {
      active: r.active, all: r.all, overdue: r.overdue, waiting: r.waiting, resolved: r.resolved,
      mine: r.mine, unassigned: r.unassigned,
      /** Whether this viewer can be assigned tickets (shows "Assign to me"). */
      isAgent: platform && (user.role as any)?.permissions?.tickets?.agent === true,
    };
  }

  // ── Comments ──────────────────────────────────────────────────────────

  /** The thread, newest page last. With `limit`, returns that many of the
   * newest items the viewer may see (or the ones before `before`, for
   * scrolling up), oldest first, plus whether older ones remain. Internal
   * notes of the other side are left out in the query itself, so every page
   * is full and the count is right. */
  async listComments(
    ticketId: string,
    user: UserEntity,
    page: { limit?: number; before?: string } = {},
  ): Promise<{ data: TicketCommentEntity[]; total: number; hasMore: boolean }> {
    const ticket = await this.findOne(ticketId, user);
    const side = TicketsService.sideOf(user);
    const visible = () =>
      this.commentRepo
        .createQueryBuilder('c')
        .where('c.ticketId = :tid', { tid: ticket.id })
        .andWhere(`(c.isInternalNote = false OR COALESCE(c.noteSide, 'PLATFORM') = :side)`, { side });
    const total = await visible().getCount();
    const q = visible().leftJoinAndSelect('c.creator', 'creator');
    if (!page.limit) {
      const data = await q.orderBy('c.createdAt', 'ASC').addOrderBy('c.id', 'ASC').getMany();
      return { data: this.maskEventActors(data, user), total, hasMore: false };
    }
    if (page.before) {
      const anchor = await this.commentRepo.findOne({ where: { id: page.before, ticketId: ticket.id } });
      if (!anchor) throw new CodedBadRequestException('TICKETS.BAD_CURSOR', 'That message is not in this ticket.');
      // Compared in SQL against the anchor row itself: a JS Date keeps only
      // milliseconds, and a step saved in the same instant as its message
      // would otherwise fall between two pages.
      q.andWhere(
        '("c"."created_at", "c"."id") < (SELECT a.created_at, a.id FROM support_ticket_comments a WHERE a.id = :aid)',
        { aid: anchor.id },
      );
    }
    const rows = await q
      .orderBy('c.createdAt', 'DESC')
      .addOrderBy('c.id', 'DESC')
      .take(page.limit + 1)
      .getMany();
    const hasMore = rows.length > page.limit;
    return { data: this.maskEventActors(rows.slice(0, page.limit).reverse(), user), total, hasMore };
  }

  /** Banks never learn which Platform Owner did something (the same rule
   * that shows their replies as "System"). A step in the thread carries the
   * actor's name inside its text, so for a bank viewer that name is removed
   * and the screen says "The support team". Support agents keep their names:
   * they are the people the bank talks to. */
  private maskEventActors(rows: TicketCommentEntity[], viewer: UserEntity): TicketCommentEntity[] {
    if (TenantScope.isPlatformUser(viewer)) return rows;
    for (const c of rows) {
      if (c.kind !== 'EVENT' || !c.creator || !TenantScope.isPlatformRole(c.creator.roleType)) continue;
      try {
        const e = JSON.parse(c.message);
        e.by = null;
        c.message = JSON.stringify(e);
      } catch { /* not a step record */ }
    }
    return rows;
  }

  async addComment(
    ticketId: string,
    dto: CreateTicketCommentDto,
    user: UserEntity,
  ): Promise<TicketCommentEntity> {
    const ticket = await this.findOne(ticketId, user);
    const isPlatform = TenantScope.canManageTickets(user);
    const side = TicketsService.sideOf(user);
    if (!dto.message?.trim()) {
      throw new CodedBadRequestException('TICKETS.EMPTY_MESSAGE', 'Write a message first.');
    }

    const comment = this.commentRepo.create({
      ticketId: ticket.id,
      bankId: ticket.bankId,
      message: dto.message.trim(),
      attachments: dto.attachments ?? [],
      // Both sides may keep internal notes; each side sees only its own.
      isInternalNote: !!dto.isInternalNote,
      noteSide: side,
      kind: 'MESSAGE',
      createdBy: user.id,
    });
    const saved = await this.commentRepo.save(comment);

    // Nudge the status on activity instead of leaving it stale: the platform
    // answering an OPEN ticket starts work; the customer answering a ticket
    // that waits on them hands it back to the platform.
    const patch: Partial<TicketEntity> = { lastActivityAt: new Date() };
    let moved: { from: TicketStatus; to: TicketStatus } | null = null;
    if (!comment.isInternalNote) {
      if (isPlatform && ticket.status === TicketStatus.OPEN) {
        moved = { from: ticket.status, to: TicketStatus.IN_PROGRESS };
      } else if (!isPlatform && ticket.status === TicketStatus.WAITING_ON_REPORTER) {
        moved = { from: ticket.status, to: TicketStatus.IN_PROGRESS };
      }
      if (isPlatform && !ticket.firstResponseAt) patch.firstResponseAt = new Date();
    }
    if (moved) patch.status = moved.to;
    await this.repo.update(ticket.id, patch);
    if (moved) await this.recordEvent(ticket, user, { e: 'STATUS', ...moved }, false);

    // The customer side wrote to the platform → tell the agent working on it.
    if (!isPlatform && !comment.isInternalNote && ticket.assignedToUserId) {
      await this.notifyAssignee(ticket, ticket.assignedToUserId, user, 'reply');
    }

    // Notify whoever filed the ticket that someone replied — the exact "you
    // wouldn't know until you checked back" gap this feature exists to close.
    // Internal notes are platform-only and invisible to the reporter, so they
    // never trigger a notification; notify() itself no-ops a self-reply.
    if (isPlatform && !comment.isInternalNote) {
      await this.notificationsService.notify(
        ticket.createdBy,
        {
          type: 'TICKET_REPLY',
          title: 'New reply on your ticket',
          message: `${user.firstName} ${user.lastName} replied on "${ticket.title}".`,
          link: `/tickets/${ticket.id}`,
          alert: 'INAPP_TICKET_REPLY',
          values: { 'alert.by': TicketsService.nameForBank(user), 'alert.ticket': ticket.title },
        },
        user.id,
      );
    }
    return saved;
  }

  /** This ticket's own status/assignment change history, most recent first —
   * see EntityChangeLogEntity's own doc comment. */
  async getChangeLog(
    id: string,
    filters: { limit: number; offset: number; dateFrom?: string; dateTo?: string },
  ) {
    return this.changeLogService.list('ticket', id, filters);
  }
}
