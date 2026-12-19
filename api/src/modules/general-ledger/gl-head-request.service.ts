import { Injectable, Logger } from '@nestjs/common';
import { personName } from '../notifications/alert-values';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource, IsNull, In } from 'typeorm';
import { runInTransaction } from 'typeorm-transactional';
import {
  CodedNotFoundException,
  CodedBadRequestException,
  CodedForbiddenException,
} from '../../common/utils/coded-exception.util';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import { UserEntity } from '../users/entities/user.entity';
import { RoleEntity } from '../access-control/entities/role.entity';
import { GlHeadRequestEntity, GlHeadRequestStatus } from './entities/gl-head-request.entity';
import { GlGroupEntity } from './entities/gl-group.entity';
import { GlAccountEntity, GlAccountKind } from './entities/gl-account.entity';
import { GeneralLedgerService } from './general-ledger.service';
import { NotificationsService } from '../notifications/notifications.service';

/**
 * A branch asking the bank for a ledger head.
 *
 * The rule this exists to soften: a branch cannot create a head, because
 * `gl_accounts` has a bankId and no branchId, so one branch's new head appears
 * in every branch and on the consolidated statement. That is a bank-level
 * decision. But the person who FINDS the gap is at the counter, and the
 * previous answer — telephone head office — was not an answer.
 *
 * Three things are deliberate:
 *
 *  - The branch proposes a name, a heading and a reason. It never proposes a
 *    NUMBER. Numbering is bank policy (see the reserved band), and letting a
 *    request carry its own code would be a branch setting that policy by the
 *    back door.
 *  - Approving goes through GeneralLedgerService.createAccount() rather than
 *    inserting a row, so every rule that guards a hand-made head — the
 *    reserved band, the control-head wiring check, code collisions — guards
 *    an approved one identically. A second creation path is a second set of
 *    bugs.
 *  - Rejecting requires a reason, because a branch told only "no" raises the
 *    same request again next week.
 */
@Injectable()
export class GlHeadRequestService {
  private readonly logger = new Logger(GlHeadRequestService.name);

  constructor(
    @InjectRepository(GlHeadRequestEntity)
    private readonly repo: Repository<GlHeadRequestEntity>,
    @InjectRepository(GlGroupEntity)
    private readonly groupRepo: Repository<GlGroupEntity>,
    @InjectRepository(GlAccountEntity)
    private readonly accountRepo: Repository<GlAccountEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    @InjectRepository(RoleEntity)
    private readonly roleRepo: Repository<RoleEntity>,
    private readonly dataSource: DataSource,
    private readonly ledger: GeneralLedgerService,
    private readonly notifications: NotificationsService,
  ) {}

  // ── Numbering ─────────────────────────────────────────────────────────

