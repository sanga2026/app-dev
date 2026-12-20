import {
  Injectable,
  UnauthorizedException,
  ForbiddenException,
  NotFoundException,
  Logger,
  InternalServerErrorException,
  HttpException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { UsersService } from '../users/users.service';
import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';
import { UserEntity } from '../users/entities/user.entity';
import { DataSource, Repository } from 'typeorm';
import { runAsPlatform } from '../../common/tenant/run-as-platform.util';
import { InjectRepository } from '@nestjs/typeorm';
import { SessionService } from './session/session.service';
import { getErrorMessage } from '../../common/utils/error-handler.util';
import { simplifyUserAgent } from './session/session.util';
import { LoginDto } from './dto/login.dto';
import { FeatureAccessService } from '../feature-access/feature-access.service';
import { SystemLoggingService } from '../system-logs/system-logging.service';
import { GlobalSettingsService } from '../global-settings/global-settings.service';
import {
  CodedForbiddenException,
  CodedUnauthorizedException,
  CodedNotFoundException,
  CodedInternalServerErrorException,
  CodedBadRequestException,
} from '../../common/utils/coded-exception.util';
import { SetInitialPasswordDto } from './dto/set-initial-password.dto';
import { AuditService } from '../audit/audit.service';
import {
  LoginApprovalService,
  LOGIN_APPROVAL_TIMEOUT_SECONDS,
} from './login-approval.service';
import { RealtimeGateway } from '../../common/realtime/realtime.gateway';

export interface LoginPayload {
  identifier: string;
  password: string;
}

// Fallback only — a Platform Owner can override this live via the
// MAX_LOGIN_ATTEMPTS platform setting (see resolveMaxLoginAttempts() below).
// Applies whenever that setting is unset or invalid.
const DEFAULT_MAX_LOGIN_ATTEMPTS = 3;

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    private readonly sessionService: SessionService,
    private readonly featureAccessService: FeatureAccessService,
    private readonly systemLogging: SystemLoggingService,
    private readonly globalSettings: GlobalSettingsService,
    private readonly auditService: AuditService,
    private readonly loginApproval: LoginApprovalService,
    private readonly realtimeGateway: RealtimeGateway,
    private readonly dataSource: DataSource,
  ) {}

  /**
   * Completes the invite-link flow UsersService.createUser()'s passwordless
   * branch starts — mirrors SessionService's refresh-token convention
   * exactly (SHA-256 hash of the raw token, direct hash-string equality
   * lookup; bcrypt stays reserved for the actual login password). Public/
   * unauthenticated by design (see AuthController) — the token itself IS
   * the proof of identity, the same way a password-reset or org-invite
   * link works anywhere else.
   *
   * Same "no req.user yet" gap as login() (see its comment above) — the
   * target user's bankId is unknown until AFTER the token lookup succeeds,
   * so this must run under runAsPlatform() too, or Tier C RLS on `users`
   * silently filters out every bank-scoped row (only bankId IS NULL rows
   * would be visible on a plain unscoped connection).
   */
  async setInitialPassword(dto: SetInitialPasswordDto) {
    return runAsPlatform(this.dataSource, () => this.doSetInitialPassword(dto));
  }

  private async doSetInitialPassword(dto: SetInitialPasswordDto) {
    const tokenHash = crypto.createHash('sha256').update(dto.token).digest('hex');

    const user = await this.userRepo
      .createQueryBuilder('user')
      .addSelect('user.passwordSetupTokenHash')
      .where('user.passwordSetupTokenHash = :tokenHash', { tokenHash })
      .getOne();

    if (!user || !user.passwordSetupTokenExpiresAt || user.passwordSetupTokenExpiresAt.getTime() < Date.now()) {
      throw new CodedBadRequestException(
        'AUTH.SETUP_LINK_INVALID',
        'This link is invalid or has expired — ask your administrator to reset your password to get a new one.',
      );
    }

    user.password = dto.newPassword; // hashed automatically by UserEntity.hashPassword()
    user.initialPasswordSet = true;
    user.mustChangePassword = false;
    user.passwordSetupTokenHash = null;
    user.passwordSetupTokenExpiresAt = null;
    // Defensive — a pending account can't have accrued lockout (doLogin()
    // rejects it before reaching that path), but this keeps the invariant
    // airtight regardless of how the row got here.
    user.isLocked = false;
    user.failedLoginAttempts = 0;

    await this.userRepo.save(user);

    this.logger.log(`[SET_INITIAL_PASSWORD] ${user.username} activated their account.`);

    return { success: true, message: 'Password set — you can now sign in.' };
  }

  private async resolveMaxLoginAttempts(): Promise<number> {
    const settings = await this.globalSettings.getAllSettings();
    const value = Number(settings['MAX_LOGIN_ATTEMPTS']);
    return Number.isFinite(value) && value > 0
      ? value
      : DEFAULT_MAX_LOGIN_ATTEMPTS;
  }

  // '0'/unset means "Never" — a Platform Owner-configured cap, in hours, on
  // how long a session stays valid from the moment of login, independent of
  // ongoing activity. See SessionService.isWithinExpiryPolicy().
  private async resolveSessionExpiryHours(): Promise<number | null> {
    const settings = await this.globalSettings.getAllSettings();
    const value = Number(settings['SESSION_EXPIRY_HOURS']);
    return Number.isFinite(value) && value > 0 ? value : null;
  }

  private signTokens(userId: string, sessionId: string, user: UserEntity) {
    const payload = {
      sub: userId,
      sessionId,
      username: user.username,
      email: user.email,
      role: user.role?.role,
      bankId: user.bankId,
      branchId: user.branchId,
    };
    const accessToken = this.jwtService.sign(payload, {
      secret: this.configService.get<string>('JWT_ACCESS_SECRET'),
      expiresIn: (this.configService.get<string>('JWT_EXPIRATION') ||
        '8h') as any,
    });
    const refreshToken = this.jwtService.sign(payload, {
      secret: this.configService.get<string>('JWT_REFRESH_SECRET'),
      expiresIn: (this.configService.get<string>('REFRESH_TOKEN_EXPIRATION') ||
        '7d') as any,
    });
    return { accessToken, refreshToken };
  }

  async login(loginDto: LoginDto, req: any) {
    // 🛡️ Login is the ONE flow that inherently runs before any tenant
    // context exists — there's no `req.user` yet for
    // TenantTransactionInterceptor to scope from (it doesn't even run
    // until after this succeeds). runAsPlatform (platform_scope='on', no
    // bankId) is exactly right: this method only ever needs to find a user
    // by username/email across every tenant, which is unavoidably a
    // cross-tenant identity lookup.
    return runAsPlatform(this.dataSource, () => this.doLogin(loginDto, req));
  }

  private async doLogin(loginDto: LoginDto, req: any) {
    const userAgent = req.headers['user-agent'] || 'Unknown Device';
    const ipAddress = req.ip || req.connection?.remoteAddress || '0.0.0.0';
    try {
      const { identifier, password } = loginDto;
      const user = await this.usersService.findByIdentifier(identifier);
      if (!user || !user.password)
        throw new CodedUnauthorizedException(
          'AUTH.INVALID_CREDENTIALS',
          'Invalid email/username or password.',
        );
      if (!user.isActive)
        throw new CodedForbiddenException(
          'AUTH.ACCOUNT_DEACTIVATED',
          'Account deactivated. Please contact your administrator.',
        );
      if (user.bankId && user.bank && !user.bank.isActive) {
        throw new CodedForbiddenException(
          'AUTH.BANK_SUSPENDED',
          `'${user.bank.name}' has been suspended. Please contact the platform administrator.`,
          { bankName: user.bank.name },
        );
      }
      // Checked before isLocked/bcrypt.compare — a pending-invite account's
      // real password is a random value nobody knows yet (see UserEntity.
      // initialPasswordSet's doc comment), so any login attempt against it
      // is necessarily wrong. Rejecting here instead of falling through to
      // the normal wrong-password branch means it never calls
      // registerFailedLogin() — a pending invite can't accrue lockout
      // attempts against a password that was never meant to be guessed.
      if (!user.initialPasswordSet) {
        throw new CodedUnauthorizedException(
          'AUTH.INITIAL_PASSWORD_NOT_SET',
          'This account is still pending setup — check your email/SMS for the link to set your password.',
        );
      }
      // Checked before the password compare — an already-locked account must
      // stay locked regardless of whether the correct password is presented,
      // otherwise a legitimate-but-locked user typing their real password
      // would slip straight through the lockout.
      if (user.isLocked) {
        throw new CodedForbiddenException(
          'AUTH.ACCOUNT_LOCKED',
          'This account has been locked due to too many failed login attempts. Please contact your administrator to reset your password.',
        );
      }
      const isMatch = await bcrypt.compare(password, user.password);
      if (!isMatch) {
        // registerFailedLogin() throws directly once the account actually
        // locks (a distinct message telling them to contact an admin) —
        // reaching the line below means it didn't, and returned how many
        // tries are left so the user knows before it happens. Sent as a
        // separate `remainingAttempts` field (not folded into the message
        // string) so the frontend can render it inline near the password
        // field instead of only inside the generic toast text.
        const remaining = await this.registerFailedLogin(user);
        // Best-effort — a logging failure must never block the error the
        // user is already about to see, just like the session-create
        // failure below doesn't block a successful login.
        this.auditService
          .createLog(
            user.id,
            'Login Failed: Incorrect Password',
            ipAddress,
            userAgent,
          )
          .catch(() => {});
        // Same coded shape CodedUnauthorizedException produces, constructed
        // inline since this one carries an extra field
        // (remainingAttempts) the shared helper doesn't model —
        // SystemLogExceptionFilter translates `message` and preserves
        // every other field on the body untouched.
        throw new UnauthorizedException({
          messageCode: 'AUTH.INVALID_CREDENTIALS',
          message: 'Invalid email/username or password.',
          remainingAttempts: remaining,
        });
      }
      if (user.failedLoginAttempts > 0) {
        user.failedLoginAttempts = 0;
        await this.userRepo.update(user.id, { failedLoginAttempts: 0 });
      }

      // Credentials are genuinely valid at this point. If this user is
      // already signed in somewhere else right now, don't hand out a fresh
      // session unilaterally — ask whoever's already logged in to approve
      // it first (real-time push to every socket in their `user:id` room).
      // Gated on BOTH a DB-active session existing AND that user actually
      // having a live socket connected right now — a session row whose tab
      // was closed (not explicitly logged out of) stays `isActive: true`
      // forever under a "Never" SESSION_EXPIRY_HOURS policy, with nobody
      // left connected who could ever approve the request. Without the
      // live-socket check, that dead session permanently blocks every
      // future login attempt from any device. A solo user's normal login
      // (no other session, or one that's genuinely still connected only to
      // itself) always sails straight through either way.
      if (
        (await this.sessionService.hasActiveSession(user.id)) &&
        this.realtimeGateway.isUserConnected(user.id)
      ) {
        return this.beginPendingLogin(user, ipAddress, userAgent);
      }

      return await this.completeLogin(user, ipAddress, userAgent);
    } catch (e) {
      if (e instanceof HttpException) throw e;
      // Was previously swallowed here — the SystemLogEntity this Nest
      // exception filter creates only ever captured the *new*
      // InternalServerErrorException's own stack (i.e. "line 181 threw"),
      // never the original error, making every occurrence of this
      // undiagnosable from the log alone. Logged explicitly here instead so
      // the real cause survives.
      this.logger.error(`[LOGIN_ERROR] ${loginDto.identifier}: ${getErrorMessage(e)}`);
      throw new CodedInternalServerErrorException('AUTH.UNEXPECTED_ERROR', 'An unexpected error occurred.');
    }
  }

  /**
   * Finishes what login() started — session creation, token signing, the
   * audit log entry — shared by both the "no other session, straight
   * through" path and the "approved by the other device" path so the two
   * can never drift into producing differently-shaped results.
   */
  private async completeLogin(
    user: UserEntity,
    ipAddress: string,
    userAgent: string,
    forceNewSession = false,
  ) {
    const cleanDeviceName = simplifyUserAgent(userAgent);

    let sessionId: string | null = null;
    try {
      const session = await this.sessionService.createSession(
        {
          userId: user.id,
          device: cleanDeviceName,
          ipAddress,
          refreshTokenHash: `TEMP_${user.id}_${Date.now()}`,
        },
        forceNewSession,
      );
      sessionId = session.id;
    } catch (e) {
      this.logger.error(`[SESSION_ERROR] ${user.id}: ${getErrorMessage(e)}`);
      // Non-fatal by design (login still proceeds without a trackable
      // session), but that's a real degradation — this user's session
      // can't be listed/revoked later — worth a leader seeing, not just
      // the console.
      this.systemLogging
        .logError({
          severity: 'WARNING',
          category: 'DATABASE',
          message:
            'Failed to create a session record during login — login succeeded but this session cannot be tracked or revoked.',
          error: e,
          operation: 'AuthService.login()',
          userId: user.id,
          bankId: user.bankId,
          branchId: user.branchId,
        })
        .catch(() => {});
    }

    const { accessToken, refreshToken } = this.signTokens(
      user.id,
      sessionId!,
      user,
    );
    if (sessionId) {
      const hash = crypto
        .createHash('sha256')
        .update(refreshToken)
        .digest('hex');
      await this.sessionService.updateRefreshTokenHash(sessionId, hash);
    }
    this.recordLogin(user.id);
    this.auditService
      .createLog(user.id, 'Login Successful', ipAddress, userAgent)
      .catch(() => {});

    return {
      success: true,
      access_token: accessToken,
      refresh_token: refreshToken,
      user: (await this.buildProfileResponse(user)).user,
    };
  }

  /**
   * Kicks off the "approve this sign-in" round trip: registers a pending
   * request, pushes it over the socket to every one of this user's
   * currently-connected sessions, and hands the requesting device back a
   * pendingId to poll (it has no session/JWT of its own yet to listen on
   * the authenticated realtime channel with).
   */
  private beginPendingLogin(user: UserEntity, ipAddress: string, userAgent: string) {
    const device = simplifyUserAgent(userAgent);
    const pending = this.loginApproval.create({
      user,
      ipAddress,
      userAgent,
      device,
    });

    this.realtimeGateway.emitToUser(user.id, 'login-approval:request', {
      pendingId: pending.id,
      device,
      ipAddress,
      requestedAt: new Date(pending.createdAt).toISOString(),
      expiresInSeconds: LOGIN_APPROVAL_TIMEOUT_SECONDS,
    });

    return {
      success: false,
      pending: true,
      pendingId: pending.id,
      device,
      ipAddress,
      expiresInSeconds: LOGIN_APPROVAL_TIMEOUT_SECONDS,
    };
  }

  /** Polled by the requesting (not-yet-authenticated) device. */
  getPendingLoginStatus(pendingId: string) {
    const record = this.loginApproval.get(pendingId);
    if (!record) {
      throw new CodedNotFoundException(
        'AUTH.PENDING_LOGIN_NOT_FOUND',
        'This sign-in request could not be found or has expired.',
      );
    }
    if (record.status === 'pending') return { status: 'pending' as const };
    if (record.status === 'approved') {
      return { status: 'approved' as const, ...record.result };
    }
    return { status: record.status };
  }

  /**
   * Called from the ALREADY-authenticated device that received the
   * `login-approval:request` push — only that same user may resolve their
   * own pending request.
   */
  async respondToPendingLogin(
    pendingId: string,
    responderUserId: string,
    approve: boolean,
  ): Promise<void> {
    const record = this.loginApproval.get(pendingId);
    if (!record || record.status !== 'pending') {
      throw new CodedNotFoundException(
        'AUTH.PENDING_LOGIN_NOT_WAITING',
        'This sign-in request is no longer waiting for a response.',
      );
    }
    if (record.userId !== responderUserId) {
      throw new CodedForbiddenException(
        'AUTH.NOT_AUTHORIZED_TO_RESPOND',
        'You are not authorized to respond to this sign-in request.',
      );
    }

    const resolved = this.loginApproval.resolve(pendingId, approve);
    if (!resolved) return;

    if (approve) {
      const result = await this.completeLogin(
        resolved.user,
        resolved.ipAddress,
        resolved.userAgent,
        /* forceNewSession */ true,
      );
      this.loginApproval.attachResult(pendingId, result);
    }
  }

  /**
   * Server-side session revoke on sign-out — previously logout() was purely
   * client-side (clear localStorage, disconnect the socket), which left the
   * SessionEntity row `isActive: true` forever. Harmless on its own, but it
   * meant a deliberate logout-then-log-back-in on the SAME device would
   * still find an "active" session and wrongly trigger the new
   * sign-in-approval gate above with nobody left to answer it (the old
   * session's socket is long disconnected). Best-effort: a failed revoke
   * must never block the client from clearing its own local session state.
   */
  async logout(sessionId: string | null | undefined): Promise<void> {
    if (!sessionId) return;
    try {
      await this.sessionService.expireSession(sessionId);
    } catch (e) {
      this.logger.warn(`[LOGOUT] Failed to revoke session ${sessionId}: ${getErrorMessage(e)}`);
    }
  }

  /**
   * Single source of truth for the "user profile" shape the frontend caches
   * (localStorage `auth_user`) — shared by login() and GET /auth/me so the
   * two can never drift into disagreeing about what a fresh profile looks
   * like.
   */
  async buildProfileResponse(user: UserEntity) {
    // Not the security boundary (PermissionsGuard/JwtStrategy already
    // enforce this server-side on every request) — this is purely so the
    // frontend can hide an excluded feature's nav item/route proactively
    // instead of only discovering the 403 after navigating to it.
    const excludedFeatures =
      await this.featureAccessService.getExcludedFeaturesForBank(user.bankId, user.branchId);
    return {
      success: true,
      user: {
        id: user.id,
        username: user.username,
        fullName: `${user.firstName} ${user.lastName}`,
        email: user.email,
        role: user.role?.role,
        roleName: user.role?.name,
        permissions: user.role?.permissions || {},
        excludedFeatures,
        bankId: user.bankId,
        branchId: user.branchId,
        firstName: user.firstName,
        middleName: user.middleName,
        lastName: user.lastName,
        phoneNumber: user.phoneNumber,
        roleType: user.roleType,
        hierarchyLevel: user.hierarchyLevel,
        isManager: user.isManager,
        isLoanApprover: user.isLoanApprover,
        isKycApprover: user.isKycApprover,
        isVoucherApprover: user.isVoucherApprover,
        isAdjustmentApprover: user.isAdjustmentApprover,
        preferences: user.preferences,
        mustChangePassword: user.mustChangePassword,
        // Set only while a platform user works inside a bank under an
        // approved request (see SupportAccessService.buildSupportViewUser).
        supportView: (user as any).supportView
          ? { ...(user as any).supportView, bankName: user.bank?.name ?? null }
          : null,
      },
    };
  }

  async refreshTokens(userId: string, sessionId: string) {
    // Same reasoning as login() — JwtRefreshStrategy is a Guard, runs
    // before any interceptor, no ambient RLS scope exists yet.
    return runAsPlatform(this.dataSource, () => this.doRefreshTokens(userId, sessionId));
  }

  private async doRefreshTokens(userId: string, sessionId: string) {
    const user = await this.userRepo.findOne({
      where: { id: userId },
      relations: ['role'],
    });
    if (!user || !user.isActive)
      throw new CodedUnauthorizedException('AUTH.USER_NOT_FOUND_OR_DEACTIVATED', 'User not found or deactivated.');

    // Same absolute-from-login deadline JwtStrategy enforces on every
    // request — checked again here since a silent refresh is exactly the
    // moment a session that's past its policy window would otherwise slip
    // through and mint itself a brand new access token.
    const session = await this.sessionService.findActiveSession(sessionId);
    if (!session) {
      throw new CodedUnauthorizedException('AUTH.SESSION_EXPIRED', 'Session expired. Please log in again.');
    }
    const expiryHours = await this.resolveSessionExpiryHours();
    if (!this.sessionService.isWithinExpiryPolicy(session, expiryHours)) {
      await this.sessionService.expireSession(sessionId);
      throw new CodedUnauthorizedException('AUTH.SESSION_EXPIRED_POLICY', 'Your session has expired. Please log in again.');
    }

    const { accessToken, refreshToken: newRT } = this.signTokens(
      userId,
      sessionId,
      user,
    );
    const hash = crypto.createHash('sha256').update(newRT).digest('hex');
    await this.sessionService.updateRefreshTokenHash(sessionId, hash);
    return { access_token: accessToken, refresh_token: newRT };
  }

  async recordLogin(userId: string): Promise<void> {
    try {
      await this.userRepo.update(userId, { lastLoginAt: new Date() });
    } catch (e) {
      this.logger.error(`recordLogin failed: ${getErrorMessage(e)}`);
    }
  }

  /**
   * Increments the failed-attempt counter and locks the account outright
   * once it reaches the platform's MAX_LOGIN_ATTEMPTS setting. Locking is
   * permanent until an L1/L2/L3 admin issues this user a new password via
   * UsersService.resetPasswordForUser() (which doubles as the unlock
   * action) — there is no auto-expiry/cooldown by design, matching what
   * was asked for: a human in the loop re-enables the account.
   *
   * Returns the attempts remaining before lockout so login() can surface a
   * "N attempts remaining" message — deliberately only for a REAL account
   * (the nonexistent-identifier branch above never reaches this method, so
   * a fake username's error text never changes/counts down). That's a
   * narrower, accepted trade-off of the same enumeration class every
   * distinct account-state message already has (deactivated/suspended/
   * locked all read differently from "wrong password" too); throws
   * directly once this attempt trips the lock, same as before.
   */
  private async registerFailedLogin(user: UserEntity): Promise<number> {
    const maxAttempts = await this.resolveMaxLoginAttempts();
    const nextCount = user.failedLoginAttempts + 1;

    if (nextCount >= maxAttempts) {
      await this.userRepo.update(user.id, {
        failedLoginAttempts: nextCount,
        isLocked: true,
      });
      this.systemLogging
        .logError({
          severity: 'WARNING',
          category: 'BUSINESS_LOGIC',
          message: `Account locked after ${nextCount} consecutive failed login attempts.`,
          operation: 'AuthService.login()',
          userId: user.id,
          bankId: user.bankId,
          branchId: user.branchId,
        })
        .catch(() => {});
      throw new CodedForbiddenException(
        'AUTH.ACCOUNT_LOCKED',
        'This account has been locked due to too many failed login attempts. Please contact your administrator to reset your password.',
      );
    }

    await this.userRepo.update(user.id, { failedLoginAttempts: nextCount });
    return maxAttempts - nextCount;
  }
}
