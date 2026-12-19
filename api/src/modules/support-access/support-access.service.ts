import { Injectable } from '@nestjs/common';
import { alertTime, personName } from '../notifications/alert-values';
import { InjectRepository } from '@nestjs/typeorm';
import { FindOptionsWhere, ILike, In, IsNull, LessThanOrEqual, Repository } from 'typeorm';
import { SupportAccessGrantEntity } from './entities/support-access-grant.entity';
import { UserEntity } from '../users/entities/user.entity';
import { BankEntity } from '../banks/entities/bank.entity';
import { TicketEntity, formatTicketNumber } from '../tickets/entities/ticket.entity';
import { BranchEntity } from '../branches/entities/branch.entity';
import { CreateSupportAccessGrantDto } from './dto/create-support-access-grant.dto';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import { NotificationsService } from '../notifications/notifications.service';
import type { NotificationType } from '../notifications/entities/notification.entity';
import { SystemLoggingService } from '../system-logs/system-logging.service';
import { GlobalSettingsService } from '../global-settings/global-settings.service';
import { RealtimeGateway } from '../../common/realtime/realtime.gateway';
import {
  CodedBadRequestException,
  CodedForbiddenException,
  CodedNotFoundException,
} from '../../common/utils/coded-exception.util';
import { RoleEntity } from '../access-control/entities/role.entity';
import { SupportAccessViewEntity } from './entities/support-access-view.entity';
import { SUPPORT_ACCESS_DURATIONS, SupportViewContext, supportViewPermissions } from './support-view.util';
import { recordSupportView } from './support-view-log';
import { DataSource } from 'typeorm';

const MAX_DURATION_MINUTES = Math.max(...SUPPORT_ACCESS_DURATIONS);
const DEFAULT_DURATION_MINUTES = 60;
const APPROVAL_DEADLINE_HOURS = 24;

/**
 * Break-glass access, in two modes switched by the
 * `REQUIRE_BANK_APPROVAL_FOR_SUPPORT_ACCESS` global setting (originally
 * shipped off/self-service as the Phase-1 shape; now on by default —
 * see the setting's own seed value):
 *
 *  - Self-service (default): a platform-scoped user creates a grant that's
 *    APPROVED immediately, and the target bank is NOTIFIED, not asked —
 *    a full request/approve workflow is more process than this app's
 *    default scale needs (self-serve, small tenant banks, no guaranteed
 *    same-day approver turnaround).
 *  - Bank-approval-required: the same request instead lands PENDING, does
 *    nothing (PermissionsGuard/findActiveGrantsForUser() only ever
 *    recognize APPROVED), and a bank-tier user of the target bank must
 *    call approve() or deny() before it does anything at all.
 *
 * This is the ONLY thing that can get a platform-scoped caller past
 * PermissionsGuard's PLATFORM_RESTRICTED_RESOURCES deny list. Every read
 * performed under an active grant is fully audited (see AuditInterceptor's
 * grant-aware branch) — this is meant to be loud, not quiet.
 */
/** Paging and filter for the grant lists. */
export interface GrantListOptions { limit?: number | string; offset?: number | string; status?: string; id?: string }
export interface GrantPage { items: SupportAccessGrantEntity[]; total: number; limit: number; offset: number }

@Injectable()
export class SupportAccessService {
  constructor(
    @InjectRepository(SupportAccessGrantEntity)
    private readonly repo: Repository<SupportAccessGrantEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    @InjectRepository(BankEntity)
    private readonly bankRepo: Repository<BankEntity>,
    @InjectRepository(TicketEntity)
    private readonly ticketRepo: Repository<TicketEntity>,
    @InjectRepository(BranchEntity)
    private readonly branchRepo: Repository<BranchEntity>,
    private readonly notificationsService: NotificationsService,
    private readonly systemLogging: SystemLoggingService,
    private readonly globalSettings: GlobalSettingsService,
    private readonly realtimeGateway: RealtimeGateway,
    @InjectRepository(RoleEntity)
    private readonly roleRepo: Repository<RoleEntity>,
    @InjectRepository(SupportAccessViewEntity)
    private readonly viewRepo: Repository<SupportAccessViewEntity>,
    private readonly dataSource: DataSource,
  ) {}

  /** The bank always decides. The old platform switch that let a request
   * open itself without the bank (REQUIRE_BANK_APPROVAL_FOR_SUPPORT_ACCESS
   * off) is no longer honoured: no bank data is opened without the bank's
   * own yes. */
  private async requiresBankApproval(): Promise<boolean> {
    return true;
  }

  /** RealtimeInterceptor's generic path-based room derivation can't see this
   * module's real routing: bankId lives in the POST body (not the URL) on
   * create, and the requester is platform-scoped (never in the target
   * bank/branch room the interceptor would compute from req.user). Emitted
   * explicitly here instead of relying on the generic broadcast, which for
   * this one resource would otherwise silently reach nobody who actually
   * needed it. Harmless if the generic interceptor ALSO fires its own
   * broadcast for the same mutation — RealtimeService dedupes by exact
   * (resource, action, entityId, timestamp), so two broadcasts with
   * different timestamps just cost one extra (idempotent) re-fetch. */
  private broadcastGrantChange(
    grant: SupportAccessGrantEntity,
    action: 'created' | 'updated',
  ): void {
    this.realtimeGateway.broadcast({
      resource: 'support-access',
      action,
      entityId: grant.id,
      bankId: grant.bankId,
      branchId: grant.branchId,
      timestamp: new Date().toISOString(),
    });
    // Direct push to the requester too — they're platform-scoped and were
    // never in the bank/branch room the broadcast above just reached, so
    // without this their own My Requests page would never live-update.
    this.realtimeGateway.emitToUser(grant.requestedByUserId, 'change', {
      resource: 'support-access',
      action,
      entityId: grant.id,
      bankId: grant.bankId,
      branchId: grant.branchId,
      timestamp: new Date().toISOString(),
    });
  }

