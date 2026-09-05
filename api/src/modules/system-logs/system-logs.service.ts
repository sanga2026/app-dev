import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In } from 'typeorm';
import { SystemLogEntity } from './entities/system-log.entity';
import { BankEntity } from '../banks/entities/bank.entity';
import { BranchEntity } from '../branches/entities/branch.entity';
import { UserEntity } from '../users/entities/user.entity';
import { TenantScope, ScopeLevel } from '../../common/utils/tenant-scope.util';
import {
  CodedNotFoundException,
  CodedBadRequestException,
} from '../../common/utils/coded-exception.util';

// The list/detail endpoints show WHERE a log occurred to a human viewer —
// bankId/branchId alone are raw UUIDs with no meaning to anyone reading this
// page, so every response attaches the resolved names alongside them. Never
// a real relation on SystemLogEntity itself (see that entity's own doc
// comment on why bankId/branchId stay plain, unconstrained columns), so this
// is a batched lookup rather than a join.
export type SystemLogWithNames = SystemLogEntity & {
  bankName: string | null;
  branchName: string | null;
};

export interface SystemLogFilters {
  severity?: string;
  category?: string;
  resolved?: boolean;
  bankId?: string;
  branchId?: string;
  dateFrom?: string;
  dateTo?: string;
  search?: string;
  limit?: number;
  offset?: number;
}

/**
 * Backs the System Logs list/detail/resolve endpoints. Row visibility is
 * tenant-scoped via TenantScope.getScopeLevel() — the same three-tier rule
 * every other cross-branch view in this app uses, no bespoke scoping logic:
 *  - PLATFORM (L1): everything, optionally narrowed by a bankId/branchId
 *    filter param.
 *  - BANK (L2): their own bank's rows, PLUS platform-wide (bankId=null)
 *    global events — a leader shouldn't have a global outage hidden from
 *    them just because it wasn't logged with their bankId.
 *  - BRANCH (L3): their own branch's rows, PLUS their bank's bank-level
 *    rows (bankId set, branchId null), PLUS platform-wide global events —
 *    same "see your own level and everything above/global" inheritance.
 */
@Injectable()
export class SystemLogsService {
  constructor(
    @InjectRepository(SystemLogEntity)
    private readonly repo: Repository<SystemLogEntity>,
    @InjectRepository(BankEntity)
    private readonly bankRepo: Repository<BankEntity>,
    @InjectRepository(BranchEntity)
    private readonly branchRepo: Repository<BranchEntity>,
  ) {}

  // One batched lookup per list() call, never one query per row — dedupes
  // to the actual distinct bankIds/branchIds present in this page's results.
  private async attachNames(
    logs: SystemLogEntity[],
  ): Promise<SystemLogWithNames[]> {
    const bankIds = [...new Set(logs.map((l) => l.bankId).filter((id): id is string => !!id))];
    const branchIds = [...new Set(logs.map((l) => l.branchId).filter((id): id is string => !!id))];
    const [banks, branches] = await Promise.all([
      bankIds.length ? this.bankRepo.find({ where: { id: In(bankIds) }, select: ['id', 'name'] }) : [],
      branchIds.length ? this.branchRepo.find({ where: { id: In(branchIds) }, select: ['id', 'name'] }) : [],
    ]);
    const bankNames = new Map<string, string>(banks.map((b): [string, string] => [b.id, b.name]));
    const branchNames = new Map<string, string>(branches.map((b): [string, string] => [b.id, b.name]));
    return logs.map((log) => ({
      ...log,
      bankName: log.bankId ? (bankNames.get(log.bankId) ?? null) : null,
      branchName: log.branchId ? (branchNames.get(log.branchId) ?? null) : null,
    }));
  }

  private applyScope(
    qb: ReturnType<Repository<SystemLogEntity>['createQueryBuilder']>,
    user: UserEntity,
  ) {
    const scope = TenantScope.getScopeLevel(user);
    if (scope === ScopeLevel.BANK) {
      qb.andWhere('(log.bankId = :bankId OR log.bankId IS NULL)', {
        bankId: user.bankId,
      });
    } else if (scope === ScopeLevel.BRANCH) {
      qb.andWhere(
        '(log.branchId = :branchId OR (log.bankId = :bankId AND log.branchId IS NULL) OR log.bankId IS NULL)',
        { branchId: user.branchId, bankId: user.bankId },
      );
    }
    return scope;
  }

