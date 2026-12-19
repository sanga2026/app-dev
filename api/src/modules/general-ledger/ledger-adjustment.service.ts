import { Injectable, Logger } from '@nestjs/common';
import { personName } from '../notifications/alert-values';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, IsNull, Repository } from 'typeorm';
import { runInTransaction } from 'typeorm-transactional';
import {
  CodedBadRequestException,
  CodedForbiddenException,
  CodedNotFoundException,
} from '../../common/utils/coded-exception.util';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import { BusinessClock } from '../../common/business-date/business-clock';
import { UserEntity } from '../users/entities/user.entity';
import { RoleEntity } from '../access-control/entities/role.entity';
import { BankEntity, VoucherApprovalMode } from '../banks/entities/bank.entity';
import { NotificationsService } from '../notifications/notifications.service';
import { JournalService } from './journal.service';
import { JournalEntryEntity, JournalSource, VoucherType } from './entities/journal-entry.entity';
import { JournalLineEntity } from './entities/journal-line.entity';
import { GlAccountEntity, GlAccountKind } from './entities/gl-account.entity';
import { LedgerPeriodCloseEntity, PeriodType } from './entities/ledger-period-close.entity';
import {
  LedgerAdjustmentAction,
  LedgerAdjustmentEntity,
  LedgerAdjustmentLine,
} from './entities/ledger-adjustment.entity';
import { LedgerAdjustmentApproverEntity } from './entities/ledger-adjustment-approver.entity';
import { LedgerReportsService } from './ledger-reports.service';
import { GlGroupType } from './entities/gl-group.entity';

/** A financial year as the screens show it. */
export interface FinancialYear {
  /** "2025-26" */
  code: string;
  from: string;
  to: string;
  isCurrent: boolean;
  /** The year is closed (books locked to its end): read-only for everyone. */
  closed: boolean;
  closedOn: string | null;
}

export interface AdjustmentInput {
  action: LedgerAdjustmentAction;
  financialYear: string;
  originalEntryId?: string;
  entryDate?: string;
  voucherType?: VoucherType;
  narration?: string;
  reason: string;
  lines?: LedgerAdjustmentLine[];
}

const SOURCE_TYPE = 'LEDGER_ADJUSTMENT';

/**
 * Year-end adjustments to a branch's books.
 *
 * The rules, all enforced here and again at approval:
 *  - Only a branch user holding general-ledger.adjustEntries raises one, and
 *    only for their own branch.
 *  - A year accepts adjustments until it is closed (Closing tab). A closed
 *    year is read-only for everyone.
 *  - Nothing is edited or deleted. CHANGE = reverse the original on its own
 *    date + post the corrected voucher; REMOVE = reverse it; ADD = post.
 *    Every rupee moved is a journal entry citing this adjustment.
 *  - Only an entry that is safe to undo can be changed or removed: a manual
 *    entry, not tied to a member's transaction, touching no control head.
 *    Anything else is corrected on the member's own account.
 *  - Approval follows the bank's voucher rules (mode / threshold). When one
 *    is needed it goes to the branch's adjustment approvers, or the bank's
 *    officers if none are named. Nobody approves their own.
 */
@Injectable()
export class LedgerAdjustmentService {
  private readonly logger = new Logger(LedgerAdjustmentService.name);

  constructor(
    @InjectRepository(LedgerAdjustmentEntity)
    private readonly repo: Repository<LedgerAdjustmentEntity>,
    @InjectRepository(LedgerAdjustmentApproverEntity)
    private readonly approverRepo: Repository<LedgerAdjustmentApproverEntity>,
    @InjectRepository(JournalEntryEntity)
    private readonly entryRepo: Repository<JournalEntryEntity>,
    @InjectRepository(GlAccountEntity)
    private readonly accountRepo: Repository<GlAccountEntity>,
    @InjectRepository(LedgerPeriodCloseEntity)
    private readonly closeRepo: Repository<LedgerPeriodCloseEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    @InjectRepository(RoleEntity)
    private readonly roleRepo: Repository<RoleEntity>,
    @InjectRepository(BankEntity)
    private readonly bankRepo: Repository<BankEntity>,
    private readonly journal: JournalService,
    private readonly notifications: NotificationsService,
    private readonly dataSource: DataSource,
    private readonly reports: LedgerReportsService,
  ) {}

  // ── Financial years ──────────────────────────────────────────────────

  /** "2025-26" for the year starting 1 April 2025. */
  static fyCode(startYear: number): string {
    return `${startYear}-${String((startYear + 1) % 100).padStart(2, '0')}`;
  }

  static fyStartYear(date: string): number {
    const y = Number(date.slice(0, 4));
    const m = Number(date.slice(5, 7));
    return m >= 4 ? y : y - 1;
  }

  /** Parse "2025-26" (strictly) into its dates. */
  static parseFy(code: string): { code: string; from: string; to: string; startYear: number } {
    const m = /^(\d{4})-(\d{2})$/.exec(String(code ?? ''));
    const start = m ? Number(m[1]) : NaN;
    if (!m || (start + 1) % 100 !== Number(m[2])) {
      throw new CodedBadRequestException('LEDGER.FY_INVALID', 'That is not a financial year (expected e.g. 2025-26).', { value: String(code ?? '') });
    }
    return { code, from: `${start}-04-01`, to: `${start + 1}-03-31`, startYear: start };
  }

  /**
   * Every financial year these books have: from the year they were opened
   * in to the current one. A new year appears by itself on 1 April.
   */
  async financialYears(bankId: string, user: UserEntity): Promise<FinancialYear[]> {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");
    const today = BusinessClock.today().slice(0, 10);
    const opened = await this.journal.openingDate(bankId);
    const firstRow = opened
      ? null
      : await this.entryRepo
          .createQueryBuilder('e')
          .select('MIN(e."entryDate")', 'min')
          .where('e."bankId" = :bankId', { bankId })
          .andWhere('e.deleted_at IS NULL')
          .getRawOne<{ min: string | Date | null }>();
    const firstDate = opened ?? this.dateOnly(firstRow?.min ?? today);
    const locked = await this.journal.lockedUpTo(bankId);
    const yearCloses = await this.closeRepo.find({
      where: { bankId, periodType: PeriodType.YEAR, isReopened: false, deletedAt: IsNull() },
      select: ['toDate', 'createdAt'],
    });
    const closedOn = new Map(yearCloses.map((c) => [this.dateOnly(c.toDate as any), c.createdAt]));

    const first = LedgerAdjustmentService.fyStartYear(firstDate);
    const current = LedgerAdjustmentService.fyStartYear(today);
    const years: FinancialYear[] = [];
    for (let y = current; y >= first && years.length < 50; y--) {
      const from = `${y}-04-01`;
      const to = `${y + 1}-03-31`;
      const closed = !!locked && locked >= to;
      const at = closedOn.get(to);
      years.push({
        code: LedgerAdjustmentService.fyCode(y),
        from,
        to,
        isCurrent: y === current,
        closed,
        closedOn: closed && at ? new Date(at).toISOString().slice(0, 10) : null,
      });
    }
    return years;
  }

  // ── The register ─────────────────────────────────────────────────────

