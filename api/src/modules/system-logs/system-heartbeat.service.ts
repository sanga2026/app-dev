import {
  Injectable,
  Logger,
  OnModuleInit,
  OnModuleDestroy,
} from '@nestjs/common';
import { GlobalSettingsService } from '../global-settings/global-settings.service';
import { SettingType } from '../global-settings/dto/global-setting.dto';
import { SystemLoggingService } from './system-logging.service';

const HEARTBEAT_KEY = 'SYSTEM_HEARTBEAT_LAST_SEEN';
const HEARTBEAT_INTERVAL_MS = 2 * 60 * 1000;
const DOWNTIME_GAP_THRESHOLD_MS = 5 * 60 * 1000;

/**
 * The practical in-app proxy for "was the backend down?" — a single
 * GlobalSettings row (not a growing log table — this updates in place every
 * couple of minutes while the process is alive, so it never floods System
 * Logs with routine heartbeat noise). On boot, if the gap since the last
 * update is far bigger than the update interval, the previous shutdown
 * wasn't graceful (crash, host reboot, OOM-kill) — logged once as a WARNING
 * with the apparent downtime window.
 *
 * This is the best signal obtainable from *inside* the app itself. True
 * external reachability monitoring (detecting downtime in real time, while
 * it's happening, from outside) needs a real uptime/watchdog service —
 * explicitly out of scope here; see the System Logs feature's plan notes.
 */
@Injectable()
export class SystemHeartbeatService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SystemHeartbeatService.name);
  private interval: NodeJS.Timeout | null = null;

  constructor(
    private readonly globalSettings: GlobalSettingsService,
    private readonly systemLogging: SystemLoggingService,
  ) {}

  async onModuleInit(): Promise<void> {
    try {
      const settings = await this.globalSettings.getAllSettings();
      const raw = settings[HEARTBEAT_KEY];
      if (raw?.lastSeenAt) {
        const gapMs = Date.now() - new Date(raw.lastSeenAt).getTime();
        if (gapMs > DOWNTIME_GAP_THRESHOLD_MS) {
          await this.systemLogging.logError({
            severity: 'WARNING',
            category: 'STARTUP_SHUTDOWN',
            message: `Server restarted after an apparent gap of ~${Math.round(gapMs / 60000)} minute(s) since it was last known to be running — likely downtime or an unclean shutdown.`,
            operation: 'Server Startup',
            context: { lastSeenAt: raw.lastSeenAt, gapMs },
          });
        }
      }
      await this.beat();
    } catch (e) {
      // Never let the heartbeat mechanism itself block startup.
      this.logger.warn(
        'Heartbeat startup check failed (non-fatal): ' + e?.message,
      );
    }

    this.interval = setInterval(() => {
      this.beat().catch(() => {});
    }, HEARTBEAT_INTERVAL_MS);
  }

  onModuleDestroy(): void {
    if (this.interval) clearInterval(this.interval);
  }

  private async beat(): Promise<void> {
    const value = JSON.stringify({ lastSeenAt: new Date().toISOString() });
    const existing = await this.globalSettings.getAllSettings();
    if (existing[HEARTBEAT_KEY] !== undefined) {
      await this.globalSettings.updateSetting(
        HEARTBEAT_KEY,
        { value, type: SettingType.JSON },
        null,
      );
    } else {
      await this.globalSettings.createSetting(
        {
          key: HEARTBEAT_KEY,
          value,
          type: SettingType.JSON,
          description:
            'Last-known-alive timestamp, used to detect apparent downtime on the next boot. Managed automatically — do not edit.',
        },
        null,
      );
    }
  }
}