  // dateFrom/dateTo feed straight into a TypeORM query — an unvalidated
  // garbage string would otherwise reach Postgres as an uncaught
  // "invalid input syntax for type timestamp" 500 (the same class of bug
  // found and fixed across Reports/Billing this review round).
  private assertValidDateString(
    value: string | undefined,
    fieldName: string,
  ): void {
    if (!value) return;
    if (Number.isNaN(new Date(value).getTime())) {
      throw new CodedBadRequestException('SYSTEM_LOGS.INVALID_DATE', `${fieldName} must be a valid date.`, { fieldName });
    }
  }

  async list(
    user: UserEntity,
    filters: SystemLogFilters,
  ): Promise<{ data: SystemLogWithNames[]; total: number }> {
    this.assertValidDateString(filters.dateFrom, 'dateFrom');
    this.assertValidDateString(filters.dateTo, 'dateTo');
    const qb = this.repo
      .createQueryBuilder('log')
      .leftJoinAndSelect('log.actor', 'actor')
      .leftJoinAndSelect('log.resolver', 'resolver');
    const scope = this.applyScope(qb, user);

    // Platform viewers may additionally narrow to one bank/branch — everyone
    // else is already forced onto their own by applyScope() above.
    if (scope === ScopeLevel.PLATFORM) {
      if (filters.branchId)
        qb.andWhere('log.branchId = :fBranchId', {
          fBranchId: filters.branchId,
        });
      else if (filters.bankId)
        qb.andWhere('log.bankId = :fBankId', { fBankId: filters.bankId });
    }

    if (filters.severity)
      qb.andWhere('log.severity = :severity', { severity: filters.severity });
    if (filters.category)
      qb.andWhere('log.category = :category', { category: filters.category });
    if (filters.resolved != null)
      qb.andWhere('log.resolved = :resolved', { resolved: filters.resolved });
    if (filters.dateFrom)
      qb.andWhere('log.createdAt >= :dateFrom', { dateFrom: filters.dateFrom });
    if (filters.dateTo)
      qb.andWhere('log.createdAt <= :dateTo', { dateTo: filters.dateTo });
    if (filters.search) {
      qb.andWhere(
        '(log.message ILIKE :search OR log.reason ILIKE :search OR log.operation ILIKE :search)',
        {
          search: `%${filters.search}%`,
        },
      );
    }

    qb.orderBy('log.createdAt', 'DESC')
      .limit(filters.limit ?? 20)
      .offset(filters.offset ?? 0);

    const [data, total] = await qb.getManyAndCount();
    return { data: await this.attachNames(data), total };
  }

  async getOne(id: string, user: UserEntity): Promise<SystemLogWithNames> {
    const log = await this.repo.findOne({
      where: { id },
      relations: ['actor', 'resolver'],
    });
    if (!log) throw new CodedNotFoundException('SYSTEM_LOGS.ENTRY_NOT_FOUND', 'Log entry not found.');
    this.assertVisible(log, user);
    const [withNames] = await this.attachNames([log]);
    return withNames;
  }

  async resolve(
    id: string,
    user: UserEntity,
    resolutionNotes?: string,
  ): Promise<SystemLogEntity> {
    const log = await this.repo.findOne({ where: { id } });
    if (!log) throw new CodedNotFoundException('SYSTEM_LOGS.ENTRY_NOT_FOUND', 'Log entry not found.');
    this.assertVisible(log, user);
    log.resolved = true;
    log.resolvedBy = user.id;
    log.resolvedAt = new Date();
    log.resolutionNotes = resolutionNotes ?? null;
    return this.repo.save(log);
  }

  /** 404s (not 403) when out of scope — same "don't confirm the row even
   * exists" convention InterestCreditingService.getRun()'s caller uses. */
  private assertVisible(log: SystemLogEntity, user: UserEntity): void {
    if (TenantScope.isPlatformUser(user)) return;
    if (log.bankId === null) return; // platform-wide/global event
    if (log.bankId !== user.bankId)
      throw new CodedNotFoundException('SYSTEM_LOGS.ENTRY_NOT_FOUND', 'Log entry not found.');
    if (
      user.branchId &&
      log.branchId !== null &&
      log.branchId !== user.branchId
    ) {
      throw new CodedNotFoundException('SYSTEM_LOGS.ENTRY_NOT_FOUND', 'Log entry not found.');
    }
  }
}
