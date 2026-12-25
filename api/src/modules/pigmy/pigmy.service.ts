import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { UserEntity } from '../users/entities/user.entity';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import { CodedBadRequestException, CodedForbiddenException, CodedNotFoundException } from '../../common/utils/coded-exception.util';
import { BusinessClock, parseDateOnly } from '../../common/business-date/business-clock';
import { AccountsService } from '../accounting/accounts.service';
import { AccountEntity, AccountStatus, AccountType } from '../accounting/entities/account.entity';
import { TransactionChannel } from '../accounting/entities/transaction.entity';
import { PigmyCollectionEntity } from './entities/pigmy-collection.entity';
import { deploymentMode } from '../deployment/deployment.config';
import { RealtimeGateway } from '../../common/realtime/realtime.gateway';
import { CollectPigmyDto, PigmyAccountsQuery, PigmyCollectionsQuery } from './dto/pigmy.dto';

/**
 * Door-step pigmy collection, used by the Pigmy mobile app.
 *
 * A collection is posted exactly like a counter deposit (AccountsService
 * .postTransaction, channel BRANCH = cash into Cash in Hand), so the
 * passbook, the ledger's Pigmy Deposit head, the agent commission and the
 * bank's own SMS/WhatsApp settings all apply unchanged. This service adds
 * who collected it, the phone's id for it (a resend never posts twice), and
 * the lists the app needs.
 */
@Injectable()
export class PigmyService {
  private readonly logger = new Logger(PigmyService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly accounts: AccountsService,
    private readonly realtime: RealtimeGateway,
  ) {}

  /** Branch staff always get their own branch; bank-level users must name one. */
  private branchFor(user: UserEntity, bankId: string, requested?: string | null): string {
    TenantScope.assertBankAccess(user, bankId, "this bank's pigmy accounts");
    const branchId = TenantScope.resolveBranchScope(user, requested ?? null);
    if (!branchId) {
      throw new CodedBadRequestException('PIGMY.BRANCH_REQUIRED', 'Choose the branch whose pigmy collections you want.');
    }
    TenantScope.assertBranchAccess(user, bankId, branchId, "this branch's pigmy accounts");
    return branchId;
  }

  /** [start, end) of a working day as instants (local midnight to local midnight). */
  private dayBounds(date?: string): { date: string; start: Date; end: Date } {
    const d = date ?? BusinessClock.today();
    const start = parseDateOnly(d);
    if (!start) throw new CodedBadRequestException('PIGMY.BAD_DATE', 'The date must look like 2026-12-24.');
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    return { date: d, start, end };
  }

  private nameOf(u: { firstName?: string | null; lastName?: string | null }): string {
    return [u.firstName, u.lastName].filter(Boolean).join(' ').trim();
  }

