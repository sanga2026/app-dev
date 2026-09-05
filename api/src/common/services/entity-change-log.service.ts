import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { EntityChangeLogEntity } from '../entities/entity-change-log.entity';

/** Shared field-diffing + persistence for the generic change-history
 * feature — see EntityChangeLogEntity's own doc comment. Any service can
 * call `record()` after a save to log only the fields that actually
 * changed, and `list()` to read them back for a "History" section. */
@Injectable()
export class EntityChangeLogService {
  constructor(private readonly dataSource: DataSource) {}

  async record(params: {
    resource: string;
    entityId: string;
    before: Record<string, unknown>;
    after: Record<string, unknown>;
    trackedFields: string[];
    bankId: string | null;
    branchId?: string | null;
    userId: string;
  }): Promise<void> {
    const changes: Record<string, { old: unknown; new: unknown }> = {};
    for (const field of params.trackedFields) {
      const oldValue = params.before[field] ?? null;
      const newValue = params.after[field] ?? null;
      if (String(oldValue) === String(newValue)) continue; // no-op, don't log a non-change
      changes[field] = { old: oldValue, new: newValue };
    }
    if (Object.keys(changes).length === 0) return;

    const repo = this.dataSource.getRepository(EntityChangeLogEntity);
    await repo.save(
      repo.create({
        resource: params.resource,
        entityId: params.entityId,
        bankId: params.bankId,
        branchId: params.branchId ?? null,
        changes,
        createdBy: params.userId,
        updatedBy: params.userId,
      }),
    );
  }

  async list(
    resource: string,
    entityId: string,
    filters: { limit: number; offset: number; dateFrom?: string; dateTo?: string },
  ): Promise<{ data: EntityChangeLogEntity[]; total: number }> {
    const repo = this.dataSource.getRepository(EntityChangeLogEntity);
    const qb = repo
      .createQueryBuilder('log')
      .leftJoinAndSelect('log.creator', 'creator')
      .where('log.resource = :resource', { resource })
      .andWhere('log.entityId = :entityId', { entityId });
    if (filters.dateFrom) qb.andWhere('log.createdAt >= :dateFrom', { dateFrom: filters.dateFrom });
    if (filters.dateTo) qb.andWhere('log.createdAt <= :dateTo', { dateTo: filters.dateTo });

    const [data, total] = await qb
      .orderBy('log.createdAt', 'DESC')
      .skip(filters.offset)
      .take(filters.limit)
      .getManyAndCount();

    return { data, total };
  }
}
