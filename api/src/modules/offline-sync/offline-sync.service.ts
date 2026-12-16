import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, IsNull, Not, Repository } from 'typeorm';
import { OfflineEntryEntity, OfflineEntryKind } from './entities/offline-entry.entity';
import { SyncOfflineEntryDto } from './dto/offline-entry.dto';
import { AccountsService } from '../accounting/accounts.service';
import { MakerCheckerService } from '../maker-checker/maker-checker.service';
import { AccountEntity, AccountStatus, AccountType } from '../accounting/entities/account.entity';
import { LoanApplicationEntity } from '../loans/entities/loan-application.entity';
import { CustomerEntity } from '../customers/entities/customer.entity';
import { UserEntity } from '../users/entities/user.entity';
import { BranchEntity } from '../branches/entities/branch.entity';
import { BankEntity } from '../banks/entities/bank.entity';
import { TransactionChannel } from '../accounting/entities/transaction.entity';
import { BusinessClock, toDateOnly } from '../../common/business-date/business-clock';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import { FeatureAccessService } from '../feature-access/feature-access.service';
import { GlobalSettingsService } from '../global-settings/global-settings.service';
import { SystemMessageService } from '../system-messages/system-message.service';
import {
  CodedBadRequestException,
  CodedConflictException,
  CodedForbiddenException,
  CodedNotFoundException,
} from '../../common/utils/coded-exception.util';

/** Feature switch key (Feature access → per bank). */
export const OFFLINE_COUNTER_FEATURE = 'offline-counter';

/** Account types that take money in at the counter. Fixed deposits are
 *  opened once and never topped up; loans have their own repayment path. */
const DEPOSIT_TYPES: AccountType[] = [
  AccountType.SAVINGS,
  AccountType.SAVINGS_BASIC,
  AccountType.CURRENT,
  AccountType.RECURRING_DEPOSIT,
  AccountType.PIGMY,
  AccountType.NRE_SAVINGS,
  AccountType.NRO_SAVINGS,
];

const DEFAULT_MAX_DAYS = 3;
/** Clock drift allowed between the PC and the server before "taken in the future". */
const FUTURE_SKEW_MS = 10 * 60 * 1000;

export interface OfflineEntryResult {
  id: string;
  status: OfflineEntryEntity['status'];
  postedFor: string | null;
  postedRef: string | null;
  problemCode: string | null;
  problem: string | null;
}

/**
 * Turns entries taken on the Offline counter into real postings, and lets a
 * manager settle the ones that could not be posted as taken. See
 * docs/offline-mode.md for the rules.
 *
 * Every posting goes through the SAME service call the counter uses online
 * (AccountsService.postTransaction for a deposit or pigmy collection,
 * MakerCheckerService.recordRepayment for a loan repayment), so every check
 * and every ledger entry is exactly what an online entry gets. The only
 * difference is the date: an entry taken on an earlier day is posted for
 * that day, through the same back-dating rules as the working-date feature.
 */
@Injectable()
export class OfflineSyncService {
  private readonly logger = new Logger(OfflineSyncService.name);

  constructor(
    @InjectRepository(OfflineEntryEntity) private readonly repo: Repository<OfflineEntryEntity>,
    private readonly dataSource: DataSource,
    private readonly accounts: AccountsService,
    private readonly makerChecker: MakerCheckerService,
    private readonly featureAccess: FeatureAccessService,
    private readonly settings: GlobalSettingsService,
    private readonly messages: SystemMessageService,
  ) {}

  // ── Access ────────────────────────────────────────────────────────────

  private async assertFeatureOn(bankId: string): Promise<void> {
    const excluded: string[] = await this.featureAccess.getExcludedFeaturesForBank(bankId).catch(() => [] as string[]);
    if (excluded.includes(OFFLINE_COUNTER_FEATURE)) {
      throw new CodedForbiddenException(
        'OFFLINE.FEATURE_OFF',
        'The offline counter is switched off for this bank.',
      );
    }
  }

  /** The counter itself (snapshot, sending entries) is for the branch's own staff. */
  private assertBranchStaff(user: UserEntity, bankId: string, branchId: string): void {
    if (!user.branchId || user.bankId !== bankId || user.branchId !== branchId) {
      throw new CodedForbiddenException(
        'OFFLINE.BRANCH_STAFF_ONLY',
        "Only this branch's own staff can use its offline counter.",
      );
    }
  }

