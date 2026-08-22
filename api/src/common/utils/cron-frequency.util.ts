import { CodedBadRequestException } from './coded-exception.util';

/**
 * Shared "how often does this scheduled job fire" parameter — used
 * identically by InterestCreditingService and DepositRenewalService (and any
 * future scheduled job) so a job isn't locked to firing once a day. Every
 * frequency still anchors off the same hour/minute the admin configures:
 * DAILY fires once at that exact time; the sub-daily options fire every N
 * hours starting from `hour`'s position within that N-hour cycle, always at
 * `minute` past the hour. HOURLY ignores `hour` entirely (fires every hour,
 * every day, at `minute`).
 *
 * Real accrual/renewal math is unaffected by how often the job runs — both
 * services' underlying period math (`elapsedPeriods = floor(elapsed / period)`)
 * already no-ops cleanly when nothing is due yet, so running the job more
 * often than an account's own configured interest frequency simply means
 * that account is checked more often and skipped every time until its own
 * period actually elapses. Running MORE often than daily is what actually
 * lets a DAILY-compounding account get credited close to its 24h mark
 * instead of up to 24h late.
 */
export type JobFrequency =
  | 'DAILY'
  | 'EVERY_12_HOURS'
  | 'EVERY_6_HOURS'
  | 'HOURLY';

export const JOB_FREQUENCY_OPTIONS: {
  value: JobFrequency;
  label: string;
  description: string;
}[] = [
  {
    value: 'DAILY',
    label: 'Daily',
    description: 'Once a day, at the configured time.',
  },
  {
    value: 'EVERY_12_HOURS',
    label: 'Every 12 Hours',
    description:
      'Twice a day, 12 hours apart, starting from the configured time.',
  },
  {
    value: 'EVERY_6_HOURS',
    label: 'Every 6 Hours',
    description:
      'Four times a day, 6 hours apart, starting from the configured time.',
  },
  {
    value: 'HOURLY',
    label: 'Hourly',
    description:
      'Every hour, at the configured minute — the hour itself is ignored.',
  },
];

const VALID_FREQUENCIES = new Set(JOB_FREQUENCY_OPTIONS.map((o) => o.value));

export function assertValidFrequency(
  frequency: string,
): asserts frequency is JobFrequency {
  if (!VALID_FREQUENCIES.has(frequency as JobFrequency)) {
    throw new CodedBadRequestException(
      'SYSTEM_JOBS.FREQUENCY_INVALID',
      `frequency must be one of: ${JOB_FREQUENCY_OPTIONS.map((o) => o.value).join(', ')}.`,
      { options: JOB_FREQUENCY_OPTIONS.map((o) => o.value).join(', ') },
    );
  }
}

/** Builds the 6-field (seconds-included) cron expression this app's
 * `cron` package expects, from a validated frequency + hour/minute. */
export function buildCronExpression(
  frequency: JobFrequency,
  hour: number,
  minute: number,
): string {
  switch (frequency) {
    case 'HOURLY':
      return `0 ${minute} * * * *`;
    case 'EVERY_6_HOURS':
      return `0 ${minute} ${hour % 6}/6 * * *`;
    case 'EVERY_12_HOURS':
      return `0 ${minute} ${hour % 12}/12 * * *`;
    case 'DAILY':
    default:
      return `0 ${minute} ${hour} * * *`;
  }
}
