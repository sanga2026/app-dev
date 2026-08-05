import {
  Injectable,
  Logger,
  OnModuleInit,
  OnModuleDestroy,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { SystemLoggingService } from './system-logging.service';

const CHECK_INTERVAL_MS = 30 * 1000;

/**
 * Lightweight periodic `SELECT 1` — the only reliable way to notice the DB
 * connection dropped *during* runtime (not just on initial boot, which
 * TypeORM already handles/retries on its own). Only logs on a state
 * TRANSITION (healthy→unhealthy or back), never every poll, so a real
 * outage produces exactly two rows (lost, restored) instead of flooding the
 * table with one row every 30 seconds for the whole outage.
 *
 * Honest limitation: the "connection lost" write itself targets the very
 * database that's unreachable, so it will usually fail to persist too (it
 * still hits the console via SystemLoggingService's own fallback Logger
 * call). The "restored" row DOES persist once the DB is back, and combined
 * with SystemHeartbeatService's gap detection on the next full restart,
 * this is the practical ceiling for what's detectable from inside the app
 * itself without an external monitor.
 */
@Injectable()
export class SystemDbHealthService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SystemDbHealthService.name);
  private interval: NodeJS.Timeout | null = null;
  private lastKnownHealthy = true;

  constructor(
    private readonly dataSource: DataSource,
    private readonly systemLogging: SystemLoggingService,
  ) {}

  onModuleInit(): void {
    this.interval = setInterval(() => {
      this.check().catch(() => {});
    }, CHECK_INTERVAL_MS);
  }

  onModuleDestroy(): void {
    if (this.interval) clearInterval(this.interval);
  }

  private async check(): Promise<void> {
    try {
      await this.dataSource.query('SELECT 1');
      if (!this.lastKnownHealthy) {
        this.lastKnownHealthy = true;
        await this.systemLogging.logError({
          severity: 'WARNING',
          category: 'DATABASE',
          message: 'Database connection restored.',
          operation: 'DB Health Check',
        });
      }
    } catch (e) {
      if (this.lastKnownHealthy) {
        this.lastKnownHealthy = false;
        this.logger.error('Database connection appears to be down.');
        await this.systemLogging.logError({
          severity: 'CRITICAL',
          category: 'DATABASE',
          message: 'Database connection lost.',
          error: e,
          operation: 'DB Health Check',
        });
      }
    }
  }
}