  async create(
    requester: UserEntity,
    dto: CreateSupportAccessGrantDto,
  ): Promise<SupportAccessGrantEntity> {
    if (!TenantScope.isPlatformUser(requester)) {
      throw new CodedForbiddenException(
        'SUPPORT_ACCESS.PLATFORM_ONLY',
        'Access Denied: Support-access grants are only requestable by platform-tier accounts.',
      );
    }

    const bank = await this.bankRepo.findOne({ where: { id: dto.bankId } });
    if (!bank) throw new CodedNotFoundException('SUPPORT_ACCESS.BANK_NOT_FOUND', 'Bank not found.');

    // Must be a real ticket belonging to THIS bank — a grant can't cite
    // another bank's ticket to justify reaching this one.
    const ticket = await this.ticketRepo.findOne({ where: { id: dto.ticketId } });
    if (!ticket) throw new CodedNotFoundException('SUPPORT_ACCESS.TICKET_NOT_FOUND', 'Ticket not found.');
    if (ticket.bankId !== dto.bankId) {
      throw new CodedBadRequestException(
        'SUPPORT_ACCESS.TICKET_BANK_MISMATCH',
        "The selected ticket doesn't belong to the requested bank.",
      );
    }

    let branch: BranchEntity | null = null;
    if (dto.branchId) {
      branch = await this.branchRepo.findOne({ where: { id: dto.branchId } });
      if (!branch) throw new CodedNotFoundException('SUPPORT_ACCESS.BRANCH_NOT_FOUND', 'Branch not found.');
      if (branch.bankId !== dto.bankId) {
        throw new CodedBadRequestException(
          'SUPPORT_ACCESS.BRANCH_BANK_MISMATCH',
          "The selected branch doesn't belong to the requested bank.",
        );
      }
    }

    // Block a duplicate before it's even created — same requester, same
    // exact target (bank, and branch or lack thereof), any resource overlap
    // with an already PENDING or still-live APPROVED grant of theirs. Keeps
    // the requester from piling up several redundant requests (and the
    // decider from having to notice and deny the extras by hand) when the
    // first one hasn't been decided yet, or is already active.
    const ownExistingForTarget = await this.repo.find({
      where: [
        { requestedByUserId: requester.id, bankId: dto.bankId, branchId: branch?.id ?? IsNull(), status: 'PENDING' },
        { requestedByUserId: requester.id, bankId: dto.bankId, branchId: branch?.id ?? IsNull(), status: 'APPROVED' },
      ],
    });
    const now = Date.now();
    const duplicate = ownExistingForTarget.find(
      (g) => g.expiresAt.getTime() > now && g.resources.some((r) => dto.resources.includes(r)),
    );
    if (duplicate) {
      const overlapping = duplicate.resources.filter((r) => dto.resources.includes(r)).join(', ');
      const targetLabel = branch ? `${branch.name} branch` : bank.name;
      if (duplicate.status === 'PENDING') {
        throw new CodedBadRequestException(
          'SUPPORT_ACCESS.DUPLICATE_PENDING',
          `You already have a pending request covering '${overlapping}' for ${targetLabel} — wait for it to be decided before opening another, or revoke it from My Requests first.`,
          { resources: overlapping, target: targetLabel },
        );
      }
      throw new CodedBadRequestException(
        'SUPPORT_ACCESS.DUPLICATE_ACTIVE',
        `You already have an active grant covering '${overlapping}' for ${targetLabel}, active until ${duplicate.expiresAt.toLocaleString()} — no need to request it again.`,
        { resources: overlapping, target: targetLabel, expiresAt: duplicate.expiresAt.toLocaleString() },
      );
    }

    const requestedDurationMinutes = Math.min(
      dto.durationMinutes && dto.durationMinutes > 0
        ? dto.durationMinutes
        : DEFAULT_DURATION_MINUTES,
      MAX_DURATION_MINUTES,
    );
    const needsApproval = await this.requiresBankApproval();
    // PENDING: expiresAt is the approval DEADLINE (this request goes stale
    // if nobody acts on it), not the access window — approve() recomputes
    // it from requestedDurationMinutes at the moment of approval, so
    // waiting-for-sign-off time is never charged against the requester.
    const expiresAt = needsApproval
      ? new Date(Date.now() + APPROVAL_DEADLINE_HOURS * 60 * 60_000)
      : new Date(Date.now() + requestedDurationMinutes * 60_000);

    const ticketDisplay = `${formatTicketNumber(ticket.ticketNumber)} — ${ticket.title}`;
    const grant = this.repo.create({
      bankId: dto.bankId,
      branchId: branch?.id ?? null,
      requestedByUserId: requester.id,
      reason: dto.reason.trim(),
      ticketId: ticket.id,
      ticketReference: ticketDisplay,
      resources: dto.resources,
      scope: dto.scope ?? 'READ_ONLY',
      status: needsApproval ? 'PENDING' : 'APPROVED',
      requestedDurationMinutes,
      expiresAt,
    });
    const saved = await this.repo.save(grant);

    this.systemLogging
      .logError({
        severity: 'WARNING',
        category: 'SYSTEM',
        message: needsApproval
          ? `Support-access REQUEST opened by ${requester.email} for bank '${bank.name}' — resources: [${dto.resources.join(', ')}], scope: ${grant.scope}, awaiting bank approval (deadline ${expiresAt.toISOString()}). Reason: ${grant.reason}`
          : `Support-access grant opened by ${requester.email} for bank '${bank.name}' — resources: [${dto.resources.join(', ')}], scope: ${grant.scope}, expires ${expiresAt.toISOString()}. Reason: ${grant.reason}`,
        operation: 'SupportAccessService.create',
        bankId: bank.id,
        userId: requester.id,
        context: { grantId: saved.id, resources: dto.resources, ticketReference: grant.ticketReference, needsApproval },
      })
      .catch(() => undefined);

    // Notify whoever actually decides this request — the branch's own
    // manager-tier staff when branch-targeted, otherwise the bank's
    // bank-level staff (unchanged from before branch-targeting existed).
    // Mirrors the KYC-approver fan-out in CustomersService.create().
    // Best-effort; never blocks the grant itself.
    const decidingUsers = branch
      ? await this.userRepo
          .createQueryBuilder('user')
          .leftJoin('user.role', 'role')
          .where('user.bankId = :bankId', { bankId: bank.id })
          .andWhere('user.branchId = :branchId', { branchId: branch.id })
          .andWhere('user.isActive = true')
          .andWhere(
            `(role.permissions->'hierarchy'->>'managerTier') = 'true'`,
          )
          .select(['user.id'])
          .getMany()
      : await this.userRepo.find({
          where: { bankId: bank.id, branchId: IsNull(), isActive: true },
          select: ['id'],
        });
    const scopeLabel = branch ? `${branch.name} branch` : bank.name;
    // One shared, scope-auto-detecting route (SupportAccessQueueComponent
    // resolves bank-vs-branch from the logged-in viewer's own bankId/
    // branchId, not a URL param) — a bank-level decider and a branch
    // manager both land here and each see only their own scope's queue.
    const scopeLink = `/support-access/queue?grant=${grant.id}`;
    for (const u of decidingUsers) {
      await this.notificationsService
        .notify(
          u.id,
          needsApproval
            ? {
                type: 'SUPPORT_ACCESS_REQUESTED',
                title: `Platform support access requested for ${scopeLabel}`,
                message: `${requester.firstName} ${requester.lastName} is requesting a ${requestedDurationMinutes}-minute support-access grant covering ${dto.resources.join(', ')} — ticket "${ticketDisplay}". Reason: ${grant.reason}`,
                link: scopeLink,
                alert: 'INAPP_SUPPORT_REQUESTED',
                values: {
                  'alert.by': personName(requester), 'alert.branch': scopeLabel, 'alert.minutes': requestedDurationMinutes,
                  'alert.areas': dto.resources.join(', '), 'alert.ticket': ticketDisplay, 'alert.reason': grant.reason,
                },
              }
            : {
                type: 'SUPPORT_ACCESS_GRANTED',
                title: `Platform support access opened for ${scopeLabel}`,
                message: `${requester.firstName} ${requester.lastName} opened a ${requestedDurationMinutes}-minute support-access grant covering ${dto.resources.join(', ')} — ticket "${ticketDisplay}". Reason: ${grant.reason}`,
                link: scopeLink,
              },
          requester.id,
        )
        .catch(() => undefined);
    }

    this.broadcastGrantChange(saved, 'created');
    return saved;
  }

