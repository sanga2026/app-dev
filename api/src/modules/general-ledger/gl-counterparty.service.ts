import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, IsNull, In, DataSource } from 'typeorm';
import { runInTransaction } from 'typeorm-transactional';
import {
  GlCounterpartyEntity,
  CounterpartyHeadRole,
} from './entities/gl-counterparty.entity';
import { GlAccountEntity, GlAccountKind } from './entities/gl-account.entity';
import { GlGroupEntity, GlGroupType } from './entities/gl-group.entity';
import { GlCatalogueService } from './gl-catalogue.service';
import { JournalEntryEntity } from './entities/journal-entry.entity';
import { JournalLineEntity } from './entities/journal-line.entity';
import { UserEntity } from '../users/entities/user.entity';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import {
  CodedNotFoundException,
  CodedConflictException,
  CodedBadRequestException,
} from '../../common/utils/coded-exception.util';

import { BusinessClock } from '../../common/business-date/business-clock';
/**
 * Which side of the books each role sits on, and how its head is named.
 *
 * The naming follows the society's own chart rather than something tidier,
 * because these names are read aloud and printed: their head for shares in
 * Mahalaxmi reads "Share Deposit Shri Mahalaxmi", not "Mahalaxmi - Shares".
 * A convention nobody recognises is a convention nobody uses.
 */
const ROLES: Record<CounterpartyHeadRole, {
  group: GlGroupType;
  /** File the head beside this standard head (same group), when the chart has it. */
  near?: string;
  label: string;
  name: (short: string, balanceKind: string) => string;
}> = {
  [CounterpartyHeadRole.BALANCE]: {
    near: 'BANK_BALANCE',
    group: GlGroupType.ASSET,
    label: 'Balance held at them',
    name: (s, k) => `${s} ${k}`,
  },
  [CounterpartyHeadRole.DEPOSIT]: {
    near: 'INVESTMENTS',
    group: GlGroupType.ASSET,
    label: 'Deposit placed with them',
    name: (s) => `${s} Deposit`,
  },
  [CounterpartyHeadRole.SHARE]: {
    near: 'INVESTMENTS',
    group: GlGroupType.ASSET,
    label: 'Shares held in them',
    name: (s) => `Share Deposit ${s}`,
  },
  [CounterpartyHeadRole.INTEREST]: {
    near: 'INCOME_INVESTMENT_INTEREST',
    group: GlGroupType.INCOME,
    label: 'Interest they pay us',
    name: (s) => `Interest Received on Deposit — ${s}`,
  },
  [CounterpartyHeadRole.LOAN]: {
    group: GlGroupType.LIABILITY,
    label: 'Loan borrowed from them',
    name: (s) => `${s} Deposit Loan`,
  },
};

@Injectable()
export class GlCounterpartyService {
  private readonly logger = new Logger(GlCounterpartyService.name);

  constructor(
    @InjectRepository(GlCounterpartyEntity)
    private readonly repo: Repository<GlCounterpartyEntity>,
    @InjectRepository(GlAccountEntity)
    private readonly accountRepo: Repository<GlAccountEntity>,
    @InjectRepository(GlGroupEntity)
    private readonly groupRepo: Repository<GlGroupEntity>,
    @InjectRepository(JournalLineEntity)
    private readonly lineRepo: Repository<JournalLineEntity>,
    private readonly dataSource: DataSource,
    private readonly catalogue: GlCatalogueService,
  ) {}

  /** The roles, for a screen that has to offer them. */
  roles() {
    return {
      success: true,
      data: Object.entries(ROLES).map(([role, r]) => ({
        role, label: r.label, groupType: r.group,
      })),
    };
  }

  /**
   * Every institution, each with the heads it has opened and what they hold.
   * The whole point of the master: one row per relationship, not five.
   */
  async list(bankId: string, user: UserEntity) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");

    const rows = await this.repo.find({
      where: { bankId, deletedAt: IsNull() },
      order: { name: 'ASC' },
      take: 500,
    });
    if (!rows.length) return { success: true, data: [] };