  async list(
    bankId: string,
    user: UserEntity,
    opts: { branchId?: string | null; financialYear?: string; status?: string; limit?: number; offset?: number },
  ) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");
    const branchId = TenantScope.resolveBranchScope(user, opts.branchId || null);
    const limit = Math.min(Math.max(Number(opts.limit) || 25, 1), 100);
    const offset = Math.max(Number(opts.offset) || 0, 0);
    const qb = this.repo
      .createQueryBuilder('a')
      .leftJoin('a.creator', 'c')
      .addSelect(['c.id', 'c.firstName', 'c.lastName'])
      .leftJoin('a.decider', 'd')
      .addSelect(['d.id', 'd.firstName', 'd.lastName'])
      .where('a."bankId" = :bankId', { bankId })
      .andWhere('a.deleted_at IS NULL');
    if (branchId) qb.andWhere('a."branchId" = :branchId', { branchId });
    if (opts.financialYear) {
      LedgerAdjustmentService.parseFy(opts.financialYear);
      qb.andWhere('a."financialYear" = :fy', { fy: opts.financialYear });
    }
    if (opts.status && ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'].includes(opts.status)) {
      qb.andWhere('a.status = :st', { st: opts.status });
    }
    const [rows, total] = await qb
      .orderBy('a.createdAt', 'DESC')
      .skip(offset)
      .take(limit)
      .getManyAndCount();
    const summary = await this.summary(bankId, branchId, opts.financialYear);
    return { items: rows.map((r) => this.present(r, user)), total, limit, offset, summary };
  }

  /** Counts for the register's header, same scope and year as the list. */
  private async summary(bankId: string, branchId: string | null, fy?: string) {
    const qb = this.repo
      .createQueryBuilder('a')
      .select('a.status', 'status')
      .addSelect('COUNT(*)::int', 'count')
      .where('a."bankId" = :bankId', { bankId })
      .andWhere('a.deleted_at IS NULL');
    if (branchId) qb.andWhere('a."branchId" = :branchId', { branchId });
    if (fy) qb.andWhere('a."financialYear" = :fy', { fy });
    const rows = await qb.groupBy('a.status').getRawMany<{ status: string; count: number }>();
    const out: Record<string, number> = { PENDING: 0, APPROVED: 0, REJECTED: 0, CANCELLED: 0 };
    for (const r of rows) out[r.status] = Number(r.count);
    return out;
  }

  private present(a: LedgerAdjustmentEntity, user: UserEntity) {
    const name = (u?: { firstName?: string; lastName?: string } | null) =>
      u ? `${u.firstName ?? ''} ${u.lastName ?? ''}`.trim() : null;
    return {
      ...a,
      creator: undefined,
      decider: undefined,
      createdByName: name((a as any).creator),
      decidedByName: name(a.decider),
      isMine: a.createdBy === user.id,
    };
  }

  async findOne(bankId: string, id: string, user: UserEntity) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");
    const a = await this.repo.findOne({ where: { id, bankId, deletedAt: IsNull() }, relations: ['creator', 'decider'] });
    if (!a) throw new CodedNotFoundException('LEDGER.ADJUSTMENT_NOT_FOUND', 'That adjustment was not found.');
    const scope = TenantScope.resolveBranchScope(user, null);
    if (scope && a.branchId !== scope) {
      throw new CodedNotFoundException('LEDGER.ADJUSTMENT_NOT_FOUND', 'That adjustment was not found.');
    }
    // The detail view names every head and shows the voucher being changed,
    // so a checker sees the before and the after side by side.
    const ids = [...new Set((a.lines ?? []).map((l) => l.glAccountId))];
    const heads = ids.length ? await this.accountRepo.find({ where: { id: In(ids) } }) : [];
    const byId = new Map(heads.map((h) => [h.id, h]));
    let original: any = null;
    if (a.originalEntryId) {
      const e = await this.entryRepo.findOne({ where: { id: a.originalEntryId, bankId }, relations: ['lines', 'lines.glAccount'] });
      if (e) {
        original = {
          id: e.id, entryNumber: e.entryNumber, entryDate: this.dateOnly(e.entryDate as any),
          voucherType: e.voucherType, narration: e.narration, totalAmount: Number(e.totalAmount), isReversed: e.isReversed,
          lines: (e.lines ?? []).sort((x: any, y: any) => (x.lineOrder ?? 0) - (y.lineOrder ?? 0)).map((l: any) => ({
            code: l.glAccount?.code ?? null, name: l.glAccount?.nameEn ?? null,
            debit: Number(l.debit) || 0, credit: Number(l.credit) || 0, particular: l.particular ?? null,
          })),
        };
      }
    }
    const pending = a.status === 'PENDING' ? await this.deciders(bankId, a.branchId, a.createdBy ?? '', this.rowAmount(a)) : [];
    return {
      ...this.present(a, user),
      lines: (a.lines ?? []).map((l) => ({
        ...l,
        code: byId.get(l.glAccountId)?.code ?? null,
        name: byId.get(l.glAccountId)?.nameEn ?? null,
      })),
      original,
      waitingOn: pending.map((u: any) => `${u.firstName ?? ''} ${u.lastName ?? ''}`.trim() || u.username),
    };
  }

  // ── Looking up a voucher to change or remove ─────────────────────────

  /**
   * Find an entry by its number (or id) in the user's branch and say whether
   * it can be adjusted — with the reason when it cannot, so the screen can
   * explain instead of failing later.
   */
  /**
   * The vouchers of one year that Change or Remove can act on, newest first,
   * for the entry-number suggestions: hand-entered, still standing, in the
   * user's own branch, touching no control head, and with no adjustment
   * already waiting. The same rules lookupEntry() applies one at a time.
   */
  async adjustableEntries(bankId: string, user: UserEntity, code: string, search?: string) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");
    const branchId = this.requireBranch(user);
    const fy = LedgerAdjustmentService.parseFy(code);
    const locked = await this.journal.lockedUpTo(bankId);
    // Nothing of a closed year can be changed, so nothing is suggested.
    if (locked && locked >= fy.to) return { items: [], total: 0 };
    const from = locked && locked >= fy.from ? this.nextDay(locked) : fy.from;
    const term = String(search ?? '').trim().slice(0, 60);
    const params: unknown[] = [bankId, branchId, from, fy.to];
    let where = '';
    if (term) {
      params.push(`%${term.replace(/[\\%_]/g, (c) => '\\' + c)}%`);
      where = ` AND (e."entryNumber" ILIKE $5 OR e.narration ILIKE $5 OR e."totalAmount"::text LIKE $5)`;
    }
    const rows = await this.dataSource.manager.query(
      `SELECT e.id, e."entryNumber", e."entryDate", e."voucherType", e.narration, e."totalAmount"
         FROM journal_entries e
        WHERE e."bankId" = $1 AND e."branchId" = $2
          AND e."entryDate" BETWEEN $3 AND $4
          AND e.deleted_at IS NULL AND e."isReversed" = false
          AND e."reversalOfEntryId" IS NULL AND e."transactionId" IS NULL
          AND e.source NOT IN ('OPENING', 'REVERSAL')
          AND NOT EXISTS (SELECT 1 FROM journal_lines l JOIN gl_accounts g ON g.id = l."glAccountId"
                           WHERE l."entryId" = e.id AND g.kind = 'CONTROL')
          AND NOT EXISTS (SELECT 1 FROM ledger_adjustments a
                           WHERE a."originalEntryId" = e.id AND a.status = 'PENDING' AND a.deleted_at IS NULL)${where}
        ORDER BY e."entryDate" DESC, e."entryNumber" DESC
        LIMIT 200`,
      params,
    );
    const items = rows.map((r: any) => ({
      id: r.id,
      entryNumber: r.entryNumber,
      entryDate: this.dateOnly(r.entryDate),
      voucherType: r.voucherType,
      narration: r.narration,
      totalAmount: Number(r.totalAmount),
    }));
    return { items, total: items.length };
  }

  private nextDay(d: string): string {
    const x = new Date(`${d}T00:00:00Z`);
    x.setUTCDate(x.getUTCDate() + 1);
    return x.toISOString().slice(0, 10);
  }

  async lookupEntry(bankId: string, user: UserEntity, ref: string) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");
    const branchId = this.requireBranch(user);
    const key = String(ref ?? '').trim();
    if (!key) throw new CodedBadRequestException('LEDGER.ADJUSTMENT_ENTRY_REQUIRED', 'Type the entry number to look it up.');
    const isUuid = /^[0-9a-f-]{36}$/i.test(key);
    const entry = await this.entryRepo.findOne({
      where: isUuid
        ? { id: key, bankId, deletedAt: IsNull() }
        : { entryNumber: key, bankId, deletedAt: IsNull() },
      relations: ['lines', 'lines.glAccount'],
    });
    if (!entry || entry.branchId !== branchId) {
      throw new CodedNotFoundException('LEDGER.ADJUSTMENT_ENTRY_NOT_FOUND', `No entry ${key} was found in this branch's books.`, { ref: key });
    }
    const why = await this.whyNotAdjustable(entry);
    const fy = LedgerAdjustmentService.fyCode(LedgerAdjustmentService.fyStartYear(this.dateOnly(entry.entryDate as any)));
    return {
      id: entry.id,
      entryNumber: entry.entryNumber,
      entryDate: this.dateOnly(entry.entryDate as any),
      financialYear: fy,
      voucherType: entry.voucherType,
      narration: entry.narration,
      totalAmount: Number(entry.totalAmount),
      source: entry.source,
      adjustable: !why,
      notAdjustableCode: why?.code ?? null,
      notAdjustableReason: why?.message ?? null,
      lines: (entry.lines ?? [])
        .sort((a: any, b: any) => (a.lineOrder ?? 0) - (b.lineOrder ?? 0))
        .map((l: any) => ({
          glAccountId: l.glAccountId,
          code: l.glAccount?.code ?? null,
          name: l.glAccount?.nameEn ?? null,
          kind: l.glAccount?.kind ?? null,
          debit: Number(l.debit) || 0,
          credit: Number(l.credit) || 0,
          particular: l.particular ?? null,
          remarks: l.remarks ?? null,
        })),
    };
  }

  /** null when the entry may be changed/removed, else why not. */
  private async whyNotAdjustable(entry: JournalEntryEntity): Promise<{ code: string; message: string } | null> {
    if (entry.isReversed) return { code: 'LEDGER.ADJUST_ALREADY_REVERSED', message: 'This entry has already been reversed, so there is nothing left to change.' };
    // A voucher inside a closed year belongs to the audited record: say so
    // when it is picked, not only when the change is saved.
    const locked = await this.journal.lockedUpTo(entry.bankId);
    const entryDate = this.dateOnly(entry.entryDate as any);
    if (locked && entryDate <= locked) {
      const fy = LedgerAdjustmentService.fyCode(LedgerAdjustmentService.fyStartYear(entryDate));
      return { code: 'LEDGER.ADJUST_YEAR_CLOSED', message: `This voucher is in FY ${fy}, which has been closed. A closed year can only be viewed.` };
    }
    if (entry.source === JournalSource.REVERSAL || entry.reversalOfEntryId) {
      return { code: 'LEDGER.ADJUST_IS_REVERSAL', message: 'This entry is itself a reversal. Change the original entry instead.' };
    }
    if (entry.source === JournalSource.OPENING) {
      return { code: 'LEDGER.ADJUST_IS_OPENING', message: 'Opening balances are not changed by an adjustment. Use Open the Books instead.' };
    }
    if (entry.transactionId) {
      return { code: 'LEDGER.ADJUST_MEMBER_TXN', message: "This entry came from a member's account transaction. Correct it on that member's account (reverse the transaction) so the member's balance and the books stay equal." };
    }
    const lines = entry.lines ?? (await this.dataSource.manager.find(JournalLineEntity, { where: { entryId: entry.id } as any }));
    const ids = [...new Set((lines as any[]).map((l) => l.glAccountId))];
    if (ids.length) {
      const heads = await this.accountRepo.find({ where: { id: In(ids) } });
      const control = heads.filter((h) => h.kind === GlAccountKind.CONTROL);
      if (control.length) {
        return {
          code: 'LEDGER.ADJUST_CONTROL_HEAD',
          message: `This entry moves ${control.map((h) => `${h.code} ${h.nameEn}`).join(', ')}, a control head that must always equal the member accounts beneath it. Correct it on the member's own account instead.`,
        };
      }
    }
    const pending = await this.repo.findOne({ where: { originalEntryId: entry.id, status: 'PENDING', deletedAt: IsNull() } });
    if (pending) {
      return { code: 'LEDGER.ADJUST_PENDING_EXISTS', message: `Adjustment ${pending.adjustmentNumber} for this entry is already waiting for approval.` };
    }
    return null;
  }

  // ── Raising one ──────────────────────────────────────────────────────

  /**
   * Every rule an adjustment must pass before it can be saved — shared by
   * submit() and preview(), so the preview can never show something the
   * save would then refuse.
   */
  private async prepare(bankId: string, user: UserEntity, input: AdjustmentInput) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");
    const branchId = this.requireBranch(user);
    const action = input.action;
    if (!['ADD', 'CHANGE', 'REMOVE'].includes(action)) {
      throw new CodedBadRequestException('LEDGER.ADJUSTMENT_ACTION_INVALID', 'Choose add, change or remove.');
    }
    const fy = LedgerAdjustmentService.parseFy(input.financialYear);
    await this.assertYearOpen(bankId, user, fy.code);

    let original: JournalEntryEntity | null = null;
    if (action !== 'ADD') {
      if (!input.originalEntryId) {
        throw new CodedBadRequestException('LEDGER.ADJUSTMENT_ENTRY_REQUIRED', 'Choose the entry to change or remove.');
      }
      original = await this.entryRepo.findOne({
        where: { id: input.originalEntryId, bankId, deletedAt: IsNull() },
        relations: ['lines'],
      });
      if (!original || original.branchId !== branchId) {
        throw new CodedNotFoundException('LEDGER.ADJUSTMENT_ENTRY_NOT_FOUND', "That entry was not found in this branch's books.", { ref: input.originalEntryId });
      }
      const odate = this.dateOnly(original.entryDate as any);
      if (odate < fy.from || odate > fy.to) {
        throw new CodedBadRequestException('LEDGER.ADJUSTMENT_ENTRY_OTHER_YEAR', `That entry is dated ${odate}, outside FY ${fy.code}.`, { entryDate: odate, fy: fy.code });
      }
      const why = await this.whyNotAdjustable(original);
      if (why) throw new CodedBadRequestException(why.code, why.message);
      await this.assertDateOpen(bankId, odate);
    }

    let lines: LedgerAdjustmentLine[] = [];
    let entryDate = original ? this.dateOnly(original.entryDate as any) : '';
    if (action !== 'REMOVE') {
      lines = this.cleanLines(input.lines);
      entryDate = this.dateOnly(input.entryDate || entryDate || BusinessClock.today());
      if (entryDate < fy.from || entryDate > fy.to) {
        throw new CodedBadRequestException('LEDGER.ADJUSTMENT_DATE_OTHER_YEAR', `The voucher date ${entryDate} is outside FY ${fy.code} (${fy.from} to ${fy.to}).`, { entryDate, fy: fy.code });
      }
      await this.validateLines(bankId, lines);
      await this.assertDateOpen(bankId, entryDate);
      if (action === 'CHANGE' && original && this.sameLines(original, lines, entryDate)) {
        throw new CodedBadRequestException('LEDGER.ADJUSTMENT_NO_CHANGE', 'The corrected voucher is the same as the original. Change at least one amount, head or the date.');
      }
    }
    return { branchId, action, fy, original, lines, entryDate };
  }

  async submit(bankId: string, user: UserEntity, input: AdjustmentInput) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");
    const reason = String(input.reason ?? '').trim();
    if (reason.length < 5) {
      throw new CodedBadRequestException('LEDGER.ADJUSTMENT_REASON_REQUIRED', 'Say why this adjustment is needed (at least a few words). The auditor reads it.');
    }
    const { branchId, action, fy, original, lines, entryDate } = await this.prepare(bankId, user, input);

    const total = this.totals(lines).debit;
    const originalAmount = original ? Number(original.totalAmount) : null;
    const bank = await this.bankRepo.findOne({ where: { id: bankId } });
    if (!bank) throw new CodedNotFoundException('BANK.NOT_FOUND', 'Bank not found.');
    const needs = await this.approvalPlan(bank, branchId, user, Math.max(total, originalAmount ?? 0));
    const deciders = needs.required ? needs.approvers : [];
    if (needs.required && deciders.length === 0) {
      throw new CodedBadRequestException(
        'LEDGER.ADJUSTMENT_NO_APPROVER',
        'Nobody can approve adjustments for this branch yet. Ask the bank admin to name an adjustment approver (General Ledger → Adjustments → Approvers).',
      );
    }

    return runInTransaction(async () => {
      const number = await this.nextNumber(bankId, fy.startYear);
      const row = await this.repo.save(
        this.repo.create({
          bankId,
          branchId,
          adjustmentNumber: number,
          financialYear: fy.code,
          fyStart: fy.from,
          fyEnd: fy.to,
          action,
          originalEntryId: original?.id ?? null,
          originalEntryNumber: original?.entryNumber ?? null,
          originalAmount: originalAmount != null ? originalAmount.toFixed(2) : null,
          originalDate: original ? this.dateOnly(original.entryDate as any) : null,
          entryDate,
          voucherType: input.voucherType ?? original?.voucherType ?? VoucherType.JOURNAL,
          narration: input.narration?.trim() || null,
          reason,
          lines,
          totalAmount: total.toFixed(2),
          status: 'PENDING',
          createdBy: user.id,
          updatedBy: user.id,
        } as Partial<LedgerAdjustmentEntity>),
      );
      if (!needs.required) {
        // An approver's own adjustment within their limit is recorded as
        // approved by them; otherwise the bank's rules posted it directly.
        const applied = needs.selfApproved
          ? await this.apply(row, user, 'Approved by the person who raised it, within their adjustment approval limit.')
          : await this.apply(row, user, null, true);
        this.logger.log(`[ADJUSTMENT_POSTED] bank ${bankId} ${number} ${action} by ${user.email} — ${needs.reason}`);
        return { success: true, queued: false, selfApproved: needs.selfApproved, reason: needs.reason, data: applied };
      }
      for (const p of deciders) {
        await this.notifications.notify(
          p.id,
          {
            type: 'LEDGER_ADJUSTMENT_PENDING',
            title: 'A ledger adjustment is waiting for your approval',
            message: `${number} (${action.toLowerCase()}) for FY ${fy.code}, raised by ${user.firstName} ${user.lastName}: ${reason}`,
            link: `/ledger?tab=ADJUSTMENTS&fy=${fy.code}&adjustment=${row.id}`,
            alert: 'INAPP_ADJUSTMENT_PENDING',
            values: { 'alert.ref': number, 'alert.kind': action.toLowerCase(), 'alert.fy': fy.code, 'alert.by': personName(user), 'alert.reason': reason },
          },
          user.id,
        );
      }
      this.logger.log(`[ADJUSTMENT_QUEUED] bank ${bankId} ${number} ${action} by ${user.email} — ${needs.reason}`);
      return { success: true, queued: true, reason: needs.reason, data: row };
    });
  }

  // ── Preview ──────────────────────────────────────────────────────────

  /**
   * What the books will look like once this adjustment is approved, without
   * saving anything: each head it touches (balance now → after), and the
   * year's net profit and balance sheet totals before and after.
   *
   * "Now" is read from the same Balance Sheet and Profit & Loss the Ledger
   * shows, for this branch, as on today (or the year end for a past year).
   * A Change or Remove counts the reversal of the original voucher too.
   * Worked in paise so no rounding can creep in.
   */
  async preview(bankId: string, user: UserEntity, input: AdjustmentInput) {
    const { branchId, fy, original, lines, entryDate } = await this.prepare(bankId, user, input);
    const bank = await this.bankRepo.findOne({ where: { id: bankId } });
    if (!bank) throw new CodedNotFoundException('BANK.NOT_FOUND', 'Bank not found.');
    const plan = await this.approvalPlan(bank, branchId, user, Math.max(this.totals(lines).debit, original ? Number(original.totalAmount) : 0));

    // Credit-minus-debit movement per head, in paise.
    const move = new Map<string, number>();
    const add = (id: string, debit: unknown, credit: unknown, sign: 1 | -1) => {
      const d = Math.round((Number(debit) || 0) * 100);
      const c = Math.round((Number(credit) || 0) * 100);
      move.set(id, (move.get(id) ?? 0) + sign * (c - d));
    };
    for (const l of original?.lines ?? []) {
      if (!(l as any).deletedAt) add(l.glAccountId, l.debit, l.credit, -1);
    }
    for (const l of lines) add(l.glAccountId, l.debit, l.credit, 1);

    const today = BusinessClock.today();
    let asOn = today > fy.to ? fy.to : today;
    const latest = [entryDate, original ? this.dateOnly(original.entryDate as any) : ''].filter(Boolean).sort().pop() ?? asOn;
    if (latest > asOn) asOn = latest;

    const [bs, pl] = await Promise.all([
      this.reports.balanceSheet(bankId, user, { asOn, branchId }),
      this.reports.profitAndLoss(bankId, user, { from: fy.from, to: asOn, branchId }),
    ]);
    // Balances as the statements print them (natural sign), by head.
    const shown = new Map<string, { balance: number; name: string }>();
    for (const g of [...(bs.data.liabilities ?? []), ...(bs.data.assets ?? []), ...(pl.data.income ?? []), ...(pl.data.expenditure ?? [])] as any[]) {
      for (const a of g.accounts ?? []) shown.set(a.glAccountId, { balance: Number(a.balance) || 0, name: a.nameEn });
    }

    const ids = [...move.keys()];
    const heads = ids.length
      ? await this.accountRepo.find({ where: { id: In(ids), bankId }, relations: ['group'] })
      : [];
    const lang = this.reports.langOf(user);
    const byId = new Map(heads.map((h) => [h.id, h]));
    const sideOf = (t?: GlGroupType) => t === GlGroupType.ASSET || t === GlGroupType.EXPENDITURE ? 'DEBIT' : 'CREDIT';

    let assetsP = 0, liabP = 0, incomeP = 0, expP = 0;
    const rows = ids.map((id) => {
      const h = byId.get(id);
      const type = (h as any)?.group?.type as GlGroupType | undefined;
      const natural = sideOf(type) === 'DEBIT' ? -(move.get(id) ?? 0) : (move.get(id) ?? 0);
      if (type === GlGroupType.ASSET) assetsP += natural;
      else if (type === GlGroupType.LIABILITY) liabP += natural;
      else if (type === GlGroupType.INCOME) incomeP += natural;
      else if (type === GlGroupType.EXPENDITURE) expP += natural;
      const nowP = Math.round((shown.get(id)?.balance ?? 0) * 100);
      return {
        glAccountId: id,
        code: (h as any)?.code ?? null,
        name: shown.get(id)?.name ?? (h as any)?.names?.[lang] ?? (h as any)?.nameEn ?? '',
        groupType: type ?? null,
        side: sideOf(type),
        statement: type === GlGroupType.INCOME || type === GlGroupType.EXPENDITURE ? 'PROFIT_LOSS' : 'BALANCE_SHEET',
        before: nowP / 100,
        change: natural / 100,
        after: (nowP + natural) / 100,
      };
    }).sort((x, y) => (x.statement === y.statement ? Number(x.code ?? 0) - Number(y.code ?? 0) : x.statement === 'BALANCE_SHEET' ? -1 : 1));

    const p = (n: unknown) => Math.round((Number(n) || 0) * 100);
    const profitDelta = incomeP - expP;
    const before = {
      netProfit: p(pl.data.netProfit) / 100,
      incomeTotal: p(pl.data.incomeTotal) / 100,
      expenditureTotal: p(pl.data.expenditureTotal) / 100,
      liabilitiesTotal: p(bs.data.liabilitiesTotal) / 100,
      assetsTotal: p(bs.data.assetsTotal) / 100,
    };
    const after = {
      netProfit: (p(pl.data.netProfit) + profitDelta) / 100,
      incomeTotal: (p(pl.data.incomeTotal) + incomeP) / 100,
      expenditureTotal: (p(pl.data.expenditureTotal) + expP) / 100,
      // The profit row sits among the liabilities, so it moves them too.
      liabilitiesTotal: (p(bs.data.liabilitiesTotal) + liabP + profitDelta) / 100,
      assetsTotal: (p(bs.data.assetsTotal) + assetsP) / 100,
    };
    return {
      success: true,
      data: {
        asOn,
        financialYear: fy.code,
        heads: rows,
        before,
        after,
        balancedBefore: before.liabilitiesTotal === before.assetsTotal,
        balancedAfter: after.liabilitiesTotal === after.assetsTotal,
        approval: {
          required: plan.required,
          selfApproved: plan.selfApproved,
          limit: plan.limit,
          reason: plan.reason,
          approvers: plan.approvers.map((u: any) => ({ id: u.id, name: `${u.firstName ?? ''} ${u.lastName ?? ''}`.trim() || u.username })),
        },
      },
    };
  }

  // ── Deciding ─────────────────────────────────────────────────────────

  async approve(bankId: string, id: string, user: UserEntity, note?: string) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");
    return runInTransaction(async () => {
      const row = await this.loadPendingForUpdate(bankId, id);
      await this.assertMayDecide(row, user);
      // Everything is checked again: the year may have closed or the entry
      // may have been reversed while this waited.
      await this.assertYearOpen(bankId, user, row.financialYear);
      const saved = await this.apply(row, user, note ?? null);
      await this.notifications.notify(
        row.createdBy,
        {
          type: 'LEDGER_ADJUSTMENT_APPROVED',
          title: 'Your ledger adjustment was approved',
          message: `${row.adjustmentNumber} for FY ${row.financialYear} was approved by ${user.firstName} ${user.lastName} and is now in the books.`,
          link: `/ledger?tab=ADJUSTMENTS&fy=${row.financialYear}&adjustment=${row.id}`,
          alert: 'INAPP_ADJUSTMENT_APPROVED',
          values: { 'alert.ref': row.adjustmentNumber, 'alert.fy': row.financialYear, 'alert.by': personName(user) },
        },
        user.id,
      );
      this.logger.log(`[ADJUSTMENT_APPROVED] bank ${bankId} ${row.adjustmentNumber} by ${user.email}`);
      return { success: true, data: saved };
    });
  }

  async reject(bankId: string, id: string, user: UserEntity, note: string) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");
    if (!String(note ?? '').trim()) {
      throw new CodedBadRequestException('LEDGER.ADJUSTMENT_REJECT_REASON_REQUIRED', 'Say why you are sending it back, so it can be fixed.');
    }
    return runInTransaction(async () => {
      const row = await this.loadPendingForUpdate(bankId, id);
      await this.assertMayDecide(row, user);
      row.status = 'REJECTED';
      row.decidedBy = user.id;
      row.decidedAt = new Date();
      row.decisionNote = note.trim().slice(0, 500);
      row.updatedBy = user.id;
      const saved = await this.repo.save(row);
      await this.notifications.notify(
        row.createdBy,
        {
          type: 'LEDGER_ADJUSTMENT_REJECTED',
          title: 'Your ledger adjustment was sent back',
          message: `${row.adjustmentNumber} was rejected by ${user.firstName} ${user.lastName}: ${row.decisionNote}`,
          link: `/ledger?tab=ADJUSTMENTS&fy=${row.financialYear}&adjustment=${row.id}`,
          alert: 'INAPP_ADJUSTMENT_REJECTED',
          values: { 'alert.ref': row.adjustmentNumber, 'alert.by': personName(user), 'alert.reason': row.decisionNote },
        },
        user.id,
      );
      return { success: true, data: saved };
    });
  }

  async cancel(bankId: string, id: string, user: UserEntity) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");
    return runInTransaction(async () => {
      const row = await this.loadPendingForUpdate(bankId, id);
      if (row.createdBy !== user.id) {
        throw new CodedForbiddenException('LEDGER.ADJUSTMENT_NOT_YOURS', 'Only the person who raised an adjustment can withdraw it.');
      }
      row.status = 'CANCELLED';
      row.decidedBy = user.id;
      row.decidedAt = new Date();
      row.updatedBy = user.id;
      return { success: true, data: await this.repo.save(row) };
    });
  }

  /**
   * Write the adjustment into the journal, inside the caller's transaction.
   * The original entry is locked first so two approvals cannot both reverse it.
   */
  private async apply(row: LedgerAdjustmentEntity, decider: UserEntity, note: string | null, auto = false) {
    const mgr = this.dataSource.manager;
    if (row.action !== 'ADD') {
      const original = await mgr
        .createQueryBuilder(JournalEntryEntity, 'e')
        .setLock('pessimistic_write')
        .where('e.id = :id', { id: row.originalEntryId })
        .andWhere('e."bankId" = :bankId', { bankId: row.bankId })
        .andWhere('e.deleted_at IS NULL')
        .getOne();
      if (!original) throw new CodedNotFoundException('LEDGER.ADJUSTMENT_ENTRY_NOT_FOUND', 'The entry this adjustment changes no longer exists.', { ref: row.originalEntryNumber ?? row.originalEntryId ?? '' });
      original.lines = await mgr.find(JournalLineEntity, { where: { entryId: original.id } as any });
      const why = await this.whyNotAdjustableIgnoring(original, row.id);
      if (why) throw new CodedBadRequestException(why.code, why.message);
      const odate = this.dateOnly(original.entryDate as any);
      await this.assertDateOpen(row.bankId, odate);
      const reversal = await this.journal.reverse(
        original.id,
        `${row.adjustmentNumber}: ${row.reason}`.slice(0, 280),
        row.createdBy ?? decider.id,
        undefined,
        odate,
      );
      row.reversalEntryId = reversal.id;
    }
    if (row.action !== 'REMOVE') {
      await this.validateLines(row.bankId, row.lines);
      await this.assertDateOpen(row.bankId, row.entryDate);
      const entry = await this.journal.post({
        bankId: row.bankId,
        branchId: row.branchId,
        entryDate: row.entryDate,
        voucherType: row.voucherType,
        source: JournalSource.MANUAL,
        sourceType: SOURCE_TYPE,
        sourceId: row.id,
        narration: `${row.adjustmentNumber}${row.action === 'CHANGE' ? ` (corrects ${row.originalEntryNumber ?? ''})` : ''}: ${row.narration || row.reason}`.slice(0, 1000),
        userId: row.createdBy,
        lines: row.lines,
      });
      if (!entry) {
        throw new CodedBadRequestException('LEDGER.NOT_SET_UP', 'This bank has no chart of accounts yet.');
      }
      row.postedEntryId = entry.id;
    }
    row.status = 'APPROVED';
    // Posted straight away under the bank's rules: nobody decided it.
    row.decidedBy = auto ? null : decider.id;
    row.decidedAt = new Date();
    row.decisionNote = auto ? 'Posted directly under the bank\'s voucher rules.' : (note?.trim().slice(0, 500) || null);
    row.updatedBy = decider.id;
    return this.repo.save(row);
  }

  /** Same as whyNotAdjustable, but this adjustment's own pending row is fine. */
  private async whyNotAdjustableIgnoring(entry: JournalEntryEntity, adjustmentId: string) {
    const why = await this.whyNotAdjustable(entry);
    if (why?.code === 'LEDGER.ADJUST_PENDING_EXISTS') {
      const pending = await this.repo.findOne({ where: { originalEntryId: entry.id, status: 'PENDING', deletedAt: IsNull() } });
      if (pending?.id === adjustmentId) return null;
    }
    return why;
  }

  private async loadPendingForUpdate(bankId: string, id: string): Promise<LedgerAdjustmentEntity> {
    const row = await this.dataSource.manager
      .createQueryBuilder(LedgerAdjustmentEntity, 'a')
      .setLock('pessimistic_write')
      .where('a.id = :id', { id })
      .andWhere('a."bankId" = :bankId', { bankId })
      .andWhere('a.deleted_at IS NULL')
      .getOne();
    if (!row) throw new CodedNotFoundException('LEDGER.ADJUSTMENT_NOT_FOUND', 'That adjustment was not found.');
    if (row.status !== 'PENDING') {
      throw new CodedBadRequestException('LEDGER.ADJUSTMENT_ALREADY_DECIDED', `That adjustment has already been ${row.status.toLowerCase()}.`, { status: row.status });
    }
    return row;
  }

  private async assertMayDecide(row: LedgerAdjustmentEntity, user: UserEntity) {
    if (row.createdBy === user.id) {
      throw new CodedForbiddenException('LEDGER.ADJUSTMENT_SELF_APPROVAL', 'You raised this adjustment, so somebody else has to decide it.');
    }
    const ids = (await this.deciders(row.bankId, row.branchId, row.createdBy ?? '', this.rowAmount(row))).map((d) => d.id);
    if (!ids.includes(user.id)) {
      throw new CodedForbiddenException('LEDGER.ADJUSTMENT_NOT_APPROVER', "You are not an adjustment approver for this branch.");
    }
  }

  // ── Approval routing ─────────────────────────────────────────────────

  /** The bank's voucher rules decide whether an adjustment needs approval. */
  private needsApproval(bank: BankEntity, amount: number): { required: boolean; reason: string } {
    switch (bank.voucherApprovalMode) {
      case VoucherApprovalMode.NEVER:
        return { required: false, reason: 'This bank posts vouchers directly, so the adjustment is posted straight away.' };
      case VoucherApprovalMode.ABOVE_THRESHOLD: {
        const limit = Number(bank.voucherApprovalThreshold ?? 0);
        return amount > limit
          ? { required: true, reason: `Above the bank's approval threshold of ₹${limit.toFixed(2)}.` }
          : { required: false, reason: `At or below the approval threshold of ₹${limit.toFixed(2)}, so it is posted straight away.` };
      }
      case VoucherApprovalMode.ALWAYS:
      default:
        return { required: true, reason: 'This bank has every voucher approved.' };
    }
  }

  /**
   * Who may decide an adjustment at this branch: the branch's named
   * adjustment approvers, or — if none are named — the bank-level officers
   * holding approveAdjustment. The maker is never included.
   */
  /**
   * Who approves adjustments at this branch, each with their limit (null =
   * no limit). The named list when the bank has set one; otherwise the
   * branch's own staff whose role may approve adjustments (the branch
   * manager), with no limit.
   */
  private async approverPool(bankId: string, branchId: string): Promise<Array<{ id: string; limit: number | null; source: 'NAMED' | 'BRANCH' }>> {
    const named = await this.approverRepo.find({ where: { bankId, branchId, isActive: true, deletedAt: IsNull() }, select: ['approverId', 'maxAmount'] });
    if (named.length) {
      const live = await this.userRepo.find({ where: { id: In(named.map((n) => n.approverId)), bankId, isActive: true }, select: { id: true } });
      const ok = new Set(live.map((u) => u.id));
      return named.filter((n) => ok.has(n.approverId))
        .map((n) => ({ id: n.approverId, limit: n.maxAmount == null ? null : Number(n.maxAmount), source: 'NAMED' as const }));
    }
    const staff = await this.userRepo.find({ where: { bankId, branchId, isActive: true }, select: { id: true, roleId: true }, take: 200 });
    const allowed = await this.rolesAllowing(staff.map((u) => u.roleId).filter(Boolean) as string[]);
    return staff.filter((u) => !!u.roleId && allowed.has(u.roleId)).map((u) => ({ id: u.id, limit: null, source: 'BRANCH' as const }));
  }

  private static covers(limit: number | null, amount: number): boolean {
    return limit === null || Math.round(amount * 100) <= Math.round(limit * 100);
  }

  /** The bank's own officers (bank level, role may approve adjustments): the last resort. */
  private async bankOfficers(bankId: string, makerId: string) {
    const candidates = await this.userRepo.find({
      where: { bankId, branchId: IsNull() as any, isActive: true },
      select: { id: true, firstName: true, lastName: true, username: true, roleId: true },
      take: 200,
    });
    const allowed = await this.rolesAllowing(candidates.map((u) => u.roleId).filter(Boolean) as string[]);
    return candidates
      .filter((u) => u.id !== makerId && !!u.roleId && allowed.has(u.roleId))
      .map(({ id, firstName, lastName, username }) => ({ id, firstName, lastName, username }));
  }

  /**
   * Who may decide an adjustment of this amount raised by makerId — never
   * the maker. Approvers whose limit covers it; when nobody at the branch
   * does, the bank's own officers.
   */
  async deciders(bankId: string, branchId: string, makerId: string, amount = 0) {
    const pool = await this.approverPool(bankId, branchId);
    const ids = pool.filter((p) => p.id !== makerId && LedgerAdjustmentService.covers(p.limit, amount)).map((p) => p.id);
    if (ids.length) {
      return this.userRepo.find({
        where: { id: In(ids), bankId, isActive: true },
        select: { id: true, firstName: true, lastName: true, username: true },
        order: { firstName: 'ASC' },
      });
    }
    return this.bankOfficers(bankId, makerId);
  }

  /** The larger of the new voucher and the one it replaces: what an approver signs for. */
  private rowAmount(row: { totalAmount?: string | number | null; originalAmount?: string | number | null }): number {
    return Math.max(Number(row.totalAmount ?? 0) || 0, Number(row.originalAmount ?? 0) || 0);
  }

  /**
   * What happens when this person saves an adjustment of this amount:
   * posted straight away (the bank's rules don't ask for approval, or they
   * are an approver here and it is within their limit), or sent to whom.
   */
  async approvalPlan(bank: BankEntity, branchId: string, user: UserEntity, amount: number) {
    const rule = this.needsApproval(bank, amount);
    if (!rule.required) return { required: false, selfApproved: false, reason: rule.reason, limit: null as number | null, approvers: [] as any[] };
    const pool = await this.approverPool(bank.id, branchId);
    const own = pool.find((p) => p.id === user.id);
    if (own && LedgerAdjustmentService.covers(own.limit, amount)) {
      return {
        required: false,
        selfApproved: true,
        limit: own.limit,
        reason: own.limit === null
          ? 'You approve adjustments for this branch, so it is posted straight away and recorded as approved by you.'
          : `You approve adjustments for this branch up to ₹${own.limit.toFixed(2)}, so it is posted straight away and recorded as approved by you.`,
        approvers: [] as any[],
      };
    }
    const approvers = await this.deciders(bank.id, branchId, user.id, amount);
    return {
      required: true,
      selfApproved: false,
      limit: own ? own.limit : null,
      reason: own
        ? `Above your approval limit of ₹${(own.limit ?? 0).toFixed(2)}, so it goes to an approver whose limit covers it.`
        : rule.reason,
      approvers,
    };
  }

  private async rolesAllowing(roleIds: string[]): Promise<Set<string>> {
    const ids = [...new Set(roleIds)];
    if (!ids.length) return new Set();
    const roles = await this.roleRepo.find({ where: { id: In(ids) } });
    return new Set(
      roles
        .filter((r) => ((r.permissions ?? {}) as any)?.['general-ledger']?.approveAdjustment === true)
        .map((r) => r.id),
    );
  }

  /** Adjustments waiting on this user. */
  async myTasks(bankId: string, user: UserEntity) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");
    const pending = await this.repo.find({ where: { bankId, status: 'PENDING', deletedAt: IsNull() }, order: { createdAt: 'ASC' }, take: 200, relations: ['creator'] });
    const mine: any[] = [];
    for (const p of pending) {
      const ids = (await this.deciders(bankId, p.branchId, p.createdBy ?? '', this.rowAmount(p))).map((d) => d.id);
      if (ids.includes(user.id)) mine.push(this.present(p, user));
    }
    return mine;
  }

  // ── The approver list (bank admin) ───────────────────────────────────

  async listApprovers(bankId: string, branchId: string, user: UserEntity) {
    TenantScope.assertBranchAccess(user, bankId, branchId, "this branch's adjustment approvers");
    const rows = await this.approverRepo.find({
      where: { bankId, branchId, deletedAt: IsNull() },
      relations: ['approver'],
      order: { createdAt: 'ASC' },
      take: 100,
    });
    const pool = rows.some((r) => r.isActive) ? [] : await this.approverPool(bankId, branchId);
    const fallback = rows.some((r) => r.isActive) ? [] : pool.length
      ? await this.userRepo.find({ where: { id: In(pool.map((p) => p.id)), bankId }, select: { id: true, firstName: true, lastName: true, username: true } })
      : await this.bankOfficers(bankId, '');
    return {
      /** BRANCH: nobody named, the branch manager approves (no limit). BANK: nobody at the branch can, the bank's officers do. */
      fallbackKind: rows.some((r) => r.isActive) ? null : pool.length ? 'BRANCH' : 'BANK',
      items: rows.map((r) => ({
        id: r.id,
        approverId: r.approverId,
        isActive: r.isActive,
        maxAmount: r.maxAmount == null ? null : Number(r.maxAmount),
        name: `${r.approver?.firstName ?? ''} ${r.approver?.lastName ?? ''}`.trim(),
        username: r.approver?.username ?? null,
      })),
      /** Who decides while nobody is named (the bank's officers). */
      fallback,
    };
  }

  /** Staff who could be named: active, this branch or bank level, role allows approveAdjustment. */
  async eligibleApprovers(bankId: string, branchId: string, user: UserEntity) {
    this.assertMayKeepList(user, bankId, branchId);
    const [users, taken] = await Promise.all([
      this.userRepo.find({
        // The profile flag says who may be named; the role must also allow it.
        where: [
          { bankId, branchId, isActive: true, isAdjustmentApprover: true },
          { bankId, branchId: IsNull() as any, isActive: true, isAdjustmentApprover: true },
        ],
        select: { id: true, firstName: true, lastName: true, username: true, email: true, roleId: true, branchId: true },
        order: { firstName: 'ASC' },
        take: 300,
      }),
      this.approverRepo.find({ where: { bankId, branchId, deletedAt: IsNull() }, select: ['approverId'] }),
    ]);
    const allowed = await this.rolesAllowing(users.map((u) => u.roleId).filter(Boolean) as string[]);
    const used = new Set(taken.map((t) => t.approverId));
    return users
      .filter((u) => !!u.roleId && allowed.has(u.roleId) && !used.has(u.id))
      .map(({ id, firstName, lastName, username, email, branchId: b }) => ({ id, firstName, lastName, username, email, bankLevel: !b }));
  }

  async addApprover(bankId: string, branchId: string, approverId: string, user: UserEntity, maxAmount: number | null = null) {
    this.assertMayKeepList(user, bankId, branchId);
    this.assertNotOwnRow(user, approverId);
    const eligible = await this.eligibleApprovers(bankId, branchId, user);
    if (!eligible.some((e) => e.id === approverId)) {
      throw new CodedBadRequestException('LEDGER.ADJUSTMENT_APPROVER_NOT_ELIGIBLE', 'That person cannot be named: they must be active, at this branch or the bank, have "Ledger adjustment approver" turned on, and their role must allow approving adjustments.');
    }
    const row = await this.approverRepo.save(
      this.approverRepo.create({ bankId, branchId, approverId, isActive: true, maxAmount: maxAmount == null ? null : Number(maxAmount).toFixed(2), createdBy: user.id, updatedBy: user.id } as any),
    );
    return { success: true, data: row };
  }

  async setApproverActive(bankId: string, id: string, change: { isActive?: boolean; maxAmount?: number | null }, user: UserEntity) {
    const row = await this.approverRepo.findOne({ where: { id, bankId, deletedAt: IsNull() } });
    if (!row) throw new CodedNotFoundException('LEDGER.ADJUSTMENT_APPROVER_NOT_FOUND', 'That approver was not found.');
    this.assertMayKeepList(user, bankId, row.branchId);
    this.assertNotOwnRow(user, row.approverId);
    if (change.isActive !== undefined) row.isActive = !!change.isActive;
    if (change.maxAmount !== undefined) row.maxAmount = change.maxAmount == null ? null : Number(change.maxAmount).toFixed(2);
    row.updatedBy = user.id;
    return { success: true, data: await this.approverRepo.save(row) };
  }

  async removeApprover(bankId: string, id: string, user: UserEntity) {
    const row = await this.approverRepo.findOne({ where: { id, bankId, deletedAt: IsNull() } });
    if (!row) throw new CodedNotFoundException('LEDGER.ADJUSTMENT_APPROVER_NOT_FOUND', 'That approver was not found.');
    this.assertMayKeepList(user, bankId, row.branchId);
    this.assertNotOwnRow(user, row.approverId);
    row.deletedBy = user.id;
    await this.approverRepo.save(row);
    await this.approverRepo.softDelete(row.id);
    return { success: true };
  }

  // ── Checks ───────────────────────────────────────────────────────────

  private requireBranch(user: UserEntity): string {
    if (!user.branchId) {
      throw new CodedForbiddenException('LEDGER.ADJUSTMENT_BRANCH_ONLY', "Adjustments are made by a branch, in that branch's own books. Sign in as the branch manager.");
    }
    return user.branchId;
  }

  /** Like the loan, KYC and voucher tables: bank-level users for any branch,
   *  branch users (the manager) for their own branch only. */
  private assertMayKeepList(user: UserEntity, bankId: string, branchId: string) {
    TenantScope.assertBranchAccess(user, bankId, branchId, "this branch's adjustment approver list");
  }

  /** A branch user never names themselves or changes their own limit: the
   *  limit is what lets their own adjustment post without anyone else. */
  private assertNotOwnRow(user: UserEntity, approverId: string) {
    if (user.branchId && approverId === user.id) {
      throw new CodedForbiddenException('LEDGER.ADJUSTMENT_APPROVER_OWN_ROW', 'You cannot add yourself or change your own approval limit. The bank admin does that.');
    }
  }



  /** A closed year is read-only for everyone. */
  private async assertYearOpen(bankId: string, user: UserEntity, code: string) {
    const fy = LedgerAdjustmentService.parseFy(code);
    const years = await this.financialYears(bankId, user);
    const y = years.find((x) => x.code === fy.code);
    if (!y) {
      throw new CodedBadRequestException('LEDGER.FY_NOT_IN_BOOKS', `FY ${fy.code} is not one of these books' years.`, { fy: fy.code });
    }
    if (y.closed) {
      throw new CodedBadRequestException('LEDGER.FY_CLOSED', `FY ${fy.code} has been closed. A closed year cannot be adjusted; it is the audited record.`, { fy: fy.code });
    }
  }

  private async assertDateOpen(bankId: string, date: string) {
    const locked = await this.journal.lockedUpTo(bankId);
    if (locked && date <= locked) {
      throw new CodedBadRequestException('LEDGER.PERIOD_CLOSED', `The books are closed to ${locked}. Nothing dated ${date} can be posted.`, { entryDate: date, lockedUpTo: locked });
    }
    const today = this.dateOnly(new Date());
    if (date > today) {
      throw new CodedBadRequestException('LEDGER.ENTRY_IN_FUTURE', `A voucher cannot be dated ${date}, which is in the future.`, { entryDate: date, today });
    }
    const opened = await this.journal.openingDate(bankId);
    if (opened && date < opened) {
      throw new CodedBadRequestException('LEDGER.ENTRY_BEFORE_OPENING', `These books open on ${opened}. Nothing can be dated ${date}.`, { entryDate: date, openedOn: opened });
    }
  }

  /** Same rules as a manual voucher, plus whole paise only. */
  private async validateLines(bankId: string, lines: LedgerAdjustmentLine[]) {
    if (lines.length < 2) {
      throw new CodedBadRequestException('LEDGER.VOUCHER_TOO_FEW_LINES', 'A voucher needs at least two lines — something given and something received.');
    }
    if (lines.length > 200) {
      throw new CodedBadRequestException('LEDGER.VOUCHER_TOO_MANY_LINES', 'A voucher can have at most 200 lines.');
    }
    for (const l of lines) {
      for (const v of [l.debit, l.credit]) {
        if (v == null) continue;
        if (!Number.isFinite(v) || v < 0 || Math.abs(v * 100 - Math.round(v * 100)) > 1e-6 || v > 1e13) {
          throw new CodedBadRequestException('LEDGER.AMOUNT_INVALID', 'Every amount must be a positive number in rupees and paise (at most two decimals).');
        }
      }
      if ((l.debit ?? 0) > 0 && (l.credit ?? 0) > 0) {
        throw new CodedBadRequestException('LEDGER.LINE_BOTH_SIDES', 'A line is either a debit or a credit, not both.');
      }
    }
    const { debit, credit } = this.totals(lines);
    if (debit !== credit) {
      throw new CodedBadRequestException('LEDGER.VOUCHER_UNBALANCED', `This voucher is out of balance by ₹${Math.abs(debit - credit).toFixed(2)}.`, { debit, credit });
    }
    if (debit <= 0) throw new CodedBadRequestException('LEDGER.VOUCHER_ZERO', 'A voucher must move a non-zero amount.');
    const ids = [...new Set(lines.map((l) => l.glAccountId))];
    const heads = await this.accountRepo.find({ where: { id: In(ids), bankId, deletedAt: IsNull() } });
    const live = new Map(heads.filter((h) => h.isActive).map((h) => [h.id, h]));
    const missing = ids.filter((id) => !live.has(id));
    if (missing.length) {
      throw new CodedBadRequestException('LEDGER.VOUCHER_HEAD_UNAVAILABLE', 'One of the ledger heads on this voucher no longer exists or has been deactivated.', { glAccountIds: missing.join(', '), count: missing.length });
    }
    const controls = ids.map((id) => live.get(id)!).filter((h) => h.kind === GlAccountKind.CONTROL);
    if (controls.length) {
      const named = controls.map((h) => `${h.code} ${h.nameEn}`).join(', ');
      throw new CodedBadRequestException(
        'LEDGER.VOUCHER_ON_CONTROL_HEAD',
        `${named} ${controls.length > 1 ? 'are control heads' : 'is a control head'} — its balance is the total of the member accounts beneath it, so it cannot be posted to by hand.`,
        { heads: named, count: controls.length },
      );
    }
  }

  private cleanLines(lines?: LedgerAdjustmentLine[]): LedgerAdjustmentLine[] {
    if (lines != null && !Array.isArray(lines)) {
      throw new CodedBadRequestException('LEDGER.VOUCHER_TOO_FEW_LINES', 'A voucher needs at least two lines.');
    }
    return (lines ?? [])
      .filter((l) => l?.glAccountId && ((Number(l.debit) || 0) > 0 || (Number(l.credit) || 0) > 0))
      .map((l) => ({
        glAccountId: String(l.glAccountId),
        ...(Number(l.debit) > 0 ? { debit: Number(l.debit) } : {}),
        ...(Number(l.credit) > 0 ? { credit: Number(l.credit) } : {}),
        ...(l.particular?.trim() ? { particular: l.particular.trim().slice(0, 300) } : {}),
        ...(l.remarks?.trim() ? { remarks: l.remarks.trim().slice(0, 300) } : {}),
      }));
  }

  /** Totals in whole paise, so 0.1 + 0.2 never fails to equal 0.3. */
  private totals(lines: Array<{ debit?: number; credit?: number }>) {
    const p = (v?: number) => Math.round((Number(v) || 0) * 100);
    const debit = lines.reduce((t, l) => t + p(l.debit), 0) / 100;
    const credit = lines.reduce((t, l) => t + p(l.credit), 0) / 100;
    return { debit, credit };
  }

  private sameLines(original: JournalEntryEntity, lines: LedgerAdjustmentLine[], entryDate: string): boolean {
    if (this.dateOnly(original.entryDate as any) !== entryDate) return false;
    const key = (g: string, d?: number, c?: number) => `${g}|${Math.round((Number(d) || 0) * 100)}|${Math.round((Number(c) || 0) * 100)}`;
    const a = (original.lines ?? []).map((l: any) => key(l.glAccountId, l.debit, l.credit)).sort();
    const b = lines.map((l) => key(l.glAccountId, l.debit, l.credit)).sort();
    return a.length === b.length && a.every((v, i) => v === b[i]);
  }

  /** ADJ-<FY start>-<seq>, from MAX + 1 under an advisory lock (never COUNT). */
  private async nextNumber(bankId: string, startYear: number): Promise<string> {
    const prefix = `ADJ-${startYear}-`;
    const mgr = this.dataSource.manager;
    await mgr.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`gl-adjustment:${bankId}:${startYear}`]);
    const row = await mgr
      .createQueryBuilder(LedgerAdjustmentEntity, 'a')
      .withDeleted()
      .select(`COALESCE(MAX(NULLIF(regexp_replace(a."adjustmentNumber", '^.*-', ''), '')::int), 0)`, 'max')
      .where('a."bankId" = :bankId', { bankId })
      .andWhere('a."adjustmentNumber" LIKE :p', { p: `${prefix}%` })
      .getRawOne<{ max: string }>();
    return `${prefix}${String(Number(row?.max ?? 0) + 1).padStart(5, '0')}`;
  }

  private dateOnly(v: string | Date | null | undefined): string {
    if (!v) return BusinessClock.today().slice(0, 10);
    if (v instanceof Date) {
      const y = v.getFullYear();
      const m = String(v.getMonth() + 1).padStart(2, '0');
      const d = String(v.getDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
    return String(v).slice(0, 10);
  }
}
