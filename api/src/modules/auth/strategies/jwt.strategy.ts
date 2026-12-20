// src/modules/auth/strategies/jwt.strategy.ts

import { ExtractJwt, Strategy } from 'passport-jwt';
import { PassportStrategy } from '@nestjs/passport';
import { Injectable, Logger } from '@nestjs/common';
import { CodedUnauthorizedException } from '../../../common/utils/coded-exception.util';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { UserEntity } from '../../users/entities/user.entity';
import { SessionService } from '../session/session.service';
import { FeatureAccessService } from '../../feature-access/feature-access.service';
import { GlobalSettingsService } from '../../global-settings/global-settings.service';
import { SupportAccessService } from '../../support-access/support-access.service';
import { TenantScope } from '../../../common/utils/tenant-scope.util';
import { runAsPlatform } from '../../../common/tenant/run-as-platform.util';
import { SUPPORT_VIEW_HEADER } from '../../support-access/support-view.util';

// Mirrors AuthService's own fallback — "Never" until a Platform Owner
// configures SESSION_EXPIRY_HOURS, so shipping this feature doesn't
// suddenly log anyone out.
const DEFAULT_SESSION_EXPIRY_HOURS: number | null = null;

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  private readonly logger = new Logger(JwtStrategy.name);

  constructor(
    private readonly configService: ConfigService,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    private readonly sessionService: SessionService,
    private readonly featureAccessService: FeatureAccessService,
    private readonly globalSettings: GlobalSettingsService,
    private readonly supportAccessService: SupportAccessService,
    private readonly dataSource: DataSource,
  ) {
    const jwtSecret = configService.get<string>('JWT_ACCESS_SECRET');
    if (!jwtSecret) {
      throw new Error('FATAL ERROR: JWT_ACCESS_SECRET is missing in .env');
    }

    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: jwtSecret,
      passReqToCallback: true,
    });
  }

  /**
   * VALIDATE: Rehydrates the user object for every request.
   * This ensures real-time permission enforcement.
   */
  async validate(req: any, payload: any) {
    // 🛡️ Guards (Passport strategies included) run BEFORE any interceptor
    // in Nest's request lifecycle — TenantTransactionInterceptor's session
    // variables don't exist yet at this point, so this whole identity-
    // resolution phase needs its own RLS scope. `runAsPlatform` (no bankId
    // arg — platform_scope='on' only) is exactly right here: this method
    // never touches business data, only users/sessions/global_settings/
    // feature_exclusions/support_access_grants, all either Tier D/F (no
    // RLS) or Tier B/C where platform_scope='on' legitimately grants read
    // access for an identity lookup that is inherently cross-tenant (you
    // don't know which tenant until you've found the user).
    return runAsPlatform(this.dataSource, () => this.doValidate(payload, req));
  }

  private async doValidate(payload: any, req?: any) {
    // 🛡️ 1. Extract the ID from the 'sub' (subject) field of the JWT
    const userId = payload.sub;
    const sessionId = payload.sessionId;

    if (!userId) {
      this.logger.error('Invalid JWT Payload: "sub" field is missing.');
      throw new CodedUnauthorizedException('AUTH.MALFORMED_TOKEN', 'Malformed authentication token.');
    }

    // THE KILL SWITCH: Check if this specific session is still alive
    const session = await this.sessionService.findActiveSession(sessionId);

    if (!session) {
      this.logger.warn(
        `Access Denied: Session ${sessionId} is revoked/logged out.`,
      );
      throw new CodedUnauthorizedException(
        'AUTH.SESSION_ENDED',
        'Your session has ended. Please log in again.',
      );
    }

    // The platform's configurable "stay signed in for N hours" policy —
    // enforced here (not just at refresh time) so a still-technically-valid
    // access token can't outlive it. Measured from THIS session's own
    // createdAt, so it's an absolute deadline from login, not reset by
    // ongoing activity.
    const expiryHours = await this.resolveSessionExpiryHours();
    if (!this.sessionService.isWithinExpiryPolicy(session, expiryHours)) {
      await this.sessionService.expireSession(sessionId);
      this.logger.warn(
        `Access Denied: Session ${sessionId} exceeded the platform's ${expiryHours}h session-expiry policy.`,
      );
      throw new CodedUnauthorizedException(
        'AUTH.SESSION_EXPIRED_POLICY',
        'Your session has expired. Please log in again.',
      );
    }

    // 🛡️ 2. Fetch User + Role + Bank
    // Including 'role' is CRITICAL for PermissionsGuard (needs role.permissions matrix)
    const user = await this.userRepo.findOne({
      where: { id: userId },
      relations: ['role', 'bank'],
    });

    // 🛡️ 3. Real-time Security Checks
    if (!user) {
      this.logger.warn(
        `Auth Failed: User with ID ${userId} not found in database.`,
      );
      throw new CodedUnauthorizedException(
        'AUTH.SESSION_INVALID_USER_NOT_FOUND',
        'Your session is invalid. User account not found.',
      );
    }

    if (!user.isActive) {
      this.logger.warn(
        `Auth Blocked: Deactivated user ${user.email} attempted access.`,
      );
      throw new CodedUnauthorizedException(
        'AUTH.ACCOUNT_DEACTIVATED',
        'Your account has been deactivated. Please contact your administrator.',
      );
    }

    if (user.bankId && user.bank && !user.bank.isActive) {
      this.logger.warn(
        `Auth Blocked: Bank ${user.bank.name} is suspended, blocking user ${user.email}.`,
      );
      throw new CodedUnauthorizedException(
        'AUTH.INSTITUTION_SUSPENDED',
        'Your institution has been suspended. Please contact the platform administrator.',
      );
    }

    // 🛡️ 4. Sanity Check: Ensure the role object is actually present
    if (!user.role) {
      this.logger.error(
        `Security Gap: User ${user.email} is authenticated but has NO assigned role.`,
      );
      throw new CodedUnauthorizedException(
        'AUTH.PROFILE_INCOMPLETE_NO_ROLE',
        'Your account profile is incomplete (missing role).',
      );
    }
    // 🛡️ 5. Feature exclusions — same "real-time enforcement" reasoning as
    // the bank-suspension check above, not cached in the JWT payload
    // itself, so a Platform Owner excluding a bank from a feature takes
    // effect on this user's very next request, not just their next login.
    (user as any).excludedFeatures =
      await this.featureAccessService.getExcludedFeaturesForBank(user.bankId, user.branchId);
    // Not a real column on UserEntity — attached here so routes like
    // POST /auth/logout can revoke THIS specific session without needing a
    // second strategy just to read the JWT payload's sessionId claim.
    (user as any).sessionId = sessionId;
    // The past day this sign-in is working on (null = today). Only honoured
    // later, by TenantTransactionInterceptor, for a branch user whose role
    // still allows it — see BusinessClock / WorkingDateService.
    (user as any).workingDate = session.workingDate ?? null;

    // 🛡️ Break-glass grants — same "real-time enforcement, not cached in the
    // JWT" reasoning as excludedFeatures above: revoking or letting a grant
    // expire takes effect on this user's very next request, not just their
    // next login. Only ever non-empty for the platform tier (no
    // bankId/branchId) — everyone else's tenant access is already governed
    // by their own bankId/branchId, never a grant. See PermissionsGuard's
    // PLATFORM_RESTRICTED_RESOURCES check and TenantScope.resolveGrantedBankScope().
    (user as any).activeSupportGrants = TenantScope.isPlatformUser(user)
      ? await this.supportAccessService.findActiveGrantsForUser(user.id)
      : [];

    // Support view: a platform user working inside one bank's own screens
    // under a request that bank approved. The portal sends the request id
    // on every call; it must be one of this user's own active grants, or
    // the call is refused (the portal then leaves support view). The user
    // object returned is a copy scoped to that bank (read-only Auditor
    // permissions, see supportViewPermissions) — never saved.
    const supportGrantId = req?.headers?.[SUPPORT_VIEW_HEADER];
    if (supportGrantId && TenantScope.isPlatformUser(user)) {
      const viewer = await this.supportAccessService.buildSupportViewUser(
        user,
        String(supportGrantId),
      );
      (viewer as any).excludedFeatures =
        await this.featureAccessService.getExcludedFeaturesForBank(viewer.bankId, viewer.branchId);
      return viewer;
    }

    // This object becomes 'req.user' available via @CurrentUser()
    return user;
  }

  /** '0' or unset means "Never" — mirrors AuthService's resolveMaxLoginAttempts() pattern. */
  private async resolveSessionExpiryHours(): Promise<number | null> {
    const settings = await this.globalSettings.getAllSettings();
    const value = Number(settings['SESSION_EXPIRY_HOURS']);
    return Number.isFinite(value) && value > 0
      ? value
      : DEFAULT_SESSION_EXPIRY_HOURS;
  }
}
