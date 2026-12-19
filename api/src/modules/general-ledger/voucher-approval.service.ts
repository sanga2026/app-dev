import { Injectable, Logger } from '@nestjs/common';
import { alertMoney, personName } from '../notifications/alert-values';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, IsNull, In, DataSource } from 'typeorm';
import { runInTransaction } from 'typeorm-transactional';
import {
  CodedBadRequestException,
  CodedForbiddenException,
  CodedNotFoundException,
} from '../../common/utils/coded-exception.util';
import { UserEntity } from '../users/entities/user.entity';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import { BankEntity, VoucherApprovalMode } from '../banks/entities/bank.entity';
import { GlAccountEntity, GlAccountKind } from './entities/gl-account.entity';
import { JournalEntryEntity, JournalSource, VoucherType } from './entities/journal-entry.entity';
import { VoucherRequestEntity, VoucherRequestStatus } from './entities/voucher-request.entity';
import { VoucherApproverService } from './voucher-approver.service';
import { NotificationsService } from '../notifications/notifications.service';
import { JournalService } from './journal.service';

import { BusinessClock } from '../../common/business-date/business-clock';
export interface VoucherSubmission {
  branchId?: string | null;
  entryDate?: string;
  voucherType?: VoucherType;
  narration?: string;
  narrationKn?: string;
  lines: Array<{
    glAccountId: string;
    debit?: number;
    credit?: number;
    particular?: string;
    remarks?: string;
  }>;
}

/**
 * Maker–checker for manual vouchers.
 *
 * Every other route into the ledger carries its own authority: a disbursement
 * has been through the loan approval path, a counter transaction is a teller
 * acting on a member's written instruction. The manual voucher has none — it
 * moves any amount between any two heads because one person typed it. So it
 * gets a second pair of eyes, on the society's terms.
 *
 * Two rules hold regardless of how the society configures it:
 *   - nobody approves their own voucher, and
 *   - a request is re-validated at approval, not just at submission, because
 *     the books can have moved underneath it (a period closed, a head was
 *     deactivated) in the hours or days it sat in the queue.
 */
@Injectable()
export class VoucherApprovalService {
  private readonly logger = new Logger(VoucherApprovalService.name);

  constructor(
    @InjectRepository(VoucherRequestEntity)
    private readonly requestRepo: Repository<VoucherRequestEntity>,
    @InjectRepository(GlAccountEntity)
    private readonly accountRepo: Repository<GlAccountEntity>,
    @InjectRepository(BankEntity)
    private readonly bankRepo: Repository<BankEntity>,
    private readonly journal: JournalService,
    private readonly dataSource: DataSource,
    private readonly approvers: VoucherApproverService,
    private readonly notifications: NotificationsService,
  ) {}

  /** Rupees as the society writes them, for a notification body. */
  private money(v: number | string | null | undefined): string {
    return `₹${Number(v ?? 0).toLocaleString('en-IN', {
      minimumFractionDigits: 2, maximumFractionDigits: 2,
    })}`;
  }

  // ── Deciding whether this one needs approval ─────────────────────────

  /**
   * The society's policy, plus the one thing policy cannot override: a maker
   * who cannot approve is never waved through, whatever the mode says.
   */
  private needsApproval(
    bank: BankEntity,
    amount: number,
    makerCanApprove: boolean,
    approverCount = 0,
  ): { required: boolean; reason: string } {
    // The branch's table is the master switch, above everything else — the
    // same rule loans and KYC already follow, and the one the society asked
    // for: nobody maintained means no workflow here, so the voucher goes
    // into the books.
    //
    // This outranks the maker rule below deliberately. It means a teller who
    // cannot approve vouchers still posts directly at a branch with an empty
    // table; the branch turns that off by naming an approver, which is
    // exactly what the table is for. Kept above the maker rule on the
    // society's instruction, so the screen's promise — "if this table is
    // empty, every voucher raised at this branch posts straight away" — is
    // true for everyone rather than true for some roles only.
    if (approverCount === 0) {
      return {
        required: false,
        reason: 'No voucher approver is configured for this branch, so vouchers post directly.',
      };
    }

    // With a table configured, someone who cannot approve never has their own
    // waved through, whatever the mode says.
    if (!makerCanApprove) {
      return { required: true, reason: 'The person raising it cannot approve vouchers.' };
    }
    switch (bank.voucherApprovalMode) {
      case VoucherApprovalMode.NEVER:
        return { required: false, reason: 'This bank posts manual vouchers directly.' };
      case VoucherApprovalMode.ABOVE_THRESHOLD: {
        const limit = Number(bank.voucherApprovalThreshold ?? 0);
        return amount > limit
          ? { required: true, reason: `Above this bank's approval threshold of ₹${limit.toFixed(2)}.` }
          : { required: false, reason: `At or below the approval threshold of ₹${limit.toFixed(2)}.` };
      }
      case VoucherApprovalMode.ALWAYS:
      default:
        return { required: true, reason: 'This bank has every manual voucher approved.' };
    }
  }

