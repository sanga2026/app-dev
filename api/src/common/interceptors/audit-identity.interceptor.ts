import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { AuditIdentity } from '../utils/audit-identity.util';

// Deliberately not a generic "anything shaped like a user" heuristic, which
// would be both slower and riskier (a false match could scrub or leak the
// wrong field). `creator`/`updater` cover every entity's audit authorship
// (see BaseBankingEntity); the rest are entity-specific actor relations that
// carry the same "Platform Owner shouldn't leak to bank/branch viewers"
// concern: `kycVerifier` (CustomerEntity.kycVerifiedBy), `actor`/`resolver`
// (SystemLogEntity.userId/resolvedBy — a Bank/Branch viewer can see system
// logs scoped to their own tenant, including ones logged against a Super
// Admin's own cross-tenant/bypass action).
const ACTOR_KEYS = new Set([
  'creator',
  'updater',
  'kycVerifier',
  'actor',
  'resolver',
  'closer', // AccountEntity.closedBy
]);

// Deep enough for the realistic response shapes ({data: entity}, entity
// lists, and one level of nested child arrays like ticket.comments[] or
// bank.branches[]) without risking a runaway walk on something unexpected.
const MAX_DEPTH = 6;

/**
 * Global response transform — replaces every `creator`/`updater` field
 * anywhere in an outgoing response body with a trimmed, viewer-aware
 * AuditActor (see audit-identity.util.ts): never the raw UserEntity, and
 * never a Platform Owner's identity at all when the viewer isn't platform-tier.
 * Registered as APP_INTERCEPTOR in app.module.ts alongside
 * AuditInterceptor/RealtimeInterceptor/UsageMeterInterceptor — this is the
 * one of the four that actually transforms the payload (map, not tap),
 * since the other three only ever observe it for logging/broadcasting.
 */
@Injectable()
export class AuditIdentityInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const req = context.switchToHttp().getRequest();
    const viewer = req.user;

    return next.handle().pipe(
      map((body) => this.scrub(body, viewer, 0)),
    );
  }

  private scrub(value: any, viewer: any, depth: number): any {
    if (!value || typeof value !== 'object' || depth >= MAX_DEPTH) {
      return value;
    }

    if (Array.isArray(value)) {
      return value.map((item) => this.scrub(item, viewer, depth + 1));
    }

    // Don't walk into a Date as if it were a record with fields to scrub —
    // only plain objects/arrays carry actor keys.
    if (value instanceof Date) {
      return value;
    }

    for (const key of Object.keys(value)) {
      if (ACTOR_KEYS.has(key) && value[key] && typeof value[key] === 'object') {
        value[key] = AuditIdentity.resolve(value[key], viewer);
      } else {
        value[key] = this.scrub(value[key], viewer, depth + 1);
      }
    }
    return value;
  }
}
