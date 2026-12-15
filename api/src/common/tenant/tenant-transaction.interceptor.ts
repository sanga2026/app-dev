import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { runInTransaction } from 'typeorm-transactional';
import { AfterCommit } from './after-commit';
import { Observable, from } from 'rxjs';
import { firstValueFrom } from 'rxjs';
import { BusinessClock } from '../business-date/business-clock';
import { effectiveWorkingDate } from '../business-date/working-date.policy';

/**
 * Wraps every authenticated HTTP request in a single database transaction
 * and sets the two Postgres session variables Row-Level Security policies
 * key off (`app.current_bank_id`, `app.platform_scope`) — see the
 * architecture plan, Phase 2.4, for why this is the ONLY correct way to do
 * it under TypeORM's normal per-statement connection pooling.
 *
 * The short version: a bare `SET app.current_bank_id = …` is session-scoped
 * and leaks across pooled connections between unrelated requests — worse
 * than no RLS, since it produces WRONG tenant data instead of none.
 * `SET LOCAL`/`set_config(..., true)` is transaction-scoped, so it only
 * works if every query in the request runs inside one explicit transaction
 * on the SAME physical connection. Nest's normal request handling doesn't
 * provide that — each repository call borrows and releases a pool
 * connection per statement. `typeorm-transactional`'s AsyncLocalStorage
 * context (initialized in main.ts, patched onto the DataSource in
 * app.module.ts's `dataSourceFactory`) is what makes every repository
 * called anywhere during `next.handle()` — including ones instantiated at
 * module-init time, long before this request — transparently resolve to
 * THIS request's transactional EntityManager instead of a fresh pooled
 * connection.
 *
 * Registered as the FIRST `APP_INTERCEPTOR` in app.module.ts, ahead of
 * AuditInterceptor/RealtimeInterceptor/UsageMeterInterceptor/
 * AuditIdentityInterceptor, so the whole request — including everything
 * those interceptors do — runs inside the one transaction.
 *
 * Deliberately UNCONDITIONAL, not gated behind `RLS_ENFORCED`: wrapping a
 * request in a transaction and setting two session variables is a no-op
 * for correctness while the app still connects as a superuser/table owner
 * (RLS is bypassed regardless of what these variables say), which is
 * exactly what makes it safe to activate and manually regression-test
 * BEFORE `RLS_ENFORCED`/`DB_USERNAME` actually flip — see the plan's Phase
 * 2.6 rollout table, "ALS + interceptor behind RLS_ENFORCED flag, still
 * connecting as owner." `RLS_ENFORCED` only gates whether the app refuses
 * to boot if RLS isn't verifiably active (see rls-health.service.ts) — a
 * genuinely separate concern from "is every request transactionally
 * consistent."
 */
@Injectable()
export class TenantTransactionInterceptor implements NestInterceptor {
  private readonly logger = new Logger(TenantTransactionInterceptor.name);

  constructor(private readonly dataSource: DataSource) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    if (context.getType() !== 'http') return next.handle();

    const req = context.switchToHttp().getRequest();
    const user = req.user;

    // Unauthenticated routes (login, health, public webhooks) have no
    // tenant context to establish and no reason to pay transaction
    // overhead — pass straight through.
    if (!user) return next.handle();

    const isPlatformScoped = !user.bankId && !user.branchId;
    const bankId = isPlatformScoped
      ? this.resolvePlatformRequestBankId(req)
      : (user.bankId ?? null);

    const run = async () => {
      // set_config(name, value, is_local) — an ordinary parameterized
      // function call, unlike `SET LOCAL` itself which does not accept
      // bind parameters (the standard way teams get this wrong and end up
      // string-interpolating a UUID into raw SQL). `is_local = true`
      // gives exactly SET LOCAL semantics: scoped to this transaction,
      // gone on commit/rollback, never leaking to the next request that
      // borrows this same pooled connection.
      await this.dataSource.query(
        `SELECT set_config('app.current_bank_id', $1, true), set_config('app.platform_scope', $2, true)`,
        [bankId ?? '', isPlatformScoped ? 'on' : 'off'],
      );
      return firstValueFrom(next.handle(), { defaultValue: undefined });
    };

    // Everything this request writes is dated the user's working date when
    // they have switched to a past day (see BusinessClock); null = today.
    const workingDate = effectiveWorkingDate(user);

    return from(
      BusinessClock.run(workingDate, () => AfterCommit.run(() => runInTransaction(run))).catch((err) => {
        // runInTransaction already rolled back and released the connection
        // on error (typeorm-transactional's own contract) — just let the
        // original error continue up Nest's normal exception pipeline.
        throw err;
      }),
    );
  }

  /** Best-effort bankId for a platform-scoped request that has no bankId of
   * its own — mirrors the same params/query resolution
   * TenantScope.resolveGrantedBankScope() re-validates independently
   * deeper in the service layer, so an imperfect guess here is never
   * load-bearing: it can only make RLS MORE restrictive than the app
   * layer already is, never less (see this file's own doc comment — RLS
   * is additive, never load-bearing for correctness). */
  private resolvePlatformRequestBankId(req: any): string | null {
    return req.params?.bankId || req.query?.bankId || null;
  }
}