  async maxDays(): Promise<number> {
    const all = await this.settings.getAllSettings().catch(() => ({} as Record<string, any>));
    const n = Number(all['OFFLINE_MAX_DAYS']);
    return Number.isFinite(n) && n >= 1 ? Math.min(Math.floor(n), 14) : DEFAULT_MAX_DAYS;
  }

  // ── Snapshot: what the counter needs to work without the server ────────

  /**
   * The branch's accounts that can take money in, and its running loans —
   * just enough to find a member and show roughly what they hold or owe.
   * Saved (encrypted) on the PC; refreshed while online.
   */
  async snapshot(bankId: string, branchId: string, user: UserEntity) {
    this.assertBranchStaff(user, bankId, branchId);
    await this.assertFeatureOn(bankId);

    const accounts = await this.dataSource.getRepository(AccountEntity).find({
      where: { bankId, branchId, status: AccountStatus.ACTIVE, accountType: In(DEPOSIT_TYPES) },
      select: {
        id: true, accountNumber: true, accountType: true, availableBalance: true,
        customerId: true, maximumBalance: true,
      },
    });
    const loans = await this.dataSource.getRepository(LoanApplicationEntity).find({
      where: { bankId, branchId, status: 'DISBURSED' as any, loanAccountId: Not(IsNull()) },
      select: {
        id: true, loanNumber: true, loanAccountId: true, customerId: true,
        principalOutstanding: true, interestOutstanding: true,
      } as any,
    });
    // A deposit account that is really a loan's mirror never takes a deposit.
    const loanAccountIds = new Set(loans.map((l) => l.loanAccountId));
    const loanAccounts = loanAccountIds.size
      ? await this.dataSource.getRepository(AccountEntity).find({
          where: { id: In([...loanAccountIds]) as any },
          select: { id: true, accountNumber: true },
        })
      : [];
    const loanAccountNo = new Map(loanAccounts.map((a) => [a.id, a.accountNumber]));

    const customerIds = [...new Set([...accounts.map((a) => a.customerId), ...loans.map((l) => (l as any).customerId)])];
    const customers = customerIds.length
      ? await this.dataSource.getRepository(CustomerEntity).find({
          where: { id: In(customerIds) },
          select: { id: true, customerNumber: true, firstName: true, lastName: true, localizedNames: true } as any,
        })
      : [];
    const byId = new Map(customers.map((c) => [c.id, c]));
    const person = (id: string) => {
      const c: any = byId.get(id);
      if (!c) return { customerNumber: null, name: null, localizedNames: null };
      return {
        customerNumber: c.customerNumber ?? null,
        name: `${c.firstName ?? ''} ${c.lastName ?? ''}`.trim() || null,
        localizedNames: c.localizedNames ?? null,
      };
    };

    const [branch, bank] = await Promise.all([
      this.dataSource.getRepository(BranchEntity).findOne({ where: { id: branchId }, select: { id: true, name: true, branchCode: true } as any }),
      this.dataSource.getRepository(BankEntity).findOne({ where: { id: bankId }, select: { id: true, name: true } as any }),
    ]);

    return {
      takenAt: new Date().toISOString(),
      maxDays: await this.maxDays(),
      branch: { name: branch?.name ?? null, code: branch?.branchCode ?? null },
      bank: { name: bank?.name ?? null },
      accounts: accounts
        .filter((a) => !loanAccountIds.has(a.id))
        .map((a) => ({
          accountNumber: a.accountNumber,
          accountType: a.accountType,
          balance: Number(a.availableBalance),
          maximumBalance: a.maximumBalance != null ? Number(a.maximumBalance) : null,
          ...person(a.customerId),
        })),
      loans: loans
        .filter((l) => loanAccountNo.has(l.loanAccountId!))
        .map((l: any) => ({
          accountNumber: loanAccountNo.get(l.loanAccountId),
          loanNumber: l.loanNumber ?? null,
          due: Number(l.principalOutstanding ?? 0) + Number(l.interestOutstanding ?? 0),
          ...person(l.customerId),
        })),
    };
  }

