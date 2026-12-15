import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { verify } from 'jsonwebtoken';

/**
 * Rate limits counted PER PERSON for signed-in requests, per IP otherwise.
 *
 * The default tracker is the client IP. In a bank every teller in a branch
 * reaches the internet through one office IP (and every request reaches the
 * API through one reverse-proxy IP), so a per-IP limit is shared by the whole
 * branch: a screen makes 10-15 calls, and ten staff exhaust 120/min in
 * seconds. A signed-in request is therefore bucketed by the user id in its
 * token.
 *
 * The token's signature IS checked here (expiry is not — an expired token
 * of a real user is still that user). Without the check anyone could put a
 * made-up token on each request, get a fresh bucket every time, and escape
 * the per-IP limit on sign-in — which is what limits password guessing.
 * Requests without a genuine token (password reset etc.) stay per IP.
 */
@Injectable()
export class PerUserThrottlerGuard extends ThrottlerGuard {
  protected async getTracker(req: Record<string, any>): Promise<string> {
    const auth = req.headers?.authorization;
    const secret = process.env.JWT_ACCESS_SECRET;
    if (secret && typeof auth === 'string' && auth.startsWith('Bearer ')) {
      try {
        const payload = verify(auth.slice(7), secret, {
          ignoreExpiration: true,
        }) as { sub?: string };
        if (payload?.sub) return `user:${payload.sub}`;
      } catch {
        // forged or malformed — counted against the IP like any anonymous call
      }
    }
    const ip = `ip:${req.ips?.length ? req.ips[0] : req.ip}`;
    // Sign-in is counted per IP AND per name typed: ten staff signing in at
    // opening time from one office IP must not lock each other out, while
    // one name being guessed is still limited (and the account itself locks
    // after MAX_LOGIN_ATTEMPTS wrong passwords).
    const id = req.body?.identifier;
    if (typeof id === 'string' && id.trim()) {
      return `${ip}|id:${id.trim().toLowerCase().slice(0, 120)}`;
    }
    return ip;
  }
}
