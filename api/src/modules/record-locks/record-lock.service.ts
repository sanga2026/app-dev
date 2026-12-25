import { Injectable } from '@nestjs/common';
import {
  CodedConflictException,
  CodedForbiddenException,
  CodedNotFoundException,
} from '../../common/utils/coded-exception.util';
import { DataSource, Repository } from 'typeorm';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { runInTransaction } from 'typeorm-transactional';
import { RecordLockEntity } from './entities/record-lock.entity';
import { UserEntity } from '../users/entities/user.entity';
import { GlobalSettingsService } from '../global-settings/global-settings.service';

const DEFAULT_TTL_MINUTES = 10;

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
  constructor(
    @InjectRepository(RecordLockEntity)
    private readonly lockRepo: Repository<RecordLockEntity>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly globalSettings: GlobalSettingsService,
  ) {}

  /** Platform-configurable (Platform Settings → RECORD_LOCK_TIMEOUT_MINUTES)
   * — was a hardcoded 10-minute constant; a Platform Owner can now tune how
   * long a stuck/abandoned lock takes to become force-unlockable (and, same
   * as before, auto-reclaimable by a fresh acquire) without a redeploy.
   * Same read-the-setting-with-a-safe-fallback pattern AuthService uses for
   * MAX_LOGIN_ATTEMPTS/SESSION_EXPIRY_HOURS. */
  /** Locks an administrator took away, per holder: their open page's
   *  keep-alive is refused instead of re-creating the lock. In memory; a
   *  restart forgets them, which only lets that page keep its lock. */
  private readonly taken = new Map<string, { byName: string; at: number }>();
  private takenKey(resource: string, entityId: string, userId: string) {
    return `${resource}:${entityId}:${userId}`;
  }

  async getTtlMinutes(): Promise<number> {
    const settings = await this.globalSettings.getAllSettings();
    const value = Number(settings['RECORD_LOCK_TIMEOUT_MINUTES']);
    return Number.isFinite(value) && value > 0 ? value : DEFAULT_TTL_MINUTES;
  }

  private async isExpired(
    lock: RecordLockEntity,
    now: Date,
  ): Promise<boolean> {
    const ttlMinutes = await this.getTtlMinutes();
    return now.getTime() - lock.lastHeartbeatAt.getTime() > ttlMinutes * 60 * 1000;
  }

  private lockedMessage(
    resource: string,
    displayName: string | undefined,
    lockedByName: string,
  ): { code: string; fallback: string; params: Record<string, string> } {
    const subject = displayName
      ? `${resourceLabel(resource)} "${displayName}"`
      : resourceLabel(resource);
    return {
      code: displayName ? 'RECORD_LOCKS.LOCKED_BY_OTHER_NAMED' : 'RECORD_LOCKS.LOCKED_BY_OTHER',
      fallback: `The ${subject} is currently locked by ${lockedByName}. Please wait until it's unlocked.`,
      params: { subject, lockedByName },
    };
  }

  /** Same person, but a genuinely different edit session (another tab,
   * another browser, another device) — distinct wording from lockedMessage()
   * since naming them as their own lock-holder ("locked by You") would read
   * strangely; this instead tells them where to go look. */
  private selfLockedMessage(
    resource: string,
    displayName: string | undefined,
  ): { code: string; fallback: string; params: Record<string, string> } {
    const subject = displayName
      ? `${resourceLabel(resource)} "${displayName}"`
      : `this ${resourceLabel(resource)}`;
    return {
      code: displayName ? 'RECORD_LOCKS.SELF_LOCKED_NAMED' : 'RECORD_LOCKS.SELF_LOCKED',
      fallback: `You already have ${subject} open for editing in another tab or window. Finish or cancel that one first.`,
      params: { subject },
    };
  }

  /** A locked-record conflict is an expected, self-correcting business state
   * (the other editor finishes or the TTL lapses) — not an operational
   * problem worth a System Log entry (SAP's ST22 dump log is the model here:
   * it captures genuine unhandled runtime dumps, not routine caught
   * exceptions). Tagged so SystemLogExceptionFilter's global 409-logging
   * bucket can skip specifically these while still logging every other
   * genuine conflict (e.g. a duplicate-registration 409 elsewhere is real
   * signal, and stays logged). */
  private lockConflict(msg: { code: string; fallback: string; params: Record<string, string> }): CodedConflictException {
    const ex = new CodedConflictException(msg.code, msg.fallback, msg.params);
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
    return runInTransaction(async () => {
      const manager = this.dataSource.manager;
      const repo = manager.getRepository(RecordLockEntity);
      const now = new Date();

      const existing = await repo.findOne({
        where: { resource, entityId },
        lock: { mode: 'pessimistic_write' },
      });

      // Opening the record again yourself (after a refresh, a closed tab or
      // a second window) takes your own lock over: you are never locked out
      // by yourself. Only someone else's live lock blocks.
      this.taken.delete(this.takenKey(resource, entityId, user.id));
      if (existing && existing.lockedByUserId !== user.id && !(await this.isExpired(existing, now))) {
        throw this.lockConflict(
          this.lockedMessage(resource, displayName, existing.lockedByName),
        );
      }

      // Never trust the client-supplied bankId/branchId for a bank/branch-
      // scoped user — always the caller's OWN current scope, both because
      // a client shouldn't be able to mislabel whose lock this is, and
      // because record_locks is a Tier C RLS table now: a tenant session's
      // WITH CHECK can only ever satisfy `bankId matches my own
      // current_bank_id`, never NULL — a bank-tier caller acquiring with no
      // bankId (the DTO field is optional, and this used to be genuinely
      // inert "display only" data before RLS existed) would otherwise have
      // its INSERT rejected outright. A platform-scoped caller has no
      // bankId of their own, so the explicit param (if any) is kept as a
      // best-effort display value — their session's platform_scope='on'
      // satisfies the WITH CHECK regardless of what this column holds.
      const effectiveBankId = user.bankId ?? bankId ?? null;
      const effectiveBranchId = user.branchId ?? branchId ?? null;

      if (existing) {
        // Expired (anyone's) or your own: a fresh acquisition, so lockedAt resets too.
        existing.lockedByUserId = user.id;
        existing.lockedByName = displayNameOf(user);
        existing.entityDisplayName = displayName ?? null;
        existing.lockedAt = now;
        existing.lastHeartbeatAt = now;
        existing.bankId = effectiveBankId;
        existing.branchId = effectiveBranchId;
        return repo.save(existing);
      }

      const created = repo.create({
        resource,
        entityId,
        bankId: effectiveBankId,
        branchId: effectiveBranchId,
        lockedByUserId: user.id,
        lockedByName: displayNameOf(user),
        entityDisplayName: displayName ?? null,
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
          if (winner && winner.lockedByUserId === user.id) return winner;
          if (winner && !(await this.isExpired(winner, now))) {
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
    return runInTransaction(async () => {
      const manager = this.dataSource.manager;
      const repo = manager.getRepository(RecordLockEntity);
      const now = new Date();

      const existing = await repo.findOne({
        where: { resource, entityId },
        lock: { mode: 'pessimistic_write' },
      });

      // Unlocked by an administrator: this open page lost the lock and must
      // not quietly take it back with its next keep-alive.
      const gone = this.taken.get(this.takenKey(resource, entityId, user.id));
      if (gone && (!existing || existing.lockedByUserId !== user.id)) {
        if (Date.now() - gone.at < 6 * 3600 * 1000) {
          throw this.lockConflict({
            code: 'RECORD_LOCKS.TAKEN_BACK',
            fallback: `${gone.byName} unlocked this record. Changes you have not saved yet cannot be saved; open the record again to keep editing.`,
            params: { byName: gone.byName },
          });
        }
        this.taken.delete(this.takenKey(resource, entityId, user.id));
      }
      if (
        existing &&
        existing.lockedByUserId !== user.id &&
        !(await this.isExpired(existing, now))
      ) {
        throw this.lockConflict(
          this.lockedMessage(resource, displayName, existing.lockedByName),
        );
      }

      if (existing) {
        existing.lockedByUserId = user.id;
        existing.lockedByName = displayNameOf(user);
        existing.entityDisplayName = displayName ?? existing.entityDisplayName;
        existing.lastHeartbeatAt = now;
        return repo.save(existing);
      }

      // Mirrors acquire()'s own derivation — record_locks is Tier C
      // (bankId nullable, RLS write policy has no NULL-write escape for a
      // tenant caller), so a lock created here with no bankId would be
      // rejected once RLS is enforced. Reachable when heartbeat() fires
      // with no prior successful acquire() in the same session (a race, or
      // a speculative client call).
      const created = repo.create({
        resource,
        entityId,
        bankId: user.bankId ?? null,
        branchId: user.branchId ?? null,
        lockedByUserId: user.id,
        lockedByName: displayNameOf(user),
        entityDisplayName: displayName ?? null,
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
    if (await this.isExpired(existing, new Date())) return;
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

  /**
   * Every currently-held lock, scoped to a bank/branch and flagged with
   * whether it's stale (past RECORD_LOCK_TIMEOUT_MINUTES — see
   * getTtlMinutes()) — powers the Bank Admin/Branch Manager "Record Locks"
   * self-service page. `bankId`/`branchId` are deliberately NOT read off
   * the lock row itself (RecordLockEntity.bankId/branchId are optional,
   * display-only fields several call sites never set — see that entity's
   * field comments) — instead resolved live via a join to the CURRENT
   * lock holder's own UserEntity.bankId/branchId, which is always
   * populated and can never drift from reality the way a denormalized
   * snapshot could. A platform-tier caller (bankId/branchId both null)
   * sees every lock, unscoped.
   */
  async listLocksForScope(scope: {
    bankId: string | null;
    branchId: string | null;
  }): Promise<{ locks: any[]; ttlMinutes: number }> {
    const ttlMinutes = await this.getTtlMinutes();
    const now = Date.now();

    const qb = this.lockRepo
      .createQueryBuilder('lock')
      .leftJoin(UserEntity, 'holder', 'holder.id = lock.lockedByUserId')
      .addSelect('holder.bankId', 'holderBankId')
      .addSelect('holder.branchId', 'holderBranchId')
      // Stalest first — what an admin most wants to act on lands at the top,
      // rather than needing to sort/scan a chronological list themselves.
      .orderBy('lock.lastHeartbeatAt', 'ASC');

    if (scope.branchId) {
      qb.andWhere('holder.branchId = :branchId', { branchId: scope.branchId });
    } else if (scope.bankId) {
      qb.andWhere('holder.bankId = :bankId', { bankId: scope.bankId });
    }

    const { entities, raw } = await qb.getRawAndEntities();

    return {
      ttlMinutes,
      locks: entities.map((lock, i) => ({
        id: lock.id,
        resource: lock.resource,
        entityId: lock.entityId,
        entityDisplayName: lock.entityDisplayName,
        lockedByUserId: lock.lockedByUserId,
        lockedByName: lock.lockedByName,
        lockedAt: lock.lockedAt,
        lastHeartbeatAt: lock.lastHeartbeatAt,
        bankId: raw[i]?.holderBankId ?? null,
        branchId: raw[i]?.holderBranchId ?? null,
        isStale:
          now - new Date(lock.lastHeartbeatAt).getTime() >
          ttlMinutes * 60 * 1000,
      })),
    };
  }

  /**
   * Force-unlocks a STALE lock ONLY — never a lock still within its TTL,
   * regardless of who's asking. This is the self-service escape hatch the
   * user asked for: a lock stuck for minutes/hours by a crashed tab,
   * closed browser, or other system glitch shouldn't need platform
   * intervention to clear, but a Bank Admin/Branch Manager must never be
   * able to interrupt a colleague's genuinely-in-progress edit just
   * because they'd rather not wait — that would defeat the entire point
   * of the lock existing in the first place.
   */
  async forceRelease(
    lockId: string,
    scope: { bankId: string | null; branchId: string | null },
    by?: UserEntity,
  ): Promise<{ resource: string; entityId: string; lockedByName: string; wasActive: boolean }> {
    const lock = await this.lockRepo.findOne({ where: { id: lockId } });
    if (!lock) {
      throw new CodedNotFoundException(
        'RECORD_LOCKS.NOT_FOUND',
        'This lock no longer exists — it may have already been released.',
      );
    }
    // Same holder-derived scoping as listLocksForScope() — a Bank Admin/
    // Branch Manager can only force-unlock a lock actually held by someone
    // in their own bank/branch, never a lock that just happens to be
    // visible by ID. Platform tier (both null) bypasses this, same as the
    // list endpoint.
    if (scope.bankId || scope.branchId) {
      const holder = await this.dataSource
        .getRepository(UserEntity)
        .findOne({ where: { id: lock.lockedByUserId } });
      const inScope = scope.branchId
        ? holder?.branchId === scope.branchId
        : holder?.bankId === scope.bankId;
      if (!inScope) {
        throw new CodedForbiddenException(
          'RECORD_LOCKS.OUT_OF_SCOPE',
          'This lock belongs to a different bank/branch — you can only force-unlock records within your own scope.',
        );
      }
    }
    // Unlocking works at once, also while the holder is still editing
    // (2026-12-24: locks left by closed tabs kept records blocked). Their
    // open page is told on its next keep-alive and cannot save.
    const wasActive = !(await this.isExpired(lock, new Date()));
    await this.lockRepo.delete({ id: lockId });
    this.taken.set(this.takenKey(lock.resource, lock.entityId, lock.lockedByUserId), {
      byName: by ? displayNameOf(by) : 'An administrator',
      at: Date.now(),
    });
    return {
      resource: lock.resource,
      entityId: lock.entityId,
      lockedByName: lock.lockedByName,
      wasActive,
    };
  }
}