  /** Bank-side sign-off — deliberately NOT callable by the requester or any
   * other platform-tier user (unlike revoke(), which any side may do): the
   * whole point of approval mode is that the decision comes from the
   * bank, never the platform granting itself access. */
  async approve(id: string, requester: UserEntity, note?: string): Promise<SupportAccessGrantEntity> {
    const grant = await this.repo.findOne({ where: { id } });
    if (!grant) throw new CodedNotFoundException('SUPPORT_ACCESS.GRANT_NOT_FOUND', 'Grant not found.');
    if (grant.status !== 'PENDING') {
      throw new CodedBadRequestException('SUPPORT_ACCESS.NOT_AWAITING_APPROVAL', 'This request is not awaiting approval.');
    }
    this.assertDecider(requester, grant);

    grant.status = 'APPROVED';
    grant.decidedByUserId = requester.id;
    grant.decidedAt = new Date();
    grant.decisionNote = note?.trim() ? note.trim().slice(0, 500) : null;
    // The real access window starts now, not at request time.
    grant.expiresAt = new Date(Date.now() + grant.requestedDurationMinutes * 60_000);
    const saved = await this.repo.save(grant);

    this.systemLogging
      .logError({
        severity: 'WARNING',
        category: 'SYSTEM',
        message: `Support-access request ${grant.id} approved by ${requester.email} — access window now runs until ${saved.expiresAt.toISOString()}.`,
        operation: 'SupportAccessService.approve',
        bankId: grant.bankId,
        userId: requester.id,
        context: { grantId: grant.id },
      })
      .catch(() => undefined);

    await this.notificationsService
      .notify(
        grant.requestedByUserId,
        {
          type: 'SUPPORT_ACCESS_APPROVED',
          title: 'Support-access request approved',
          message: `Your support-access request was approved and is active until ${saved.expiresAt.toLocaleString()}.`,
          link: `/support-access/mine?grant=${grant.id}`,
          alert: 'INAPP_SUPPORT_APPROVED',
          values: { 'alert.bank': await this.bankName(grant.bankId), 'alert.time': alertTime(saved.expiresAt), 'alert.by': personName(requester) },
        },
        requester.id,
      )
      .catch(() => undefined);

    this.broadcastGrantChange(saved, 'updated');
    return saved;
  }

