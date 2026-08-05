import { ConflictException, Injectable } from '@nestjs/common';
import { DataSource, Repository } from 'typeorm';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { RecordLockEntity } from './entities/record-lock.entity';
import { UserEntity } from '../users/entities/user.entity';

/** "customers" -> "customer", "account-products" -> "account product" — for
 * the friendly "The <label> X is currently locked by Y" message. Falls back
 * to the raw resource key (still readable) for anything not listed here, so
 * a future resource never needs a code change here just to get a message. */
const RESOURCE_LABELS: Record<string, string> = {
  customers: 'customer',
  accounts: 'account',
  banks: 'bank',
  branches: 'branch',
  users: 'user',
  roles: 'role',
  'account-products': 'account product',
};

function displayNameOf(user: UserEntity): string {
  return (
    `${user.firstName} ${user.lastName}`.trim() || user.email || 'another user'
  );
}

function resourceLabel(resource: string): string {
  return RESOURCE_LABELS[resource] ?? resource;
}

/**
 * GENERIC RECORD LOCKING (pessimistic, per-record).
 *
 * Not a bespoke lock table per entity — one table keyed by (resource,
 * entityId), shared by every module that opts in. A lock is considered
 * expired the moment `lastHeartbeatAt` is older than TTL_MINUTES; that
 * expiry is evaluated at read time in every method below, so there is
 * deliberately no background sweep job required for correctness — an
 * abandoned lock (crashed tab, closed browser) simply becomes acquirable
 * again once its TTL lapses.
 *
 * Concurrency-safety: acquiring/renewing a lock runs inside a DB
 * transaction using `SELECT ... FOR UPDATE` (pessimistic_write) on any
 * EXISTING row for that (resource, entityId) — mirrors the exact pattern
 * NumberRangeService already uses for its own "prevent double-counting"
 * problem. For the case where no row exists yet (nothing to lock), a
 * concurrent first-ever acquire is instead caught via the table's own
 * UNIQUE(resource, entityId) constraint: if two acquires race to INSERT at
 * the same instant, the DB itself rejects the loser, which is treated the
 * same as losing the pessimistic-lock race.
 */
@Injectable()
export class RecordLockService {
  private static readonly TTL_MINUTES = 10;

  constructor(
    @InjectRepository(RecordLockEntity)
    private readonly lockRepo: Repository<RecordLockEntity>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
  ) {}

  private isExpired(lock: RecordLockEntity, now: Date): boolean {
    return (
      now.getTime() - lock.lastHeartbeatAt.getTime() >
      RecordLockService.TTL_MINUTES * 60 * 1000
    );
  }

  private lockedMessage(
    resource: string,
    displayName: string | undefined,
    lockedByName: string,
  ): string {
    const subject = displayName
      ? `${resourceLabel(resource)} "${displayName}"`
      : resourceLabel(resource);
    return `The ${subject} is currently locked by ${lockedByName}. Please wait until it's unlocked.`;
  }

  /** Same person, but a genuinely different edit session (another tab,
   * another browser, another device) — distinct wording from lockedMessage()
   * since naming them as their own lock-holder ("locked by You") would read
   * strangely; this instead tells them where to go look. */
  private selfLockedMessage(
    resource: string,
    displayName: string | undefined,
  ): string {
    const subject = displayName
      ? `${resourceLabel(resource)} "${displayName}"`
      : `this ${resourceLabel(resource)}`;
    return `You already have ${subject} open for editing in another tab or window. Finish or cancel that one first.`;
  }

  /** A locked-record conflict is an expected, self-correcting business state
   * (the other editor finishes or the TTL lapses) — not an operational
   * problem worth a System Log entry (SAP's ST22 dump log is the model here:
   * it captures genuine unhandled runtime dumps, not routine caught
   * exceptions). Tagged so SystemLogExceptionFilter's global 409-logging
   * bucket can skip specifically these while still logging every other
   * genuine conflict (e.g. a duplicate-registration 409 elsewhere is real
   * signal, and stays logged). */
  private lockConflict(message: string): ConflictException {
    const ex = new ConflictException(message);
    (ex as any).isExpectedLockConflict = true;
    return ex;
  }

