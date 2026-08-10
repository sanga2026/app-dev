import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';
import { RealtimeGateway } from '../realtime/realtime.gateway';

const REALTIME_METHODS: Record<string, 'created' | 'updated' | 'deleted'> = {
  POST: 'created',
  PATCH: 'updated',
  PUT: 'updated',
  DELETE: 'deleted',
};

const SKIP_PATHS = [
  '/auth/login',
  '/auth/logout',
  '/auth/refresh',
  '/auth/forgot-password',
  '/auth/reset-password',
  '/health',
  // Record-lock bookkeeping isn't a real resource change — skip it so
  // acquire/heartbeat/release don't broadcast bogus "resource changed"
  // events under a garbage resource name like "acquire"/"heartbeat".
  '/record-locks',
];

// Trailing path segments that are actions on a resource, not the resource name
// itself — e.g. .../customers/:id/verify-kyc should resolve to "customers".
const ACTION_SUFFIXES = new Set([
  'update',
  'status',
  'verify-kyc',
  'reject-kyc',
  'approve',
  'reject',
  'disburse',
  'reset-password',
  'assign-role',
  'initiate',
  'delete',
  'toggle',
  'password',
]);

// Path segments whose real meaning to the frontend is a different resource
// name — e.g. maker-checker actions and loan onboarding both mean "loans".
const RESOURCE_ALIASES: Record<string, string> = {
  'maker-checker': 'loans',
  onboarding: 'loans',
};

/**
 * Broadcasts a lightweight "something changed" event over the realtime gateway
 * after every successful mutation, so pages can drop their manual-refresh-only
 * behavior and instead just re-fetch when a relevant event lands. Mirrors
 * AuditInterceptor's request-shape parsing, but pushes to sockets instead of
 * writing to the audit log.
 */
@Injectable()
export class RealtimeInterceptor implements NestInterceptor {
  constructor(private readonly gateway: RealtimeGateway) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const req = context.switchToHttp().getRequest();
    const method: string = req.method?.toUpperCase();
    const action = REALTIME_METHODS[method];
    if (!action) return next.handle();

    const path: string = req.path || '';
    if (SKIP_PATHS.some((skip) => path.includes(skip))) return next.handle();

    const resource = this.extractResource(path);
    const bankId: string | null =
      req.params?.bankId || req.user?.bankId || null;
    const branchId: string | null =
      req.params?.branchId || req.user?.branchId || null;

    return next.handle().pipe(
      tap((response) => {
        this.gateway.broadcast({
          resource,
          action,
          entityId: this.extractEntityId(resource, req, response),
          bankId,
          branchId,
          timestamp: new Date().toISOString(),
        });
      }),
    );
  }

  private extractResource(path: string): string {
    const words = path
      .replace(/^\/api\/v\d+\//, '')
      .split('/')
      .filter((seg) => seg && !this.looksLikeId(seg));

    while (words.length > 1 && ACTION_SUFFIXES.has(words[words.length - 1])) {
      words.pop();
    }

    const last = words[words.length - 1] || 'unknown';
    return RESOURCE_ALIASES[last] || last;
  }

  private looksLikeId(segment: string): boolean {
    return /^[0-9a-fA-F-]{20,}$/.test(segment);
  }

  // A transaction has no id a subscriber would ever recognize — detail
  // pages watch "did THIS account change", not "was some transaction with
  // this random id created". Preferring the parent accountId here is what
  // lets a subscribed page's entityId match actually succeed instead of
  // comparing against the wrong id and silently never firing.
  private extractEntityId(
    resource: string,
    req: any,
    response: any,
  ): string | null {
    if (resource === 'transactions' && req.params?.accountId) {
      return req.params.accountId;
    }
    return (
      response?.id ??
      response?.data?.id ??
      req.params?.id ??
      req.params?.accountId ??
      null
    );
  }
}
