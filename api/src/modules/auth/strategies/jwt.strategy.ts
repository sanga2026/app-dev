// src/modules/auth/strategies/jwt.strategy.ts

import { ExtractJwt, Strategy } from 'passport-jwt';
import { PassportStrategy } from '@nestjs/passport';
import { Injectable, UnauthorizedException, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { UserEntity } from '../../users/entities/user.entity';
import { SessionService } from '../session/session.service';
import { FeatureAccessService } from '../../feature-access/feature-access.service';
import { GlobalSettingsService } from '../../global-settings/global-settings.service';

// Mirrors AuthService's own fallback — "Never" until a Super Admin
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
  ) {
    const jwtSecret = configService.get<string>('JWT_ACCESS_SECRET');
    if (!jwtSecret) {
      throw new Error('FATAL ERROR: JWT_ACCESS_SECRET is missing in .env');
    }

    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: jwtSecret,
    });
  }

  /**
   * VALIDATE: Rehydrates the user object for every request.
   * This ensures real-time permission enforcement.
   */
  async validate(payload: any) {
    // 🛡️ 1. Extract the ID from the 'sub' (subject) field of the JWT
    const userId = payload.sub;
    const sessionId = payload.sessionId;

    if (!userId) {
      this.logger.error('Invalid JWT Payload: "sub" field is missing.');
      throw new UnauthorizedException('Malformed authentication token.');
    }

    // THE KILL SWITCH: Check if this specific session is still alive
    const session = await this.sessionService.findActiveSession(sessionId);

    if (!session) {
      this.logger.warn(
        `Access Denied: Session ${sessionId} is revoked/logged out.`,
      );
      throw new UnauthorizedException(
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
      throw new UnauthorizedException(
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
      throw new UnauthorizedException(
        'Your session is invalid. User account not found.',
      );
    }

    if (!user.isActive) {
      this.logger.warn(
        `Auth Blocked: Deactivated user ${user.email} attempted access.`,
      );
      throw new UnauthorizedException(
        'Your account has been deactivated. Please contact your administrator.',
      );
    }

    if (user.bankId && user.bank && !user.bank.isActive) {
      this.logger.warn(
        `Auth Blocked: Bank ${user.bank.name} is suspended, blocking user ${user.email}.`,
      );
      throw new UnauthorizedException(
        'Your institution has been suspended. Please contact the platform administrator.',
      );
    }

    // 🛡️ 4. Sanity Check: Ensure the role object is actually present
    if (!user.role) {
      this.logger.error(
        `Security Gap: User ${user.email} is authenticated but has NO assigned role.`,
      );
      throw new UnauthorizedException(
        'Your account profile is incomplete (missing role).',
      );
    }
    // 🛡️ 5. Feature exclusions — same "real-time enforcement" reasoning as
    // the bank-suspension check above, not cached in the JWT payload
    // itself, so a Super Admin excluding a bank from a feature takes
    // effect on this user's very next request, not just their next login.
    (user as any).excludedFeatures =
      await this.featureAccessService.getExcludedFeaturesForBank(user.bankId);
    // Not a real column on UserEntity — attached here so routes like
    // POST /auth/logout can revoke THIS specific session without needing a
    // second strategy just to read the JWT payload's sessionId claim.
    (user as any).sessionId = sessionId;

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
