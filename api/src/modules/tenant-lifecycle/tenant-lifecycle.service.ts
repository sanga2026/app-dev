import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { CodedBadRequestException } from '../../common/utils/coded-exception.util';
import { TenantLifecycleEventEntity } from './entities/tenant-lifecycle-event.entity';
import { LIFECYCLE_REASONS, LifecycleAction } from './lifecycle.constants';

interface Actor { id?: string | null; firstName?: string | null; lastName?: string | null; email?: string | null }

@Injectable()
export class TenantLifecycleService {
  private readonly logger = new Logger(TenantLifecycleService.name);

  constructor(
    @InjectRepository(TenantLifecycleEventEntity) private readonly repo: Repository<TenantLifecycleEventEntity>,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  /** Branch and bank names sit under row security; callers have already
   * been limited to one bank (or are platform staff), so read them in the
   * platform scope inside a short transaction. */
  private scoped<T>(sql: string, params: unknown[]): Promise<T> {
    return this.dataSource.transaction(async (m) => {
      await m.query(`SELECT set_config('app.platform_scope', 'on', true)`);
      return m.query(sql, params);
    });
  }

  /**
   * Checks the reason for a switch-off action: one of the offered codes,
   * and a note when the code is OTHER. Throws a coded 400 otherwise.
   */
  assertReason(action: keyof typeof LIFECYCLE_REASONS, reasonCode?: string | null, note?: string | null): void {
    const allowed = LIFECYCLE_REASONS[action] as readonly string[];
    if (!reasonCode || !allowed.includes(reasonCode)) {
      throw new CodedBadRequestException('LIFECYCLE.REASON_REQUIRED', 'Choose a reason for this change.', { allowed: allowed.join(', ') });
    }
    if (reasonCode === 'OTHER' && !(note ?? '').trim()) {
      throw new CodedBadRequestException('LIFECYCLE.NOTE_REQUIRED', 'Describe the reason in a few words.');
    }
  }

  /** Never fails the action it records: a lost history line is logged, not thrown. */
  async record(e: {
    bankId: string;
    branchId?: string | null;
    action: LifecycleAction;
    reasonCode?: string | null;
    note?: string | null;
    actor?: Actor | null;
    details?: Record<string, unknown> | null;
  }): Promise<void> {
    try {
      const name = e.actor ? [e.actor.firstName, e.actor.lastName].filter(Boolean).join(' ') || e.actor.email || null : null;
      await this.repo.insert({
        bankId: e.bankId,
        branchId: e.branchId ?? null,
        action: e.action,
        reasonCode: e.reasonCode ?? null,
        note: (e.note ?? '').trim() || null,
        actorId: e.actor?.id ?? null,
        actorName: name,
        details: (e.details ?? null) as any,
      });
    } catch (err: any) {
      this.logger.error(`[LIFECYCLE] could not record ${e.action} for bank ${e.bankId}: ${err?.message ?? err}`);
    }
  }

  async listForBank(bankId: string, limit = 50, offset = 0) {
    const take = Math.min(Math.max(limit, 1), 200);
    const skip = Math.max(offset, 0);
    const [data, count] = await Promise.all([
      this.scoped<any[]>(
        `SELECT e.id, e.branch_id AS "branchId", br.name AS "branchName", e.action, e.reason_code AS "reasonCode",
                e.note, e.actor_name AS "actorName", e.details, e.created_at AS "createdAt"
           FROM tenant_lifecycle_events e
           LEFT JOIN branches br ON br.id = e.branch_id
          WHERE e.bank_id = $1
          ORDER BY e.created_at DESC
          LIMIT $2 OFFSET $3`,
        [bankId, take, skip],
      ),
      this.repo.count({ where: { bankId } }),
    ]);
    return { data, total: count };
  }

  /** The newest events across every bank (platform dashboard), with bank and branch names. */
  async recent(limit = 15) {
    return this.scoped<any[]>(
      `SELECT e.id, e.bank_id AS "bankId", b.name AS "bankName", e.branch_id AS "branchId", br.name AS "branchName",
              e.action, e.reason_code AS "reasonCode", e.note, e.actor_name AS "actorName", e.created_at AS "createdAt"
         FROM tenant_lifecycle_events e
         JOIN banks b ON b.id = e.bank_id
         LEFT JOIN branches br ON br.id = e.branch_id
        ORDER BY e.created_at DESC
        LIMIT $1`,
      [Math.min(Math.max(limit, 1), 100)],
    );
  }
}