  // ── Sending one entry ─────────────────────────────────────────────────

  /**
   * Posts one offline entry, or files it for review. Safe to call again with
   * the same id: the first call's outcome is returned and nothing is posted
   * twice.
   *
   * The posting runs inside a SAVEPOINT within this
   * request's transaction. If it fails, only the savepoint is rolled back —
   * the entry's own row, recording WHY it failed, still commits.
   */
  async syncEntry(
    kind: OfflineEntryKind,
    bankId: string,
    branchId: string,
    id: string,
    dto: SyncOfflineEntryDto,
    user: UserEntity,
    lang = 'en',
  ): Promise<OfflineEntryResult> {
    this.assertBranchStaff(user, bankId, branchId);
    await this.assertFeatureOn(bankId);

    const takenAt = new Date(dto.takenAt);
    if (Number.isNaN(takenAt.getTime())) {
      throw new CodedBadRequestException('OFFLINE.BAD_TAKEN_AT', 'The time the entry was taken is not valid.');
    }

    // Claim the id. A second send of the same entry waits here for the first
    // to finish, then finds the row and returns its outcome.
    const inserted: { id: string }[] = await this.dataSource.query(
      `INSERT INTO "offline_entries"
         ("id", "bankId", "branchId", "takenBy", "deviceId", "kind", "accountNumber", "customerName",
          "amount", "note", "takenAt", "provisionalNo", "status")
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'NEEDS_REVIEW')
       ON CONFLICT ("id") DO NOTHING
       RETURNING "id"`,
      [
        id, bankId, branchId, user.id, dto.deviceId, kind, dto.accountNumber.trim(),
        dto.customerName?.trim() || null, dto.amount.toFixed(2), dto.note?.trim() || null,
        takenAt, dto.provisionalNo,
      ],
    );
    if (!inserted.length) {
      const existing = await this.repo.findOne({ where: { id } });
      if (!existing || existing.bankId !== bankId || existing.takenBy !== user.id || existing.kind !== kind) {
        throw new CodedConflictException('OFFLINE.ID_IN_USE', 'This entry ID belongs to a different entry.');
      }
      return this.toResult(existing, lang);
    }

    const entry = (await this.repo.findOne({ where: { id } }))!;

    // Dates the server will not post on its own.
    const now = Date.now();
    if (takenAt.getTime() > now + FUTURE_SKEW_MS) {
      return this.fileForReview(entry, 'OFFLINE.TAKEN_IN_FUTURE',
        'The PC clock says this was taken in the future. Check the PC date and time.', {}, lang);
    }
    const maxDays = await this.maxDays();
    const ageDays = (now - takenAt.getTime()) / 86_400_000;
    if (ageDays > maxDays) {
      return this.fileForReview(entry, 'OFFLINE.TOO_OLD',
        `Taken more than ${maxDays} days ago, so it was not posted automatically.`, { days: maxDays }, lang);
    }

    const day = toDateOnly(takenAt);
    return this.post(entry, kind, bankId, branchId, user, day < BusinessClock.realToday() ? day : null, lang);
  }

