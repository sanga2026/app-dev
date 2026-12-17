import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
  Logger,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';
import { DataSource } from 'typeorm';
import { UsageLogEntity } from '../../modules/banks/entities/usage-log.entity';

/**
 * BILLING USAGE METER — logs one UsageLogEntity row for every request
 * PermissionsGuard actually let through (2xx only; guards reject before
 * this interceptor's `next.handle()` even runs, so a 401/403 is never
 * logged, and a 5xx failure isn't billed either — only requests that
 * genuinely completed).
 *
 * Reads `request.meteredResource`/`request.meteredAction`, which
 * PermissionsGuard itself stashes onto the request the moment it resolves
 * them (see permissions.guard.ts) — this interceptor deliberately does
 * NOT re-derive resource/action from the URL itself, so metering can
 * never disagree with what the permission matrix decided for the same
 * request. A request with neither field set (nothing ran
 * PermissionsGuard — e.g. the small set of genuinely public routes like
 * /auth/login) is simply not metered.
 *
 * Fire-and-forget: the insert is never awaited by the response path, and
 * any failure is only logged, never surfaced to the caller — a billing
 * meter must never be able to break the feature it's metering.
 */
@Injectable()
export class UsageMeterInterceptor implements NestInterceptor {
  private readonly logger = new Logger(UsageMeterInterceptor.name);

  constructor(private readonly dataSource: DataSource) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const req = context.switchToHttp().getRequest();

    return next.handle().pipe(
      tap({
        next: () => this.logUsage(req),
      }),
    );
  }

  private logUsage(req: any): void {
    const resource: string | undefined = req.meteredResource;
    const action: string | undefined = req.meteredAction;
    if (!resource || !action) return; // nothing PermissionsGuard resolved — not a meterable feature call

    const bankId: string | null = req.user?.bankId ?? null;
    const branchId: string | null = req.user?.branchId ?? null;
    const userId: string | null = req.user?.id ?? null;

    // Platform-level calls with no bank context aren't billable to any
    // tenant — skip rather than log a row nobody's charge calc ever reads.
    if (!bankId) return;
    // Platform support working inside the bank is never the bank's usage.
    if (req.user?.supportView) return;

    this.dataSource
      .getRepository(UsageLogEntity)
      .insert({ bankId, branchId, userId, resource, action })
      .catch((err) =>
        this.logger.error(
          `Usage log write failed: ${err instanceof Error ? err.message : err}`,
        ),
      );
  }
}
