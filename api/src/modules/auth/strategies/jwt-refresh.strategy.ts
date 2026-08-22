import { ExtractJwt, Strategy } from 'passport-jwt';
import { PassportStrategy } from '@nestjs/passport';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request } from 'express';
import { SessionService } from '../session/session.service';
import { CodedUnauthorizedException } from '../../../common/utils/coded-exception.util';

@Injectable()
export class JwtRefreshStrategy extends PassportStrategy(
  Strategy,
  'jwt-refresh',
) {
  constructor(
    private readonly configService: ConfigService,
    private readonly sessionService: SessionService,
  ) {
    const secret = configService.get<string>('JWT_REFRESH_SECRET');
    if (!secret)
      throw new Error('FATAL: JWT_REFRESH_SECRET is missing in .env');

    super({
      jwtFromRequest: ExtractJwt.fromBodyField('refreshToken'),
      ignoreExpiration: false,
      secretOrKey: secret,
      passReqToCallback: true,
    });
  }

  async validate(req: Request, payload: any) {
    const refreshToken: string = req.body?.refreshToken;
    if (!refreshToken)
      throw new CodedUnauthorizedException('AUTH.REFRESH_TOKEN_MISSING', 'Refresh token missing.');

    // Validate this is genuinely the current, un-rotated token for this
    // session — not just a validly-signed, unexpired one (see
    // SessionService.validateRefreshToken()'s doc comment for why the old
    // isActive-only check let a superseded/stolen token keep working).
    const isValid = await this.sessionService.validateRefreshToken(
      payload.sessionId,
      refreshToken,
    );
    if (!isValid)
      throw new CodedUnauthorizedException('AUTH.SESSION_EXPIRED', 'Session expired. Please log in again.');

    return { ...payload, refreshToken };
  }
}
