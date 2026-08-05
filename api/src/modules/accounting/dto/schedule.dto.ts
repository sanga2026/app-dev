import { IsInt, IsOptional, IsBoolean, IsIn, Min, Max } from 'class-validator';

// Mirrors JobFrequency in common/utils/cron-frequency.util.ts — kept as a
// literal list (not an @IsEnum against the type, which doesn't exist at
// runtime since it's a TS string-union, not a real enum) so class-validator
// has something concrete to check against.
const JOB_FREQUENCIES = [
  'DAILY',
  'EVERY_12_HOURS',
  'EVERY_6_HOURS',
  'HOURLY',
] as const;

/**
 * Replaces the plain `InterestScheduleBody`/`RenewalScheduleBody` TS
 * interfaces previously used directly as `@Body()` types in
 * accounts.controller.ts — a plain interface has no runtime shape at all, so
 * the global ValidationPipe had nothing to check: hour/minute were only
 * range-validated deep inside InterestCreditingService/DepositRenewalService
 * (defense-in-depth that happened to save this from ever being a real
 * exploit), but frequency and the boolean flags (includeDeposits,
 * includeLoans, notifyOnCredit, notifyOnRenewal) had no type check at all —
 * a client sending `includeDeposits: "false"` (a non-empty string, truthy in
 * JS) would have silently scheduled the OPPOSITE of what was asked, with no
 * error. Bank Admins would silently get corrupted job config.
 */
export class SetInterestScheduleDto {
  @IsInt({ message: 'hour must be a whole number.' })
  @Min(0)
  @Max(23, { message: 'hour must be 0-23.' })
  hour: number;

  @IsInt({ message: 'minute must be a whole number.' })
  @Min(0)
  @Max(59, { message: 'minute must be 0-59.' })
  minute: number;

  @IsOptional()
  @IsIn(JOB_FREQUENCIES, {
    message: `frequency must be one of: ${JOB_FREQUENCIES.join(', ')}`,
  })
  frequency?: string;

  @IsOptional()
  @IsBoolean()
  includeDeposits?: boolean;

  @IsOptional()
  @IsBoolean()
  includeLoans?: boolean;

  @IsOptional()
  @IsBoolean()
  notifyOnCredit?: boolean;
}

export class SetRenewalScheduleDto {
  @IsInt({ message: 'hour must be a whole number.' })
  @Min(0)
  @Max(23, { message: 'hour must be 0-23.' })
  hour: number;

  @IsInt({ message: 'minute must be a whole number.' })
  @Min(0)
  @Max(59, { message: 'minute must be 0-59.' })
  minute: number;

  @IsOptional()
  @IsIn(JOB_FREQUENCIES, {
    message: `frequency must be one of: ${JOB_FREQUENCIES.join(', ')}`,
  })
  frequency?: string;

  @IsOptional()
  @IsBoolean()
  notifyOnRenewal?: boolean;
}
