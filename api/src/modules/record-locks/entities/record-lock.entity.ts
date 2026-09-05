// src/modules/record-locks/entities/record-lock.entity.ts

import { Entity, Column, Index, Unique } from 'typeorm';
import { BaseBankingEntity } from '../../../common/entities/base-banking.entity';

/**
 * ONE ROW = ONE RECORD CURRENTLY BEING EDITED BY SOMEONE.
 *
 * Generic, resource-agnostic — deliberately not a bespoke lock table per
 * entity type. `resource` is the same short lowercase name
 * RealtimeInterceptor already infers from the URL ('customers', 'banks',
 * 'branches', 'users', 'roles', 'account-products', 'accounts'), so the two
 * stay in the same vocabulary without needing a shared enum.
 *
 * A lock is treated as expired the moment `lastHeartbeatAt` is more than
 * RecordLockService.TTL_MINUTES old — checked at READ time in every
 * acquire/heartbeat/checkLock call. This intentionally means there is no
 * background sweep job required for correctness (an expired row just gets
 * overwritten the next time anyone acquires that resource+entityId); a
 * periodic cleanup of very old abandoned rows is a nice-to-have for table
 * hygiene only, never required for the locking logic itself to be correct.
 *
 * HARD-DELETE ONLY. `release()` must call `.delete()`, never
 * `softDelete()`/`.remove()` on a soft-delete path — `deletedAt` is
 * inherited from BaseBankingEntity but is not part of this table's
 * lifecycle; a "soft-deleted" lock would still collide with the unique
 * constraint below and block the next legitimate acquire.
 */
@Entity('record_locks')
@Unique(['resource', 'entityId'])
export class RecordLockEntity extends BaseBankingEntity {
  @Index()
  @Column({ type: 'varchar', length: 50 })
  resource: string;

  @Column({ type: 'uuid' })
  entityId: string;

  // Denormalized, same rationale as lockedByName below — every acquire/
  // heartbeat call already sends this (the caller always knows what it's
  // editing — an account number, a bank name, a customer name), previously
  // discarded entirely. Without it, the platform's own Record Locks admin
  // page had nothing to show for "what" but the raw entityId UUID, which
  // told a viewer nothing they could act on. Nullable — a lock acquired
  // before this column existed, or by a caller that genuinely has no better
  // label than the id, still works; the UI falls back to hiding the field
  // rather than showing the id in its place.
  @Column({ type: 'varchar', length: 200, nullable: true })
  entityDisplayName: string | null;

  // Scoping/display only — never used to enforce access, the caller's own
  // update endpoint already re-checks tenant scope independently.
  @Column({ type: 'uuid', nullable: true })
  bankId: string | null;

  @Column({ type: 'uuid', nullable: true })
  branchId: string | null;

  @Column({ type: 'uuid' })
  lockedByUserId: string;

  // Denormalized snapshot of who holds the lock, so the "locked by X"
  // message never needs a join and still reads correctly if the holder's
  // own name changes later.
  @Column({ type: 'varchar', length: 200 })
  lockedByName: string;

  @Column({ type: 'timestamptz' })
  lockedAt: Date;

  @Column({ type: 'timestamptz' })
  lastHeartbeatAt: Date;
}
