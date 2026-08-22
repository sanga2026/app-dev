// src/modules/auth/auth.controller.ts

import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  HttpCode,
  HttpStatus,
  Logger,
  Req,
  UseGuards,
} from '@nestjs/common';
import { CodedUnauthorizedException } from '../../common/utils/coded-exception.util';
import { Throttle, SkipThrottle } from '@nestjs/throttler';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { SetInitialPasswordDto } from './dto/set-initial-password.dto';
import { JwtRefreshGuard } from './guards/jwt-refresh.guard';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { UserEntity } from '../users/entities/user.entity';
import { AllowDuringForcedPasswordChange } from '../../common/decorators/allow-during-forced-password-change.decorator';

@Controller('auth')
export class AuthController {
  private readonly logger = new Logger(AuthController.name);

  constructor(private readonly authService: AuthService) {}

  // Strict rate limit: max 5 login attempts per minute per IP
  @Throttle({ default: { ttl: 60000, limit: 5 } })
  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(@Body() loginDto: LoginDto, @Req() req: Request) {
    if (!loginDto.identifier || !loginDto.password) {
      throw new CodedUnauthorizedException(
        'AUTH.IDENTIFIER_AND_PASSWORD_REQUIRED',
        'Email/Username and password are required.',
      );
    }

    try {
      return await this.authService.login(loginDto, req);
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `[AUTH_FAILED]: Login failed for '${loginDto.identifier}'. Reason: ${errorMessage}`,
      );
      throw error;
    }
  }

  // Public by design — the token itself is the proof of identity, the same
  // way a password-reset link works anywhere else. Completes the invite
  // link UsersService.createUser()'s passwordless branch sends; rate
  // limited the same as login since it's an unauthenticated endpoint
  // accepting a bearer-style secret.
  @Throttle({ default: { ttl: 60000, limit: 5 } })
  @Post('set-initial-password')
  @HttpCode(HttpStatus.OK)
  async setInitialPassword(@Body() dto: SetInitialPasswordDto) {
    return await this.authService.setInitialPassword(dto);
  }

  // Polled by the requesting device while it waits for the already-logged-in
  // device to approve/decline — that device has no session/JWT of its own
  // yet, so this has to stay public; pendingId is a crypto-random UUID that
  // doubles as the bearer secret for this one narrow read.
  @SkipThrottle()
  @Get('login/pending/:pendingId')
  getPendingLogin(@Param('pendingId') pendingId: string) {
    return this.authService.getPendingLoginStatus(pendingId);
  }

  // Called from the device that's ALREADY logged in, after the user taps
  // Approve/Decline on the real-time push it just received.
  @SkipThrottle()
  @UseGuards(JwtAuthGuard)
  @AllowDuringForcedPasswordChange()
  @Post('login/pending/:pendingId/respond')
  @HttpCode(HttpStatus.OK)
  async respondToPendingLogin(
    @Param('pendingId') pendingId: string,
    @Body() body: { approve?: boolean },
    @CurrentUser() user: UserEntity,
  ) {
    await this.authService.respondToPendingLogin(pendingId, user.id, !!body.approve);
    return { success: true };
  }

  // Server-side session revoke — see AuthService.logout()'s doc comment for
  // why this needed to exist (previously logout was purely client-side).
  @SkipThrottle()
  @UseGuards(JwtAuthGuard)
  @AllowDuringForcedPasswordChange()
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logout(@Req() req: any) {
    await this.authService.logout(req.user?.sessionId);
    return { success: true };
  }

  // Refresh tokens — protected by JwtRefreshGuard (validates refresh token)
  @SkipThrottle()
  @UseGuards(JwtRefreshGuard)
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(@Req() req: any) {
    const { sub: userId, sessionId } = req.user;
    return this.authService.refreshTokens(userId, sessionId);
  }

  // Re-fetches the current user's fresh profile (role, permissions, etc.)
  // straight from the DB — JwtStrategy.validate() already rehydrates a
  // fresh UserEntity+role on every request, so @CurrentUser() here is never
  // stale. Lets the frontend refresh its cached permission matrix without
  // requiring a full logout/login whenever an admin edits a role.
  @SkipThrottle()
  @UseGuards(JwtAuthGuard)
  @AllowDuringForcedPasswordChange()
  @Get('me')
  async me(@CurrentUser() user: UserEntity) {
    return await this.authService.buildProfileResponse(user);
  }
}
