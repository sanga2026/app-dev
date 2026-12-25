import { IsNull } from 'typeorm';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as crypto from 'crypto';
import { SessionEntity } from './entities/session.entity';
import { TrustedDeviceEntity } from './entities/trusted-device.entity';
import { simplifyUserAgent } from './session.util';
import {
  CodedNotFoundException,
  CodedForbiddenException,
} from '../../../common/utils/coded-exception.util';

@Injectable()
export class SessionService {
  constructor(
    @InjectRepository(SessionEntity)
    private readonly sessionRepo: Repository<SessionEntity>,
    @InjectRepository(TrustedDeviceEntity)
    private readonly deviceRepo: Repository<TrustedDeviceEntity>,
  ) {}

  // ── Trusted devices ─────────────────────────────────────────────────────
  /** The stored form of a device key: never the key itself. */
  static deviceKeyHash(userId: string, deviceKey: string): string {
    return crypto.createHash('sha256').update(`${userId}:${deviceKey}`).digest('hex');
  }

  findTrustedDevice(userId: string, keyHash: string): Promise<TrustedDeviceEntity | null> {
    return this.deviceRepo.findOne({ where: { userId, keyHash, revokedAt: IsNull() } });
  }

  countTrustedDevices(userId: string): Promise<number> {
    return this.deviceRepo.count({ where: { userId, revokedAt: IsNull() } });
  }

  /** Trusts the device (again, if it was removed before). */
  async trustDevice(userId: string, keyHash: string, label: string, approvedBy: string | null): Promise<TrustedDeviceEntity> {
    const old = await this.deviceRepo.findOne({ where: { userId, keyHash } });
    if (old) {
      old.revokedAt = null; old.label = label.slice(0, 120); old.approvedBy = approvedBy; old.lastUsedAt = new Date();
      return this.deviceRepo.save(old);
    }
    return this.deviceRepo.save(this.deviceRepo.create({ userId, keyHash, label: label.slice(0, 120), approvedBy, lastUsedAt: new Date() }));
  }

  async touchTrustedDevice(id: string): Promise<void> {
    await this.deviceRepo.update(id, { lastUsedAt: new Date() });
  }

  async listTrustedDevices(userId: string, currentSessionId?: string | null) {
    const rows = await this.deviceRepo.find({ where: { userId, revokedAt: IsNull() }, order: { lastUsedAt: 'DESC' } });
    let currentDeviceId: string | null = null;
    if (currentSessionId) currentDeviceId = (await this.sessionRepo.findOne({ where: { id: currentSessionId } }))?.trustedDeviceId ?? null;
    return rows.map((d) => ({ id: d.id, label: d.label, createdAt: d.createdAt, lastUsedAt: d.lastUsedAt, isCurrent: d.id === currentDeviceId }));
  }

  /** Removes a trusted device and signs out every session it has. */
  async revokeTrustedDevice(id: string, userId: string): Promise<void> {
    const d = await this.deviceRepo.findOne({ where: { id } });
    if (!d || d.userId !== userId) throw new CodedNotFoundException('AUTH.DEVICE_NOT_FOUND', 'Device not found.');
    await this.deviceRepo.update(id, { revokedAt: new Date() });
    await this.sessionRepo.update({ trustedDeviceId: id, isActive: true }, { isActive: false });
  }


  // modules/session/session.service.ts