  /**
   * Post `entry` for `postDate` ('YYYY-MM-DD' in the past, or null = today).
   * Records the outcome on the entry either way.
   */
  private async post(
    entry: OfflineEntryEntity,
    kind: OfflineEntryKind,
    bankId: string,
    branchId: string,
    user: UserEntity,
    postDate: string | null,
    lang = 'en',
  ): Promise<OfflineEntryResult> {
    const account = await this.dataSource.getRepository(AccountEntity).findOne({
      where: { bankId, branchId, accountNumber: entry.accountNumber },
    });
    if (!account) {
      return this.fileForReview(entry, 'OFFLINE.ACCOUNT_NOT_FOUND',
        `No account ${entry.accountNumber} at this branch.`, { accountNumber: entry.accountNumber }, lang);
    }
    const loan = await this.dataSource.getRepository(LoanApplicationEntity).findOne({
      where: { loanAccountId: account.id },
    });
    if (kind === 'DEPOSIT' && loan) {
      return this.fileForReview(entry, 'OFFLINE.IS_LOAN_ACCOUNT',
        `${entry.accountNumber} is a loan account. Take it as a loan repayment instead.`,
        { accountNumber: entry.accountNumber }, lang);
    }
    if (kind === 'LOAN_REPAYMENT' && !loan) {
      return this.fileForReview(entry, 'OFFLINE.NOT_A_LOAN',
        `${entry.accountNumber} is not a loan account.`, { accountNumber: entry.accountNumber }, lang);
    }

    const note = this.noteFor(entry);
    // A savepoint inside THIS request's transaction, so a failed posting
    // rolls back only itself and the entry's row (recording why) still
    // commits. Deliberately not typeorm-transactional's Propagation.NESTED:
    // in the version used here that opens a separate transaction on another
    // connection — without this request's tenant settings, so row-level
    // security hides the bank's own rows from it.
    const sp = `offline_${entry.id.replace(/-/g, '')}`;
    await this.dataSource.query(`SAVEPOINT ${sp}`);
    try {
      const postedRef = await BusinessClock.run(postDate, async () => {
        if (kind === 'DEPOSIT') {
          const txn = await this.accounts.postTransaction(
            bankId, branchId, account.customerId, account.id,
            {
              type: 'CREDIT',
              amount: Number(entry.amount),
              note,
              reference: entry.provisionalNo,
              channel: TransactionChannel.BRANCH,
            },
            user,
          );
          return txn.id;
        }
        await this.makerChecker.recordRepayment(loan!.id, { amount: Number(entry.amount), note }, user);
        return loan!.id;
      });
      await this.dataSource.query(`RELEASE SAVEPOINT ${sp}`);
      entry.status = 'POSTED';
      entry.postedFor = postDate ?? BusinessClock.realToday();
      entry.postedRef = postedRef;
      entry.problemCode = null;
      entry.problemParams = null;
      entry.problemText = null;
      await this.repo.save(entry);
      return this.toResult(entry, lang);
    } catch (e: any) {
      await this.dataSource.query(`ROLLBACK TO SAVEPOINT ${sp}`);
      const body = typeof e?.getResponse === 'function' ? e.getResponse() : null;
      const code: string = body?.messageCode ?? 'OFFLINE.COULD_NOT_POST';
      const text: string = (typeof body?.message === 'string' ? body.message : null)
        ?? (e?.message || 'The entry could not be posted.');
      if (!body?.messageCode) {
        this.logger.error(`[OFFLINE] Unexpected error posting ${entry.id}: ${e?.stack ?? e}`);
      }
      return this.fileForReview(entry, code, text, body?.messageParams ?? {}, lang);
    }
  }

  private noteFor(entry: OfflineEntryEntity): string {
    const taken = entry.takenAt.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
    const base = `Offline receipt ${entry.provisionalNo}, taken ${taken}`;
    return (entry.note ? `${base}. ${entry.note}` : base).slice(0, 255);
  }

  private async fileForReview(
    entry: OfflineEntryEntity,
    code: string,
    text: string,
    params: Record<string, string | number>,
    lang = 'en',
  ): Promise<OfflineEntryResult> {
    entry.status = 'NEEDS_REVIEW';
    entry.problemCode = code.slice(0, 100);
    entry.problemParams = params && Object.keys(params).length ? params : null;
    entry.problemText = text.slice(0, 500);
    await this.repo.save(entry);
    return this.toResult(entry, lang);
  }

  private toResult(e: OfflineEntryEntity, lang = 'en'): OfflineEntryResult {
    return {
      id: e.id,
      status: e.status,
      postedFor: e.postedFor,
      postedRef: e.postedRef,
      problemCode: e.problemCode,
      problem: e.problemCode
        ? this.messages.translate(e.problemCode, lang, e.problemParams ?? undefined, e.problemText ?? undefined)
        : null,
    };
  }

  // ── Manager review ────────────────────────────────────────────────────

