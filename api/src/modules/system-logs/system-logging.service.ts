import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  SystemLogEntity,
  SystemLogSeverity,
  SystemLogCategory,
  SystemLogBreadcrumb,
} from './entities/system-log.entity';
import { GlobalSettingsService } from '../global-settings/global-settings.service';
import {
  SYSTEM_LOG_CAPTURE_KEY,
  normaliseCapture,
  shouldCapture,
  fingerprintOf,
  SystemLogCapture,
} from './system-log-capture';

export interface LogErrorInput {
  severity: SystemLogSeverity;
  category: SystemLogCategory;
  message: string;
  error?: unknown;
  operation?: string | null;
  bankId?: string | null;
  branchId?: string | null;
  userId?: string | null;
  httpMethod?: string | null;
  path?: string | null;
  statusCode?: number | null;
  ipAddress?: string | null;
  context?: Record<string, any> | null;
  breadcrumbs?: SystemLogBreadcrumb[] | null;
}

/**
 * Tiny opt-in breadcrumb collector for multi-step flows (loan disbursement,
 * loan settlement, the interest-crediting job) — thread one through the
 * flow, call .step() as it progresses, pass .steps to logError() on catch.
 * Gives the System Logs detail view a real "what happened, in what order,
 * right up until the failure" trail instead of just a stack trace. Entirely
 * in-memory — costs nothing if the flow never fails and .steps is never read.
 */
export class SystemLogTrail {
  readonly steps: SystemLogBreadcrumb[] = [];
  step(label: string, data?: Record<string, any>): void {
    this.steps.push({ step: label, at: new Date().toISOString(), data });
  }
}

/**
 * THE single write path for the System Logs feature (see SystemLogEntity's
 * own doc comment for how this differs from DataAuditLogEntity). @Global()
 * module (see system-logs.module.ts) so any service can inject this without
 * that module needing to import SystemLogsModule directly — mirrors how
 * GlobalSettingsService/FeatureAccessService are reached from elsewhere.
 *
 * Never throws — a logging failure must never be the thing that breaks the
 * request that was already failing for its own reason.
 */
@Injectable()
export class SystemLoggingService {
  private readonly logger = new Logger(SystemLoggingService.name);

  constructor(
    @InjectRepository(SystemLogEntity)
    private readonly repo: Repository<SystemLogEntity>,
    private readonly globalSettings: GlobalSettingsService,
  ) {}

  /** The platform's recording rules (Platform → System Logs → What we record). */
  async captureRules(): Promise<SystemLogCapture> {
    try {
      const all = await this.globalSettings.getAllSettings();
      return normaliseCapture(all[SYSTEM_LOG_CAPTURE_KEY]);
    } catch {
      return normaliseCapture(null);
    }
  }

  startTrail(): SystemLogTrail {
    return new SystemLogTrail();
  }

  async logError(input: LogErrorInput): Promise<void> {
    try {
      const err = input.error as any;
      const reason: string | null =
        err?.message ??
        (typeof input.error === 'string' ? input.error : null) ??
        null;
      const stackTrace: string | null = err?.stack ?? null;

      const rules = await this.captureRules();
      if (!shouldCapture(rules, input)) return;

      // A log about a staff member belongs to their branch: many server
      // checks pass only the bank, which left branch staff's problems out
      // of their branch's System Logs and listed them as head-office ones.
      if (input.userId && (!input.branchId || !input.bankId)) {
        const u: { bankId: string | null; branchId: string | null }[] = await this.repo.query(
          `SELECT "bankId", "branchId" FROM users WHERE id = $1`, [input.userId]).catch(() => []);
        const who = u?.[0];
        if (who?.bankId && (!input.bankId || input.bankId === who.bankId)) {
          input = { ...input, bankId: who.bankId, branchId: input.branchId ?? who.branchId ?? null };
        }
      }

      const message = input.message.slice(0, 500);
      const fingerprint = fingerprintOf({ ...input, message });
      // A repeat of an entry that is still open (or was ignored) is counted
      // on it — the latest details replace the older ones — instead of a new
      // row. A repeat after it was resolved starts a fresh entry.
      if (rules.groupDays > 0) {
        const res = await this.repo.query(
          `UPDATE system_logs
              SET occurrences = occurrences + 1,
                  "lastSeenAt" = now(),
                  reason = $2,
                  "stackTrace" = COALESCE($3, "stackTrace"),
                  "userId" = COALESCE($4, "userId"),
                  path = COALESCE($5, path),
                  context = COALESCE($6::jsonb, context)
            WHERE id = (
              SELECT id FROM system_logs
               WHERE fingerprint = $1
                 AND status IN ('OPEN', 'IN_PROGRESS', 'IGNORED')
                 AND COALESCE("lastSeenAt", "createdAt") > now() - make_interval(days => $7)
               ORDER BY "createdAt" DESC
               LIMIT 1)
          RETURNING id`,
          [fingerprint, reason, stackTrace, input.userId ?? null, input.path ?? null,
           input.context ? JSON.stringify(input.context) : null, rules.groupDays],
        );
        const rows = Array.isArray(res?.[0]) ? res[0] : res;
        if (Array.isArray(rows) && rows.length > 0) return;
      }

      const log = this.repo.create({
        fingerprint,
        occurrences: 1,
        lastSeenAt: new Date(),
        status: 'OPEN',
        severity: input.severity,
        category: input.category,
        message,
        reason,
        stackTrace,
        operation: input.operation ?? null,
        bankId: input.bankId ?? null,
        branchId: input.branchId ?? null,
        userId: input.userId ?? null,
        httpMethod: input.httpMethod ?? null,
        path: input.path ?? null,
        statusCode: input.statusCode ?? null,
        ipAddress: input.ipAddress ?? null,
        context: input.context ?? null,
        breadcrumbs:
          input.breadcrumbs && input.breadcrumbs.length
            ? input.breadcrumbs
            : null,
      });
      await this.repo.save(log);

      if (input.severity === 'CRITICAL') {
        this.logger.error(
          `[SYSTEM_LOG] ${input.category} — ${input.message}`,
          stackTrace ?? undefined,
        );
      }
    } catch (writeErr) {
      // Logging must never cascade into a second failure.
      this.logger.error('Failed to persist system log:', writeErr);
    }
  }
}
