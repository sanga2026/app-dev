import {
  Injectable,
  Logger,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, FindOptionsWhere, IsNull } from 'typeorm';
import {
  TicketEntity,
  TicketPriority,
  TicketStatus,
} from './entities/ticket.entity';
import { TicketCommentEntity } from './entities/ticket-comment.entity';
import { UserEntity } from '../users/entities/user.entity';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import { CreateTicketDto } from './dto/create-ticket.dto';
import { UpdateTicketDto } from './dto/update-ticket.dto';
import { UpdateTicketStatusDto } from './dto/update-ticket-status.dto';
import { CreateTicketCommentDto } from './dto/create-ticket-comment.dto';
import { GlobalSettingsService } from '../global-settings/global-settings.service';
import { NotificationsService } from '../notifications/notifications.service';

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
  search?: string;
  assignedToUserId?: string;
  unassigned?: boolean;
}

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
  ) {}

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
    TenantScope.assertBankAccess(
      user,
      ticket.bankId,
      'a support ticket belonging to another institution',
    );
    if (!user.branchId) return;
    // Branch-tier viewer: only their own branch's tickets, or ones they personally filed.
    if (ticket.branchId !== user.branchId && ticket.createdBy !== user.id) {
      throw new ForbiddenException(
        'Access Denied: This ticket was not raised by your branch.',
      );
    }
  }

  async create(dto: CreateTicketDto, user: UserEntity): Promise<TicketEntity> {
    if (TenantScope.canManageTickets(user)) {
      throw new ForbiddenException(
        'The platform team responds to tickets — raise one from a bank or branch account instead.',
      );
    }
    if (!user.bankId) {
      throw new BadRequestException(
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
    });
    const saved = await this.repo.save(ticket);
    await this.autoAssign(saved);
    return saved;
  }

  async findAll(
    user: UserEntity,
    filters: TicketListFilters = {},
  ): Promise<TicketEntity[]> {
    const where: FindOptionsWhere<TicketEntity> = {};
    if (filters.status) where.status = filters.status;
    if (filters.priority) where.priority = filters.priority;

    const platformScope = TenantScope.canManageTickets(user);
    if (platformScope) {
      if (filters.bankId) where.bankId = filters.bankId;
    } else if (!user.bankId) {
      return [];
    } else {
      where.bankId = user.bankId;
    }

    if (filters.assignedToUserId)
      where.assignedToUserId = filters.assignedToUserId;
    if (filters.unassigned) where.assignedToUserId = IsNull();

    const tickets = await this.repo.find({
      where,
      relations: ['bank', 'branch', 'assignedTo', 'creator'],
      order: { createdAt: 'DESC' },
      take: 500,
    });

    // Branch-tier: further narrow to their own branch or their own filings —
    // done in-memory since it's an OR against two different columns and the
    // result set is already capped/small (a bank's support queue, not a ledger).
    if (!platformScope && user.branchId) {
      return tickets.filter(
        (t) => t.branchId === user.branchId || t.createdBy === user.id,
      );
    }
    return tickets;
  }

  async findOne(id: string, user: UserEntity): Promise<TicketEntity> {
    const ticket = await this.repo.findOne({
      where: { id },
      relations: ['bank', 'branch', 'assignedTo', 'creator'],
    });
    if (!ticket) throw new NotFoundException(`Ticket '${id}' not found.`);
    this.assertViewAccess(ticket, user);
    return ticket;
  }

  async update(
    id: string,
    dto: UpdateTicketDto,
    user: UserEntity,
  ): Promise<TicketEntity> {
    const ticket = await this.findOne(id, user);
    if (ticket.createdBy !== user.id) {
      throw new ForbiddenException(
        'Only the person who raised this ticket can edit it.',
      );
    }
    if (ticket.status !== TicketStatus.OPEN) {
      throw new ForbiddenException(
        `This ticket is already ${ticket.status.toLowerCase().replace('_', ' ')} — add a comment instead of editing it.`,
      );
    }
    Object.assign(ticket, dto, { updatedBy: user.id });
    return await this.repo.save(ticket);
  }

  async updateStatus(
    id: string,
    dto: UpdateTicketStatusDto,
    user: UserEntity,
  ): Promise<TicketEntity> {
    const ticket = await this.findOne(id, user);
    if (!TenantScope.canManageTickets(user)) {
      throw new ForbiddenException(
        "Only the platform support team can change a ticket's status or assignment.",
      );
    }
    ticket.status = dto.status;
    if (dto.assignedToUserId !== undefined)
      ticket.assignedToUserId = dto.assignedToUserId;
    ticket.resolvedAt =
      dto.status === TicketStatus.RESOLVED || dto.status === TicketStatus.CLOSED
        ? new Date()
        : null;
    ticket.updatedBy = user.id;
    return await this.repo.save(ticket);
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
      throw new ForbiddenException(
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
        throw new BadRequestException(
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
    const saved = await this.repo.save(ticket);

    await this.commentRepo.save(
      this.commentRepo.create({
        ticketId: ticket.id,
        message: `Reassigned from ${previousLabel} to ${newLabel} by ${user.firstName} ${user.lastName}.`,
        isInternalNote: true,
        createdBy: user.id,
      }),
    );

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
      throw new ForbiddenException(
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
      throw new ForbiddenException(
        'Only the platform team can delete a ticket.',
      );
    }
    await this.repo.remove(ticket);
    return { message: `Ticket '${ticket.title}' deleted.` };
  }

  // ── Comments ──────────────────────────────────────────────────────────

  async listComments(
    ticketId: string,
    user: UserEntity,
  ): Promise<TicketCommentEntity[]> {
    const ticket = await this.findOne(ticketId, user);
    const isPlatform = TenantScope.canManageTickets(user);
    const comments = await this.commentRepo.find({
      where: { ticketId: ticket.id },
      relations: ['creator'],
      order: { createdAt: 'ASC' },
    });
    return isPlatform ? comments : comments.filter((c) => !c.isInternalNote);
  }

  async addComment(
    ticketId: string,
    dto: CreateTicketCommentDto,
    user: UserEntity,
  ): Promise<TicketCommentEntity> {
    const ticket = await this.findOne(ticketId, user);
    const isPlatform = TenantScope.canManageTickets(user);

    const comment = this.commentRepo.create({
      ticketId: ticket.id,
      message: dto.message,
      attachments: dto.attachments ?? [],
      isInternalNote: isPlatform ? !!dto.isInternalNote : false,
      createdBy: user.id,
    });
    const saved = await this.commentRepo.save(comment);

    // A platform reply on a ticket the reporter is waiting on moves it back to
    // "in progress" automatically — mirrors how every helpdesk tool nudges
    // status on activity instead of leaving it stale until someone remembers.
    if (isPlatform && ticket.status === TicketStatus.OPEN) {
      ticket.status = TicketStatus.IN_PROGRESS;
      await this.repo.save(ticket);
    }

    // Notify whoever filed the ticket that someone replied — the exact "you
    // wouldn't know until you checked back" gap this feature exists to close.
    // Internal notes are platform-only and invisible to the reporter, so they
    // never trigger a notification; notify() itself no-ops a self-reply.
    if (!comment.isInternalNote) {
      await this.notificationsService.notify(
        ticket.createdBy,
        {
          type: 'TICKET_REPLY',
          title: 'New reply on your ticket',
          message: `${user.firstName} ${user.lastName} replied on "${ticket.title}".`,
          link: `/tickets/${ticket.id}`,
        },
        user.id,
      );
    }
    return saved;
  }
}