  async deny(id: string, requester: UserEntity, reason?: string): Promise<SupportAccessGrantEntity> {
    const grant = await this.repo.findOne({ where: { id } });
    if (!grant) throw new CodedNotFoundException('SUPPORT_ACCESS.GRANT_NOT_FOUND', 'Grant not found.');
    if (grant.status !== 'PENDING') {
      throw new CodedBadRequestException('SUPPORT_ACCESS.NOT_AWAITING_APPROVAL', 'This request is not awaiting approval.');
    }
    this.assertDecider(requester, grant);

    grant.status = 'DENIED';
    grant.decidedByUserId = requester.id;
    grant.decidedAt = new Date();
    grant.decisionNote = reason?.trim() ? reason.trim().slice(0, 500) : null;
    const saved = await this.repo.save(grant);

    this.systemLogging
      .logError({
        severity: 'WARNING',
        category: 'SYSTEM',
        message: `Support-access request ${grant.id} denied by ${requester.email}.${reason ? ` Reason: ${reason}` : ''}`,
        operation: 'SupportAccessService.deny',
        bankId: grant.bankId,
        userId: requester.id,
        context: { grantId: grant.id },
      })
      .catch(() => undefined);

    await this.notificationsService
      .notify(
        grant.requestedByUserId,
        {
          type: 'SUPPORT_ACCESS_DENIED',
          title: 'Support-access request denied',
          message: reason
            ? `Your support-access request was denied: ${reason}`
            : 'Your support-access request was denied.',
          link: `/support-access/mine?grant=${grant.id}`,
          alert: 'INAPP_SUPPORT_DENIED',
          values: { 'alert.bank': await this.bankName(grant.bankId), 'alert.by': personName(requester), 'alert.reason': reason || '—' },
        },
        requester.id,
      )
      .catch(() => undefined);

    this.broadcastGrantChange(saved, 'updated');
    return saved;
  }

  /** Who may decide a request depends on whether it's bank-wide or
   * branch-targeted (see SupportAccessGrantEntity.branchId's own doc
   * comment):
   *  - Bank-wide (branchId null): only a bank-level (branchId null) active
   *    staff member of the target bank — explicitly excludes the
   *    requester, every other platform-tier user, AND branch-scoped staff
   *    (this is a bank-wide risk decision, not a branch one).
   *  - Branch-targeted: only that SAME branch's own manager-tier active
   *    staff (mirrors billing-reminder.service.ts's identical
   *    managerTier-flag convention for "who counts as a branch manager" —
   *    matrix-driven, not a hardcoded BRANCH_MANAGER role slug). A
   *    bank-level user, or a different branch's staff, may NOT decide it —
   *    the whole point of branch-targeting is routing the decision away
   *    from the Bank Admin to the people who actually run that branch. */
  private assertDecider(requester: UserEntity, grant: SupportAccessGrantEntity): void {
    // A platform user in support view looks like a user of the bank — but
    // can never decide a request, least of all its own.
    if ((requester as any).supportView || grant.requestedByUserId === requester.id) {
      throw new CodedForbiddenException(
        'SUPPORT_ACCESS.NOT_BANK_DECIDER',
        'Access Denied: Only a bank-level user of the requested bank may approve or deny this request.',
      );
    }
    if (grant.branchId) {
      const isManagerOfTargetBranch =
        requester.bankId === grant.bankId &&
        requester.branchId === grant.branchId &&
        requester.role?.permissions?.hierarchy?.managerTier === true;
      if (!isManagerOfTargetBranch) {
        throw new CodedForbiddenException(
          'SUPPORT_ACCESS.NOT_BRANCH_DECIDER',
          'Access Denied: Only this branch\'s own manager-tier staff may approve or deny this request.',
        );
      }
      return;
    }
    const isBankLevelStaffOfTargetBank =
      requester.bankId === grant.bankId && !requester.branchId;
    if (!isBankLevelStaffOfTargetBank) {
      throw new CodedForbiddenException(
        'SUPPORT_ACCESS.NOT_BANK_DECIDER',
        'Access Denied: Only a bank-level user of the requested bank may approve or deny this request.',
      );
    }
  }

