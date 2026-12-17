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
import {
  DataAuditLogEntity,
  DataAuditAction,
} from '../../modules/audit/entities/data-audit-log.entity';
import { sanitizeSensitiveFields } from '../utils/sanitize.util';
import { recordSupportView } from '../../modules/support-access/support-view-log';

const AUDITABLE_METHODS = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);

const SKIP_PATHS = [
  '/auth/login',
  '/auth/logout',
  '/auth/refresh',
  '/auth/forgot-password',
  '/auth/reset-password',
  '/health',
  // Record-lock bookkeeping (acquire/heartbeat/release) fires every few
  // minutes per open edit session — not a real audit-worthy mutation.
  '/record-locks',
];

@Injectable()
export class AuditInterceptor implements NestInterceptor {
  private readonly logger = new Logger(AuditInterceptor.name);

  constructor(private readonly dataSource: DataSource) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const req = context.switchToHttp().getRequest();
    const method: string = req.method?.toUpperCase();

    // 🛡️ Support-access grant in effect (stashed by PermissionsGuard once it
    // confirms an active SupportAccessGrant covers this request — see its
    // PLATFORM_RESTRICTED_RESOURCES branch): audit EVERY method under it,
    // including GET, which this interceptor otherwise never touches at all.
    // A platform caller's every read of a bank's data during a grant must be
    // reconstructable afterward — that's the whole point of the grant being
    // "loud" instead of quiet standing access.
    const grantId: string | null = req.supportGrant?.id ?? null;

    // Support view (a platform user inside one bank's own screens): every
    // call goes on the bank's list of what was opened — the address only,
    // never a copy of the data. Changes are also audited as usual below.
    const supportView = req.user?.supportView;
    if (supportView) {
      const write = AUDITABLE_METHODS.has(method);
      const fullPath: string = req.originalUrl || req.url || '';
      const ipAddress: string = req.ip || req.connection?.remoteAddress || null;
      const log = (statusCode: number) =>
        recordSupportView(this.dataSource, supportView, {
          kind: statusCode >= 400 ? (statusCode === 403 ? 'DENIED' : 'VIEW') : write ? 'CHANGE' : 'VIEW',
          method,
          path: fullPath,
          statusCode,
          ipAddress,
        });
      const logged = next.handle().pipe(
        tap({ next: () => log(200), error: (err) => log(Number(err?.status) || 500) }),
      );
      return write ? this.auditWrite(logged, req, method, grantId) : logged;
    }

    if (!grantId && !AUDITABLE_METHODS.has(method)) return next.handle();
    return this.auditWrite(next.handle(), req, method, grantId);
  }

  private auditWrite(
    source: Observable<any>,
    req: any,
    method: string,
    grantId: string | null,
  ): Observable<any> {

    const path: string = req.path || '';
    if (SKIP_PATHS.some((skip) => path.includes(skip))) return source;

    const userId: string | null = req.user?.id ?? null;
    const ipAddress: string = req.ip || req.connection?.remoteAddress || null;
    const resource = this.extractResource(path);
    const action = this.methodToAction(method);
    const requestBody = this.sanitizeBody(req.body);

    return source.pipe(
      tap({
        next: (response) => {
          const entityId = this.extractEntityId(response);
          this.saveAuditLog({
            userId,
            resource,
            action,
            entityId,
            requestBody,
            responseSnapshot: this.truncateSnapshot(response),
            ipAddress,
            statusCode: '200',
            grantId,
          }).catch((err) => this.logger.error('Audit log write failed:', err));
        },
        error: (err) => {
          if (grantId || (err?.status && err.status >= 500)) {
            this.saveAuditLog({
              userId,
              resource,
              action,
              entityId: null,
              requestBody,
              responseSnapshot: null,
              ipAddress,
              statusCode: String(err.status || 500),
              grantId,
            }).catch((auditErr) =>
              this.logger.error(
                'Audit log write failed (error path):',
                auditErr,
              ),
            );
          }
        },
      }),
    );
  }

  private extractResource(path: string): string {
    const parts = path.replace(/^\/api\/v\d+\//, '').split('/');
    return parts[0] || 'unknown';
  }

  private methodToAction(method: string): DataAuditAction {
    if (method === 'GET') return 'READ';
    if (method === 'POST') return 'CREATE';
    if (method === 'DELETE') return 'DELETE';
    return 'UPDATE';
  }

  private extractEntityId(response: any): string | null {
    if (!response) return null;
    return response?.id ?? response?.data?.id ?? null;
  }

  private sanitizeBody(body: any): Record<string, any> | null {
    return sanitizeSensitiveFields(body);
  }

  private truncateSnapshot(data: any): Record<string, any> | null {
    if (!data) return null;
    try {
      const str = JSON.stringify(data);
      if (str.length > 10240) return { _truncated: true, _length: str.length };
      // A create/update response typically echoes back the saved entity
      // (e.g. { success, data: {...customer} }) — sanitizeSensitiveFields()
      // only strips top-level keys, so also sanitize the common `data`
      // wrapper's contents; a real create/update Customer response would
      // otherwise leak the exact same plaintext KYC identifiers this
      // sanitizer already strips from the request body.
      if (
        typeof data === 'object' &&
        data.data &&
        typeof data.data === 'object'
      ) {
        return { ...data, data: sanitizeSensitiveFields(data.data) };
      }
      return typeof data === 'object'
        ? sanitizeSensitiveFields(data)
        : { value: data };
    } catch {
      return null;
    }
  }

  private async saveAuditLog(data: {
    userId: string | null;
    resource: string;
    action: DataAuditAction;
    entityId: string | null;
    requestBody: Record<string, any> | null;
    responseSnapshot: Record<string, any> | null;
    ipAddress: string | null;
    statusCode: string;
    grantId: string | null;
  }): Promise<void> {
    try {
      const repo = this.dataSource.getRepository(DataAuditLogEntity);
      const log = repo.create(data);
      await repo.save(log);
    } catch (err) {
      this.logger.error('Failed to persist audit log:', err);
    }
  }
}
