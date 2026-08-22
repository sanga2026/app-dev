// src/modules/auth/guards/jwt-auth.guard.ts

import { ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Reflector } from '@nestjs/core';
import { JsonWebTokenError, TokenExpiredError } from 'jsonwebtoken';
import { ALLOW_DURING_FORCED_PASSWORD_CHANGE_KEY } from '../../../common/decorators/allow-during-forced-password-change.decorator';
import { CodedUnauthorizedException } from '../../../common/utils/coded-exception.util';

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  constructor(private readonly reflector: Reflector) {
    super();
  }

  handleRequest(err: any, user: any, info: any, context: ExecutionContext) {
    // 🛡️ 1. Check if the error is specifically a Token Expiry
    if (info instanceof TokenExpiredError) {
      throw new CodedUnauthorizedException(
        'AUTH.SESSION_EXPIRED_POLICY',
        'Your session has expired. Please log in again.',
      );
    }

    // 🛡️ 2. Check if the token is malformed or invalid
    if (info instanceof JsonWebTokenError) {
      throw new CodedUnauthorizedException('AUTH.INVALID_SESSION', 'Invalid session. Please log in again.');
    }

    // 🛡️ 3. Generic Unauthorized (User not found, no token provided, etc.)
    if (err || !user) {
      throw (
        err ||
        new CodedUnauthorizedException(
          'AUTH.NOT_AUTHORIZED_FOR_RESOURCE',
          'You are not authorized to access this resource.',
        )
      );
    }

    // 🛡️ 4. A user whose current password was set by someone else (initial
    // onboarding, or an admin-issued reset) must set their own before
    // reaching ANY other authenticated route. Deliberately checked HERE
    // rather than only in PermissionsGuard: several controllers (e.g.
    // DashboardController) apply JwtAuthGuard alone and never reach
    // PermissionsGuard at all, which would otherwise let mustChangePassword
    // users straight through to real data on any such route.
    if (user.mustChangePassword) {
      const allowed = this.reflector.getAllAndOverride<boolean>(
        ALLOW_DURING_FORCED_PASSWORD_CHANGE_KEY,
        [context.getHandler(), context.getClass()],
      );
      if (!allowed) {
        throw new ForbiddenException({
          messageCode: 'AUTH.PASSWORD_CHANGE_REQUIRED',
          message: 'You must set a new password before continuing.',
          code: 'PASSWORD_CHANGE_REQUIRED',
        });
      }
    }

    return user;
  }
}
