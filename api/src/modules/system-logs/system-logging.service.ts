import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  SystemLogEntity,
  SystemLogSeverity,
  SystemLogCategory,
  SystemLogBreadcrumb,
} from './entities/system-log.entity';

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
  ) {}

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

      const log = this.repo.create({
        severity: input.severity,
        category: input.category,
        message: input.message.slice(0, 500),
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