  async revoke(id: string, requester: UserEntity): Promise<SupportAccessGrantEntity> {
    const grant = await this.repo.findOne({ where: { id } });
    if (!grant) throw new CodedNotFoundException('SUPPORT_ACCESS.GRANT_NOT_FOUND', 'Grant not found.');
    if (grant.status !== 'APPROVED') {
      throw new CodedBadRequestException('SUPPORT_ACCESS.NOT_ACTIVE', 'This grant is not currently active.');
    }
    // Either the requester who opened it, or a bank-level/platform staff
    // member of the target bank, may revoke early.
    const viewer = (requester as any).supportView as SupportViewContext | undefined;
    const canRevoke =
      grant.requestedByUserId === requester.id ||
      (!viewer && TenantScope.isPlatformUser(requester)) ||
      (!viewer &&
        requester.bankId === grant.bankId &&
        (!requester.branchId || requester.branchId === grant.branchId));
    if (!canRevoke) {
      throw new CodedForbiddenException('SUPPORT_ACCESS.CANNOT_REVOKE', 'Access Denied: You cannot revoke this grant.');
    }
    grant.status = 'REVOKED';
    grant.revokedAt = new Date();
    grant.revokedByUserId = requester.id;
    const saved = await this.repo.save(grant);

    // Whoever did not end it hears about it: the bank's deciders when the
    // platform ends it, the platform user when the bank does.
    const endedByBank = requester.id !== grant.requestedByUserId;
    if (endedByBank) {
      await this.notificationsService
        .notify(
          grant.requestedByUserId,
          {
            type: 'SUPPORT_ACCESS_REVOKED',
            title: 'Support access ended by the bank',
            message: `${requester.firstName} ${requester.lastName} ended your support access${grant.ticketReference ? ` for "${grant.ticketReference}"` : ''}.`,
            link: `/support-access/mine?grant=${grant.id}`,
            alert: 'INAPP_SUPPORT_REVOKED',
            values: { 'alert.bank': await this.bankName(grant.bankId), 'alert.by': personName(requester), 'alert.ticket': grant.ticketReference || '—' },
          },
          requester.id,
        )
        .catch(() => undefined);
    } else {
      await this.notifyDeciders(grant, requester, {
        type: 'SUPPORT_ACCESS_ENDED',
        title: 'Platform support access ended',
        message: `${requester.firstName} ${requester.lastName} ended their support access${grant.ticketReference ? ` for "${grant.ticketReference}"` : ''}. Pages opened: ${grant.viewCount}.`,
        alert: 'INAPP_SUPPORT_ENDED',
        values: { 'alert.by': personName(requester), 'alert.ticket': grant.ticketReference || '—', 'alert.views': grant.viewCount },
      });
    }

    this.systemLogging
      .logError({
        severity: 'WARNING',
        category: 'SYSTEM',
        message: `Support-access grant ${grant.id} revoked by ${requester.email}.`,
        operation: 'SupportAccessService.revoke',
        bankId: grant.bankId,
        userId: requester.id,
        context: { grantId: grant.id },
      })
      .catch(() => undefined);

    this.broadcastGrantChange(saved, 'updated');
    return saved;
  }

  // ── Support view ────────────────────────────────────────────────────

  private templates: { at: number; auditor: Record<string, any>; admin: Record<string, any>; auditorId: string | null } | null = null;

  /** The platform's own Auditor and Bank Admin role templates (cached a
   * minute — read on every support-view request). */
  private async roleTemplates() {
    if (this.templates && Date.now() - this.templates.at < 60_000) return this.templates;
    const roles = await this.roleRepo.find({
      where: [
        { role: 'AUDITOR', bankId: IsNull() },
        { role: 'BANK_ADMIN', bankId: IsNull() },
      ],
    });
    const auditor = roles.find((r) => r.role === 'AUDITOR');
    const admin = roles.find((r) => r.role === 'BANK_ADMIN');
    this.templates = {
      at: Date.now(),
      auditor: (auditor?.permissions as any) ?? {},
      admin: (admin?.permissions as any) ?? {},
      auditorId: auditor?.id ?? null,
    };
    return this.templates;
  }

  /** The request user for a call made in support view: a copy of the
   * platform user scoped to the approved bank (and branch, for a branch
   * request), with read-only Auditor permissions limited to the approved
   * areas. Never saved. Refused when the request is not one of this user's
   * own active grants — expired, ended by the bank, or someone else's. */
  async buildSupportViewUser(user: UserEntity, grantId: string): Promise<UserEntity> {
    const grants = ((user as any).activeSupportGrants ?? []) as SupportAccessGrantEntity[];
    const grant = grants.find((g) => g.id === grantId);
    if (!grant) {
      throw new CodedForbiddenException(
        'SUPPORT_ACCESS.VIEW_ENDED',
        'Your support access to this bank has ended. You are back on the platform.',
      );
    }
    const bank = await this.bankRepo.findOne({ where: { id: grant.bankId } });
    if (!bank) {
      throw new CodedForbiddenException(
        'SUPPORT_ACCESS.VIEW_ENDED',
        'Your support access to this bank has ended. You are back on the platform.',
      );
    }
    const t = await this.roleTemplates();
    const permissions = supportViewPermissions(t.auditor, t.admin, grant);
    const viewer = Object.assign(Object.create(Object.getPrototypeOf(user)), user) as UserEntity;
    viewer.bankId = grant.bankId;
    viewer.bank = bank;
    viewer.branchId = grant.branchId ?? null;
    (viewer as any).branch = undefined;
    viewer.roleType = 'AUDITOR';
    if (t.auditorId) (viewer as any).roleId = t.auditorId;
    viewer.role = Object.assign(Object.create(Object.getPrototypeOf(user.role ?? {})), user.role ?? {}, {
      id: t.auditorId ?? user.role?.id,
      role: 'AUDITOR',
      name: 'Support view',
      permissions,
      isSystemRole: true,
    });
    (viewer as any).workingDate = null;
    (viewer as any).activeSupportGrants = [];
    (viewer as any).isManager = false;
    (viewer as any).isLoanApprover = false;
    (viewer as any).isKycApprover = false;
    const view: SupportViewContext = {
      grantId: grant.id,
      bankId: grant.bankId,
      branchId: grant.branchId ?? null,
      scope: grant.scope,
      resources: grant.resources,
      expiresAt: grant.expiresAt.toISOString(),
      ticketReference: grant.ticketReference,
      platformUserId: user.id,
    };
    (viewer as any).supportView = view;
    return viewer;
  }

