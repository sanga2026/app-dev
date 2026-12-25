import { Injectable, Logger } from '@nestjs/common';
import * as crypto from 'crypto';
import { UserEntity } from '../users/entities/user.entity';

export type PendingLoginStatus = 'pending' | 'approved' | 'declined' | 'timeout';

export interface PendingLoginResult {
  success: boolean;
  access_token: string;
  refresh_token: string;
  user: unknown;
}

interface PendingLogin {
  id: string;
  userId: string;
  user: UserEntity;
  device: string;
  ipAddress: string;
  userAgent: string;
  status: PendingLoginStatus;
  createdAt: number;
  /** Seconds this request waits before it times out. */
  timeoutSeconds: number;
  /** Hash of the new device's key; trusted once approved. Null for an old
   *  client that sends no key (approved once, but not remembered). */
  deviceKeyHash: string | null;
  /** SELF = the user's own signed-in device; MANAGER = their branch manager
   *  or bank admin (nobody of their own was online). */
  approverKind: 'SELF' | 'MANAGER';
  /** Who may answer: the user, plus approverIds when MANAGER. */
  approverIds: string[];
  /** Who answered (filled on approve/decline). */
  respondedBy?: string;
  result?: PendingLoginResult;
}

export const LOGIN_APPROVAL_TIMEOUT_SECONDS = 60;
/** A manager may need longer to see the request. */
export const MANAGER_APPROVAL_TIMEOUT_SECONDS = 300;
// Resolved records stay around briefly after settling so a requester whose
// poll cycle lands just after the decision still sees the final state
// instead of a 404, then get swept — this is in-memory (single-instance
// deployment, same assumption GlobalSettingsService's cache already makes),
// not durable storage, so it must never grow unbounded.
const CLEANUP_DELAY_MS = 2 * 60 * 1000;

/**
 * Holds "someone is trying to sign in as you from another device" requests
 * between the moment credentials are validated and the moment the
 * already-logged-in user approves or declines them. Deliberately in-memory:
 * these are seconds-scale, single-round-trip handshakes, not something that
 * needs to survive a server restart.
 */
@Injectable()
export class LoginApprovalService {
  private readonly logger = new Logger(LoginApprovalService.name);
  private readonly pending = new Map<string, PendingLogin>();

  create(params: {
    user: UserEntity;
    device: string;
    ipAddress: string;
    userAgent: string;
    deviceKeyHash?: string | null;
    approverKind?: 'SELF' | 'MANAGER';
    approverIds?: string[];
  }): PendingLogin {
    const timeoutSeconds = params.approverKind === 'MANAGER' ? MANAGER_APPROVAL_TIMEOUT_SECONDS : LOGIN_APPROVAL_TIMEOUT_SECONDS;
    const id = crypto.randomUUID();
    const record: PendingLogin = {
      id,
      userId: params.user.id,
      user: params.user,
      device: params.device,
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
      status: 'pending',
      createdAt: Date.now(),
      timeoutSeconds,
      deviceKeyHash: params.deviceKeyHash ?? null,
      approverKind: params.approverKind ?? 'SELF',
      approverIds: params.approverIds ?? [],
    };
    this.pending.set(id, record);

    setTimeout(() => {
      const current = this.pending.get(id);
      if (current && current.status === 'pending') {
        current.status = 'timeout';
        this.logger.warn(
          `[LOGIN_APPROVAL_TIMEOUT] Pending request ${id} for user ${current.userId} went unanswered.`,
        );
        setTimeout(() => this.pending.delete(id), CLEANUP_DELAY_MS);
      }
    }, timeoutSeconds * 1000);

    return record;
  }

  get(id: string): PendingLogin | undefined {
    return this.pending.get(id);
  }

  /** Flips a still-pending record to approved/declined. Returns null if it
   * was already resolved (or timed out) by the time this ran. */
  resolve(id: string, approved: boolean, respondedBy?: string): PendingLogin | null {
    const record = this.pending.get(id);
    if (!record || record.status !== 'pending') return null;
    record.status = approved ? 'approved' : 'declined';
    record.respondedBy = respondedBy;
    setTimeout(() => this.pending.delete(id), CLEANUP_DELAY_MS);
    return record;
  }

  attachResult(id: string, result: PendingLoginResult): void {
    const record = this.pending.get(id);
    if (record) record.result = result;
  }
}
