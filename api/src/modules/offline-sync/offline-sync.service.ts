import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, IsNull, Not, Repository } from 'typeorm';
import { OfflineEntryEntity, OfflineEntryKind } from './entities/offline-entry.entity';
import { SyncOfflineEntryDto, SyncOfflineRecordDto } from './dto/offline-entry.dto';
import { plainToInstance } from 'class-transformer';
import { validate, ValidationError } from 'class-validator';
import { CustomersService } from '../customers/customers.service';
import { CreateCustomerDto } from '../customers/dto/create-customer.dto';
import { CreateAccountDto } from '../accounting/dto/account.dto';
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
  /** New customer / account: what was created (its real number). */
  result: Record<string, any> | null;
}

/** First readable message out of class-validator errors. */
function firstValidationMessage(errors: ValidationError[]): string {
  for (const e of errors) {
    const c = e.constraints && Object.values(e.constraints)[0];
    if (c) return c;
    if (e.children?.length) {
      const inner = firstValidationMessage(e.children);
      if (inner) return inner;
    }
  }
  return 'The form is not complete.';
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
/** The permission each kind of offline entry needs to be posted. */
const KIND_PERMISSION: Record<OfflineEntryKind, [string, string, string]> = {
  DEPOSIT: ['accounting', 'create', 'Your role cannot post deposits.'],
  ACCOUNT_OPEN: ['accounting', 'create', 'Your role cannot open accounts.'],
  LOAN_REPAYMENT: ['loans', 'repay', 'Your role cannot record loan repayments.'],
  CUSTOMER: ['customers', 'create', 'Your role cannot add customers.'],
};

@Injectable()
export class OfflineSyncService {
  private readonly logger = new Logger(OfflineSyncService.name);

  constructor(
    @InjectRepository(OfflineEntryEntity) private readonly repo: Repository<OfflineEntryEntity>,
    private readonly dataSource: DataSource,
    private readonly accounts: AccountsService,
    private readonly makerChecker: MakerCheckerService,
    private readonly customers: CustomersService,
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
        id: true, accountNumber: true, accountType: true, availableBalance: true, currentBalance: true,
        customerId: true, maximumBalance: true, minimumBalance: true, overdraftLimit: true, status: true,
        productId: true, openedAt: true,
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

    // Every customer of the branch, in the shape the customer search returns,
    // so the normal screens can find members with no connection.
    const customers = await this.dataSource.getRepository(CustomerEntity).find({
      where: { bankId, branchId },
      select: {
        id: true, customerNumber: true, title: true, firstName: true, middleName: true, lastName: true,
        phoneNumber: true, city: true, village: true, kycStatus: true, isActive: true, isBlacklisted: true,
        localizedNames: true, customerCategory: true, governmentIdType: true,
      } as any,
      order: { customerNumber: 'ASC' } as any,
    });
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
      customers: customers.map((c: any) => ({
        id: c.id, customerNumber: c.customerNumber, title: c.title ?? null, firstName: c.firstName,
        middleName: c.middleName ?? null, lastName: c.lastName, phoneNumber: c.phoneNumber ?? null,
        city: c.city ?? null, village: c.village ?? null, kycStatus: c.kycStatus, isActive: c.isActive,
        isBlacklisted: !!c.isBlacklisted, localizedNames: c.localizedNames ?? null,
        customerCategory: c.customerCategory ?? null, governmentIdType: c.governmentIdType ?? null,
      })),
      accounts: accounts
        .filter((a) => !loanAccountIds.has(a.id))
        .map((a) => ({
          id: a.id,
          customerId: a.customerId,
          status: a.status,
          productId: a.productId ?? null,
          openedAt: a.openedAt ?? null,
          currentBalance: Number(a.currentBalance),
          availableBalance: Number(a.availableBalance),
          minimumBalance: a.minimumBalance != null ? Number(a.minimumBalance) : null,
          overdraftLimit: a.overdraftLimit != null ? Number(a.overdraftLimit) : null,
          accountNumber: a.accountNumber,
          accountType: a.accountType,
          balance: Number(a.availableBalance),
          maximumBalance: a.maximumBalance != null ? Number(a.maximumBalance) : null,
          ...person(a.customerId),
        })),
      loans: loans
        .filter((l) => loanAccountNo.has(l.loanAccountId!))
        .map((l: any) => ({
          loanId: l.id,
          loanAccountId: l.loanAccountId,
          customerId: l.customerId,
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
          "amount", "note", "takenAt", "provisionalNo", "dependsOn", "status")
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 'NEEDS_REVIEW')
       ON CONFLICT ("id") DO NOTHING
       RETURNING "id"`,
      [
        id, bankId, branchId, user.id, dto.deviceId, kind, dto.accountNumber?.trim() || null,
        dto.customerName?.trim() || null, dto.amount.toFixed(2), dto.note?.trim() || null,
        takenAt, dto.provisionalNo, dto.accountRef ?? null,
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
    return this.checkDateThenPost(entry, takenAt, bankId, branchId, user, lang);
  }

  /** Dates the server will not post on its own go to review; anything else
   *  is posted for the day it was taken. */
  private async checkDateThenPost(
    entry: OfflineEntryEntity, takenAt: Date, bankId: string, branchId: string, user: UserEntity, lang: string,
  ): Promise<OfflineEntryResult> {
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
    return this.post(entry, entry.kind, bankId, branchId, user, day < BusinessClock.realToday() ? day : null, lang);
  }

  /**
   * A new customer or an account opening taken offline. Same claim-the-id
   * rule as money entries: sending it again never creates it twice.
   */
  async syncRecord(
    kind: 'CUSTOMER' | 'ACCOUNT_OPEN',
    bankId: string,
    branchId: string,
    id: string,
    dto: SyncOfflineRecordDto,
    user: UserEntity,
    lang = 'en',
  ): Promise<OfflineEntryResult> {
    this.assertBranchStaff(user, bankId, branchId);
    await this.assertFeatureOn(bankId);
    const takenAt = new Date(dto.takenAt);
    if (Number.isNaN(takenAt.getTime())) {
      throw new CodedBadRequestException('OFFLINE.BAD_TAKEN_AT', 'The time the entry was taken is not valid.');
    }
    const payload = kind === 'ACCOUNT_OPEN'
      ? { form: dto.payload, customerId: dto.customerId ?? null }
      : { form: dto.payload };
    const opening = kind === 'ACCOUNT_OPEN' ? Number(dto.payload?.openingDeposit) : NaN;
    const inserted: { id: string }[] = await this.dataSource.query(
      `INSERT INTO "offline_entries"
         ("id", "bankId", "branchId", "takenBy", "deviceId", "kind", "customerName", "amount",
          "takenAt", "provisionalNo", "payload", "dependsOn", "status")
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'NEEDS_REVIEW')
       ON CONFLICT ("id") DO NOTHING
       RETURNING "id"`,
      [
        id, bankId, branchId, user.id, dto.deviceId, kind, dto.customerName?.trim().slice(0, 200) || null,
        Number.isFinite(opening) && opening >= 0 ? opening.toFixed(2) : null,
        takenAt, dto.provisionalNo, JSON.stringify(payload), kind === 'ACCOUNT_OPEN' ? dto.customerRef ?? null : null,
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
    const res = await this.checkDateThenPost(entry, takenAt, bankId, branchId, user, lang);
    if (res.status === 'POSTED') await this.releaseWaiting(entry, bankId, branchId, user, lang, true);
    return res;
  }

  /**
   * Entries that were waiting for `parent` (an account for a new customer,
   * a deposit into a new account) are posted as soon as it exists, so a
   * record that arrived first never stays stuck in review. Follows the chain
   * (customer → account → deposit). `ownOnly`: only the same person's
   * entries, when the parent came from that person's PC.
   */
  private async releaseWaiting(
    parent: OfflineEntryEntity, bankId: string, branchId: string, user: UserEntity, lang: string, ownOnly: boolean,
  ): Promise<void> {
    const waiting = await this.repo.find({
      where: {
        bankId, branchId, dependsOn: parent.id, status: 'NEEDS_REVIEW' as any,
        problemCode: In(['OFFLINE.WAITS_FOR_CUSTOMER', 'OFFLINE.WAITS_FOR_ACCOUNT']) as any,
        ...(ownOnly ? { takenBy: user.id } : {}),
      },
      order: { takenAt: 'ASC' } as any,
    });
    const perms = (user as any)?.role?.permissions ?? {};
    for (const child of waiting) {
      const [res0, act] = KIND_PERMISSION[child.kind];
      if (perms?.[res0]?.[act] !== true) continue;
      const res = await this.checkDateThenPost(child, child.takenAt, bankId, branchId, user, lang);
      if (res.status === 'POSTED' && child.kind === 'ACCOUNT_OPEN') {
        await this.releaseWaiting(child, bankId, branchId, user, lang, ownOnly);
      }
    }
  }

  /** The earlier offline entry `entry` depends on, if it has been posted. */
  private async dependency(entry: OfflineEntryEntity, wanted: OfflineEntryKind): Promise<OfflineEntryEntity | null> {
    if (!entry.dependsOn) return null;
    const dep = await this.repo.findOne({ where: { id: entry.dependsOn, bankId: entry.bankId } });
    return dep && dep.kind === wanted && dep.status === 'POSTED' ? dep : null;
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
    if (kind === 'CUSTOMER' || kind === 'ACCOUNT_OPEN') {
      return this.postRecord(entry, kind, bankId, branchId, user, postDate, lang);
    }
    if (!entry.accountNumber && entry.dependsOn) {
      // A deposit into an account opened offline: it needs that account first.
      const dep = await this.dependency(entry, 'ACCOUNT_OPEN');
      if (!dep?.result?.accountNumber) {
        return this.fileForReview(entry, 'OFFLINE.WAITS_FOR_ACCOUNT',
          'The account this was paid into was opened offline and has not been opened yet.', {}, lang);
      }
      entry.accountNumber = dep.result.accountNumber;
      await this.repo.save(entry);
    }
    const account = await this.dataSource.getRepository(AccountEntity).findOne({
      where: { bankId, branchId, accountNumber: entry.accountNumber! },
    });
    if (!account) {
      return this.fileForReview(entry, 'OFFLINE.ACCOUNT_NOT_FOUND',
        `No account ${entry.accountNumber} at this branch.`, { accountNumber: entry.accountNumber! }, lang);
    }
    const loan = await this.dataSource.getRepository(LoanApplicationEntity).findOne({
      where: { loanAccountId: account.id },
    });
    if (kind === 'DEPOSIT' && loan) {
      return this.fileForReview(entry, 'OFFLINE.IS_LOAN_ACCOUNT',
        `${entry.accountNumber} is a loan account. Take it as a loan repayment instead.`,
        { accountNumber: entry.accountNumber! }, lang);
    }
    if (kind === 'LOAN_REPAYMENT' && !loan) {
      return this.fileForReview(entry, 'OFFLINE.NOT_A_LOAN',
        `${entry.accountNumber} is not a loan account.`, { accountNumber: entry.accountNumber! }, lang);
    }

    const note = this.noteFor(entry);
    return this.inSavepoint(entry, postDate, lang, async () => {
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
  }

  /** New customer / account opening: run the same create the online screen
   *  calls, with the same validation, dated the day it was taken. */
  private async postRecord(
    entry: OfflineEntryEntity,
    kind: 'CUSTOMER' | 'ACCOUNT_OPEN',
    bankId: string,
    branchId: string,
    user: UserEntity,
    postDate: string | null,
    lang: string,
  ): Promise<OfflineEntryResult> {
    const form = { ...(entry.payload?.form ?? {}) };
    if (kind === 'CUSTOMER') {
      form.bankId = bankId;
      form.branchId = branchId;
      const dto = plainToInstance(CreateCustomerDto, form);
      const errors = await validate(dto as object, { whitelist: true, forbidNonWhitelisted: true });
      if (errors.length) {
        const why = firstValidationMessage(errors);
        return this.fileForReview(entry, 'OFFLINE.FORM_INVALID', `The form was not complete: ${why}`, { reason: why }, lang);
      }
      return this.inSavepoint(entry, postDate, lang, async () => {
        const res: any = await this.customers.create(dto, user);
        const saved = res?.data ?? res;
        entry.result = { customerId: saved.id, customerNumber: saved.customerNumber ?? null };
        return saved.id as string;
      });
    }

    let customerId: string | null = entry.payload?.customerId ?? null;
    if (!customerId && entry.dependsOn) {
      const dep = await this.dependency(entry, 'CUSTOMER');
      customerId = dep?.result?.customerId ?? null;
      if (!customerId) {
        return this.fileForReview(entry, 'OFFLINE.WAITS_FOR_CUSTOMER',
          'This account is for a customer added offline who has not been created yet.', {}, lang);
      }
    }
    if (!customerId) {
      return this.fileForReview(entry, 'OFFLINE.FORM_INVALID', 'The form was not complete: no customer.', { reason: 'no customer' }, lang);
    }
    const dto = plainToInstance(CreateAccountDto, form);
    const errors = await validate(dto as object, { whitelist: true, forbidNonWhitelisted: true });
    if (errors.length) {
      const why = firstValidationMessage(errors);
      return this.fileForReview(entry, 'OFFLINE.FORM_INVALID', `The form was not complete: ${why}`, { reason: why }, lang);
    }
    return this.inSavepoint(entry, postDate, lang, async () => {
      const acc = await this.accounts.create(bankId, branchId, customerId!, dto, user);
      entry.result = { accountId: acc.id, accountNumber: acc.accountNumber, customerId };
      entry.accountNumber = acc.accountNumber;
      return acc.id;
    });
  }

  /**
   * Runs `work` in a SAVEPOINT inside this request's transaction and records
   * the outcome on the entry. A failure rolls back only the savepoint, so
   * the entry's row — recording why — still commits.
   *
   * Deliberately not typeorm-transactional's Propagation.NESTED: in the
   * version used here that opens a separate transaction on another
   * connection, without this request's tenant settings, so row-level
   * security hides the bank's own rows from it.
   */
  private async inSavepoint(
    entry: OfflineEntryEntity,
    postDate: string | null,
    lang: string,
    work: () => Promise<string>,
  ): Promise<OfflineEntryResult> {
    const sp = `offline_${entry.id.replace(/-/g, '')}`;
    await this.dataSource.query(`SAVEPOINT ${sp}`);
    try {
      const postedRef = await BusinessClock.run(postDate, work);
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
      entry.result = null;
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
      result: e.result ?? null,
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
        // New customer / account: enough of the form to recognise it.
        form: r.payload?.form ? this.formSummary(r.kind, r.payload.form) : null,
      })),
    };
  }

  private formSummary(kind: OfflineEntryKind, f: Record<string, any>) {
    if (kind === 'CUSTOMER') {
      return {
        name: [f.firstName, f.middleName, f.lastName].filter(Boolean).join(' '),
        phoneNumber: f.phoneNumber ?? null,
        governmentIdType: f.governmentIdType ?? null,
        village: f.village ?? f.city ?? null,
      };
    }
    return { accountType: f.accountType ?? null, productId: f.productId ?? null, openingDeposit: f.openingDeposit ?? null };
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
    const [res0, act, msg] = KIND_PERMISSION[entry.kind];
    if (perms?.[res0]?.[act] !== true) {
      throw new CodedForbiddenException('OFFLINE.CANNOT_POST_KIND', msg);
    }
    const res = await this.post(entry, entry.kind, bankId, branchId, user, null, lang);
    if (res.status === 'POSTED') {
      entry.resolvedBy = user.id;
      entry.resolvedAt = new Date();
      entry.resolutionNote = 'Posted today after review';
      await this.repo.save(entry);
      if (entry.kind === 'CUSTOMER' || entry.kind === 'ACCOUNT_OPEN') {
        await this.releaseWaiting(entry, bankId, branchId, user, lang, false);
      }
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