  async createSession(
    data: {
      userId: string;
      device: string;
      ipAddress: string;
      refreshTokenHash: string;
      trustedDeviceId?: string | null;
    },
    // The login-approval flow (AuthService.respondToPendingLogin) sets this —
    // that login was already confirmed as a genuinely separate device by a
    // human approving it, so it must always get its own row. Without this,
    // two sessions that happen to share a device+IP fingerprint (same
    // browser/machine in practice — the common case while testing, and a
    // real risk behind NAT) would silently collapse into ONE row here,
    // meaning the approver's own session and the just-approved one become
    // the same session: revoking/logging out either one kills both, and the
    // next login attempt wrongly sails through ungated because
    // hasActiveSession() no longer finds anything.
    forceNew = false,
  ): Promise<SessionEntity> {
    // 🔍 1. Check if an active session already exists for this specific Device & IP
    const existingSession = forceNew
      ? null
      : await this.sessionRepo.findOne({
          where: {
            userId: data.userId,
            device: data.device,
            ipAddress: data.ipAddress,
            isActive: true, // Only match currently active ones
          },
        });

    if (existingSession) {
      // 🔄 2. UPDATE: If it exists, just refresh the activity and token
      existingSession.lastActive = new Date();
      existingSession.refreshTokenHash = data.refreshTokenHash;
      return await this.sessionRepo.save(existingSession);
    }

    // ✨ 3. INSERT: If no match (or forceNew), create a brand new session entry
    const newSession = this.sessionRepo.create({
      ...data,
      isActive: true,
    });

    return await this.sessionRepo.save(newSession);
  }
  async updateRefreshTokenHash(sessionId: string, hash: string): Promise<void> {
    await this.sessionRepo.update(sessionId, {
      refreshTokenHash: hash,
      lastActive: new Date(),
    });
  }

  /**
   * 📡 Fetch all active sessions for a user
   */
  /**
   * 🛡️ Hacker-Free & Performant Session Retrieval
   * @param userId - Extracted from verified JWT
   * @param currentUA - Raw User-Agent from current request headers
   * @param currentIP - IP address from current request
   */

  /**
   * Centralizes the 'isCurrent' identification logic to protect the active session.
   * Paginated — `lastActive` is bumped on every silent token refresh (see
   * `updateRefreshTokenHash`), so the current session's timestamp is almost
   * always the most recent of the set and naturally sorts onto page 1 without
   * needing a cross-page "pin to top" trick; the within-page re-sort below
   * just tidies up the rare tie/edge case.
   */
  async findAllByUserId(
    userId: string,
    currentUA: string | undefined,
    currentIP: string | undefined,
    limit: number,
    offset: number,
  ): Promise<{ data: any[]; total: number }> {
    // 1. Database Optimization: Fetch one page of active sessions
    const [sessions, total] = await this.sessionRepo.findAndCount({
      where: {
        userId,
        isActive: true,
      },
      order: {
        lastActive: 'DESC', // Initial chronological sort
      },
      take: limit,
      skip: offset,
    });

    // 2. Normalize Current Metadata
    const rawUA = currentUA || '';
    const rawIP = currentIP || '';
    const simplifiedCurrentUA = simplifyUserAgent(rawUA);

    const normalize = (ip: string) =>
      ip === '::1' || ip.includes('127.0.0.1') ? '127.0.0.1' : ip;

    const normalizedCurrentIP = normalize(rawIP);

    // 3. Mapping, Identification & Within-Page Sorting
    const data = sessions
      .map((session) => {
        const normalizedStoredIP = normalize(session.ipAddress);

        // 🛡️ The Security Match
        const isCurrent =
          session.device === simplifiedCurrentUA &&
          normalizedStoredIP === normalizedCurrentIP;

        return {
          id: session.id,
          device: session.device,
          ipAddress: session.ipAddress,
          lastActive: session.lastActive,
          isCurrent: isCurrent,
          trusted: !!session.trustedDeviceId,
        };
      })
      .sort((a, b) => {
        // 🚀 THE ADJUSTMENT:
        // If 'a' is current, move it to the top (-1)
        // If 'b' is current, move it to the top (1)
        // Otherwise, keep the original 'DESC' order (0)
        if (a.isCurrent) return -1;
        if (b.isCurrent) return 1;
        return 0;
      });

    return { data, total };
  }

  // modules/session/session.service.ts

  async isSessionActive(sessionId: string): Promise<boolean> {
    const session = await this.sessionRepo.findOne({
      where: {
        id: sessionId,
        isActive: true,
      },
    });

    // Returns true if found and active, false otherwise
    return !!session;
  }

