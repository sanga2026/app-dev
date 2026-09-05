import { Entity, Column, Index } from 'typeorm';
import { BaseBankingEntity } from './base-banking.entity';

/**
 * Generic field-level change history for entities editable after creation —
 * same shape as LoanTermsChangeLogEntity (`changes: {field: {old, new}}`,
 * one row per edit that actually changed something) but not tied to a
 * single parent entity, so Bank, Branch, and future entities can all log
 * into this one table instead of each needing their own dedicated table +
 * migration. `resource` + `entityId` together identify what changed —
 * mirrors DataAuditLogEntity's own resource/entityId pairing.
 *
 * Tier F (see rls-table-tiers.const.ts), same as every other audit-adjacent
 * table (data_audit_logs, access_logs, system_logs): protected by the
 * reading endpoint's own permission gate + an explicit resource/entityId
 * filter in the query, not by RLS.
 */
@Entity('entity_change_logs')
export class EntityChangeLogEntity extends BaseBankingEntity {
  @Index()
  @Column({ type: 'varchar', length: 50 })
  resource: string;

  @Index()
  @Column({ type: 'uuid' })
  entityId: string;

  // Denormalized purely so a bank/branch-scoped read can filter without a
  // join — nullable since a platform-level resource (e.g. a global account
  // product template) has no owning bank.
  @Index()
  @Column({ type: 'uuid', nullable: true })
  bankId: string | null;

  @Column({ type: 'uuid', nullable: true })
  branchId: string | null;

  @Column({ type: 'jsonb' })
  changes: Record<string, { old: unknown; new: unknown }>;
}