  /** Bank-side people who decide (and hear about) a request — the
   * branch's managers for a branch request, else the bank-level staff. */
  private async bankName(bankId: string): Promise<string> {
    const [b] = await this.repo.manager.query(`SELECT name FROM banks WHERE id = $1`, [bankId]).catch(() => [] as any[]);
    return b?.name ?? '';
  }

  private async deciderIds(grant: { bankId: string; branchId: string | null }): Promise<string[]> {
    const users = grant.branchId
      ? await this.userRepo
          .createQueryBuilder('user')
          .leftJoin('user.role', 'role')
          .where('user.bankId = :bankId', { bankId: grant.bankId })
          .andWhere('user.branchId = :branchId', { branchId: grant.branchId })
          .andWhere('user.isActive = true')
          .andWhere(`(role.permissions->'hierarchy'->>'managerTier') = 'true'`)
          .select(['user.id'])
          .getMany()
      : await this.userRepo.find({
          where: { bankId: grant.bankId, branchId: IsNull(), isActive: true },
          select: ['id'],
        });
    return users.map((u) => u.id);
  }

  private async notifyDeciders(
    grant: SupportAccessGrantEntity,
    actor: UserEntity,
    n: { type: NotificationType; title: string; message: string; alert?: string; values?: Record<string, unknown> },
  ): Promise<void> {
    for (const id of await this.deciderIds(grant)) {
      await this.notificationsService
        .notify(id, { ...n, type: n.type as NotificationType, link: `/support-access/queue?grant=${grant.id}` }, actor.id)
        .catch(() => undefined);
    }
  }

  /** The platform user starts working inside the bank under an approved
   * request. Recorded, and the bank is told straight away. */
  async enter(id: string, user: UserEntity): Promise<SupportAccessGrantEntity> {
    if ((user as any).supportView || !TenantScope.isPlatformUser(user)) {
      throw new CodedForbiddenException('SUPPORT_ACCESS.PLATFORM_ONLY', 'Access Denied: Support-access grants are only requestable by platform-tier accounts.');
    }
    const active = await this.findActiveGrantsForUser(user.id);
    const grant = active.find((g) => g.id === id);
    if (!grant) {
      throw new CodedBadRequestException(
        'SUPPORT_ACCESS.NOT_ACTIVE',
        'This grant is not currently active.',
      );
    }
    const first = !grant.enteredAt;
    if (first) {
      grant.enteredAt = new Date();
      await this.repo.update(grant.id, { enteredAt: grant.enteredAt });
    }
    recordSupportView(this.dataSource, {
      grantId: grant.id,
      bankId: grant.bankId,
      branchId: grant.branchId,
      scope: grant.scope,
      resources: grant.resources,
      expiresAt: grant.expiresAt.toISOString(),
      ticketReference: grant.ticketReference,
      platformUserId: user.id,
    }, { kind: 'ENTER', method: 'POST', path: '', statusCode: 200 });

    this.systemLogging
      .logError({
        severity: 'WARNING',
        category: 'SYSTEM',
        message: `${user.email} opened bank ${grant.bankId} in support view under request ${grant.id} (${grant.scope}, until ${grant.expiresAt.toISOString()}).`,
        operation: 'SupportAccessService.enter',
        bankId: grant.bankId,
        userId: user.id,
        context: { grantId: grant.id },
      })
      .catch(() => undefined);

    if (first) {
      await this.notifyDeciders(grant, user, {
        type: 'SUPPORT_ACCESS_ENTERED',
        title: 'Platform support is now viewing your data',
        message: `${user.firstName} ${user.lastName} opened your bank's screens under the request you approved${grant.ticketReference ? ` ("${grant.ticketReference}")` : ''}. Access ends at ${grant.expiresAt.toLocaleString()}. Every page they open is listed on the request, and you can end it at any time.`,
        alert: 'INAPP_SUPPORT_ENTERED',
        values: { 'alert.by': personName(user), 'alert.ticket': grant.ticketReference || '—', 'alert.time': alertTime(grant.expiresAt) },
      });
    }
    this.broadcastGrantChange(grant, 'updated');
    return this.repo.findOneOrFail({ where: { id: grant.id }, relations: ['bank', 'branch'] });
  }

