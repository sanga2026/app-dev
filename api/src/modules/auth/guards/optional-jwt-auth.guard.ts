import { Injectable } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';

/**
 * Lets a request through with or without a sign-in: a valid token puts the
 * user on req.user, a missing, expired or bad one leaves req.user null.
 * For routes that answer everyone but give signed-in users more.
 */
@Injectable()
export class OptionalJwtAuthGuard extends AuthGuard('jwt') {
  handleRequest(_err: any, user: any) {
    return user || null;
  }
}