  /**
   * Verifies the presented refresh token is the one currently on file for
   * this session, not just a signature/expiry check. Without this, a stolen
   * refresh token stays usable for its entire 7-day life even after the
   * legitimate client rotates past it on every /auth/refresh call — the hash
   * was being written on each rotation but nothing ever read it back, so an
   * older, superseded token still passed. On mismatch the session is revoked
   * outright: a wrong-hash presentation with a validly-signed, unexpired,
   * still-active-session token is what a replayed/stolen token looks like,
   * so treat it as a confirmed compromise rather than a soft failure.
   */
  async validateRefreshToken(
    sessionId: string,
    refreshToken: string,
  ): Promise<boolean> {
    const session = await this.sessionRepo.findOne({
      where: { id: sessionId, isActive: true },
    });
    if (!session) return false;
    const presentedHash = crypto
      .createHash('sha256')
      .update(refreshToken)
      .digest('hex');
    if (presentedHash !== session.refreshTokenHash) {
      await this.sessionRepo.update(sessionId, { isActive: false });
      return false;
    }
    return true;
  }
  /**
   * 🚫 Revoke a specific session
   */
  async revoke(sessionId: string, userId: string): Promise<void> {
    const session = await this.sessionRepo.findOne({
      where: { id: sessionId },
    });

    if (!session) throw new CodedNotFoundException('AUTH.SESSION_NOT_FOUND', 'Session not found.');

    // 🛡️ IDOR Protection: User can only kill their own sessions
    if (session.userId !== userId) {
      throw new CodedForbiddenException('AUTH.UNAUTHORIZED_SESSION_REVOKE', 'You are not authorized to revoke this session.');
    }

    // Signing a session out from Profile also stops trusting its device, so
    // that device has to be approved again (2026-12-24).
    if (session.trustedDeviceId) {
      await this.deviceRepo.update(session.trustedDeviceId, { revokedAt: new Date() });
      await this.sessionRepo.update({ trustedDeviceId: session.trustedDeviceId, isActive: true }, { isActive: false });
    }
    await this.sessionRepo.delete(sessionId);
  }

  /**
   * Full row lookup for JwtStrategy's per-request check — needs `createdAt`
   * (not just the boolean isSessionActive() gives) to enforce the platform's
   * configurable session-expiry policy alongside the existing revoked check.
   */
  async findActiveSession(sessionId: string): Promise<SessionEntity | null> {
    return this.sessionRepo.findOne({
      where: { id: sessionId, isActive: true },
    });
  }

  /**
   * The platform's SESSION_EXPIRY_HOURS policy is measured from THIS
   * session's own `createdAt` — not sliding on activity — so a user who
   * never stops using the app still gets bounced back to the login page
   * once that many hours have passed since they actually entered their
   * credentials. `hours === null` means "Never" (no cap).
   */
  isWithinExpiryPolicy(session: SessionEntity, hours: number | null): boolean {
    if (session.trustedDeviceId) return true; // trusted device: until signed out
    if (hours === null) return true;
    const deadline = session.createdAt.getTime() + hours * 60 * 60 * 1000;
    return Date.now() < deadline;
  }

  /** Soft-revoke — same effect as `revoke()` but without the ownership
   * guard/hard-delete, for system-initiated expiry (policy timeout) rather
   * than a user clicking "Sign Out" on their own session. */
  async expireSession(sessionId: string): Promise<void> {
    await this.sessionRepo.update(sessionId, { isActive: false });
  }

  /** Does this user have any OTHER currently-active session right now?
   * Drives the "approve this new sign-in from your other device" gate —
   * only fires when there's actually a session to ask. */
  async hasActiveSession(userId: string): Promise<boolean> {
    const count = await this.sessionRepo.count({
      where: { userId, isActive: true },
    });
    return count > 0;
  }
}