  /** The platform user leaves support view (the request stays active until
   * it ends; leaving is just recorded). */
  async exit(id: string, user: UserEntity): Promise<{ ok: true }> {
    const view = (user as any).supportView as SupportViewContext | undefined;
    const platformUserId = view?.platformUserId ?? user.id;
    const grant = await this.repo.findOne({ where: { id } });
    if (!grant || grant.requestedByUserId !== platformUserId) {
      throw new CodedNotFoundException('SUPPORT_ACCESS.GRANT_NOT_FOUND', 'Grant not found.');
    }
    recordSupportView(this.dataSource, {
      grantId: grant.id,
      bankId: grant.bankId,
      branchId: grant.branchId,
      scope: grant.scope,
      resources: grant.resources,
      expiresAt: grant.expiresAt.toISOString(),
      ticketReference: grant.ticketReference,
      platformUserId,
    }, { kind: 'EXIT', method: 'POST', path: '', statusCode: 200 });
    this.broadcastGrantChange(grant, 'updated');
    return { ok: true };
  }

  /** Everything about one request, for the bank and for the platform: the
   * request itself, its decision, and every page opened under it. */
  async activity(
    id: string,
    user: UserEntity,
    opts: { limit?: number; offset?: number; kind?: string } = {},
  ) {
    const grant = await this.repo.findOne({
      where: { id },
      relations: ['bank', 'branch', 'requestedBy', 'decidedBy', 'revokedBy'],
    });
    if (!grant) throw new CodedNotFoundException('SUPPORT_ACCESS.GRANT_NOT_FOUND', 'Grant not found.');
    const isPlatform = TenantScope.isPlatformUser(user) && !(user as any).supportView;
    const isBankSide =
      !(user as any).supportView &&
      user.bankId === grant.bankId &&
      (!user.branchId || user.branchId === grant.branchId);
    if (!isPlatform && !isBankSide) {
      throw new CodedNotFoundException('SUPPORT_ACCESS.GRANT_NOT_FOUND', 'Grant not found.');
    }
    await this.reflectExpiry(grant);
    const limit = Math.min(Math.max(Number(opts.limit) || 50, 1), 200);
    const offset = Math.max(Number(opts.offset) || 0, 0);
    const where: any = { grantId: grant.id };
    if (opts.kind && ['ENTER', 'VIEW', 'CHANGE', 'DENIED', 'EXIT'].includes(opts.kind)) where.kind = opts.kind;
    const [rows, total] = await this.viewRepo.findAndCount({
      where,
      order: { createdAt: 'DESC' },
      take: limit,
      skip: offset,
    });
    const byResource: { resource: string; kind: string; count: number }[] = await this.dataSource.query(
      `SELECT resource, kind, count(*)::int AS count
         FROM support_access_views
        WHERE "grantId" = $1 AND "bankId" = $2
        GROUP BY resource, kind
        ORDER BY count DESC`,
      [grant.id, grant.bankId],
    );
    const firstLast: { first: Date | null; last: Date | null; entries: number }[] = await this.dataSource.query(
      `SELECT min(created_at) FILTER (WHERE kind='ENTER') AS first,
              max(created_at) AS last,
              count(*) FILTER (WHERE kind='ENTER')::int AS entries
         FROM support_access_views WHERE "grantId" = $1 AND "bankId" = $2`,
      [grant.id, grant.bankId],
    );
    return {
      grant: this.projectActors(grant),
      summary: {
        views: byResource.filter((r) => r.kind === 'VIEW').reduce((a, r) => a + r.count, 0),
        changes: byResource.filter((r) => r.kind === 'CHANGE').reduce((a, r) => a + r.count, 0),
        refused: byResource.filter((r) => r.kind === 'DENIED').reduce((a, r) => a + r.count, 0),
        entries: firstLast[0]?.entries ?? 0,
        firstEnteredAt: firstLast[0]?.first ?? null,
        lastActivityAt: firstLast[0]?.last ?? null,
        byResource,
      },
      items: rows.map((r) => ({
        id: r.id,
        kind: r.kind,
        method: r.method,
        path: r.path,
        resource: r.resource,
        recordId: r.recordId,
        statusCode: r.statusCode,
        ipAddress: r.ipAddress,
        createdAt: r.createdAt,
      })),
      total,
      limit,
      offset,
    };
  }

  /** Active grants for the current caller, WITH the bank relation loaded —
   * used only by the portal's "you're operating under a grant" banner
   * (GET /support-access/mine), distinct from findActiveGrantsForUser()
   * (no relations, called on every request via JwtStrategy — keep that one
   * cheap). */
  async findMine(user: UserEntity): Promise<SupportAccessGrantEntity[]> {
    const grants = await this.findActiveGrantsForUser(user.id);
    if (grants.length === 0) return [];
    return this.repo.find({
      where: { id: In(grants.map((g) => g.id)) },
      relations: ['bank', 'branch'],
    });
  }

  /** Every grant against this bank — bank-wide AND branch-targeted alike,
   * for the Bank Admin's own oversight/transparency even though they can
   * only decide the bank-wide ones (see assertDecider()). */
  async findForBank(bankId: string, opts: GrantListOptions = {}): Promise<GrantPage> {
    return this.pageGrants({ bankId }, opts, ['bank', 'requestedBy', 'revokedBy', 'decidedBy', 'branch']);
  }

  /** Only the grants actually targeting this one branch — the Branch
   * Manager's own queue. */
  async findForBranch(bankId: string, branchId: string, opts: GrantListOptions = {}): Promise<GrantPage> {
    return this.pageGrants({ bankId, branchId }, opts, ['bank', 'requestedBy', 'revokedBy', 'decidedBy', 'branch']);
  }