  /**
   * HR-<FY>-<seq>, from MAX + 1 under an advisory lock.
   *
   * Never COUNT(*) + 1. A withdrawn request that is later purged, or two
   * branches raising at the same instant, both make a count hand back a
   * number that is already taken — and the unique index then rejects a
   * request somebody legitimately raised. The lock is transaction-scoped, so
   * it releases on commit or rollback without any unlock path to forget.
   */
  private async nextRequestNumber(bankId: string, when: Date): Promise<string> {
    const fy = when.getMonth() >= 3 ? when.getFullYear() : when.getFullYear() - 1;
    const prefix = `HR-${fy}-`;
    const mgr = this.dataSource.manager;
    await mgr.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`gl-head-req:${bankId}:${fy}`]);
    const row = await mgr
      .createQueryBuilder(GlHeadRequestEntity, 'r')
      .withDeleted()
      .select(`COALESCE(MAX(NULLIF(regexp_replace(r."requestNumber", '^.*-', ''), '')::int), 0)`, 'max')
      .where('r."bankId" = :bankId', { bankId })
      .andWhere('r."requestNumber" LIKE :p', { p: `${prefix}%` })
      .getRawOne<{ max: string }>();
    return `${prefix}${String(Number(row?.max ?? 0) + 1).padStart(6, '0')}`;
  }

  // ── Raising ───────────────────────────────────────────────────────────

  async submit(
    bankId: string,
    user: UserEntity,
    input: {
      groupId: string;
      names: Record<string, string>;
      nameEn?: string;
      kind?: GlAccountKind;
      controlAccountType?: string | null;
      reason: string;
      branchId?: string | null;
    },
  ) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");

    // A branch user's request is always filed against their OWN branch,
    // whatever the payload says — the same resolution the voucher queue uses.
    const branchId = TenantScope.resolveBranchScope(user, input.branchId ?? undefined) ?? null;

    const group = await this.groupRepo.findOne({
      where: { id: input.groupId, bankId, deletedAt: IsNull() },
    });
    if (!group) {
      throw new CodedNotFoundException(
        'LEDGER.GROUP_NOT_FOUND',
        'That heading does not exist in this bank’s chart.',
      );
    }

    const names = this.cleanNames(input.names, input.nameEn);
    if (!names['en']?.trim()) {
      throw new CodedBadRequestException(
        'LEDGER.NAME_REQUIRED',
        'A ledger head needs an English name — it is what every other language falls back to.',
      );
    }
    const reason = (input.reason ?? '').trim();
    if (!reason) {
      throw new CodedBadRequestException(
        'LEDGER.HEAD_REQUEST_REASON_REQUIRED',
        'Say why this head is needed. It is the only thing that will explain the head to whoever reads the chart in five years.',
      );
    }
    if (input.kind === GlAccountKind.CONTROL && !input.controlAccountType?.trim()) {
      throw new CodedBadRequestException(
        'LEDGER.CONTROL_HEAD_NEEDS_TYPE',
        'A control head has to say which account type rolls up to it, otherwise nothing reconciles against it.',
      );
    }

    // A head that already exists by that name is the commonest reason a
    // request should never have been raised. Say so now, rather than after
    // somebody at head office has read it.
    const existing = await this.accountRepo.findOne({
      where: { bankId, nameEn: names['en'].trim(), deletedAt: IsNull() },
    });
    if (existing) {
      throw new CodedBadRequestException(
        'LEDGER.HEAD_ALREADY_EXISTS',
        `“${existing.nameEn}” already exists as head ${existing.code}. Use that one, or ask for a name that distinguishes the two.`,
        { code: existing.code, name: existing.nameEn },
      );
    }

    return runInTransaction(async () => {
      const requestNumber = await this.nextRequestNumber(bankId, new Date());
      const saved = await this.repo.save(
        this.repo.create({
          bankId,
          branchId,
          requestNumber,
          groupId: group.id,
          names,
          kind: input.kind ?? GlAccountKind.STANDARD,
          controlAccountType: input.controlAccountType?.trim() || null,
          reason,
          status: GlHeadRequestStatus.PENDING,
          createdBy: user.id,
          updatedBy: user.id,
        } as Partial<GlHeadRequestEntity>),
      );

      this.logger.log(
        `[HEAD_REQUEST_RAISED] bank ${bankId} ${requestNumber} "${names['en']}" by ${user.email}`,
      );

      // Best effort by design — notify() swallows its own failures, so a mail
      // or socket problem can never fail a request legitimately raised.
      for (const person of await this.eligibleDeciders(bankId)) {
        if (person.id === user.id) continue;
        await this.notifications.notify(
          person.id,
          {
            type: 'GL_HEAD_REQUEST_PENDING',
            title: 'A branch has asked for a ledger head',
            message: `${saved.requestNumber}: ${user.firstName} ${user.lastName} needs `
              + `“${names['en']}” under ${group.nameEn}.`,
            link: '/my-tasks',
            alert: 'INAPP_HEAD_REQUEST_PENDING',
            values: { 'alert.ref': saved.requestNumber, 'alert.by': personName(user), 'alert.head': names['en'], 'alert.group': group.nameEn },
          },
          user.id,
        );
      }

      return { success: true, data: saved };
    });
  }

  private cleanNames(names: Record<string, string> | undefined, nameEn?: string) {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(names ?? {})) {
      const t = (v ?? '').trim();
      if (t) out[k] = t;
    }
    if (nameEn?.trim() && !out['en']) out['en'] = nameEn.trim();
    return out;
  }

  /**
   * Whoever may actually act on this — the people holding manageChart, which
   * is the same permission that gates creating a head directly. Bank-level
   * users only: a branch cannot approve a branch's request, or the rule this
   * whole flow exists to respect would be circular.
   */
  private async eligibleDeciders(bankId: string) {
    const candidates = await this.userRepo.find({
      where: { bankId, branchId: IsNull() as any, isActive: true },
      select: { id: true, firstName: true, lastName: true, roleId: true },
      take: 200,
    });
    const roleIds = [...new Set(candidates.map((u) => u.roleId).filter(Boolean))] as string[];
    if (!roleIds.length) return [];
    const roles = await this.roleRepo.find({ where: { id: In(roleIds) } });
    const allowed = new Set(
      roles
        .filter((r) => (r.permissions as any)?.['general-ledger']?.manageChart === true)
        .map((r) => r.id),
    );
    return candidates.filter((u) => !!u.roleId && allowed.has(u.roleId));
  }

  // ── The queue ─────────────────────────────────────────────────────────

  /**
   * @param branchId Whose queue. A branch user is forced onto their own
   *   branch upstream; a bank-level user passes undefined for the whole
   *   society. Without this a branch would see — and could withdraw — another
   *   branch's requests.
   */
  async list(bankId: string, user: UserEntity, status?: string, branchId?: string) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");
    const scope = TenantScope.resolveBranchScope(user, branchId);

    const q = this.repo
      .createQueryBuilder('r')
      .leftJoinAndSelect('r.requester', 'requester')
      .leftJoinAndSelect('r.decider', 'decider')
      .leftJoinAndSelect('r.group', 'g')
      .where('r."bankId" = :bankId', { bankId })
      .andWhere('r.deleted_at IS NULL');
    if (scope) q.andWhere('r."branchId" = :branchId', { branchId: scope });
    if (status) q.andWhere('r.status = :status', { status });

    const rows = await q.orderBy('r.createdAt', 'DESC').take(200).getMany();
    return { success: true, data: rows };
  }

  /** Pending requests this person can actually decide — the My Tasks feed. */
  async myTasks(bankId: string, user: UserEntity, opts: { limit?: number; offset?: number } = {}) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");
    const canDecide = (user as any)?.role?.permissions?.['general-ledger']?.manageChart === true;
    if (!canDecide) return { success: true, data: [], meta: { hasMore: false } };

    const limit = Math.min(Math.max(Number(opts.limit ?? 20), 1), 100);
    const offset = Math.max(Number(opts.offset ?? 0), 0);
    const [rows, total] = await this.repo.findAndCount({
      where: { bankId, status: GlHeadRequestStatus.PENDING, deletedAt: IsNull() },
      relations: { requester: true },
      order: { createdAt: 'DESC' },
      take: limit,
      skip: offset,
    });
    return { success: true, data: rows, meta: { hasMore: offset + rows.length < total } };
  }

  private async load(bankId: string, id: string): Promise<GlHeadRequestEntity> {
    const req = await this.repo.findOne({
      where: { id, bankId, deletedAt: IsNull() },
      relations: { requester: true },
    });
    if (!req) {
      throw new CodedNotFoundException('LEDGER.HEAD_REQUEST_NOT_FOUND', 'That request no longer exists.');
    }
    return req;
  }

  private assertPending(req: GlHeadRequestEntity) {
    if (req.status !== GlHeadRequestStatus.PENDING) {
      throw new CodedBadRequestException(
        'LEDGER.HEAD_REQUEST_DECIDED',
        `${req.requestNumber} has already been ${req.status.toLowerCase()}.`,
        { status: req.status },
      );
    }
  }

  // ── Deciding ──────────────────────────────────────────────────────────

  /**
   * Approve, and create the head.
   *
   * `code` is optional: left out, the bank's own next free number is used,
   * which is the right answer almost always. Supplied, it still goes through
   * every guard createAccount() applies, including the reserved band — so a
   * bank cannot approve a request into the platform's numbering either.
   */
  async approve(bankId: string, id: string, user: UserEntity, code?: number) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");

    return runInTransaction(async () => {
      const req = await this.load(bankId, id);
      this.assertPending(req);

      // Nobody approves their own request. Same rule as a voucher, and for
      // the same reason: raising and passing are different levels of trust.
      if (req.createdBy === user.id) {
        throw new CodedForbiddenException(
          'LEDGER.HEAD_REQUEST_SELF_APPROVAL',
          'You raised this request, so somebody else has to approve it.',
        );
      }

      const resolved = code ?? (await this.ledger.nextHeadCode(bankId, user)).data.nextCode;
      const created: any = await this.ledger.createAccount(
        bankId,
        {
          groupId: req.groupId,
          code: resolved,
          names: req.names,
          kind: req.kind,
          controlAccountType: req.controlAccountType,
        },
        user,
      );

      req.status = GlHeadRequestStatus.APPROVED;
      req.createdGlAccountId = created.data.id;
      req.assignedCode = created.data.code;
      req.decidedBy = user.id;
      req.decidedAt = new Date();
      req.updatedBy = user.id;
      await this.repo.save(req);

      this.logger.log(
        `[HEAD_REQUEST_APPROVED] bank ${bankId} ${req.requestNumber} -> head ${created.data.code} by ${user.email}`,
      );

      if (req.createdBy) {
        await this.notifications.notify(
          req.createdBy,
          {
            type: 'GL_HEAD_REQUEST_APPROVED',
            title: 'Your ledger head has been created',
            message: `${req.requestNumber}: “${req.names['en']}” is now head ${created.data.code}.`,
            link: '/ledger',
            alert: 'INAPP_HEAD_REQUEST_APPROVED',
            values: { 'alert.ref': req.requestNumber, 'alert.head': req.names['en'], 'alert.code': created.data.code },
          },
          user.id,
        );
      }

      return { success: true, data: { request: req, head: created.data } };
    });
  }

  async reject(bankId: string, id: string, reason: string, user: UserEntity) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");
    const text = (reason ?? '').trim();
    if (!text) {
      throw new CodedBadRequestException(
        'LEDGER.HEAD_REQUEST_REJECT_REASON',
        'Say why. A branch told only “no” raises the same request again next week.',
      );
    }

    const req = await this.load(bankId, id);
    this.assertPending(req);

    req.status = GlHeadRequestStatus.REJECTED;
    req.decisionReason = text;
    req.decidedBy = user.id;
    req.decidedAt = new Date();
    req.updatedBy = user.id;
    await this.repo.save(req);

    this.logger.log(`[HEAD_REQUEST_REJECTED] bank ${bankId} ${req.requestNumber} by ${user.email}`);

    if (req.createdBy) {
      await this.notifications.notify(
        req.createdBy,
        {
          type: 'GL_HEAD_REQUEST_REJECTED',
          title: 'Your ledger head request was sent back',
          message: `${req.requestNumber} (“${req.names['en']}”): ${text}`,
          link: '/ledger',
          alert: 'INAPP_HEAD_REQUEST_REJECTED',
          values: { 'alert.ref': req.requestNumber, 'alert.head': req.names['en'], 'alert.reason': text },
        },
        user.id,
      );
    }

    return { success: true, data: req };
  }

  /** Withdrawn by whoever raised it, while nobody has acted on it. */
  async cancel(bankId: string, id: string, user: UserEntity) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");
    const req = await this.load(bankId, id);
    this.assertPending(req);
    if (req.createdBy !== user.id) {
      throw new CodedForbiddenException(
        'LEDGER.HEAD_REQUEST_NOT_YOURS',
        'Only the person who raised a request can withdraw it.',
      );
    }
    req.status = GlHeadRequestStatus.CANCELLED;
    req.decidedAt = new Date();
    req.updatedBy = user.id;
    await this.repo.save(req);
    return { success: true, data: req };
  }
}