  async list(
    bankId: string,
    branchId: string,
    user: UserEntity,
    q: { status?: string; page?: number; limit?: number },
    lang: string,
  ) {
    TenantScope.assertBranchAccess(user, bankId, branchId, 'offline entries');
    const page = q.page ?? 1;
    const limit = q.limit ?? 25;
    const where: any = { bankId, branchId };
    if (q.status && q.status !== 'ALL') where.status = q.status;
    const [rows, total] = await this.repo.findAndCount({
      where,
      order: { status: 'ASC', takenAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    const userIds = [...new Set(rows.flatMap((r) => [r.takenBy, r.resolvedBy].filter(Boolean) as string[]))];
    const users = userIds.length
      ? await this.dataSource.getRepository(UserEntity).find({
          where: { id: In(userIds) },
          select: { id: true, firstName: true, lastName: true } as any,
        })
      : [];
    const nameOf = new Map(users.map((u: any) => [u.id, `${u.firstName ?? ''} ${u.lastName ?? ''}`.trim()]));
    const needsReview = await this.repo.count({ where: { bankId, branchId, status: 'NEEDS_REVIEW' } });
    return {
      total,
      page,
      limit,
      needsReview,
      items: rows.map((r) => ({
        ...this.toResult(r, lang),
        kind: r.kind,
        accountNumber: r.accountNumber,
        customerName: r.customerName,
        amount: Number(r.amount),
        note: r.note,
        takenAt: r.takenAt,
        provisionalNo: r.provisionalNo,
        takenBy: nameOf.get(r.takenBy) ?? null,
        resolvedBy: r.resolvedBy ? nameOf.get(r.resolvedBy) ?? null : null,
        resolvedAt: r.resolvedAt,
        resolutionNote: r.resolutionNote,
        syncedAt: r.createdAt,
      })),
    };
  }

  private async findForReview(bankId: string, branchId: string, id: string, user: UserEntity) {
    TenantScope.assertBranchAccess(user, bankId, branchId, 'offline entries');
    const entry = await this.repo.findOne({ where: { id, bankId, branchId }, lock: { mode: 'pessimistic_write' } });
    if (!entry) throw new CodedNotFoundException('OFFLINE.ENTRY_NOT_FOUND', 'Offline entry not found.');
    if (entry.status !== 'NEEDS_REVIEW') {
      throw new CodedConflictException('OFFLINE.ALREADY_SETTLED', 'This entry has already been settled.');
    }
    return entry;
  }

  /** Post a reviewed entry dated today. Needs the same permission as taking
   *  it — checked here because one route serves both kinds. */
  async postToday(bankId: string, branchId: string, id: string, user: UserEntity, lang: string) {
    await this.assertFeatureOn(bankId);
    const entry = await this.findForReview(bankId, branchId, id, user);
    const perms = (user as any)?.role?.permissions ?? {};
    const allowed = entry.kind === 'DEPOSIT' ? perms?.accounting?.create === true : perms?.loans?.repay === true;
    if (!allowed) {
      throw new CodedForbiddenException(
        'OFFLINE.CANNOT_POST_KIND',
        entry.kind === 'DEPOSIT'
          ? 'Your role cannot post deposits.'
          : 'Your role cannot record loan repayments.',
      );
    }
    const res = await this.post(entry, entry.kind, bankId, branchId, user, null, lang);
    if (res.status === 'POSTED') {
      entry.resolvedBy = user.id;
      entry.resolvedAt = new Date();
      entry.resolutionNote = 'Posted today after review';
      await this.repo.save(entry);
    }
    return res;
  }

  async reject(bankId: string, branchId: string, id: string, reason: string, user: UserEntity, lang: string) {
    const entry = await this.findForReview(bankId, branchId, id, user);
    entry.status = 'REJECTED';
    entry.resolvedBy = user.id;
    entry.resolvedAt = new Date();
    entry.resolutionNote = reason.trim().slice(0, 255);
    await this.repo.save(entry);
    return this.toResult(entry, lang);
  }

  /** The outcome of each given entry — lets a PC catch up after a send whose
   *  reply it never received. */
  async outcomes(bankId: string, branchId: string, ids: string[], user: UserEntity, lang: string) {
    this.assertBranchStaff(user, bankId, branchId);
    if (!ids.length) return [];
    const rows = await this.repo.find({ where: { bankId, branchId, takenBy: user.id, id: In(ids.slice(0, 200)) } });
    return rows.map((r) => this.toResult(r, lang));
  }
}
