import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository, IsNull, EntityManager } from 'typeorm';
import { runInTransaction } from 'typeorm-transactional';
import {
  CodedBadRequestException,
  CodedNotFoundException,
  CodedConflictException,
} from '../../common/utils/coded-exception.util';
import { UserEntity } from '../users/entities/user.entity';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import { AccountEntity } from '../accounting/entities/account.entity';
import { GlGroupEntity, GlGroupType } from './entities/gl-group.entity';
import { GlAccountEntity, GlAccountKind } from './entities/gl-account.entity';
import { productsWithOwnHead, scopeAccountsToHead } from './control-head-scope.util';
import { JournalEntryEntity, JournalSource, VoucherType } from './entities/journal-entry.entity';
import { JournalService } from './journal.service';
import { JournalLineEntity } from './entities/journal-line.entity';
import { SEED_GROUPS, SEED_ACCOUNTS, CODE_BANDS } from './chart-of-accounts.const';
import { GlCatalogueGroupEntity } from './entities/gl-catalogue-group.entity';
import { GlCatalogueHeadEntity } from './entities/gl-catalogue-head.entity';
import { GlCatalogueAdoptionEntity } from './entities/gl-catalogue-adoption.entity';
import { GlCatalogueService } from './gl-catalogue.service';

import { BusinessClock } from '../../common/business-date/business-clock';
/**
 * The chart of accounts, and the reports read off it.
 *
 * Every statement here is a VIEW over the journal, never a separately
 * maintained document. That is the property that makes the legacy system's
 * four reports agree with each other, and losing it is how a bank ends up
 * with a Day Book that says one thing and a Balance Sheet that says another.
 */
@Injectable()
export class GeneralLedgerService {
  private readonly logger = new Logger(GeneralLedgerService.name);

  constructor(
    @InjectRepository(GlGroupEntity)
    private readonly groupRepo: Repository<GlGroupEntity>,
    @InjectRepository(GlAccountEntity)
    private readonly accountRepo: Repository<GlAccountEntity>,
    @InjectRepository(JournalEntryEntity)
    private readonly entryRepo: Repository<JournalEntryEntity>,
    @InjectRepository(JournalLineEntity)
    private readonly lineRepo: Repository<JournalLineEntity>,
    private readonly dataSource: DataSource,
    private readonly journal: JournalService,
    private readonly catalogue: GlCatalogueService,
  ) {}

  // ══════════════ Chart of accounts ══════════════