  /** Every grant the current platform user has ever requested, any status —
   * their own "My Requests" history, distinct from findMine() (active-only,
   * used for the standing-grant banner). */
  async findMineHistory(user: UserEntity, opts: GrantListOptions = {}): Promise<GrantPage> {
    return this.pageGrants({ requestedByUserId: user.id }, opts, ['bank', 'branch', 'requestedBy', 'decidedBy', 'revokedBy']);
  }

  /**
   * One page of grants, newest first. Rows whose time ran out are marked
   * EXPIRED first, so the status filter and the total are true. `status`
   * uses the screen's words: ACTIVE = approved and still running.
   */
  private async pageGrants(
    base: FindOptionsWhere<SupportAccessGrantEntity>,
    opts: GrantListOptions,
    relations: string[],
  ): Promise<GrantPage> {
    await this.repo.update(
      { ...base, status: In(['PENDING', 'APPROVED']), expiresAt: LessThanOrEqual(new Date()) } as any,
      { status: 'EXPIRED' },
    );
    const limit = Math.min(Math.max(Number(opts.limit) || 25, 1), 100);
    const offset = Math.max(Number(opts.offset) || 0, 0);
    const where: FindOptionsWhere<SupportAccessGrantEntity> = { ...base };
    const status = String(opts.status ?? '').toUpperCase();
    const statusMap: Record<string, SupportAccessGrantEntity['status']> = {
      PENDING: 'PENDING', ACTIVE: 'APPROVED', DENIED: 'DENIED', EXPIRED: 'EXPIRED', REVOKED: 'REVOKED',
    };
    if (statusMap[status]) where.status = statusMap[status];
    if (opts.id && /^[0-9a-f-]{36}$/i.test(opts.id)) where.id = opts.id;
    const [rows, total] = await this.repo.findAndCount({
      where, relations, order: { createdAt: 'DESC' }, take: limit, skip: offset,
    });
    return { items: rows.map((g) => this.projectActors(g)), total, limit, offset };
  }

  /** Minimal {id, name} branch list for the request form's branch picker —
   * deliberately NOT the real `GET /banks/:bankId/branches` endpoint (that
   * one is walled off from a platform caller the same as every other
   * PLATFORM_RESTRICTED_RESOURCES resource now). A bare name to pick a
   * request target isn't the operational branch data the wall exists to
   * protect, so this is gated on 'support-access' (which the platform tier
   * already holds standing) rather than 'branches'. */
  async listBranchesForRequest(bankId: string, search?: string): Promise<{ id: string; name: string }[]> {
    return this.branchRepo.find({
      where: {
        bankId,
        isActive: true,
        ...(search?.trim() ? { name: ILike(`%${search.trim()}%`) } : {}),
      },
      select: ['id', 'name'],
      order: { name: 'ASC' },
      take: 50,
    });
  }

  /** Trims `requestedBy`/`revokedBy`/`decidedBy` to {id, firstName,
   * lastName} — never the raw UserEntity (email/phone/preferences/etc).
   * Deliberately NOT run through AuditIdentityInterceptor's Platform-Owner-
   * masking convention: a grant's whole point is bank-side transparency
   * about exactly WHICH platform account requested/holds access to their
   * data, so masking it to "System" would defeat the feature — same
   * reasoning as loans' maker/checker/disburser trail staying unmasked. */
  private projectActors(grant: SupportAccessGrantEntity): SupportAccessGrantEntity {
    const trim = (u: UserEntity | null | undefined): UserEntity =>
      ({ id: u?.id, firstName: u?.firstName, lastName: u?.lastName }) as UserEntity;
    return {
      ...grant,
      requestedBy: trim(grant.requestedBy),
      revokedBy: grant.revokedBy ? trim(grant.revokedBy) : null,
      decidedBy: grant.decidedBy ? trim(grant.decidedBy) : null,
    };
  }

  /** Active grants for a platform-scoped requester — attached to every
   * request by JwtStrategy so PermissionsGuard/TenantScope can check them
   * without a query per request on the hot path being anything but this
   * one indexed lookup. PENDING requests never appear here — only
   * status='APPROVED' counts as active, regardless of approval mode. */
  async findActiveGrantsForUser(userId: string): Promise<SupportAccessGrantEntity[]> {
    const grants = await this.repo.find({
      where: { requestedByUserId: userId, status: 'APPROVED' },
    });
    const stillActive: SupportAccessGrantEntity[] = [];
    for (const g of grants) {
      if (g.expiresAt.getTime() <= Date.now()) {
        await this.expire(g);
        continue;
      }
      stillActive.push(g);
    }
    return stillActive;
  }

  /** Lazily flips APPROVED -> EXPIRED, or PENDING -> EXPIRED once a
   * request's approval deadline passes with nobody deciding it, the first
   * time anything reads a grant past its expiresAt — no sweep job required
   * for correctness, same pattern RecordLockEntity uses for its own TTL
   * (see its doc comment). */
  private async reflectExpiry(grant: SupportAccessGrantEntity): Promise<SupportAccessGrantEntity> {
    if (
      (grant.status === 'APPROVED' || grant.status === 'PENDING') &&
      grant.expiresAt.getTime() <= Date.now()
    ) {
      await this.expire(grant);
    }
    return grant;
  }

  private async expire(grant: SupportAccessGrantEntity): Promise<void> {
    grant.status = 'EXPIRED';
    await this.repo.save(grant);
  }
}