  /**
   * The app's home screen: what I collected today, the branch's total, each
   * agent's total and the last 7 days.
   */
  async summary(bankId: string, user: UserEntity, requestedBranch?: string) {
    const branchId = this.branchFor(user, bankId, requestedBranch);
    const { date, start, end } = this.dayBounds();
    const m = this.dataSource.manager;

    // Accounts, mine, and how many of each are still to visit today.
    const [counts] = await m.query(
      `SELECT COUNT(*)::int AS "accounts",
              COUNT(*) FILTER (WHERE a."agentUserId" = $3)::int AS "myAccounts",
              COUNT(*) FILTER (WHERE t."accountId" IS NULL)::int AS "pending",
              COUNT(*) FILTER (WHERE t."accountId" IS NULL AND a."agentUserId" = $3)::int AS "myPending",
              COALESCE(SUM(a."availableBalance"), 0)::float AS "held"
         FROM accounts a
         LEFT JOIN (SELECT DISTINCT "accountId" FROM pigmy_collections
                     WHERE "bankId" = $1 AND "branchId" = $2 AND "collectedAt" >= $4 AND "collectedAt" < $5) t
                ON t."accountId" = a.id
        WHERE a."bankId" = $1 AND a."branchId" = $2 AND a.deleted_at IS NULL
          AND a."accountType"::text = 'PIGMY' AND a.status::text = 'ACTIVE'`,
      [bankId, branchId, user.id, start, end],
    );
    // This month so far (1st of the month to the end of today).
    const monthStart = new Date(start.getFullYear(), start.getMonth(), 1);
    const [month] = await m.query(
      `SELECT COUNT(*)::int AS "count", COALESCE(SUM(amount), 0)::float AS "amount",
              COUNT(*) FILTER (WHERE "collectedBy" = $5)::int AS "myCount",
              COALESCE(SUM(amount) FILTER (WHERE "collectedBy" = $5), 0)::float AS "myAmount"
         FROM pigmy_collections
        WHERE "bankId" = $1 AND "branchId" = $2 AND "collectedAt" >= $3 AND "collectedAt" < $4`,
      [bankId, branchId, monthStart, end, user.id],
    );
    const agents: any[] = await m.query(
      `SELECT p."collectedBy" AS "userId", MAX(p."collectedByName") AS "name",
              COUNT(*)::int AS "count", COALESCE(SUM(p.amount), 0)::float AS "amount"
         FROM pigmy_collections p
        WHERE p."bankId" = $1 AND p."branchId" = $2 AND p."collectedAt" >= $3 AND p."collectedAt" < $4
        GROUP BY p."collectedBy" ORDER BY "amount" DESC`,
      [bankId, branchId, start, end],
    );
    const weekStart = new Date(start);
    weekStart.setDate(weekStart.getDate() - 6);
    const days: any[] = await m.query(
      `SELECT to_char(p."collectedAt", 'YYYY-MM-DD') AS "date", COUNT(*)::int AS "count",
              COALESCE(SUM(p.amount), 0)::float AS "amount"
         FROM pigmy_collections p
        WHERE p."bankId" = $1 AND p."branchId" = $2 AND p."collectedAt" >= $3 AND p."collectedAt" < $4
        GROUP BY 1`,
      [bankId, branchId, weekStart, end],
    );
    // Seven entries, oldest first, zero-filled, so the chart never skips a day.
    const byDay = new Map(days.map((d) => [d.date, d]));
    const last7 = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(weekStart);
      d.setDate(d.getDate() + i);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      return { date: key, count: byDay.get(key)?.count ?? 0, amount: byDay.get(key)?.amount ?? 0 };
    });
    // Every collector of the branch, even before their first collection of
    // the day: their customers, how many are visited, today and this month.
    const team: any[] = await m.query(
      `WITH acc AS (
         SELECT a."agentUserId" AS uid, COUNT(*)::int AS customers,
                COUNT(*) FILTER (WHERE t."accountId" IS NOT NULL)::int AS visited
           FROM accounts a
           LEFT JOIN (SELECT DISTINCT "accountId" FROM pigmy_collections
                       WHERE "bankId" = $1 AND "branchId" = $2 AND "collectedAt" >= $3 AND "collectedAt" < $4) t ON t."accountId" = a.id
          WHERE a."bankId" = $1 AND a."branchId" = $2 AND a.deleted_at IS NULL AND a."agentUserId" IS NOT NULL
            AND a."accountType"::text = 'PIGMY' AND a.status::text = 'ACTIVE'
          GROUP BY 1),
       col AS (
         SELECT "collectedBy" AS uid,
                COALESCE(SUM(amount) FILTER (WHERE "collectedAt" >= $3), 0)::float AS "todayAmount",
                COUNT(*) FILTER (WHERE "collectedAt" >= $3)::int AS "todayCount",
                COALESCE(SUM(amount), 0)::float AS "monthAmount"
           FROM pigmy_collections
          WHERE "bankId" = $1 AND "branchId" = $2 AND "collectedAt" >= $5 AND "collectedAt" < $4
          GROUP BY 1)
       SELECT u.id AS "userId", trim(concat_ws(' ', u."firstName", u."lastName")) AS name,
              COALESCE(acc.customers, 0) AS customers, COALESCE(acc.visited, 0) AS visited,
              COALESCE(col."todayCount", 0) AS "todayCount", COALESCE(col."todayAmount", 0) AS "todayAmount",
              COALESCE(col."monthAmount", 0) AS "monthAmount"
         FROM users u
         LEFT JOIN acc ON acc.uid = u.id
         LEFT JOIN col ON col.uid = u.id
        WHERE u."bankId" = $1 AND u."branchId" = $2 AND u.deleted_at IS NULL
          AND (u."isPigmyCollector" IS TRUE OR acc.uid IS NOT NULL OR col.uid IS NOT NULL)
        ORDER BY COALESCE(col."todayAmount", 0) DESC, COALESCE(acc.customers, 0) DESC, name
        LIMIT 50`,
      [bankId, branchId, start, end, monthStart],
    );
    const mine = agents.find((a) => a.userId === user.id);
    const branchCount = agents.reduce((s, a) => s + a.count, 0);
    const branchAmount = Number(agents.reduce((s, a) => s + a.amount, 0).toFixed(2));
    const [names] = await m.query(
      `SELECT b.name AS "bankName", br.name AS "branchName" FROM branches br JOIN banks b ON b.id = br."bankId" WHERE br.id = $1`,
      [branchId],
    );

    return {
      success: true,
      data: {
        date,
        branchId,
        bankName: names?.bankName ?? null,
        branchName: names?.branchName ?? null,
        // 'on-premise' = the server is in the bank's office: the app tells
        // agents to sync on the office network instead of "check mobile data".
        deployment: deploymentMode(),
        me: {
          count: mine?.count ?? 0, amount: mine?.amount ?? 0, pending: counts?.myPending ?? 0,
          monthCount: month?.myCount ?? 0, monthAmount: month?.myAmount ?? 0,
        },
        branch: {
          count: branchCount, amount: branchAmount, accounts: counts?.accounts ?? 0, myAccounts: counts?.myAccounts ?? 0,
          pending: counts?.pending ?? 0, held: counts?.held ?? 0,
          monthCount: month?.count ?? 0, monthAmount: month?.amount ?? 0,
        },
        agents,
        team,
        last7,
      },
    };
  }

  /**
   * Every active pigmy member of the branch in one light list, for the phone
   * to keep so an agent can find and collect from anyone without signal
   * (like the member list loaded into a pigmy machine each morning). Only
   * what the list and the collect sheet need; at most 5000 rows.
   */
  async offlineMembers(bankId: string, user: UserEntity, requestedBranch?: string) {
    const branchId = this.branchFor(user, bankId, requestedBranch);
    const { start, end } = this.dayBounds();
    const rows: any[] = await this.dataSource.manager.query(
      `SELECT a.id AS "accountId", a."accountNumber", a."availableBalance"::float AS "balance",
              a."agentUserId", c."firstName", c."lastName", c."phoneNumber",
              COALESCE(t.amt, 0) AS "collectedToday", COALESCE(t.cnt, 0) AS "collectionsToday",
              NULLIF(TRIM(CONCAT(ag."firstName", ' ', ag."lastName")), '') AS "agentName"
         FROM accounts a
         JOIN customers c ON c.id = a."customerId"
         LEFT JOIN users ag ON ag.id = a."agentUserId"
         LEFT JOIN (SELECT "accountId", SUM(amount)::float AS amt, COUNT(*)::int AS cnt
                      FROM pigmy_collections
                     WHERE "bankId" = $1 AND "branchId" = $2 AND "collectedAt" >= $3 AND "collectedAt" < $4
                     GROUP BY "accountId") t ON t."accountId" = a.id
        WHERE a."bankId" = $1 AND a."branchId" = $2 AND a.deleted_at IS NULL
          AND a."accountType"::text = 'PIGMY' AND a.status::text = 'ACTIVE'
        ORDER BY (t.cnt IS NOT NULL), a."accountNumber" DESC
        LIMIT 5000`,
      [bankId, branchId, start, end],
    );
    return {
      success: true,
      data: {
        savedAt: new Date().toISOString(),
        items: rows.map((r) => ({
          accountId: r.accountId, accountNumber: r.accountNumber, balance: r.balance,
          customerName: this.nameOf(r), phoneNumber: r.phoneNumber,
          collectedToday: r.collectedToday, collectionsToday: r.collectionsToday,
          assignedToMe: r.agentUserId === user.id,
          agentUserId: r.agentUserId ?? null, agentName: r.agentName ?? null,
        })),
      },
    };
  }

  /**
   * The branch's active pigmy accounts, for the search screen. Members not
   * yet collected today come first (the agent's to-do), then the rest; in
   * each part the most recently collected on top, then the newest accounts.
   * One query with two grouped joins, not a subquery per row.
   */
  async listAccounts(bankId: string, user: UserEntity, query: PigmyAccountsQuery, requestedBranch?: string) {
    const branchId = this.branchFor(user, bankId, requestedBranch);
    const { start, end } = this.dayBounds();
    const limit = query.limit ?? 20;
    const offset = query.offset ?? 0;
    const params: any[] = [bankId, branchId, start, end];
    let where = `a."bankId" = $1 AND a."branchId" = $2 AND a.deleted_at IS NULL
                 AND a."accountType"::text = 'PIGMY' AND a.status::text = 'ACTIVE'`;
    if (query.mine) { params.push(user.id); where += ` AND a."agentUserId" = $${params.length}`; }
    if (query.status === 'PENDING') where += ` AND t.cnt IS NULL`;
    if (query.status === 'COLLECTED') where += ` AND t.cnt IS NOT NULL`;
    const term = query.search?.trim();
    if (term) {
      params.push(`%${term.replace(/[%_\\]/g, '\\$&')}%`);
      const p = `$${params.length}`;
      where += ` AND (c."firstName" ILIKE ${p} OR c."lastName" ILIKE ${p}
                  OR (c."firstName" || ' ' || COALESCE(c."lastName", '')) ILIKE ${p}
                  OR c."customerNumber" ILIKE ${p} OR c."phoneNumber" ILIKE ${p} OR a."accountNumber" ILIKE ${p})`;
    }
    const from = `FROM accounts a
         JOIN customers c ON c.id = a."customerId"
         LEFT JOIN users ag ON ag.id = a."agentUserId"
         LEFT JOIN (SELECT "accountId", SUM(amount)::float AS amt, COUNT(*)::int AS cnt
                      FROM pigmy_collections
                     WHERE "bankId" = $1 AND "branchId" = $2 AND "collectedAt" >= $3 AND "collectedAt" < $4
                     GROUP BY "accountId") t ON t."accountId" = a.id
         LEFT JOIN (SELECT "accountId", MAX("collectedAt") AS last
                      FROM pigmy_collections WHERE "bankId" = $1 AND "branchId" = $2
                     GROUP BY "accountId") l ON l."accountId" = a.id
        WHERE ${where}`;
    const m = this.dataSource.manager;
    const [{ total }] = await m.query(`SELECT COUNT(*)::int AS total ${from}`, params);
    const rows: any[] = await m.query(
      `SELECT a.id AS "accountId", a."accountNumber", a."availableBalance"::float AS "balance",
              a."agentUserId", c.id AS "customerId", c."customerNumber", c."firstName", c."lastName",
              c."phoneNumber", COALESCE(t.amt, 0) AS "collectedToday", COALESCE(t.cnt, 0) AS "collectionsToday",
              l.last AS "lastCollectedAt",
              NULLIF(TRIM(CONCAT(ag."firstName", ' ', ag."lastName")), '') AS "agentName"
         ${from}
        ORDER BY (t.cnt IS NOT NULL), l.last DESC NULLS LAST, a."openedAt" DESC NULLS LAST, a."accountNumber" DESC
        LIMIT ${limit} OFFSET ${offset}`,
      params,
    );
    return {
      success: true,
      data: {
        items: rows.map((r) => ({
          ...r,
          customerName: this.nameOf(r),
          assignedToMe: r.agentUserId === user.id,
        })),
        total,
        limit,
        offset,
      },
    };
  }

  /**
   * One member, for the app's member page: who they are, the pigmy account,
   * the money held, and what was collected today / this month / in all.
   * Only the agent's own branch.
   */
  async member(bankId: string, user: UserEntity, accountId: string) {
    TenantScope.assertBankAccess(user, bankId, "this bank's pigmy accounts");
    const m = this.dataSource.manager;
    const [r] = await m.query(
      `SELECT a.id AS "accountId", a."accountNumber", a."branchId", a."availableBalance"::float AS "balance",
              a."currentBalance"::float AS "currentBalance", a."interestRate"::float AS "interestRate",
              a."openedAt", a.created_at AS "createdAt", a."maturityDate", a."tenureMonths", a.status::text AS status,
              a."nomineeName", a."agentUserId",
              p."productName", p."productCode",
              TRIM(COALESCE(ag."firstName", '') || ' ' || COALESCE(ag."lastName", '')) AS "agentName",
              c.id AS "customerId", c."customerNumber", c.title, c."firstName", c."middleName", c."lastName",
              c."phoneNumber", c."alternatePhoneNumber", c.email, c.gender, c."dateOfBirth", c.occupation,
              c."addressLine1", c."addressLine2", c.village, c.taluk, c.city, c.state, c."pinCode", c."kycStatus"::text AS "kycStatus"
         FROM accounts a
         JOIN customers c ON c.id = a."customerId"
         LEFT JOIN account_products p ON p.id = a."productId"
         LEFT JOIN users ag ON ag.id = a."agentUserId"
        WHERE a.id = $1 AND a."bankId" = $2 AND a.deleted_at IS NULL AND a."accountType"::text = 'PIGMY'`,
      [accountId, bankId],
    );
    if (!r) throw new CodedNotFoundException('PIGMY.ACCOUNT_NOT_FOUND', 'This pigmy account was not found.');
    this.branchFor(user, bankId, r.branchId);

    const { start, end } = this.dayBounds();
    const monthStart = new Date(start.getFullYear(), start.getMonth(), 1);
    const [stats] = await m.query(
      `SELECT COUNT(*)::int AS "count", COALESCE(SUM(amount), 0)::float AS "amount",
              COUNT(*) FILTER (WHERE "collectedAt" >= $3)::int AS "monthCount",
              COALESCE(SUM(amount) FILTER (WHERE "collectedAt" >= $3), 0)::float AS "monthAmount",
              COUNT(DISTINCT date_trunc('day', "collectedAt")) FILTER (WHERE "collectedAt" >= $3)::int AS "monthDays",
              COUNT(*) FILTER (WHERE "collectedAt" >= $4 AND "collectedAt" < $5)::int AS "todayCount",
              COALESCE(SUM(amount) FILTER (WHERE "collectedAt" >= $4 AND "collectedAt" < $5), 0)::float AS "todayAmount",
              MAX("collectedAt") AS "lastCollectedAt"
         FROM pigmy_collections WHERE "accountId" = $1 AND "bankId" = $2`,
      [accountId, bankId, monthStart, start, end],
    );
    const address = [r.addressLine1, r.addressLine2, r.village, r.taluk, r.city, r.state, r.pinCode].filter((x) => x && String(x).trim()).join(', ');
    return {
      success: true,
      data: {
        account: {
          accountId: r.accountId, accountNumber: r.accountNumber, balance: r.balance, currentBalance: r.currentBalance,
          interestRate: r.interestRate, openedAt: r.openedAt ?? r.createdAt, maturityDate: r.maturityDate,
          tenureMonths: r.tenureMonths, status: r.status, nomineeName: r.nomineeName,
          productName: r.productName, productCode: r.productCode,
          agentName: r.agentName || null, agentUserId: r.agentUserId ?? null, assignedToMe: r.agentUserId === user.id,
          // Whoever may edit accounts (a branch manager, usually) can move the
          // member to another agent from the app; the server checks it again.
          canChangeAgent: (user as any).role?.permissions?.accounting?.editConfig === true,
        },
        customer: {
          customerId: r.customerId, customerNumber: r.customerNumber,
          name: [r.title, r.firstName, r.middleName, r.lastName].filter(Boolean).join(' ').trim(),
          phoneNumber: r.phoneNumber, alternatePhoneNumber: r.alternatePhoneNumber, email: r.email,
          gender: r.gender, dateOfBirth: r.dateOfBirth, occupation: r.occupation, address: address || null, kycStatus: r.kycStatus,
        },
        stats: stats ?? null,
      },
    };
  }

  /** Take one collection: posts the deposit and records who collected it. A resend returns the first receipt. */
  async collect(bankId: string, user: UserEntity, dto: CollectPigmyDto) {
    // Door collections are for pigmy collectors (and managers, who look
    // after them). Counter deposits by other staff go through the counter.
    if (user.isPigmyCollector !== true && (user as any).role?.permissions?.accounting?.editConfig !== true) {
      throw new CodedBadRequestException('PIGMY.NOT_COLLECTOR', 'Only staff marked as pigmy collectors can take collections in the app.');
    }
    if (TenantScope.isPlatformUser(user)) {
      throw new CodedForbiddenException('PIGMY.PLATFORM_READ_ONLY', 'Platform users can view pigmy collections but cannot take them.');
    }
    TenantScope.assertBankAccess(user, bankId, "this bank's pigmy accounts");
    const repo = this.dataSource.getRepository(PigmyCollectionEntity);

    // A phone on a weak signal can send the same collection several times at
    // once. One lock per collection id (held to the end of this request's
    // transaction) makes the copies wait for the first; they then find it
    // below and get its receipt, instead of a duplicate-key error.
    await this.dataSource.manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`pigmy:${bankId}:${dto.clientRef}`]);
    const existing = await repo.findOne({ where: { bankId, clientRef: dto.clientRef } });
    if (existing) {
      if (existing.accountId !== dto.accountId || Number(existing.amount) !== Number(dto.amount)) {
        throw new CodedBadRequestException('PIGMY.CLIENT_REF_REUSED', 'This collection id was already used for a different collection.');
      }
      return { success: true, data: { ...(await this.receipt(bankId, user, existing.id)).data, duplicate: true } };
    }

    const account = await this.dataSource.getRepository(AccountEntity).findOne({ where: { id: dto.accountId, bankId } });
    if (!account) throw new CodedNotFoundException('PIGMY.ACCOUNT_NOT_FOUND', 'This pigmy account was not found.');
    if (account.accountType !== AccountType.PIGMY) {
      throw new CodedBadRequestException('PIGMY.NOT_PIGMY', 'This account is not a pigmy account.');
    }
    if (account.status !== AccountStatus.ACTIVE) {
      throw new CodedBadRequestException('PIGMY.ACCOUNT_NOT_ACTIVE', 'This pigmy account is not active, so it cannot take money.');
    }
    // Branch staff collect only for their own branch's members.
    this.branchFor(user, bankId, account.branchId);

    // A phone that was offline sends when the money was really taken; never a future time.
    const now = new Date();
    let collectedAt = dto.collectedAt ? new Date(dto.collectedAt) : now;
    if (collectedAt > now) collectedAt = now;

    const note = ['Pigmy collection', dto.note?.trim()].filter(Boolean).join(': ').slice(0, 255);
    const txn = await this.accounts.postTransaction(
      bankId, account.branchId, account.customerId, account.id,
      { type: 'CREDIT', amount: Number(dto.amount), channel: TransactionChannel.BRANCH, note, reference: `PIGMY-${dto.clientRef}`.slice(0, 100) },
      user,
    );
    const row = await repo.save(repo.create({
      bankId,
      branchId: account.branchId,
      accountId: account.id,
      customerId: account.customerId,
      transactionId: txn.id,
      amount: Number(dto.amount).toFixed(2),
      clientRef: dto.clientRef,
      collectedAt,
      collectedBy: user.id,
      collectedByName: this.nameOf(user) || null,
      note: dto.note?.trim() || null,
    }));
    // Tell every open screen of this branch (web dashboards, the account page,
    // other agents' phones) that the account changed - the same event a
    // counter deposit sends - so figures update without a refresh.
    this.realtime.broadcast({
      resource: 'transactions', action: 'created', entityId: account.id,
      bankId, branchId: account.branchId, timestamp: new Date().toISOString(),
    });
    return { success: true, data: { ...(await this.receipt(bankId, user, row.id)).data, duplicate: false } };
  }

  /**
   * Staff of the branch who can be a pigmy account's collecting agent:
   * active, and their role can take collections (accounting: create). The
   * same rule AccountsService applies when an agent is saved.
   */
  async agents(bankId: string, user: UserEntity, requestedBranch?: string) {
    const branchId = this.branchFor(user, bankId, requestedBranch);
    const rows: any[] = await this.dataSource.manager.query(
      `SELECT u.id, u."firstName", u."lastName", u.username, u.email, r.name AS "roleName"
         FROM users u
         JOIN roles r ON r.id = u."roleId"
        WHERE u."bankId" = $1 AND u."branchId" = $2 AND u."isActive" = true AND u.deleted_at IS NULL
          AND u."isPigmyCollector" = true
          AND (r.permissions -> 'accounting' ->> 'create') = 'true'
        ORDER BY u."firstName", u."lastName"`,
      [bankId, branchId],
    );
    return {
      success: true,
      data: rows.map((r) => ({ id: r.id, name: this.nameOf(r) || r.username || r.email, username: r.username, roleName: r.roleName })),
    };
  }

  /**
   * from..to (both included) as [start, end) instants. At most a year, so a
   * mistyped range cannot scan the whole table.
   */
  private rangeBounds(from: string, to?: string): { start: Date; end: Date } {
    const { start } = this.dayBounds(from);
    const { end } = this.dayBounds(to ?? from);
    if (end <= start) throw new CodedBadRequestException('PIGMY.BAD_RANGE', 'The end date must be on or after the start date.');
    if (end.getTime() - start.getTime() > 367 * 86400000)
      throw new CodedBadRequestException('PIGMY.RANGE_TOO_LONG', 'Pick a range of one year or less.');
    return { start, end };
  }

  /**
   * Collections newest first, paged: for one day (default today), a range
   * (from/to) or one account; optionally only mine / one agent / a member
   * search. The first page of a day or range also carries the branch's split
   * by agent for that period.
   */
  async list(bankId: string, user: UserEntity, query: PigmyCollectionsQuery, requestedBranch?: string) {
    const branchId = this.branchFor(user, bankId, requestedBranch);
    const limit = query.limit ?? 20;
    const offset = query.offset ?? 0;
    const params: any[] = [bankId, branchId];
    let where = `p."bankId" = $1 AND p."branchId" = $2`;
    let period: { start: Date; end: Date } | undefined;
    if (query.accountId) {
      params.push(query.accountId); where += ` AND p."accountId" = $${params.length}`;
    } else {
      period = query.from || query.to ? this.rangeBounds(query.from ?? query.to!, query.to) : this.dayBounds(query.date);
      params.push(period.start, period.end); where += ` AND p."collectedAt" >= $${params.length - 1} AND p."collectedAt" < $${params.length}`;
    }
    if (query.mine) { params.push(user.id); where += ` AND p."collectedBy" = $${params.length}`; }
    else if (query.agentId) { params.push(query.agentId); where += ` AND p."collectedBy" = $${params.length}`; }
    const term = query.search?.trim();
    if (term) {
      params.push(`%${term.replace(/[%_\\]/g, '\\$&')}%`);
      const s = `$${params.length}`;
      where += ` AND (c."firstName" ILIKE ${s} OR c."lastName" ILIKE ${s}
                  OR (c."firstName" || ' ' || COALESCE(c."lastName", '')) ILIKE ${s}
                  OR c."customerNumber" ILIKE ${s} OR c."phoneNumber" ILIKE ${s} OR a."accountNumber" ILIKE ${s})`;
    }
    const from = `FROM pigmy_collections p
         JOIN accounts a ON a.id = p."accountId"
         JOIN customers c ON c.id = p."customerId"
        WHERE ${where}`;
    const m = this.dataSource.manager;
    const [{ total, amount }] = await m.query(
      `SELECT COUNT(*)::int AS total, COALESCE(SUM(p.amount), 0)::float AS amount ${from}`, params);
    const rows: any[] = await m.query(
      `SELECT p.id, p.amount::float AS amount, p."collectedAt", p."collectedBy", p."collectedByName", p.note,
              a."accountNumber", c."firstName", c."lastName", c."customerNumber",
              (SELECT t."transactionNumber" FROM transactions t WHERE t.id = p."transactionId") AS "transactionNumber"
         ${from}
        ORDER BY p."collectedAt" DESC, p.id DESC
        LIMIT ${limit} OFFSET ${offset}`,
      params,
    );
    // The period's split by agent for the whole branch (first page only, so
    // paging through a long list does not repeat it).
    let agents: any[] | undefined;
    let branchTotal: { count: number; amount: number } | undefined;
    if (period && offset === 0) {
      const { start, end } = period;
      const rows2: any[] = await m.query(
        `SELECT p."collectedBy" AS "userId", MAX(p."collectedByName") AS "name",
                COUNT(*)::int AS "count", COALESCE(SUM(p.amount), 0)::float AS "amount"
           FROM pigmy_collections p
          WHERE p."bankId" = $1 AND p."branchId" = $2 AND p."collectedAt" >= $3 AND p."collectedAt" < $4
          GROUP BY p."collectedBy" ORDER BY "amount" DESC`,
        [bankId, branchId, start, end],
      );
      agents = rows2;
      branchTotal = {
        count: rows2.reduce((s, a) => s + a.count, 0),
        amount: Number(rows2.reduce((s, a) => s + a.amount, 0).toFixed(2)),
      };
    }
    return {
      success: true,
      data: { items: rows.map((r) => ({ ...r, customerName: this.nameOf(r) })), total, amount, limit, offset, agents, branch: branchTotal },
    };
  }

  /** Everything the printed/shared receipt shows. */
  async receipt(bankId: string, user: UserEntity, id: string) {
    TenantScope.assertBankAccess(user, bankId, "this bank's pigmy accounts");
    const [r] = await this.dataSource.manager.query(
      `SELECT p.id, p.amount::float AS amount, p."collectedAt", p."collectedByName", p.note, p."branchId",
              a.id AS "accountId", a."accountNumber", a."availableBalance"::float AS "balanceNow",
              t."transactionNumber", t."runningBalanceSnapshot"::float AS "balanceAfter",
              c."firstName", c."lastName", c."customerNumber", c."phoneNumber",
              b.name AS "bankName", br.name AS "branchName"
         FROM pigmy_collections p
         JOIN accounts a ON a.id = p."accountId"
         JOIN customers c ON c.id = p."customerId"
         JOIN transactions t ON t.id = p."transactionId"
         JOIN banks b ON b.id = p."bankId"
         JOIN branches br ON br.id = p."branchId"
        WHERE p.id = $1 AND p."bankId" = $2`,
      [id, bankId],
    );
    if (!r) throw new CodedNotFoundException('PIGMY.COLLECTION_NOT_FOUND', 'This collection was not found.');
    TenantScope.assertBranchAccess(user, bankId, r.branchId, "this branch's pigmy accounts");
    return { success: true, data: { ...r, customerName: this.nameOf(r) } };
  }
}