  /**
   * Provision a bank's opening chart. Idempotent by (bank, group type, code)
   * and (bank, head code), so re-running after we add heads to the seed tops
   * a bank up rather than duplicating or wiping what they have renamed.
   */
  async setupChart(bankId: string, user: UserEntity) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");
    return this.topUpChart(bankId, user);
  }

  /**
   * The top-up itself, without the permission gate.
   *
   * Insert-only: every group and head whose code already exists is skipped,
   * so a bank that has renamed a head or added its own keeps them exactly as
   * they are. That is what makes it safe to call from paths other than the
   * explicit setup action — see postOpeningBalances(), which self-heals a
   * chart that predates a head the standard chart has since grown rather
   * than telling a branch manager to run a routine they cannot run.
   *
   * The caller is responsible for the access check.
   */
  /**
   * The platform's chart, as rows rather than as a constant.
   *
   * Falls back to the compiled-in constant when the catalogue table is empty,
   * which is the state of a database that has been migrated but not yet
   * seeded. Without the fallback, onboarding a bank in that window would
   * silently produce a bank with no chart at all -- the failure would show up
   * days later as a ledger that cannot post, with nothing pointing at the
   * cause. A chart is not optional, so there is always one to hand.
   */
  private async catalogueChart(mgr: EntityManager) {
    const groups = await mgr.find(GlCatalogueGroupEntity, {
      where: { isActive: true },
      order: { type: 'ASC', displayOrder: 'ASC' },
    });
    const heads = await mgr.find(GlCatalogueHeadEntity, {
      where: { isActive: true },
      order: { code: 'ASC' },
    });
    if (!groups.length || !heads.length) {
      this.logger.warn(
        '[LEDGER_SETUP] GL catalogue is empty - falling back to the compiled-in chart. Run `npm run seed`.',
      );
      return {
        groups: SEED_GROUPS.map((g) => ({
          type: g.type, code: g.code, displayOrder: g.displayOrder,
          names: (g.nameKn ? { en: g.nameEn, kn: g.nameKn } : { en: g.nameEn }) as Record<string, string>,
        })),
        heads: SEED_ACCOUNTS.map((a) => ({
          groupType: a.groupType, groupCode: a.groupCode, code: a.code,
          kind: a.kind, controlAccountType: a.controlAccountType ?? null,
          systemKey: a.systemKey ?? null,
          names: (a.nameKn ? { en: a.nameEn, kn: a.nameKn } : { en: a.nameEn }) as Record<string, string>,
        })),
        fromCatalogue: false,
      };
    }
    return {
      groups: groups.map((g) => ({
        type: g.type, code: g.code, displayOrder: g.displayOrder, names: g.names,
      })),
      heads: heads.map((h) => ({
        groupType: h.groupType, groupCode: h.groupCode, code: h.code,
        kind: h.kind, controlAccountType: h.controlAccountType,
        systemKey: h.systemKey, names: h.names,
      })),
      fromCatalogue: true,
    };
  }

  /**
   * Keep the flat name columns in step with the language map.
   *
   * `names` is the source of truth; `nameEn`/`nameKn` are mirrors the
   * reporting layer groups on. Every write of a chart row goes through here
   * so the two can never drift -- see GlAccountEntity.names.
   */
  private syncNames<T extends { names?: Record<string, string>; nameEn?: string; nameKn?: string | null }>(
    row: T,
    names: Record<string, string> | undefined,
  ): T {
    const map = { ...(row.names ?? {}) };
    for (const [lang, value] of Object.entries(names ?? {})) {
      const t = (value ?? '').trim();
      if (t) map[lang] = t; else delete map[lang];
    }
    row.names = map;
    if (map['en']) row.nameEn = map['en'];
    row.nameKn = map['kn'] ?? null;
    return row;
  }

  private async topUpChart(bankId: string, user: UserEntity) {
    // runInTransaction(), never dataSource.transaction(): the latter takes a
    // fresh connection with no app.current_bank_id set on it, so every insert
    // below fails this bank's own RLS policy. This joins the ambient
    // per-request transaction that already carries the tenant context.
    return runInTransaction(async () => {
      const mgr = this.dataSource.manager;
      const chart = await this.catalogueChart(mgr);
      const existingGroups = await mgr.find(GlGroupEntity, { where: { bankId } });
      const groupKey = (t: string, c: number) => `${t}:${c}`;
      const groupMap = new Map(existingGroups.map((g) => [groupKey(g.type, g.code), g]));

      let groupsCreated = 0;
      for (const g of chart.groups) {
        if (groupMap.has(groupKey(g.type, g.code))) continue;
        const saved = await mgr.save(
          mgr.create(GlGroupEntity, this.syncNames({
            bankId, type: g.type, code: g.code,
            displayOrder: g.displayOrder,
            // Where this heading came from, so a later catalogue translation
            // can reach it without touching one the bank invented.
            catalogueCode: chart.fromCatalogue ? g.code : null,
            isSystem: true, isActive: true,
            createdBy: user.id, updatedBy: user.id,
          } as any, g.names)),
        );
        groupMap.set(groupKey(g.type, g.code), saved);
        groupsCreated++;
      }

      const existingAccounts = await mgr.find(GlAccountEntity, { where: { bankId } });
      const byCode = new Map(existingAccounts.map((a) => [a.code, a]));

      let accountsCreated = 0;
      for (const a of chart.heads) {
        if (byCode.has(a.code)) continue;
        const group = groupMap.get(groupKey(a.groupType, a.groupCode));
        if (!group) continue;
        await mgr.save(
          mgr.create(GlAccountEntity, this.syncNames({
            bankId, groupId: group.id, code: a.code,
            kind: a.kind ?? GlAccountKind.STANDARD,
            controlAccountType: a.controlAccountType ?? null,
            systemKey: a.systemKey ?? null,
            catalogueCode: chart.fromCatalogue ? a.code : null,
            isSystem: true, isActive: true,
            createdBy: user.id, updatedBy: user.id,
          } as any, a.names)),
        );
        accountsCreated++;
        // Record it platform-side, in the one moment both sides are in view:
        // this runs in the BANK's context, so it can see its own new head,
        // and the adoption table is Tier D so it can be written from here.
        // Without this the catalogue screen cannot count adoptions at all —
        // see GlCatalogueAdoptionEntity.
        if (chart.fromCatalogue) {
          await mgr.query(
            `INSERT INTO "gl_catalogue_adoptions" ("catalogue_code", "bank_id")
             VALUES ($1, $2) ON CONFLICT ("catalogue_code", "bank_id") DO NOTHING`,
            [a.code, bankId],
          );
        }
      }

      this.logger.log(
        `[LEDGER_SETUP] bank ${bankId}: +${groupsCreated} groups, +${accountsCreated} heads (by ${user.email})`,
      );
      return {
        success: true,
        groupsCreated,
        accountsCreated,
        totalGroups: groupMap.size,
        totalAccounts: existingAccounts.length + accountsCreated,
      };
    });
  }

  /**
   * Load a bank's own chart of accounts from a list.
   *
   * Reports before it writes: with dryRun (the default) nothing is saved and
   * the caller gets the same verdict per row that a real run would produce.
   * The write itself is one transaction — a chart is never half-loaded.
   */
  async importChart(
    bankId: string,
    user: UserEntity,
    rows: Array<{ code: number; nameEn: string; nameKn?: string; groupType: string; groupCode?: number }>,
    opts: { dryRun?: boolean; renameExisting?: boolean } = {},
  ) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");

    const groups = await this.groupRepo.find({ where: { bankId, deletedAt: IsNull() } });
    const existing = await this.accountRepo.find({ where: { bankId, deletedAt: IsNull() } });
    const byCode = new Map(existing.map((a) => [a.code, a]));

    // Which heads already carry postings — those may be renamed only with
    // eyes open, and never renumbered.
    const posted = new Set(
      (await this.lineRepo
        .createQueryBuilder('l')
        .select('DISTINCT l."glAccountId"', 'id')
        .where('l."bankId" = :bankId', { bankId })
        .andWhere('l.deleted_at IS NULL')
        .getRawMany<{ id: string }>()).map((r) => r.id),
    );

    type Verdict = 'create' | 'rename' | 'unchanged' | 'skipped' | 'refused';
    const report: Array<{ code: number; nameEn: string; verdict: Verdict; reason?: string }> = [];
    const toCreate: Array<{ row: any; group: GlGroupEntity }> = [];
    const toRename: Array<{ head: GlAccountEntity; nameEn: string; nameKn?: string }> = [];
    const seen = new Set<number>();

    for (const row of rows) {
      const code = Number(row.code);
      if (seen.has(code)) {
        report.push({ code, nameEn: row.nameEn, verdict: 'refused', reason: 'This code appears twice in the list.' });
        continue;
      }
      seen.add(code);

      const type = String(row.groupType || '').toUpperCase() as GlGroupType;
      if (!Object.values(GlGroupType).includes(type)) {
        report.push({
          code, nameEn: row.nameEn, verdict: 'refused',
          reason: `"${row.groupType}" is not one of ${Object.values(GlGroupType).join(', ')}.`,
        });
        continue;
      }

      const group = row.groupCode != null
        ? groups.find((g) => g.type === type && g.code === Number(row.groupCode))
        : groups.find((g) => g.type === type);
      if (!group) {
        report.push({
          code, nameEn: row.nameEn, verdict: 'refused',
          reason: row.groupCode != null
            ? `No ${type} group numbered ${row.groupCode} in this chart.`
            : `This chart has no ${type} group to file it under.`,
        });
        continue;
      }

      const clash = byCode.get(code);
      if (!clash) {
        toCreate.push({ row: { ...row, code }, group });
        report.push({ code, nameEn: row.nameEn, verdict: 'create' });
        continue;
      }
      if (clash.nameEn.trim().toLowerCase() === String(row.nameEn).trim().toLowerCase()) {
        report.push({ code, nameEn: row.nameEn, verdict: 'unchanged' });
        continue;
      }
      if (!opts.renameExisting) {
        report.push({
          code, nameEn: row.nameEn, verdict: 'skipped',
          reason: `Code ${code} is already "${clash.nameEn}" here.`,
        });
        continue;
      }
      if (posted.has(clash.id)) {
        report.push({
          code, nameEn: row.nameEn, verdict: 'refused',
          reason: `"${clash.nameEn}" already carries postings, so it cannot be renamed to something else.`,
        });
        continue;
      }
      toRename.push({ head: clash, nameEn: row.nameEn, nameKn: row.nameKn });
      report.push({ code, nameEn: row.nameEn, verdict: 'rename', reason: `Was "${clash.nameEn}".` });
    }

    const summary = {
      create: report.filter((r) => r.verdict === 'create').length,
      rename: report.filter((r) => r.verdict === 'rename').length,
      unchanged: report.filter((r) => r.verdict === 'unchanged').length,
      skipped: report.filter((r) => r.verdict === 'skipped').length,
      refused: report.filter((r) => r.verdict === 'refused').length,
    };

    if (opts.dryRun !== false) {
      return { success: true, dryRun: true, summary, report };
    }

    // One transaction: a chart is never half-loaded.
    await runInTransaction(async () => {
      const mgr = this.dataSource.manager;
      for (const { row, group } of toCreate) {
        await mgr.save(mgr.create(GlAccountEntity, {
          bankId, groupId: group.id, code: row.code,
          nameEn: row.nameEn, nameKn: row.nameKn ?? row.nameEn,
          kind: GlAccountKind.STANDARD,
          // Imported heads are the bank's own, never system heads: nothing
          // resolves to them by key, and they stay fully editable.
          isSystem: false, isActive: true,
          createdBy: user.id, updatedBy: user.id,
        }));
      }
      for (const r of toRename) {
        r.head.nameEn = r.nameEn;
        if (r.nameKn) r.head.nameKn = r.nameKn;
        r.head.updatedBy = user.id;
        await mgr.save(r.head);
      }
    });

    this.logger.log(
      `[LEDGER_CHART_IMPORT] bank ${bankId}: +${summary.create} created, ${summary.rename} renamed (by ${user.email})`,
    );
    return { success: true, dryRun: false, summary, report };
  }

  /** The branch's own name, for the heading a branch user reads. */
  async branchName(bankId: string, branchId: string): Promise<string | null> {
    const row = await this.dataSource.query(
      `SELECT name FROM branches WHERE id = $1 AND "bankId" = $2 AND deleted_at IS NULL`,
      [branchId, bankId],
    );
    return row?.[0]?.name ?? null;
  }

  async listGroups(bankId: string, user: UserEntity) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");
    const rows = await this.groupRepo.find({
      where: { bankId, deletedAt: IsNull() },
      order: { type: 'ASC', displayOrder: 'ASC', code: 'ASC' },
    });
    // The band travels with the group so the chart editor can suggest a
    // sensible head number without keeping its own copy of the scheme.
    //
    // Read from THIS bank's own chart wherever it has one. The constant
    // describes the chart we ship; a society that brought its own numbering
    // uses different ranges entirely — theirs puts income at 100-106, where
    // ours would have advised 80-89 and been wrong every time.
    const used = await this.accountRepo
      .createQueryBuilder('a')
      .select('g.type', 'type')
      .addSelect('MIN(a.code)', 'from')
      .addSelect('MAX(a.code)', 'to')
      .innerJoin(GlGroupEntity, 'g', 'g.id = a."groupId"')
      .where('a."bankId" = :bankId', { bankId })
      .andWhere('a.deleted_at IS NULL')
      // Retired heads do not shape where new numbers should go — one
      // long-dead head at 994 would otherwise stretch the hint across a
      // range nobody uses.
      .andWhere('a."isActive" = true')
      .groupBy('g.type')
      .getRawMany<{ type: GlGroupType; from: string; to: string }>();
    const observed = new Map(
      used.map((r) => [r.type, { from: Number(r.from), to: Number(r.to) }]),
    );

    const data = rows.map((g) => ({
      ...g,
      codeBand: observed.get(g.type) ?? CODE_BANDS[g.type] ?? null,
    }));
    return { success: true, data };
  }

  async listAccounts(
    bankId: string,
    user: UserEntity,
    filters: { groupId?: string; kind?: string; search?: string } = {},
  ) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");
    const q = this.accountRepo
      .createQueryBuilder('a')
      .leftJoinAndSelect('a.group', 'g')
      .where('a."bankId" = :bankId', { bankId })
      .andWhere('a.deleted_at IS NULL');
    if (filters.groupId) q.andWhere('a."groupId" = :groupId', { groupId: filters.groupId });
    if (filters.kind) q.andWhere('a.kind = :kind', { kind: filters.kind });
    if (filters.search) {
      q.andWhere(
        '(a."nameEn" ILIKE :s OR a."nameKn" ILIKE :s OR CAST(a.code AS TEXT) ILIKE :s)',
        { s: `%${filters.search.trim()}%` },
      );
    }
    const data = await q
      .orderBy('g.type', 'ASC')
      .addOrderBy('g."displayOrder"', 'ASC')
      .addOrderBy('a.code', 'ASC')
      .getMany();
    return { success: true, data };
  }

  /**
   * A control head must actually control something.
   *
   * A CONTROL head wired to NEITHER an account type nor a product is the
   * exact shape that fails
   * silently: reconciliation skips it (there is nothing to compare against),
   * the schedule behind it is empty, and postings that should have landed
   * there go to Suspense instead. Nothing downstream ever complains, which is
   * why it has to be refused at the point of creation.
   */
  private assertControlIsWired(
    kind: GlAccountKind | undefined,
    controlAccountType: string | null | undefined,
    controlProductId?: string | null,
  ) {
    // Naming a PRODUCT wires it just as well as naming an account type, and
    // more precisely: the product already implies its type. This is how a
    // bank gives its own "Vehicle Loan" or "Mahila Loan" product a line of
    // its own on the balance sheet without the app knowing those words.
    if (kind === GlAccountKind.CONTROL && !controlAccountType && !controlProductId) {
      throw new CodedBadRequestException(
        'LEDGER.CONTROL_HEAD_NEEDS_TYPE',
        'A control head has to say which account type rolls up to it, otherwise nothing reconciles against it.',
      );
    }
  }

  /**
   * The next number a bank may give one of its own heads.
   *
   * MAX(code)+1, never COUNT(*)+1 -- a chart with a retired head in the
   * middle of it has gaps, and counting would hand back a number already in
   * use. Floored at the reserved boundary so a bank's first own head lands
   * immediately above the platform band rather than in the middle of it.
   *
   * withDeleted(), because a soft-deleted head still owns its number: the
   * unique constraint is on (bankId, code) regardless of deletion, and its
   * postings still print that number on historical statements.
   */
  async nextHeadCode(bankId: string, user: UserEntity) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");
    const reserved = await this.catalogue.reservedMax();
    const row = await this.accountRepo
      .createQueryBuilder('a')
      .withDeleted()
      .select('COALESCE(MAX(a.code), 0)', 'max')
      .where('a."bankId" = :bankId', { bankId })
      .getRawOne<{ max: string }>();
    const highest = Number(row?.max ?? 0);
    return {
      success: true,
      data: { nextCode: Math.max(highest + 1, reserved + 1), reservedMax: reserved },
    };
  }

  /**
   * Codes at or below the reserved boundary belong to the platform.
   *
   * Without this the two numbering spaces would collide the first time we
   * shipped a new standard head: a bank that had helped itself to code 45
   * would find our Investments head unable to install, and its own chart
   * silently divergent from every other society's. The band is the entire
   * mechanism that lets a head number mean the same thing everywhere, so it
   * has to be refused at the point of creation rather than detected later.
   */
  private async assertOwnNumberingBand(code: number, reserved: number) {
    if (code <= reserved) {
      throw new CodedBadRequestException(
        'LEDGER.CODE_IN_PLATFORM_BAND',
        `Head numbers 1-${reserved} are reserved for the standard chart that every society receives. Number your own heads from ${reserved + 1} upwards.`,
        { code, reserved, firstAvailable: reserved + 1 },
      );
    }
  }

  /**
   * Take the catalogue's wording for the heads this bank adopted.
   *
   * Runs as the BANK, inside the bank's own request, which is the only place
   * its heads are visible at all -- see this file's sibling note on why the
   * platform cannot do this itself.
   *
   * Fills empty language slots only. A society that renamed head 16 in
   * Kannada keeps that name forever and still receives our Hindi one, because
   * it has no opinion about Hindi. The test is per language, not per head:
   * anything coarser would either bury local wording or hold a whole
   * translation hostage to one edited slot.
   */
  async syncCatalogueTranslations(bankId: string, user: UserEntity) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");
    return runInTransaction(async () => {
      const mgr = this.dataSource.manager;
      const catalogue = await mgr.find(GlCatalogueHeadEntity, { where: { isActive: true } });
      const byCode = new Map(catalogue.map((h) => [h.code, h]));

      const heads = await mgr.find(GlAccountEntity, { where: { bankId, deletedAt: IsNull() } });
      const filled: Array<{ code: number; languages: string[] }> = [];

      for (const head of heads) {
        if (head.catalogueCode == null) continue;      // the bank's own head
        const cat = byCode.get(head.catalogueCode);
        if (!cat) continue;
        const added: string[] = [];
        const merged = { ...(head.names ?? {}) };
        for (const [lang, name] of Object.entries(cat.names ?? {})) {
          if (!merged[lang]) { merged[lang] = name; added.push(lang); }
        }
        if (!added.length) continue;
        this.syncNames(head, merged);
        head.updatedBy = user.id;
        await mgr.save(head);
        filled.push({ code: head.code, languages: added });
      }

      this.logger.log(
        `[LEDGER_TRANSLATIONS] bank ${bankId}: filled ${filled.length} head(s) from the catalogue (by ${user.email})`,
      );
      return { success: true, data: { updated: filled.length, filled } };
    });
  }

  /**
   * Which account types this society actually runs, so a control head can be
   * wired to something real.
   *
   * Three sources, because they answer three different questions:
   *   products  — what the society OFFERS today
   *   accounts  — what it actually HOLDS (includes types whose product was
   *               since retired, and whose balances still need a head)
   *   wired     — what a head already points at, so editing one never loses
   *               its own value just because the product was withdrawn
   *
   * Every type is returned, annotated. Deliberately not filtered down to the
   * used ones: a society about to launch a scheme has to create the head
   * before the first account exists, and a picker that hides the type would
   * make that impossible.
   */
  async controlAccountTypes(bankId: string, user: UserEntity) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");

    const [products, accounts, wired] = await Promise.all([
      this.dataSource.query(
        `SELECT "accountType" t, COUNT(*)::int n FROM account_products
          WHERE "bankId" = $1 AND deleted_at IS NULL GROUP BY "accountType"`, [bankId]),
      this.dataSource.query(
        `SELECT "accountType" t, COUNT(*)::int n FROM accounts
          WHERE "bankId" = $1 AND deleted_at IS NULL GROUP BY "accountType"`, [bankId]),
      this.dataSource.query(
        `SELECT "controlAccountType" t, COUNT(*)::int n FROM gl_accounts
          WHERE "bankId" = $1 AND kind = 'CONTROL' AND "controlAccountType" IS NOT NULL
            AND deleted_at IS NULL GROUP BY "controlAccountType"`, [bankId]),
    ]);

    const num = (rows: any[], t: string) => Number(rows.find((r) => r.t === t)?.n ?? 0);
    const types = [...new Set([
      ...products.map((r: any) => r.t),
      ...accounts.map((r: any) => r.t),
      ...wired.map((r: any) => r.t),
    ])].filter(Boolean).sort();

    const data = types.map((t: string) => ({
      accountType: t,
      products: num(products, t),
      accounts: num(accounts, t),
      headsWired: num(wired, t),
      // "In use here" means the society has something to reconcile against.
      // A head wired to a type with neither product nor account is precisely
      // the head that will never reconcile.
      inUse: num(products, t) > 0 || num(accounts, t) > 0,
    }));

    return { success: true, data };
  }

  async createAccount(bankId: string, dto: any, user: UserEntity) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");
    const group = await this.groupRepo.findOne({
      where: { id: dto.groupId, bankId, deletedAt: IsNull() },
    });
    if (!group) {
      throw new CodedNotFoundException('LEDGER.GROUP_NOT_FOUND', 'Ledger group not found.');
    }
    // Checked BEFORE the collision check: the band is the more fundamental
    // rule, and "code 55 is already used by Interest Receivable" would send
    // somebody hunting for a free number inside a range they may never use.
    await this.assertOwnNumberingBand(dto.code, await this.catalogue.reservedMax());

    const clash = await this.accountRepo.findOne({
      where: { bankId, code: dto.code, deletedAt: IsNull() },
    });
    if (clash) {
      throw new CodedConflictException(
        'LEDGER.CODE_IN_USE',
        `Ledger code ${dto.code} is already used by "${clash.nameEn}".`,
        { code: dto.code, name: clash.nameEn },
      );
    }
    this.assertControlIsWired(dto.kind, dto.controlAccountType, dto.controlProductId);

    // A head may arrive as a language map, or as the older nameEn/nameKn
    // pair -- the chart importer and every existing caller still send the
    // pair, and both end up in the same place.
    const names: Record<string, string> = { ...(dto.names ?? {}) };
    if (dto.nameEn && !names['en']) names['en'] = dto.nameEn;
    if (dto.nameKn && !names['kn']) names['kn'] = dto.nameKn;
    // One of the two had to supply it. Without an English name there is
    // nothing for a viewer whose own language is untranslated to fall back
    // to, and the head would render as a blank cell on every such screen.
    if (!names['en']?.trim()) {
      throw new CodedBadRequestException(
        'LEDGER.NAME_REQUIRED',
        'A ledger head needs an English name — it is what every other language falls back to.',
      );
    }

    // Two unique indexes guard this table — the head number, and one head
    // per product. Both are ordinary operator mistakes, so they answer as
    // conflicts naming which one it was rather than as a bare 500.
    let saved: GlAccountEntity;
    try {
      // syncNames() returns any, which leaves create() ambiguous between its
      // single and array overloads — pin it to the single-entity one.
      saved = await this.accountRepo.save(
        this.accountRepo.create(this.syncNames({
          bankId,
          groupId: group.id,
          code: dto.code,
          kind: dto.kind ?? GlAccountKind.STANDARD,
          controlAccountType: dto.controlAccountType ?? null,
          controlProductId: dto.controlProductId ?? null,
          isSystem: false,
          isActive: true,
          // A head the bank invented. Never receives catalogue updates.
          catalogueCode: null,
          createdBy: user.id,
          updatedBy: user.id,
        } as any, names)) as unknown as GlAccountEntity,
      );
    } catch (error: any) {
      if (error?.code === '23505') {
        if (String(error?.detail ?? '').includes('controlProductId')) {
          throw new CodedConflictException(
            'LEDGER.PRODUCT_ALREADY_HAS_HEAD',
            'That product already has a ledger head of its own — a product rolls up to exactly one head.',
          );
        }
        throw new CodedConflictException(
          'LEDGER.HEAD_CODE_TAKEN',
          `Head number ${dto.code} is already used by this bank.`,
        );
      }
      throw error;
    }
    return { success: true, data: saved };
  }

  async updateAccount(bankId: string, id: string, dto: any, user: UserEntity) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");
    const head = await this.accountRepo.findOne({
      where: { id, bankId, deletedAt: IsNull() },
    });
    if (!head) throw new CodedNotFoundException('LEDGER.HEAD_NOT_FOUND', 'Ledger head not found.');

    // Names and grouping are always editable — that is the point of a
    // bank-maintained chart. What a seeded head may NOT change is its
    // systemKey or its kind, because posting rules resolve on those and a
    // rename must never silently redirect real money.
    //
    // A rename arrives either as a language map or as the older nameEn/nameKn
    // pair. Both are merged into `names`, which syncNames() then mirrors back
    // onto the flat columns the reporting layer groups on.
    const rename: Record<string, string> = { ...(dto.names ?? {}) };
    if (dto.nameEn !== undefined) rename['en'] = dto.nameEn;
    if (dto.nameKn !== undefined) rename['kn'] = dto.nameKn ?? '';
    if (Object.keys(rename).length) this.syncNames(head, rename);
    if (dto.groupId !== undefined) head.groupId = dto.groupId;
    if (dto.isActive !== undefined) head.isActive = dto.isActive;

    // Renumbering, for a bank adopting its own codes onto the chart we
    // seeded. Allowed only while the head has never been posted to: once a
    // number has appeared on a day book it has been read out, written down
    // and quoted, and changing it would rewrite what those documents mean.
    if (dto.code !== undefined && Number(dto.code) !== head.code) {
      const posted = await this.lineRepo.count({
        where: { glAccountId: head.id, deletedAt: IsNull() },
      });
      if (posted > 0) {
        throw new CodedBadRequestException(
          'LEDGER.CODE_LOCKED_BY_POSTINGS',
          `${head.nameEn} already carries ${posted} posting(s), so its code is fixed. Retire it and add a head with the number you want instead.`,
          { name: head.nameEn, count: posted },
        );
      }
      const clash = await this.accountRepo.findOne({
        where: { bankId, code: Number(dto.code), deletedAt: IsNull() },
      });
      if (clash && clash.id !== head.id) {
        throw new CodedBadRequestException(
          'LEDGER.CODE_TAKEN',
          `Ledger code ${dto.code} is already used by "${clash.nameEn}".`,
          { code: Number(dto.code), nameEn: clash.nameEn },
        );
      }
      // A bank renumbering one of its own heads still may not reach into the
      // platform band -- otherwise the rule enforced on create would be a
      // formality anyone could step around with a create-then-edit.
      // A head we shipped is exempt: it is already legitimately in the band,
      // and a society adopting its own historical numbering onto our chart
      // (the whole point of renumbering) moves within it.
      if (!head.isSystem) {
        await this.assertOwnNumberingBand(Number(dto.code), await this.catalogue.reservedMax());
      }
      head.code = Number(dto.code);
    }

    if (!head.isSystem) {
      if (dto.kind !== undefined) head.kind = dto.kind;
      if (dto.controlAccountType !== undefined) head.controlAccountType = dto.controlAccountType;
      if (dto.controlProductId !== undefined) head.controlProductId = dto.controlProductId;
      // Checked against the RESULTING head, not the payload: an edit that
      // turns a standard head into a control one without naming a type is the
      // same silent failure as creating one that way.
      this.assertControlIsWired(head.kind, head.controlAccountType, head.controlProductId);
    }
    head.updatedBy = user.id;
    return { success: true, data: await this.accountRepo.save(head) };
  }

  async deleteAccount(bankId: string, id: string, user: UserEntity) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");
    const head = await this.accountRepo.findOne({
      where: { id, bankId, deletedAt: IsNull() },
    });
    if (!head) throw new CodedNotFoundException('LEDGER.HEAD_NOT_FOUND', 'Ledger head not found.');
    if (head.isSystem) {
      throw new CodedBadRequestException(
        'LEDGER.SYSTEM_HEAD_PROTECTED',
        `"${head.nameEn}" is a system ledger head that automatic posting depends on. Deactivate it instead of deleting it.`,
        { name: head.nameEn },
      );
    }
    // A head that has ever been posted to is part of the audit trail. Its
    // history has to remain readable, so it is retired rather than removed.
    const used = await this.lineRepo.count({ where: { glAccountId: id } });
    if (used > 0) {
      throw new CodedBadRequestException(
        'LEDGER.HEAD_IN_USE',
        `"${head.nameEn}" has ${used} journal line(s) posted against it and cannot be deleted. Deactivate it instead.`,
        { name: head.nameEn, count: used },
      );
    }
    await this.accountRepo.softRemove(head);
    return { success: true };
  }

  // ══════════════ Opening balances ══════════════

  /**
   * Preview what the opening entry would post, without writing anything.
   *
   * Opening a set of books is a one-way door — every statement from that day
   * forward rests on these figures — so the bank gets to see the whole entry,
   * including the unexplained difference, before it commits to it.
   *
   * "Without writing anything" is true of the entry, which is the promise
   * that matters. The chart heal below can insert standard heads a chart
   * provisioned before them is missing — otherwise the preview is a wall
   * that only a bank admin can take down, in front of the branch manager who
   * needs it.
   */
  async previewOpeningBalances(
    bankId: string,
    user: UserEntity,
    asOn?: string,
    branchId?: string,
  ) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");
    await this.healChartIfIncomplete(bankId, user);
    return this.buildOpeningLines(
      bankId, asOn ?? BusinessClock.today(), [], branchId,
    );
  }

  /**
   * Whether these particular books have been opened yet — the same lookup
   * postOpeningBalances() guards on, asked ahead of time so the screen can
   * say so instead of letting someone fill in a form that will be refused.
   * Scoped like everything else: a branch is opened separately from head
   * office, so "opened" is only ever a statement about one set of books.
   */
  async openingStatus(
    bankId: string,
    branchId?: string | null,
  ): Promise<{ posted: boolean; entryNumber: string | null; entryDate: string | null }> {
    let already = await this.entryRepo.findOne({
      where: {
        bankId,
        source: JournalSource.OPENING,
        deletedAt: IsNull(),
        // A reversed opening no longer describes where the books start, so
        // it does not count as one — which is what makes "reverse it first"
        // followable advice rather than a dead end.
        isReversed: false,
        branchId: branchId ? branchId : (IsNull() as any),
      },
    });
    // A branch is also covered by an opening taken for the society as one
    // set — that entry booked its members with everyone else's and carries
    // no branchId, so asking only about this branch would say "not opened"
    // and invite a second count. The reverse is not true: branch openings
    // leave head office still to open, which is what buildOpeningLines()
    // treats as the head-office case.
    if (!already && branchId) {
      already = await this.societyWideOpening(bankId);
    }
    return already
      ? {
          posted: true,
          entryNumber: already.entryNumber ?? null,
          entryDate: already.entryDate ? String(already.entryDate) : null,
        }
      : { posted: false, entryNumber: null, entryDate: null };
  }

  /**
   * Write the opening entry: one balanced journal that brings the ledger up
   * to the position the subsidiary records already describe.
   *
   * Deliberately ONE entry rather than one per head, because that is what it
   * is — a single event, "the books opened on this date" — and because a
   * partial opening is worse than none. Refused if an opening already exists:
   * running it twice would double every balance, and re-opening books is a
   * decision that belongs to a human with a reason, not to a retry.
   */
  async postOpeningBalances(
    bankId: string,
    user: UserEntity,
    opts: {
      asOn?: string;
      manualLines?: Array<{ glAccountId: string; debit?: number; credit?: number }>;
      /** Open one branch's books. Omitted opens the bank as a single set. */
      branchId?: string;
    } = {},
  ) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");
    // Same heal as the preview, because the two must agree on what the chart
    // holds; it rolls back with the opening if anything below fails.
    await this.healChartIfIncomplete(bankId, user);
    const asOn = opts.asOn ?? BusinessClock.today();

    // Scoped to the branch being opened: each branch opens its own books
    // once, and opening Koramangala must not block MG Road.
    // Each branch opens once, and head office opens once. A branch opening
    // must not block head office, nor one branch another — so the check is
    // for an opening at THIS scope, not anywhere in the bank.
    const already = await this.entryRepo.findOne({
      where: {
        bankId,
        source: JournalSource.OPENING,
        deletedAt: IsNull(),
        isReversed: false,
        branchId: opts.branchId ? opts.branchId : (IsNull() as any),
      },
    });
    if (already) {
      throw new CodedBadRequestException(
        'LEDGER.OPENING_ALREADY_POSTED',
        `Opening balances were already posted on ${already.entryDate} as ${already.entryNumber}. Reverse that entry first if the books genuinely need re-opening.`,
        { entryNumber: already.entryNumber ?? '', entryDate: String(already.entryDate) },
      );
    }

    const preview = await this.buildOpeningLines(
      bankId, asOn, opts.manualLines, opts.branchId,
    );
    if (!preview.lines.length) {
      throw new CodedBadRequestException(
        'LEDGER.NOTHING_TO_OPEN',
        'There are no balances to open with — no member accounts carry a balance and no manual figures were supplied.',
      );
    }

    const entry = await this.journal.post({
      bankId,
      // Tagging the entry is what makes it part of THAT branch's books; an
      // untagged opening leaves every branch with no opening position.
      branchId: opts.branchId ?? null,
      entryDate: asOn,
      voucherType: VoucherType.JOURNAL,
      source: JournalSource.OPENING,
      sourceType: 'OPENING_BALANCE',
      narration: `Opening balances as on ${asOn}`,
      userId: user.id,
      lines: preview.lines.map((l) => ({
        glAccountId: l.glAccountId,
        debit: l.debit,
        credit: l.credit,
        particular: l.particular,
      })),
    });

    this.logger.log(
      `[LEDGER_OPENING] bank ${bankId} opened on ${asOn} as ${entry?.entryNumber} — ` +
        `Dr ${preview.debitTotal} / Cr ${preview.creditTotal}, difference parked ${preview.difference} (by ${user.email})`,
    );
    return { success: true, data: { entry, ...preview } };
  }

  /**
   * Derive the opening lines. Control heads come from the subsidiary records
   * the app already holds; anything else the bank supplies by hand; whatever
   * is left over goes to the Opening Balance Difference head.
   */
  /**
   * Make sure the heads an opening depends on are present.
   *
   * A chart provisioned before the standard chart grew a head — the Head
   * Office / Inter-Branch head, say — would otherwise refuse every opening
   * with an instruction only a bank admin could act on. Cheap: one indexed
   * count, and the top-up runs only when something standard is genuinely
   * absent.
   */
  private async healChartIfIncomplete(bankId: string, user: UserEntity): Promise<number> {
    // Compared by code, not by count. A bank that has added heads of its own
    // can hold more rows than the standard chart defines while still missing
    // one of them, and a count would call that complete.
    const present = await this.accountRepo.find({
      where: { bankId, deletedAt: IsNull() },
      select: { code: true },
    });
    const have = new Set(present.map((a) => a.code));
    // Against the CATALOGUE, so a head the platform added this morning heals
    // into a bank opened this afternoon without waiting for a release.
    const wanted = await this.dataSource.manager.find(GlCatalogueHeadEntity, {
      where: { isActive: true },
      select: { code: true },
    });
    const required = wanted.length ? wanted.map((h) => h.code) : SEED_ACCOUNTS.map((a) => a.code);
    if (required.every((code) => have.has(code))) return 0;
    const result: any = await this.topUpChart(bankId, user);
    const added = Number(result?.accountsCreated ?? 0);
    if (added) {
      this.logger.log(
        `[LEDGER_CHART_HEALED] bank ${bankId}: +${added} standard head(s) added before opening the books`,
      );
    }
    return added;
  }

  /**
   * What one head already holds in the books being opened, as debit minus
   * credit. Scoped to the branch when a branch is being opened; to the whole
   * bank when the society is opened as one set, because that is the set of
   * books the figures are being brought up to date.
   */
  /**
   * A bank-level opening that actually counted members, if there is one.
   *
   * Not every bank-level opening did. One posted AFTER the branches is head
   * office's own — inter-branch, cash, investments, no control head at all —
   * and leaves each branch free to open its own books. One posted on its own
   * opened the society as a single set and booked every branch's members
   * together. Carrying control-head lines is what separates them, and it is
   * the difference between a branch still having something to open and a
   * branch that would be counting its members twice.
   */
  private async societyWideOpening(bankId: string): Promise<JournalEntryEntity | null> {
    return this.entryRepo
      .createQueryBuilder('e')
      .innerJoin(JournalLineEntity, 'l', 'l."entryId" = e.id AND l.deleted_at IS NULL')
      .innerJoin(
        GlAccountEntity, 'a',
        'a.id = l."glAccountId" AND a.kind = :ctl', { ctl: GlAccountKind.CONTROL },
      )
      .where('e."bankId" = :bankId', { bankId })
      .andWhere('e.source = :src', { src: JournalSource.OPENING })
      .andWhere('e."branchId" IS NULL')
      .andWhere('e.deleted_at IS NULL')
      .andWhere('e."isReversed" = false')
      .getOne();
  }

  private async postedForHead(glAccountId: string, branchId?: string): Promise<number> {
    const q = this.lineRepo
      .createQueryBuilder('l')
      .select('COALESCE(SUM(l.debit - l.credit), 0)', 'net')
      .innerJoin(JournalEntryEntity, 'e', 'e.id = l."entryId" AND e.deleted_at IS NULL')
      .where('l."glAccountId" = :id', { id: glAccountId })
      .andWhere('l.deleted_at IS NULL');
    if (branchId) q.andWhere('e."branchId" = :b', { b: branchId });
    const row = await q.getRawOne<{ net: string }>();
    return Number(Number(row?.net ?? 0).toFixed(2));
  }

  private async buildOpeningLines(
    bankId: string,
    asOn: string,
    manualLines: Array<{ glAccountId: string; debit?: number; credit?: number }> = [],
    branchId?: string,
  ) {
    const controls = await this.accountRepo.find({
      where: { bankId, kind: GlAccountKind.CONTROL, isActive: true, deletedAt: IsNull() },
      relations: ['group'],
      order: { code: 'ASC' },
    });

    // Opening at bank level once the branches are already open is head
    // office's own opening, not a second run at the whole society. Every
    // member account has been counted at its branch; counting them again here
    // would double the books. What head office opens with is what it owes
    // those branches, against whatever it holds (supplied as manual lines).
    const branchOpenings = branchId
      ? []
      : await this.entryRepo.find({
        where: {
          bankId, source: JournalSource.OPENING, deletedAt: IsNull(), isReversed: false,
        },
      });
    const headOfficeOpening = !branchId && branchOpenings.some((e) => !!e.branchId);

    // The mirror image, and the one that bites: opening a BRANCH when the
    // society was already opened as a single set. That opening booked every
    // branch's members together and carries no branchId, so nothing in this
    // branch's own books reveals it — its balance sheet looks nearly empty
    // and the already-opened check, which asks about this scope, finds
    // nothing. Counting these members again would double them.
    if (branchId) {
      const societyOpening = await this.societyWideOpening(bankId);
      if (societyOpening) {
        throw new CodedBadRequestException(
          'LEDGER.OPENING_COVERED_BY_SOCIETY',
          `These books were already opened for the whole society on ${societyOpening.entryDate} as ${societyOpening.entryNumber}, which counted this branch's members along with everyone else's. Opening this branch as well would count them twice.`,
          {
            entryNumber: societyOpening.entryNumber ?? '',
            entryDate: String(societyOpening.entryDate),
          },
        );
      }
    }

    const lines: Array<{
      glAccountId: string; code: number; nameEn: string;
      debit: number; credit: number; particular: string; derived: boolean;
      accountCount?: number;
    }> = [];

    const ownHeadProducts = await productsWithOwnHead(this.dataSource.manager, bankId);

    for (const head of headOfficeOpening ? [] : controls) {
      const q = this.dataSource
        .getRepository(AccountEntity)
        .createQueryBuilder('acc')
        .select('COALESCE(SUM(acc."currentBalance"), 0)', 'bal')
        .addSelect('COUNT(*)', 'n')
        .where('acc."bankId" = :bankId', { bankId })
        .andWhere('acc.deleted_at IS NULL');
      scopeAccountsToHead(q, 'acc', head, ownHeadProducts);
      // Opening one branch's books means only that branch's members.
      if (branchId) q.andWhere('acc."branchId" = :b', { b: branchId });
      const row = await q.getRawOne<{ bal: string; n: string }>();

      const amount = Number(Number(row?.bal ?? 0).toFixed(2));

      // A loan is money the member owes the society — an asset, so a debit.
      // A deposit is money the society owes the member — a liability, credit.
      const isAsset = head.group?.type === GlGroupType.ASSET;

      // What this head already holds in the books being opened. Live postings
      // can arrive before anyone opens the books, and adding the members'
      // whole position on top of them would count that activity twice. The
      // opening brings the ledger UP TO the member records, so what it posts
      // is the difference. On empty books that difference is the whole
      // position, which is why an ordinary first opening is unaffected.
      const posted = await this.postedForHead(head.id, branchId);
      const held = isAsset ? posted : -posted;
      const gap = Number((amount - held).toFixed(2));
      if (Math.abs(gap) < 0.005) continue;

      // A gap the other way round — the books hold more than the members do —
      // posts on the opposite side, so the opening still lands the ledger on
      // the member records rather than overshooting them.
      const natural = gap > 0;
      const size = Math.abs(gap);
      lines.push({
        glAccountId: head.id,
        code: head.code,
        nameEn: head.nameEn,
        debit: isAsset === natural ? size : 0,
        credit: isAsset === natural ? 0 : size,
        particular: Math.abs(held) >= 0.005
          ? `Opening — ${row?.n ?? 0} account(s), net of what the books already hold`
          : `Opening — ${row?.n ?? 0} account(s)`,
        derived: true,
        accountCount: Number(row?.n ?? 0),
      });
    }

    for (const m of manualLines) {
      const head = await this.accountRepo.findOne({
        where: { id: m.glAccountId, bankId, deletedAt: IsNull() },
      });
      if (!head) continue;
      const debit = Number(Number(m.debit ?? 0).toFixed(2));
      const credit = Number(Number(m.credit ?? 0).toFixed(2));
      if (debit === 0 && credit === 0) continue;
      lines.push({
        glAccountId: head.id, code: head.code, nameEn: head.nameEn,
        debit, credit, particular: 'Opening — entered by hand', derived: false,
      });
    }

    // What the branches between them have placed with head office. Read from
    // the ledger rather than recomputed, so it can only ever agree with what
    // the branch openings actually posted.
    if (headOfficeOpening) {
      const ibHead = await this.accountRepo.findOne({
        where: { bankId, systemKey: 'INTER_BRANCH', deletedAt: IsNull() },
      });
      if (ibHead) {
        const row = await this.lineRepo
          .createQueryBuilder('l')
          .select('COALESCE(SUM(l.debit - l.credit), 0)', 'bal')
          .where('l."glAccountId" = :id', { id: ibHead.id })
          .andWhere('l.deleted_at IS NULL')
          .getRawOne<{ bal: string }>();
        const owed = Number(Number(row?.bal ?? 0).toFixed(2));
        if (Math.abs(owed) >= 0.005) {
          lines.push({
            glAccountId: ibHead.id,
            code: ibHead.code,
            nameEn: ibHead.nameEn,
            debit: owed < 0 ? -owed : 0,
            credit: owed > 0 ? owed : 0,
            particular: 'Owed to the branches on opening',
            derived: true,
          });
        }
      }
    }

    const debitTotal = Number(lines.reduce((t, l) => t + l.debit, 0).toFixed(2));
    const creditTotal = Number(lines.reduce((t, l) => t + l.credit, 0).toFixed(2));
    const difference = Number((creditTotal - debitTotal).toFixed(2));

    // The two sides will not agree, and WHY they disagree depends on what is
    // being opened.
    //
    // Opening ONE BRANCH: the gap is that branch's position with head office
    // — it has taken in more deposits than it has lent, and the surplus went
    // up. That is a real, nameable balance, not an unknown, so it lands in
    // the inter-branch head. Summed across every branch it nets to zero,
    // which is the proof that the branch books hang together.
    //
    // Opening the BANK as one set: the gap is genuinely unexplained — cash,
    // investments and reserves the app has never seen — so it keeps its own
    // head rather than being forced into a real one.
    if (Math.abs(difference) >= 0.005) {
      const key = branchId ? 'INTER_BRANCH' : 'OPENING_DIFFERENCE';
      const diffHead = await this.accountRepo.findOne({
        where: { bankId, systemKey: key, deletedAt: IsNull() },
      });
      if (!diffHead) {
        throw new CodedBadRequestException(
          'LEDGER.NO_OPENING_DIFFERENCE_HEAD',
          // Near-unreachable now that the opening path tops the chart up
          // first, so this is the genuinely odd case: the head is gone and
          // provisioning did not bring it back. Names what is wrong and who
          // can look at it, rather than prescribing a routine the reader may
          // have no permission to run.
          `The ${branchId ? 'Head Office / Inter-Branch' : 'Opening Balance Difference'} head is missing from this bank's chart of accounts and could not be restored automatically. A bank administrator needs to check the chart before these books can be opened.`,
        );
      }
      lines.push({
        glAccountId: diffHead.id,
        code: diffHead.code,
        nameEn: diffHead.nameEn,
        debit: difference > 0 ? difference : 0,
        credit: difference < 0 ? -difference : 0,
        particular: branchId
          ? 'Placed with head office on opening'
          : 'Unexplained on opening — reclassify to cash, investments or reserves',
        derived: true,
      });
    }

    return {
      asOn,
      lines,
      debitTotal: Number(lines.reduce((t, l) => t + l.debit, 0).toFixed(2)),
      creditTotal: Number(lines.reduce((t, l) => t + l.credit, 0).toFixed(2)),
      /** Positive = credits exceeded debits before the balancing line. */
      difference,
    };
  }

  // ══════════════ Reconciliation ══════════════

  /**
   * The legacy "Check All Schedule": for each control head, the ledger's own
   * balance against the sum of the member accounts beneath it.
   *
   * Sign convention follows theirs — liabilities positive, assets negative —
   * so the column sums to zero across a healthy book and a break is visible
   * as a non-zero difference rather than something you have to compute.
   */
  /**
   * What is sitting in Suspense, and since when.
   *
   * A posting whose head cannot be resolved is parked here rather than
   * dropped — that is the design, and it is the right one, because a dropped
   * entry is money that silently vanishes from the books. But parking it and
   * saying nothing is only half the promise: the balance has to be *raised*,
   * or Suspense quietly becomes a place where unexplained money accumulates
   * for a year until an auditor finds it. Cheap enough to read on every page
   * load, which is what makes it possible to show it everywhere.
   */
  async suspenseStatus(bankId: string) {
    const head = await this.accountRepo.findOne({
      where: { bankId, kind: GlAccountKind.SUSPENSE, deletedAt: IsNull() },
    });
    if (!head) return { hasHead: false, balance: 0, lineCount: 0, oldest: null as string | null };

    const row = await this.lineRepo
      .createQueryBuilder('l')
      .select('COALESCE(SUM(l.credit - l.debit), 0)', 'bal')
      .addSelect('COUNT(*)', 'n')
      .addSelect('MIN(e."entryDate")', 'oldest')
      .innerJoin('l.entry', 'e')
      .where('l."glAccountId" = :id', { id: head.id })
      .andWhere('l.deleted_at IS NULL')
      .getRawOne<{ bal: string; n: string; oldest: string | Date | null }>();

    // NOT toISOString(): a Postgres DATE comes back as a Date at LOCAL
    // midnight, and converting that to UTC moves it back a day anywhere east
    // of Greenwich - the same trap JournalService.toDateOnly() documents.
    const oldest = row?.oldest
      ? (typeof row.oldest === 'string'
        ? row.oldest.slice(0, 10)
        : `${row.oldest.getFullYear()}-${String(row.oldest.getMonth() + 1).padStart(2, '0')}-${String(row.oldest.getDate()).padStart(2, '0')}`)
      : null;
    return {
      hasHead: true,
      glAccountId: head.id,
      balance: Number(Number(row?.bal ?? 0).toFixed(2)),
      lineCount: Number(row?.n ?? 0),
      oldest,
    };
  }

  async reconcile(bankId: string, user: UserEntity) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");

    const controls = await this.accountRepo.find({
      where: { bankId, kind: GlAccountKind.CONTROL, deletedAt: IsNull() },
      relations: ['group'],
      order: { code: 'ASC' },
    });

    const rows: Array<{
      glAccountId: string;
      code: number;
      nameEn: string;
      nameKn: string | null;
      controlAccountType: string | null;
      groupType: GlGroupType | null;
      accountCount: number;
      ledgerBalance: number;
      subsidiaryBalance: number;
      difference: number;
    }> = [];
    const reconOwnHeadProducts = await productsWithOwnHead(this.dataSource.manager, bankId);

    for (const head of controls) {
      const glRow = await this.lineRepo
        .createQueryBuilder('l')
        .select('COALESCE(SUM(l.credit - l.debit), 0)', 'bal')
        .where('l."glAccountId" = :id', { id: head.id })
        .andWhere('l.deleted_at IS NULL')
        .getRawOne<{ bal: string }>();
      const ledgerBalance = Number(Number(glRow?.bal ?? 0).toFixed(2));

      const subQ = this.dataSource
        .getRepository(AccountEntity)
        .createQueryBuilder('acc')
        .select('COALESCE(SUM(acc."currentBalance"), 0)', 'bal')
        .addSelect('COUNT(*)', 'n')
        .where('acc."bankId" = :bankId', { bankId })
        .andWhere('acc.deleted_at IS NULL');
      scopeAccountsToHead(subQ, 'acc', head, reconOwnHeadProducts);
      const subRow = await subQ.getRawOne<{ bal: string; n: string }>();

      // A loan is an asset: the member owes the society, so the subsidiary
      // balance carries the opposite sign to a deposit's.
      const isAsset = head.group?.type === GlGroupType.ASSET;
      const raw = Number(Number(subRow?.bal ?? 0).toFixed(2));
      const subsidiaryBalance = isAsset ? -raw : raw;

      rows.push({
        glAccountId: head.id,
        code: head.code,
        nameEn: head.nameEn,
        nameKn: head.nameKn,
        controlAccountType: head.controlAccountType,
        groupType: head.group?.type ?? null,
        accountCount: Number(subRow?.n ?? 0),
        ledgerBalance,
        subsidiaryBalance,
        difference: Number((ledgerBalance - subsidiaryBalance).toFixed(2)),
      });
    }

    const breaks = rows.filter((r) => Math.abs(r.difference) > 0.005);

    // A blind spot worth naming: reconciliation can only check account types
    // that HAVE a control head. A type with no head is not reconciled, so it
    // silently passes — and its postings land in Suspense meanwhile. Reporting
    // "0 breaks" while a whole product line goes unchecked would be exactly
    // the false assurance this screen exists to prevent, so unmapped types are
    // returned alongside the breaks rather than left invisible.
    const mapped = new Set(controls.map((c) => c.controlAccountType).filter(Boolean));
    const unmappedRows = await this.dataSource
      .getRepository(AccountEntity)
      .createQueryBuilder('acc')
      .select('acc."accountType"', 'accountType')
      .addSelect('COUNT(*)', 'n')
      .addSelect('COALESCE(SUM(acc."currentBalance"), 0)', 'bal')
      .where('acc."bankId" = :bankId', { bankId })
      .andWhere('acc.deleted_at IS NULL')
      .groupBy('acc."accountType"')
      .getRawMany<{ accountType: string; n: string; bal: string }>();
    const unmapped = unmappedRows
      .filter((r) => !mapped.has(r.accountType))
      .map((r) => ({
        accountType: r.accountType,
        accountCount: Number(r.n),
        balance: Number(Number(r.bal).toFixed(2)),
      }));

    return {
      success: true,
      data: {
        rows,
        // Only genuinely clean when nothing is out AND nothing is unchecked.
        inBalance: breaks.length === 0 && unmapped.length === 0,
        breakCount: breaks.length,
        totalDifference: Number(
          breaks.reduce((s, r) => s + r.difference, 0).toFixed(2),
        ),
        unmapped,
        unmappedCount: unmapped.length,
      },
    };
  }
}
