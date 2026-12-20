import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { SystemLoggingService } from './system-logging.service';
import { sanitizeSensitiveFields } from '../../common/utils/sanitize.util';
import {
  PLATFORM_RESTRICTED_RESOURCES,
  resolveResourceFromPath,
} from '../../common/constants/platform-restricted-resources.const';
import { SystemMessageService } from '../system-messages/system-message.service';

// Routine 4xx that would flood the table with nothing a leader needs to see
// (bad login, a validation typo, a stale link) — only genuinely noteworthy
// 4xx (request conflicts, unprocessable state, rate limiting) plus every
// 5xx get logged. This mirrors AuditInterceptor's own ">= 500" bar, widened
// slightly for the handful of 4xx codes that usually indicate a real
// operational problem rather than routine user error.
// Permission refusals (403) are recorded by PermissionsGuard itself, so they
// are not repeated here. Whether any of these is actually recorded is the
// platform's choice in System Logs → "What we record" (system-log-capture.ts).
const NOTEWORTHY_4XX = new Set([408, 409, 422, 429]);

/**
 * Global safety net — registered as APP_FILTER in app.module.ts. Nothing
 * previously wrote anything durable when a request failed unexpectedly; this
 * guarantees every 500 (and the noteworthy 4xx above) lands in System Logs
 * with the real stack trace and tenant/user context, on top of whatever a
 * specific service already logs more richly via SystemLoggingService
 * directly (see maker-checker.service.ts/interest-crediting.service.ts).
 * Still replies to the client exactly as Nest's default filter would — this
 * only adds logging, it doesn't change API behavior.
 */
@Catch()
export class SystemLogExceptionFilter implements ExceptionFilter {
  constructor(
    private readonly systemLogging: SystemLoggingService,
    private readonly systemMessages: SystemMessageService,
  ) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse();
    const request = ctx.getRequest();

    const isHttpException = exception instanceof HttpException;
    const status = isHttpException
      ? exception.getStatus()
      : HttpStatus.INTERNAL_SERVER_ERROR;
    let body: any = isHttpException
      ? exception.getResponse()
      : {
          statusCode: status,
          message: 'Internal server error',
          error: 'Internal Server Error',
        };

    // Resolve the response body's message(s) into the caller's own language
    // — see SystemMessageService.translateResponseBody()'s doc comment for
    // the two shapes it recognizes (CodedBadRequestException & friends, and
    // the ValidationPipe exceptionFactory's flattened field errors). Anything
    // that ISN'T one of those (the vast majority of not-yet-migrated
    // hardcoded exceptions) passes through completely unchanged.
    const lang = this.systemMessages.resolveRequestLanguage(
      request.user,
      request.headers?.['x-language'],
    );
    body = this.systemMessages.translateResponseBody(body, lang);

    // Record-lock conflicts ("You already have X open for editing...") are
    // an expected, self-correcting business state — not an operational
    // problem worth a System Log entry. Same philosophy as SAP's ST22 dump
    // log: it captures genuine unhandled runtime dumps, not routine caught
    // exceptions the app already handles correctly. See
    // RecordLockService.lockConflict()'s doc comment for the full rationale.
    const isExpectedLockConflict =
      (exception as any)?.isExpectedLockConflict === true;

    if (
      !isExpectedLockConflict &&
      (status >= 500 || NOTEWORTHY_4XX.has(status))
    ) {
      const user = request.user;
      const rawMessage = isHttpException
        ? (body as any)?.message
        : ((exception as any)?.message ?? 'Unhandled server error');
      const message = Array.isArray(rawMessage) ? rawMessage[0] : rawMessage;

      // System Logs is readable by a platform-tier viewer with NO covering
      // support-access grant (it isn't itself in PLATFORM_RESTRICTED_
      // RESOURCES — deliberately, since most entries are genuine platform
      // ops signal: DB errors, startup/shutdown, scheduled-job failures).
      // But context.body/breadcrumbs on a request against one of the
      // restricted tenant-data resources (customers/accounting/loans/...)
      // is effectively raw customer PII riding along on the back of an
      // ordinary validation error (422s especially — the most common
      // trigger here). Redact those two fields at write time whenever the
      // failing request targeted a restricted resource, so the data is
      // never at rest for a standing-access viewer to read — the stack
      // trace/message/status/operation (needed for real debugging) are
      // untouched either way.
      //
      // Resource resolution prefers `request.meteredResource` —
      // PermissionsGuard's own already-correct resolution (decorator first,
      // URL-parse fallback second), stashed on every request that passed
      // authorization (see its stashMeteringContext()). Re-parsing the URL
      // here independently is NOT equivalent: many routes nest a resource
      // under an unrelated path segment (e.g. POST
      // /banks/:bankId/branches/:branchId/customers — segment[2] is
      // 'banks', not 'customers'; POST /banks/:bankId/products maps to the
      // 'bank-products' resource, a name that never appears in the URL at
      // all), so a naive positional/segment-membership parse both under-
      // and over-redacts. Only falls back to the URL parse for the rare
      // route with no PermissionsGuard applied at all (guard never ran, so
      // nothing was stashed).
      const resource: string =
        (request as any).meteredResource ??
        resolveResourceFromPath(request.route?.path ?? request.path ?? request.originalUrl);
      const isRestrictedResource = PLATFORM_RESTRICTED_RESOURCES.has(resource);

      this.systemLogging
        .logError({
          // A 4xx is the API refusing a request (a conflict, too many
          // requests…) — worth a look, not a fault in the system — so it is
          // a WARNING; only a 5xx (the server itself failed) is CRITICAL.
          severity: status >= 500 ? 'CRITICAL' : 'WARNING',
          category: 'API_ERROR',
          message: String(message ?? 'Request failed').slice(0, 500),
          error: exception,
          operation: `${request.method} ${request.route?.path ?? request.path ?? ''}`,
          bankId: user?.bankId ?? null,
          branchId: user?.branchId ?? null,
          userId: user?.id ?? null,
          httpMethod: request.method,
          path: request.originalUrl ?? request.path,
          statusCode: status,
          ipAddress: request.ip ?? request.connection?.remoteAddress ?? null,
          context: {
            query: request.query,
            body: isRestrictedResource
              ? { _redacted: 'tenant-restricted-resource' }
              : sanitizeSensitiveFields(request.body),
          },
          // Populated by services that thread a SystemLogTrail through a
          // multi-step flow (see maker-checker.service.ts's disburseRequest/
          // settleLoan) — gives the detail view real "what happened, in what
          // order" context instead of just a stack trace, without a second
          // write path (this filter stays the one place that persists).
          // Same redaction applies — these can carry per-step tenant data
          // (customer names, loan amounts) for restricted-resource flows.
          breadcrumbs: isRestrictedResource
            ? null
            : ((exception as any)?.systemLogBreadcrumbs ?? null),
        })
        .catch(() => {});
    }

    response.status(status).json(body);
  }
}