  /** What the voucher screen shows before anything is typed. */
  async policy(bankId: string, user: UserEntity, makerCanApprove: boolean, branchId?: string) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");
    const bank = await this.bankRepo.findOne({ where: { id: bankId } });
    if (!bank) throw new CodedNotFoundException('BANK.NOT_FOUND', 'Bank not found.');
    const approvers = await this.approvers.activeApproverIds(branchId);
    const n = approvers.length;
    return {
      success: true,
      data: {
        mode: bank.voucherApprovalMode,
        threshold: Number(bank.voucherApprovalThreshold ?? 0),
        makerCanApprove,
        /** How many people this branch routes its vouchers to. Zero means it
         *  has no workflow and vouchers post directly — the screen says so
         *  rather than promising an approval that will not happen. */
        approverCount: n,
        /** True when this user's vouchers always queue, whatever the amount. */
        alwaysQueues: this.needsApproval(bank, Number.MAX_SAFE_INTEGER, makerCanApprove, n).required
          && this.needsApproval(bank, 0, makerCanApprove, n).required,
      },
    };
  }

  // ── Submission ───────────────────────────────────────────────────────

  /**
   * Either posts the voucher or queues it, and says which it did so the UI
   * can tell the operator the truth rather than a cheerful "Posted".
   */
  async submit(bankId: string, user: UserEntity, input: VoucherSubmission, makerCanApprove: boolean) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");

    const bank = await this.bankRepo.findOne({ where: { id: bankId } });
    if (!bank) throw new CodedNotFoundException('BANK.NOT_FOUND', 'Bank not found.');

    const lines = this.cleanLines(input.lines);
    const { debit } = this.totals(lines);
    await this.validate(bankId, lines, input.entryDate);

    const approvers = await this.approvers.activeApproverIds(input.branchId ?? null);
    const decision = this.needsApproval(bank, debit, makerCanApprove, approvers.length);
    if (!decision.required) {
      const entry = await this.journal.post({
        bankId,
        branchId: input.branchId ?? null,
        entryDate: input.entryDate,
        voucherType: input.voucherType ?? VoucherType.PAYMENT,
        source: JournalSource.MANUAL,
        sourceType: 'MANUAL_VOUCHER',
        narration: input.narration ?? null,
        narrationKn: input.narrationKn ?? null,
        userId: user.id,
        lines,
      });
      return {
        success: true,
        queued: false,
        reason: decision.reason,
        data: entry,
      };
    }

    return runInTransaction(async () => {
      const requestNumber = await this.nextRequestNumber(bankId, input.entryDate);
      const saved = await this.requestRepo.save(
        this.requestRepo.create({
          bankId,
          branchId: input.branchId ?? null,
          requestNumber,
          voucherType: input.voucherType ?? VoucherType.PAYMENT,
          entryDate: this.dateOnly(input.entryDate),
          narration: input.narration ?? null,
          narrationKn: input.narrationKn ?? null,
          lines,
          totalAmount: debit,
          status: VoucherRequestStatus.PENDING,
          createdBy: user.id,
          updatedBy: user.id,
        } as Partial<VoucherRequestEntity>),
      );
      this.logger.log(
        `[VOUCHER_QUEUED] bank ${bankId} ${requestNumber} ₹${debit} by ${user.email} — ${decision.reason}`,
      );
      // Whoever this now waits on, told the moment it lands. Best effort by
      // design — notify() swallows its own failures, so a mail or socket
      // problem can never fail the voucher that was legitimately raised.
      const waiting = await this.approvers.eligibleDeciders(bankId, input.branchId ?? null);
      for (const person of waiting) {
        if (person.id === user.id) continue;
        await this.notifications.notify(
          person.id,
          {
            type: 'VOUCHER_PENDING_APPROVAL',
            title: 'A voucher is waiting for your approval',
            message: `${saved.requestNumber} for ${this.money(saved.totalAmount)} was raised by `
              + `${user.firstName} ${user.lastName} and needs a second pair of eyes.`,
            link: '/my-tasks',
            alert: 'INAPP_VOUCHER_PENDING',
            values: { 'alert.ref': saved.requestNumber, 'alert.amount': alertMoney(saved.totalAmount), 'alert.by': personName(user) },
          },
          user.id,
        );
      }

      return { success: true, queued: true, reason: decision.reason, data: saved };
    });
  }

  // ── The queue ────────────────────────────────────────────────────────

  /**
   * @param branchId  Whose queue this is. A branch user is forced onto their
   *   own branch by the resolver upstream; a bank-level user passes undefined
   *   for the whole society, or one branch to narrow it. Without this the
   *   queue was the one ledger screen that showed — and passed — work
   *   belonging to other branches.
   */
  async list(bankId: string, user: UserEntity, status?: string, branchId?: string) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");
    const where: Record<string, unknown> = { bankId, deletedAt: IsNull() };
    if (branchId) where.branchId = branchId;
    if (status && status !== 'ALL') where.status = status;
    const data = await this.requestRepo.find({
      where,
      order: { createdAt: 'DESC' },
      relations: ['maker', 'checker'],
      take: 200,
    });

    // The heads are stored by id; the queue is unreadable without their names.
    const heads = await this.accountRepo.find({ where: { bankId, deletedAt: IsNull() } });
    const byId = new Map(heads.map((h) => [h.id, h]));

    // Who each pending one is actually waiting on. "Awaiting approval" on its
    // own leaves the person who raised it with no idea whom to go and ask,
    // and the answer is not guessable: it depends on the branch's table, on
    // who holds the permission, and on the fact that they cannot be the
    // maker. Resolved once per branch rather than once per request.
    const branches = [...new Set(
      data.filter((r) => r.status === VoucherRequestStatus.PENDING).map((r) => r.branchId ?? null),
    )];
    const decidersByBranch = new Map<string | null, Array<{ id: string; firstName: string; lastName: string; username: string }>>();
    for (const b of branches) {
      decidersByBranch.set(b, await this.approvers.eligibleDeciders(bankId, b));
    }

    // What an approval actually produced, so the card can name it and offer
    // to reverse it. Without this the entry created by an approval is
    // reachable from neither list — "Posted directly" excludes it by design.
    const postedIds = data.map((r) => r.postedEntryId).filter(Boolean) as string[];
    const postedEntries = postedIds.length
      ? await this.dataSource.getRepository(JournalEntryEntity).find({
          where: { id: In(postedIds) },
          select: { id: true, entryNumber: true, isReversed: true },
        })
      : [];
    const byEntry = new Map(postedEntries.map((e) => [e.id, e]));

    const withNames = data.map((r) => ({
      ...r,
      postedEntryNumber: r.postedEntryId ? byEntry.get(r.postedEntryId)?.entryNumber ?? null : null,
      postedEntryReversed: r.postedEntryId ? !!byEntry.get(r.postedEntryId)?.isReversed : false,
      lines: (r.lines ?? []).map((l) => ({
        ...l,
        code: byId.get(l.glAccountId)?.code ?? null,
        nameEn: byId.get(l.glAccountId)?.nameEn ?? 'Unknown head',
      })),
      // Nobody approves their own, so the maker never appears in their own
      // waiting-on list — which is also how an empty list reads as "nobody
      // here can pass this", a real state worth seeing rather than hiding.
      waitingOn: r.status === VoucherRequestStatus.PENDING
        ? (decidersByBranch.get(r.branchId ?? null) ?? [])
            .filter((u) => u.id !== r.createdBy)
            .map((u) => ({ id: u.id, name: `${u.firstName} ${u.lastName}`.trim(), username: u.username }))
        : [],
    }));

    // The badge counts the same queue the list shows, or it advertises work
    // the user cannot open.
    const pendingCount = await this.requestRepo.count({
      where: {
        bankId,
        status: VoucherRequestStatus.PENDING,
        deletedAt: IsNull(),
        ...(branchId ? { branchId } : {}),
      },
    });
    return { success: true, data: withNames, pendingCount };
  }

  /**
   * This user's own voucher inbox — what is waiting on them, and what they
   * decided. The twin of MakerCheckerService.getMyTasks() for loans and
   * CustomersService.getMyKycTasks() for KYC, so all three arrive in one
   * feed on the My Tasks page.
   *
   * PENDING is deliberately not "everything pending in the bank": it is what
   * THIS person can actually act on, by the same rule approve() enforces. A
   * queue that lists work you cannot touch is a worse lie than an empty one.
   */
  async myTasks(
    bankId: string,
    user: UserEntity,
    status = 'PENDING',
    limit = 10,
    offset = 0,
    search = '',
    branchId?: string,
  ) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");

    const wanted = (status || 'PENDING').toUpperCase();
    const qb = this.requestRepo
      .createQueryBuilder('v')
      .leftJoinAndSelect('v.maker', 'maker')
      .leftJoinAndSelect('v.checker', 'checker')
      .where('v."bankId" = :bankId', { bankId })
      .andWhere('v.deleted_at IS NULL');

    if (branchId) qb.andWhere('v."branchId" = :branchId', { branchId });
    if (search?.trim()) {
      qb.andWhere('(v."requestNumber" ILIKE :q OR v.narration ILIKE :q)', { q: `%${search.trim()}%` });
    }

    if (wanted === 'PENDING') {
      // Waiting on me: not mine, and I am one of the people who could decide
      // it. With a table configured that means being named in it; with none,
      // holding the permission is enough — exactly what assertAssigned() does.
      qb.andWhere('v.status = :st', { st: VoucherRequestStatus.PENDING })
        .andWhere('(v.created_by IS NULL OR v.created_by <> :me)', { me: user.id })
        .andWhere(
          `(EXISTS (SELECT 1 FROM voucher_approvers va
                     WHERE va."branchId" = v."branchId" AND va."approverId" = :me
                       AND va."isActive" = true AND va.deleted_at IS NULL)
            OR NOT EXISTS (SELECT 1 FROM voucher_approvers va2
                     WHERE va2."branchId" = v."branchId"
                       AND va2."isActive" = true AND va2.deleted_at IS NULL))`,
        );
    } else {
      // My own history: the ones I decided, not everyone's.
      qb.andWhere('v.status = :st', {
        st: wanted === 'REJECTED' ? VoucherRequestStatus.REJECTED : VoucherRequestStatus.APPROVED,
      }).andWhere('v."decidedBy" = :me', { me: user.id });
    }

    const total = await qb.getCount();
    const rows = await qb
      // The entity property, not the column: with skip/take TypeORM rebuilds
      // this into a paged subquery and resolves the name through the metadata.
      .orderBy('v.createdAt', 'DESC')
      .skip(offset)
      .take(limit)
      .getMany();

    // The lines carry head ids; a queue without head names is unreadable.
    const heads = await this.accountRepo.find({ where: { bankId, deletedAt: IsNull() } });
    const byId = new Map(heads.map((h) => [h.id, h]));

    return {
      success: true,
      data: rows.map((r) => ({
        ...r,
        lines: (r.lines ?? []).map((l) => ({
          ...l,
          code: byId.get(l.glAccountId)?.code ?? null,
          nameEn: byId.get(l.glAccountId)?.nameEn ?? 'Unknown head',
        })),
      })),
      meta: { total, hasMore: offset + rows.length < total },
    };
  }

  /**
   * Hand-entered vouchers that went straight into the books.
   *
   * The audit answer to "who added what" when a branch keeps no approver:
   * every one of these is attributed, and every one can be reversed. Entries
   * that came from an approved request are excluded — they are already on the
   * Approved list, and counting them here would overstate how much went in
   * unreviewed.
   */
  async directEntries(
    bankId: string,
    user: UserEntity,
    limit = 25,
    offset = 0,
    branchId?: string,
  ) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");

    const qb = this.dataSource
      .getRepository(JournalEntryEntity)
      .createQueryBuilder('e')
      .leftJoinAndSelect('e.lines', 'l')
      .where('e."bankId" = :bankId', { bankId })
      .andWhere('e.source = :src', { src: JournalSource.MANUAL })
      .andWhere('e.deleted_at IS NULL')
      .andWhere(
        `NOT EXISTS (SELECT 1 FROM voucher_requests vr
                      WHERE vr."postedEntryId" = e.id AND vr.deleted_at IS NULL)`,
      );
    if (branchId) qb.andWhere('e."branchId" = :branchId', { branchId });

    const total = await qb.getCount();
    const rows = await qb.orderBy('e.createdAt', 'DESC').skip(offset).take(limit).getMany();

    // Head names and the people who posted, in one lookup each rather than
    // one per row.
    const heads = await this.accountRepo.find({ where: { bankId, deletedAt: IsNull() } });
    const byHead = new Map(heads.map((h) => [h.id, h]));
    const makerIds = [...new Set(rows.map((r) => r.createdBy).filter(Boolean))] as string[];
    const makers = makerIds.length
      ? await this.dataSource.getRepository(UserEntity).find({
          where: { id: In(makerIds) },
          select: { id: true, firstName: true, lastName: true, username: true },
        })
      : [];
    const byMaker = new Map(makers.map((m) => [m.id, m]));

    return {
      success: true,
      data: rows.map((e) => ({
        id: e.id,
        entryNumber: e.entryNumber,
        voucherType: e.voucherType,
        entryDate: e.entryDate,
        narration: e.narration,
        isReversed: e.isReversed,
        createdAt: e.createdAt,
        branchId: e.branchId,
        postedBy: byMaker.get(e.createdBy as string) ?? null,
        totalAmount: (e.lines ?? []).reduce((t, l) => t + Number(l.debit ?? 0), 0),
        lines: (e.lines ?? []).map((l) => ({
          debit: Number(l.debit ?? 0),
          credit: Number(l.credit ?? 0),
          particular: l.particular,
          code: byHead.get(l.glAccountId)?.code ?? null,
          nameEn: byHead.get(l.glAccountId)?.nameEn ?? 'Unknown head',
        })),
      })),
      meta: { total, hasMore: offset + rows.length < total },
    };
  }

  // ── Decisions ────────────────────────────────────────────────────────

  /**
   * A branch user may only act on their own branch's vouchers.
   *
   * The maker rule below is about who you are; this is about whose books it
   * is. Both apply: being in scope has never meant being allowed to pass your
   * own work, and not being the maker has never meant it is your branch.
   */
  private assertInScope(req: VoucherRequestEntity, branchId?: string): void {
    if (!branchId || req.branchId === branchId) return;
    throw new CodedForbiddenException(
      'LEDGER.VOUCHER_OTHER_BRANCH',
      'This voucher belongs to another branch, so it is not yours to act on.',
    );
  }

  /**
   * Of the people permitted to approve vouchers, the ones this branch
   * actually routes to. Holding the permission is eligibility; being in the
   * branch's table is the assignment, and without this check anyone eligible
   * could pass a voucher that was never routed to them and that the branch
   * manager never designated them for. The same rule KYC draws.
   *
   * Skipped when a branch has nobody configured — such a voucher predates the
   * table or arrived from a bank-level scope, and blocking here would leave
   * it actionable by nobody at all.
   */
  private async assertAssigned(req: VoucherRequestEntity, user: UserEntity): Promise<void> {
    const assigned = await this.approvers.activeApproverIds(req.branchId);
    if (assigned.length === 0 || assigned.includes(user.id)) return;
    throw new CodedForbiddenException(
      'LEDGER.VOUCHER_NOT_ASSIGNED',
      'You are not one of this branch\'s configured voucher approvers.',
    );
  }

  async approve(bankId: string, id: string, user: UserEntity, branchId?: string) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");

    return runInTransaction(async () => {
      const req = await this.load(bankId, id);
      this.assertInScope(req, branchId);
      await this.assertAssigned(req, user);

      // Segregation of duties. The whole point of the queue, and the one rule
      // no configuration relaxes.
      if (req.createdBy && req.createdBy === user.id) {
        throw new CodedForbiddenException(
          'LEDGER.VOUCHER_SELF_APPROVAL',
          'You raised this voucher, so somebody else has to approve it.',
        );
      }

      // Re-validated now, not just when it was raised: the period may have
      // closed and a head may have been deactivated while it sat in the queue.
      await this.validate(bankId, req.lines, req.entryDate);

      const entry = await this.journal.post({
        bankId,
        branchId: req.branchId,
        entryDate: req.entryDate,
        voucherType: req.voucherType,
        source: JournalSource.MANUAL,
        sourceType: 'MANUAL_VOUCHER',
        narration: req.narration,
        narrationKn: req.narrationKn,
        // The maker owns the entry; the checker is recorded on the request.
        userId: req.createdBy,
        lines: req.lines,
      });

      req.status = VoucherRequestStatus.APPROVED;
      req.postedEntryId = entry?.id ?? null;
      req.decidedBy = user.id;
      req.decidedAt = new Date();
      req.updatedBy = user.id;
      const saved = await this.requestRepo.save(req);

      this.logger.log(
        `[VOUCHER_APPROVED] bank ${bankId} ${req.requestNumber} -> ${entry?.entryNumber} by ${user.email}`,
      );
      await this.notifications.notify(
        req.createdBy,
        {
          type: 'VOUCHER_APPROVED',
          title: 'Your voucher was approved',
          message: `${req.requestNumber} for ${this.money(req.totalAmount)} was approved by `
            + `${user.firstName} ${user.lastName} and is now in the books`
            + `${entry?.entryNumber ? ' as ' + entry.entryNumber : ''}.`,
          link: '/ledger',
          alert: 'INAPP_VOUCHER_APPROVED',
          values: { 'alert.ref': req.requestNumber, 'alert.amount': alertMoney(req.totalAmount), 'alert.by': personName(user), 'alert.entry': entry?.entryNumber ?? '' },
        },
        user.id,
      );
      return { success: true, data: saved, entry };
    });
  }

  async reject(bankId: string, id: string, reason: string, user: UserEntity, branchId?: string) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");
    if (!reason?.trim()) {
      throw new CodedBadRequestException(
        'LEDGER.VOUCHER_REJECT_REASON_REQUIRED',
        'Say why you are rejecting it — whoever raised it needs to know what to fix.',
      );
    }
    const req = await this.load(bankId, id);
    this.assertInScope(req, branchId);
    await this.assertAssigned(req, user);
    if (req.createdBy === user.id) {
      throw new CodedForbiddenException(
        'LEDGER.VOUCHER_SELF_APPROVAL',
        'You raised this voucher. Cancel it instead of rejecting your own.',
      );
    }
    req.status = VoucherRequestStatus.REJECTED;
    req.decidedBy = user.id;
    req.decidedAt = new Date();
    req.decisionReason = reason.trim();
    req.updatedBy = user.id;
    const saved = await this.requestRepo.save(req);
    this.logger.warn(
      `[VOUCHER_REJECTED] bank ${bankId} ${req.requestNumber} by ${user.email} — ${reason.trim()}`,
    );
    // The reason travels with the notice. A rejection the maker has to go
    // looking for is a rejection that teaches nobody anything.
    await this.notifications.notify(
      req.createdBy,
      {
        type: 'VOUCHER_REJECTED',
        title: 'Your voucher was sent back',
        message: `${req.requestNumber} for ${this.money(req.totalAmount)} was rejected by `
          + `${user.firstName} ${user.lastName}: ${reason.trim()}`,
        link: '/ledger',
        alert: 'INAPP_VOUCHER_REJECTED',
        values: { 'alert.ref': req.requestNumber, 'alert.amount': alertMoney(req.totalAmount), 'alert.by': personName(user), 'alert.reason': reason.trim() },
      },
      user.id,
    );
    return { success: true, data: saved };
  }

  /** The maker withdrawing their own request before anyone acts on it. */
  async cancel(bankId: string, id: string, user: UserEntity) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");
    const req = await this.load(bankId, id);
    if (req.createdBy !== user.id) {
      throw new CodedForbiddenException(
        'LEDGER.VOUCHER_NOT_YOURS',
        'Only the person who raised a voucher can withdraw it. Reject it instead.',
      );
    }
    req.status = VoucherRequestStatus.CANCELLED;
    req.decidedBy = user.id;
    req.decidedAt = new Date();
    req.updatedBy = user.id;
    const saved = await this.requestRepo.save(req);
    return { success: true, data: saved };
  }

  // ── Shared checks ────────────────────────────────────────────────────

  private async load(bankId: string, id: string): Promise<VoucherRequestEntity> {
    const req = await this.requestRepo.findOne({
      where: { id, bankId, deletedAt: IsNull() },
    });
    if (!req) {
      throw new CodedNotFoundException('LEDGER.VOUCHER_REQUEST_NOT_FOUND', 'That voucher request was not found.');
    }
    if (req.status !== VoucherRequestStatus.PENDING) {
      throw new CodedBadRequestException(
        'LEDGER.VOUCHER_ALREADY_DECIDED',
        `That voucher has already been ${req.status.toLowerCase()}.`,
        { status: req.status },
      );
    }
    return req;
  }

  private cleanLines(lines: VoucherSubmission['lines']) {
    return (lines ?? [])
      .filter((l) => l?.glAccountId && ((Number(l.debit) || 0) > 0 || (Number(l.credit) || 0) > 0))
      .map((l) => ({
        glAccountId: l.glAccountId,
        debit: Number(l.debit) || undefined,
        credit: Number(l.credit) || undefined,
        particular: l.particular?.trim() || undefined,
        remarks: l.remarks?.trim() || undefined,
      }));
  }

  private totals(lines: Array<{ debit?: number; credit?: number }>) {
    const debit = Number(lines.reduce((t, l) => t + (Number(l.debit) || 0), 0).toFixed(2));
    const credit = Number(lines.reduce((t, l) => t + (Number(l.credit) || 0), 0).toFixed(2));
    return { debit, credit };
  }

  private dateOnly(v?: string): string {
    return (v ?? BusinessClock.today()).slice(0, 10);
  }

  /**
   * Everything that must be true both when a voucher is raised and again when
   * it is approved. The journal enforces balance and the period lock itself,
   * but finding out here means the operator gets the message on the screen
   * they are looking at rather than a failed post.
   */
  private async validate(bankId: string, lines: any[], entryDate?: string) {
    if (!lines.length || lines.length < 2) {
      throw new CodedBadRequestException(
        'LEDGER.VOUCHER_TOO_FEW_LINES',
        'A voucher needs at least two lines — something given and something received.',
      );
    }
    const { debit, credit } = this.totals(lines);
    if (Math.abs(debit - credit) >= 0.005) {
      throw new CodedBadRequestException(
        'LEDGER.VOUCHER_UNBALANCED',
        `This voucher is out of balance by ₹${Math.abs(debit - credit).toFixed(2)}.`,
        { debit, credit },
      );
    }
    if (debit <= 0) {
      throw new CodedBadRequestException('LEDGER.VOUCHER_ZERO', 'A voucher must move a non-zero amount.');
    }

    const ids = Array.from(new Set(lines.map((l) => l.glAccountId)));
    const heads = await this.accountRepo.find({ where: { bankId, deletedAt: IsNull() } });
    const live = new Map(heads.filter((h) => h.isActive).map((h) => [h.id, h]));
    const missing = ids.filter((id) => !live.has(id));
    if (missing.length) {
      throw new CodedBadRequestException(
        'LEDGER.VOUCHER_HEAD_UNAVAILABLE',
        'One of the ledger heads on this voucher no longer exists or has been deactivated.',
        // The exception's params are i18n substitutions, so a list has to
        // arrive as text rather than an array.
        { glAccountIds: missing.join(', '), count: missing.length },
      );
    }

    // A CONTROL head's balance IS the sum of the member accounts beneath it.
    // That identity is what the Reconciliation tab and every schedule check,
    // and it is the society's proof that its books match its members.
    //
    // A hand-typed line moves the head without moving any member, so the two
    // disagree from that moment on and nothing in the app can heal it — a ₹7
    // voucher onto "Savings Bank A/c" left a permanent ₹7 break. A voucher
    // cannot do this correctly even in principle: it has no way to say WHICH
    // member's balance moved. Money belonging to a member goes through that
    // member's own account.
    const controls = ids
      .map((id) => live.get(id))
      .filter((h): h is GlAccountEntity => !!h && h.kind === GlAccountKind.CONTROL);
    if (controls.length) {
      const named = controls.map((h) => `${h.code} ${h.nameEn}`).join(', ');
      throw new CodedBadRequestException(
        'LEDGER.VOUCHER_ON_CONTROL_HEAD',
        `${named} ${controls.length > 1 ? 'are control heads' : 'is a control head'} — its balance is `
        + 'the total of the member accounts beneath it, so it cannot be posted to by hand. '
        + "Record the transaction on the member's own account instead.",
        { heads: named, count: controls.length },
      );
    }

    const when = this.dateOnly(entryDate);
    // Same rule journal.post() enforces, said here so a voucher is refused
    // as it is raised rather than after somebody has approved it.
    const todayOnly = this.dateOnly(new Date().toISOString());
    if (when > todayOnly) {
      throw new CodedBadRequestException(
        'LEDGER.ENTRY_IN_FUTURE',
        `A voucher cannot be dated ${when}, which is in the future. The books record what has already happened.`,
        { entryDate: when, today: todayOnly },
      );
    }

    const locked = await this.journal.lockedUpTo(bankId);
    if (locked && when <= locked) {
      throw new CodedBadRequestException(
        'LEDGER.PERIOD_CLOSED',
        `The books are closed to ${locked}. A voucher dated ${when} cannot be posted — post it in the open period, or reopen that period first.`,
        { entryDate: when, lockedUpTo: locked },
      );
    }
  }

  /** VR-<FY>-<seq>, per bank, restarting each financial year like the journal. */
  /**
   * VR-<FY>-<seq>, from MAX + 1 under an advisory lock.
   *
   * Never COUNT(*) + 1. A count answers "how many are there", which stops
   * being the next free number the moment a row leaves: a soft-deleted
   * request drops out of the count while the partial unique index still
   * lets a LIVE row hold that number, so the next voucher is refused by the
   * index — somebody's legitimate voucher rejected over bookkeeping in the
   * numbering. Two makers raising at the same instant produce the same
   * collision.
   *
   * withDeleted(), because a retired request still owns its number for as
   * long as anyone might quote it. The lock is transaction-scoped, so it
   * releases on commit or rollback with no unlock path to forget.
   */
  private async nextRequestNumber(bankId: string, entryDate?: string): Promise<string> {
    const d = new Date(this.dateOnly(entryDate));
    const fy = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
    const prefix = `VR-${fy}-`;
    const mgr = this.dataSource.manager;
    await mgr.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`gl-voucher-req:${bankId}:${fy}`]);
    const row = await mgr
      .createQueryBuilder(VoucherRequestEntity, 'r')
      .withDeleted()
      .select(`COALESCE(MAX(NULLIF(regexp_replace(r."requestNumber", '^.*-', ''), '')::int), 0)`, 'max')
      .where('r."bankId" = :bankId', { bankId })
      .andWhere('r."requestNumber" LIKE :p', { p: `${prefix}%` })
      .getRawOne<{ max: string }>();
    return `${prefix}${String(Number(row?.max ?? 0) + 1).padStart(6, '0')}`;
  }
}