    const heads = await this.accountRepo.find({
      where: { bankId, counterpartyId: In(rows.map((r) => r.id)), deletedAt: IsNull() },
      order: { code: 'ASC' },
    });

    // One pass for the balances rather than a query per head.
    const balances = heads.length
      ? await this.lineRepo
          .createQueryBuilder('l')
          .select('l."glAccountId"', 'id')
          .addSelect('COALESCE(SUM(l.debit - l.credit), 0)', 'net')
          .where('l."glAccountId" IN (:...ids)', { ids: heads.map((h) => h.id) })
          .andWhere('l.deleted_at IS NULL')
          .groupBy('l."glAccountId"')
          .getRawMany<{ id: string; net: string }>()
      : [];
    const byId = new Map(balances.map((b) => [b.id, Number(b.net)]));

    return {
      success: true,
      data: rows.map((cp) => {
        const mine = heads.filter((h) => h.counterpartyId === cp.id);
        return {
          ...cp,
          heads: mine.map((h) => ({
            id: h.id,
            code: h.code,
            nameEn: h.nameEn,
            nameKn: h.nameKn,
            role: h.counterpartyRole,
            isActive: h.isActive,
            balance: Number((byId.get(h.id) ?? 0).toFixed(2)),
          })),
          openRoles: mine.map((h) => h.counterpartyRole),
        };
      }),
    };
  }

  /**
   * Every institution's position, as at a date.
   *
   * One row per relationship with both sides of it, which is the whole
   * reason the master exists: their chart scatters a single relationship
   * across up to five heads on opposite sides of the balance sheet, and
   * nobody could see the net of it without adding it up by hand.
   */
  async statement(bankId: string, user: UserEntity, asOn?: string) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");
    const on = asOn || BusinessClock.today();

    const parties = await this.repo.find({
      where: { bankId, deletedAt: IsNull() },
      order: { name: 'ASC' },
      take: 500,
    });
    if (!parties.length) return { success: true, asOn: on, data: [], totals: null };

    const heads = await this.accountRepo.find({
      where: { bankId, counterpartyId: In(parties.map((p) => p.id)), deletedAt: IsNull() },
      order: { code: 'ASC' },
    });
    if (!heads.length) {
      return {
        success: true,
        asOn: on,
        data: parties.map((p) => ({ ...p, heads: [], held: 0, owed: 0, earned: 0, net: 0 })),
        totals: { held: 0, owed: 0, earned: 0, net: 0 },
      };
    }

    // As AT the date, so the figure matches the balance sheet for that day.
    const rows = await this.lineRepo
      .createQueryBuilder('l')
      .select('l."glAccountId"', 'id')
      .addSelect('COALESCE(SUM(l.debit - l.credit), 0)', 'net')
      .innerJoin(JournalEntryEntity, 'e', 'e.id = l."entryId" AND e.deleted_at IS NULL')
      .where('l."glAccountId" IN (:...ids)', { ids: heads.map((h) => h.id) })
      .andWhere('l.deleted_at IS NULL')
      .andWhere('e."entryDate" <= :on', { on })
      .groupBy('l."glAccountId"')
      .getRawMany<{ id: string; net: string }>();
    const byId = new Map(rows.map((r) => [r.id, Number(r.net)]));

    const groups = await this.groupRepo.find({ where: { bankId, deletedAt: IsNull() } });
    const typeOf = (h: GlAccountEntity) =>
      groups.find((g) => g.id === h.groupId)?.type ?? null;

    const money = (n: number) => Number(n.toFixed(2));
    const data = parties.map((cp) => {
      const mine = heads.filter((h) => h.counterpartyId === cp.id);
      let held = 0;   // assets — what we hold at or with them
      let owed = 0;   // liabilities — what we have taken from them
      let earned = 0; // income — what they have paid us

      const lines = mine.map((h) => {
        const raw = byId.get(h.id) ?? 0;
        const type = typeOf(h);
        // Debit-natured on the asset side, credit-natured on the other two,
        // so every figure below reads as a positive amount of its own kind.
        const value = type === GlGroupType.ASSET ? raw : -raw;
        if (type === GlGroupType.ASSET) held += value;
        else if (type === GlGroupType.LIABILITY) owed += value;
        else if (type === GlGroupType.INCOME) earned += value;
        return {
          id: h.id,
          code: h.code,
          nameEn: h.nameEn,
          nameKn: h.nameKn,
          role: h.counterpartyRole,
          groupType: type,
          balance: money(value),
        };
      });

      return {
        id: cp.id,
        name: cp.name,
        shortName: cp.shortName,
        type: cp.type,
        place: cp.place,
        isActive: cp.isActive,
        heads: lines,
        held: money(held),
        owed: money(owed),
        earned: money(earned),
        // What the relationship is worth to us: what we hold there, less
        // what we have borrowed from them. Income is shown but deliberately
        // not netted in — it is a year's earnings, not a position.
        net: money(held - owed),
      };
    });

    return {
      success: true,
      asOn: on,
      data,
      totals: {
        held: money(data.reduce((t, d) => t + d.held, 0)),
        owed: money(data.reduce((t, d) => t + d.owed, 0)),
        earned: money(data.reduce((t, d) => t + d.earned, 0)),
        net: money(data.reduce((t, d) => t + d.net, 0)),
      },
    };
  }

  async create(
    bankId: string,
    user: UserEntity,
    dto: { name: string; shortName?: string; type?: string; balanceKind?: string; place?: string },
  ) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");

    const name = dto.name.trim();
    const clash = await this.repo
      .createQueryBuilder('c')
      .where('c."bankId" = :bankId', { bankId })
      .andWhere('LOWER(c.name) = LOWER(:name)', { name })
      .andWhere('c.deleted_at IS NULL')
      .getOne();
    if (clash) {
      throw new CodedConflictException(
        'LEDGER.COUNTERPARTY_EXISTS',
        `"${clash.name}" is already recorded.`,
        { name: clash.name },
      );
    }

    const row = this.repo.create({
      bankId,
      name,
      shortName: (dto.shortName || name).trim().slice(0, 60),
      type: (dto.type as any) || undefined,
      balanceKind: dto.balanceKind || undefined,
      place: dto.place?.trim() || null,
      isActive: true,
      createdBy: user.id,
      updatedBy: user.id,
    });
    return { success: true, data: await this.repo.save(row) };
  }

  async update(
    bankId: string,
    id: string,
    user: UserEntity,
    dto: { name?: string; shortName?: string; type?: string; balanceKind?: string; place?: string; isActive?: boolean },
  ) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");
    const row = await this.repo.findOne({ where: { id, bankId, deletedAt: IsNull() } });
    if (!row) {
      throw new CodedNotFoundException('LEDGER.COUNTERPARTY_NOT_FOUND', 'That institution is not recorded here.');
    }
    if (dto.name !== undefined) row.name = dto.name.trim();
    if (dto.shortName !== undefined) row.shortName = dto.shortName.trim().slice(0, 60);
    if (dto.type !== undefined) row.type = dto.type as any;
    if (dto.balanceKind !== undefined) row.balanceKind = dto.balanceKind;
    if (dto.place !== undefined) row.place = dto.place?.trim() || null;
    if (dto.isActive !== undefined) row.isActive = dto.isActive;
    row.updatedBy = user.id;
    return { success: true, data: await this.repo.save(row) };
  }

  /**
   * Remove an institution. Its heads survive — they hold real money and are
   * cited by real entries — they simply stop being attributed to it, which
   * is the only part that was ever bookkeeping-neutral.
   */
  async remove(bankId: string, id: string, user: UserEntity) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");
    const row = await this.repo.findOne({ where: { id, bankId, deletedAt: IsNull() } });
    if (!row) {
      throw new CodedNotFoundException('LEDGER.COUNTERPARTY_NOT_FOUND', 'That institution is not recorded here.');
    }
    const detached = await this.accountRepo.count({ where: { bankId, counterpartyId: id, deletedAt: IsNull() } });
    return runInTransaction(async () => {
      await this.accountRepo.update(
        { bankId, counterpartyId: id },
        { counterpartyId: null, counterpartyRole: null, updatedBy: user.id },
      );
      row.deletedBy = user.id;
      await this.repo.softRemove(row);
      this.logger.log(`[LEDGER_COUNTERPARTY_REMOVED] ${row.name} (${detached} head(s) kept) by ${user.email}`);
      return {
        success: true,
        message: detached
          ? `${row.name} removed. Its ${detached} ledger head(s) were kept and are now unattributed.`
          : `${row.name} removed.`,
      };
    });
  }

  /**
   * Open the heads for a relationship.
   *
   * The point of the whole feature: name the institution once and its heads
   * appear, numbered into the right band and named the way the society
   * already names them, instead of five hand-made heads with five chances to
   * be spelled differently.
   *
   * Idempotent per role — a role already open is reported, never doubled.
   */
  async openHeads(
    bankId: string,
    id: string,
    user: UserEntity,
    roles: string[],
  ) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");
    const cp = await this.repo.findOne({ where: { id, bankId, deletedAt: IsNull() } });
    if (!cp) {
      throw new CodedNotFoundException('LEDGER.COUNTERPARTY_NOT_FOUND', 'That institution is not recorded here.');
    }
    const wanted = [...new Set(roles)].filter((r): r is CounterpartyHeadRole =>
      Object.values(CounterpartyHeadRole).includes(r as CounterpartyHeadRole));
    if (!wanted.length) {
      throw new CodedBadRequestException(
        'LEDGER.COUNTERPARTY_NO_ROLES',
        `Choose at least one of: ${Object.values(CounterpartyHeadRole).join(', ')}.`,
      );
    }

    const groups = await this.groupRepo.find({ where: { bankId, deletedAt: IsNull() } });
    const existing = await this.accountRepo.find({ where: { bankId, deletedAt: IsNull() } });
    const already = new Set(
      existing.filter((a) => a.counterpartyId === id).map((a) => a.counterpartyRole),
    );
    const usedCodes = new Set(existing.map((a) => a.code));

    // Never inside the platform's band: a head opened for this society's own
    // banking relationship is the society's own, and a number below the
    // boundary is one the next standard head we ship would collide with.
    const reserved = await this.catalogue.reservedMax();

    // A new head takes the next free number inside the range that side of
    // the books already uses — the society's own numbering, not ours.
    const nextCode = (type: GlGroupType): number => {
      const inType = existing.filter((a) => {
        const g = groups.find((x) => x.id === a.groupId);
        return g?.type === type && a.isActive;
      });
      const from = Math.max(inType.length ? Math.min(...inType.map((a) => a.code)) : 1, reserved + 1);
      const to = Math.max(inType.length ? Math.max(...inType.map((a) => a.code)) : 0, reserved);

      // Append rather than backfill. Scanning up from the bottom fills the
      // oldest gap, which put a counterparty's loan head at code 2 among the
      // share capital — a number whose neighbours say something else. New
      // heads belong after the ones already there.
      for (let c = to + 1; c <= to + 200; c++) {
        if (!usedCodes.has(c)) return c;
      }
      // Only if the range above is somehow full: take the lowest free gap.
      for (let c = from; c <= to; c++) {
        if (!usedCodes.has(c)) return c;
      }
      throw new CodedBadRequestException(
        'LEDGER.NO_FREE_CODE',
        `No free ledger number left in the ${type} range.`,
      );
    };

    const label = cp.place ? `${cp.shortName} ${cp.place}` : cp.shortName;
    const opened: Array<{ role: string; code: number; nameEn: string }> = [];
    const skipped: Array<{ role: string; reason: string }> = [];

    await runInTransaction(async () => {
      const mgr = this.dataSource.manager;
      for (const role of wanted) {
        if (already.has(role)) {
          skipped.push({ role, reason: 'Already open for this institution.' });
          continue;
        }
        const spec = ROLES[role];
        // Beside its standard neighbour when the chart has one: a deposit with
        // the DCC bank belongs under Investments, not under Cash in Hand just
        // because that happens to be the first asset group.
        const nearHead = spec.near ? existing.find((a) => a.systemKey === spec.near) : undefined;
        const group = (nearHead && groups.find((g) => g.id === nearHead.groupId && g.type === spec.group))
          ?? groups.find((g) => g.type === spec.group);
        if (!group) {
          skipped.push({ role, reason: `This chart has no ${spec.group} group to file it under.` });
          continue;
        }
        const code = nextCode(spec.group);
        usedCodes.add(code);
        const nameEn = spec.name(label, cp.balanceKind);
        await mgr.save(mgr.create(GlAccountEntity, {
          bankId,
          groupId: group.id,
          code,
          nameEn,
          nameKn: nameEn,
          // An institution's head is named after the institution, so the
          // name is the same in every language — but it still has to BE in
          // the map, or a Kannada reader gets an empty cell now that the
          // statements resolve from it.
          names: { en: nameEn, kn: nameEn },
          kind: GlAccountKind.STANDARD,
          isSystem: false,
          isActive: true,
          counterpartyId: cp.id,
          counterpartyRole: role,
          createdBy: user.id,
          updatedBy: user.id,
        }));
        opened.push({ role, code, nameEn });
      }
    });

    this.logger.log(
      `[LEDGER_COUNTERPARTY_HEADS] ${cp.name}: +${opened.length} head(s) by ${user.email}`,
    );
    return { success: true, data: { opened, skipped } };
  }

  /**
   * Attribute a head that already exists to an institution.
   *
   * The society's chart is already loaded and its fifty-nine counterparty
   * heads are already there. Recording the institutions has to be able to
   * adopt them rather than demanding they be re-created — the heads carry
   * postings, and re-creating them would orphan every entry that cites them.
   */
  async attach(
    bankId: string,
    id: string,
    user: UserEntity,
    links: Array<{ glAccountId: string; role: string }>,
  ) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");
    const cp = await this.repo.findOne({ where: { id, bankId, deletedAt: IsNull() } });
    if (!cp) {
      throw new CodedNotFoundException('LEDGER.COUNTERPARTY_NOT_FOUND', 'That institution is not recorded here.');
    }

    const attached: Array<{ code: number; nameEn: string; role: string }> = [];
    const refused: Array<{ glAccountId: string; reason: string }> = [];

    await runInTransaction(async () => {
      for (const link of links) {
        const head = await this.accountRepo.findOne({
          where: { id: link.glAccountId, bankId, deletedAt: IsNull() },
        });
        if (!head) {
          refused.push({ glAccountId: link.glAccountId, reason: 'No such ledger head here.' });
          continue;
        }
        if (!Object.values(CounterpartyHeadRole).includes(link.role as CounterpartyHeadRole)) {
          refused.push({ glAccountId: link.glAccountId, reason: `"${link.role}" is not a role.` });
          continue;
        }
        if (head.counterpartyId && head.counterpartyId !== id) {
          refused.push({
            glAccountId: link.glAccountId,
            reason: `"${head.nameEn}" is already attributed to another institution.`,
          });
          continue;
        }
        const taken = await this.accountRepo.findOne({
          where: { bankId, counterpartyId: id, counterpartyRole: link.role, deletedAt: IsNull() },
        });
        if (taken && taken.id !== head.id) {
          refused.push({
            glAccountId: link.glAccountId,
            reason: `${cp.shortName} already uses "${taken.nameEn}" for that role.`,
          });
          continue;
        }
        head.counterpartyId = id;
        head.counterpartyRole = link.role;
        head.updatedBy = user.id;
        await this.accountRepo.save(head);
        attached.push({ code: head.code, nameEn: head.nameEn, role: link.role });
      }
    });

    return { success: true, data: { attached, refused } };
  }
}