  /**
   * Claims the lock for `user` — called only when a user opens a record for
   * editing (a genuinely NEW edit session), never for renewing one already
   * in progress (see heartbeat() for that). Throws ConflictException if
   * ANYONE holds an unexpired lock on this record already — including this
   * same user in a different tab/browser/device: two simultaneously-open
   * edit sessions for the same person risk the exact same lost-update
   * problem as two different people, just self-inflicted.
   */
  async acquire(
    resource: string,
    entityId: string,
    user: UserEntity,
    displayName?: string,
    bankId?: string | null,
    branchId?: string | null,
  ): Promise<RecordLockEntity> {
    return this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(RecordLockEntity);
      const now = new Date();

      const existing = await repo.findOne({
        where: { resource, entityId },
        lock: { mode: 'pessimistic_write' },
      });

      if (existing && !this.isExpired(existing, now)) {
        if (existing.lockedByUserId === user.id) {
          throw this.lockConflict(
            this.selfLockedMessage(resource, displayName),
          );
        }
        throw this.lockConflict(
          this.lockedMessage(resource, displayName, existing.lockedByName),
        );
      }

      if (existing) {
        // Only reachable when the existing row is expired (anyone's) —
        // reclaiming it is a fresh acquisition, so lockedAt resets too.
        existing.lockedByUserId = user.id;
        existing.lockedByName = displayNameOf(user);
        existing.lockedAt = now;
        existing.lastHeartbeatAt = now;
        if (bankId !== undefined) existing.bankId = bankId;
        if (branchId !== undefined) existing.branchId = branchId;
        return repo.save(existing);
      }

      const created = repo.create({
        resource,
        entityId,
        bankId: bankId ?? null,
        branchId: branchId ?? null,
        lockedByUserId: user.id,
        lockedByName: displayNameOf(user),
        lockedAt: now,
        lastHeartbeatAt: now,
      });

      try {
        return await repo.save(created);
      } catch (error: any) {
        // Two first-ever acquires raced past the SELECT above (nothing to
        // lock yet) and both tried to INSERT — the loser hits our own
        // UNIQUE(resource, entityId) constraint (Postgres code 23505).
        if (error?.code === '23505') {
          const winner = await repo.findOne({ where: { resource, entityId } });
          if (winner && !this.isExpired(winner, now)) {
            if (winner.lockedByUserId === user.id) {
              throw this.lockConflict(
                this.selfLockedMessage(resource, displayName),
              );
            }
            throw this.lockConflict(
              this.lockedMessage(resource, displayName, winner.lockedByName),
            );
          }
        }
        throw error;
      }
    });
  }

  /**
   * Renews the lock for a session that ALREADY holds it — called on the
   * frontend's periodic keep-alive while a record stays open for editing.
   * Deliberately separate from acquire(): the tab that legitimately holds
   * the lock must always be able to renew it, even though a NEW edit
   * session for that same user elsewhere is now rejected by acquire() above.
   * Only rejects if someone else has since taken over (this session's lock
   * expired and another user — or another tab of this same user — claimed
   * it in the meantime); otherwise claims/renews it as this session's.
   */
  async heartbeat(
    resource: string,
    entityId: string,
    user: UserEntity,
    displayName?: string,
  ): Promise<RecordLockEntity> {
    return this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(RecordLockEntity);
      const now = new Date();

      const existing = await repo.findOne({
        where: { resource, entityId },
        lock: { mode: 'pessimistic_write' },
      });

      if (
        existing &&
        existing.lockedByUserId !== user.id &&
        !this.isExpired(existing, now)
      ) {
        throw this.lockConflict(
          this.lockedMessage(resource, displayName, existing.lockedByName),
        );
      }

      if (existing) {
        existing.lockedByUserId = user.id;
        existing.lockedByName = displayNameOf(user);
        existing.lastHeartbeatAt = now;
        return repo.save(existing);
      }

      const created = repo.create({
        resource,
        entityId,
        lockedByUserId: user.id,
        lockedByName: displayNameOf(user),
        lockedAt: now,
        lastHeartbeatAt: now,
      });
      return repo.save(created);
    });
  }

  /**
   * Read-only save-time guard — called from inside a target entity's own
   * update() method, right after loading the record, as defense in depth.
   * Never creates or mutates a lock row; only rejects if someone ELSE
   * genuinely, currently holds it. Silent no-op if unlocked, expired, or
   * already owned by the caller (including the case where the caller never
   * called acquire() at all — a direct PATCH by the lock's rightful holder
   * must never be blocked by its own lock).
   */
  async checkLock(
    resource: string,
    entityId: string,
    user: UserEntity,
    displayName?: string,
  ): Promise<void> {
    const existing = await this.lockRepo.findOne({
      where: { resource, entityId },
    });
    if (!existing) return;
    if (existing.lockedByUserId === user.id) return;
    if (this.isExpired(existing, new Date())) return;
    throw this.lockConflict(
      this.lockedMessage(resource, displayName, existing.lockedByName),
    );
  }

  /**
   * Frees the lock — called on cancel, on a successful save, and
   * best-effort on navigating away. Deletes only if still owned by the
   * caller; never errors if the lock was already released or had expired
   * (releasing a lock you no longer hold is a normal, harmless race, not a
   * bug). Hard delete only — see RecordLockEntity's class comment.
   */
  async release(
    resource: string,
    entityId: string,
    user: UserEntity,
  ): Promise<void> {
    await this.lockRepo.delete({ resource, entityId, lockedByUserId: user.id });
  }
}
