import { IsInt, IsOptional, IsIn, Min, Max } from 'class-validator';

// Mirrors accounting/dto/schedule.dto.ts's JOB_FREQUENCIES list — kept as a
// literal list (not an @IsEnum against JobFrequency, which doesn't exist at
// runtime since it's a TS string-union, not a real enum) so class-validator
// has something concrete to check against.
const JOB_FREQUENCIES = [
  'DAILY',
  'EVERY_12_HOURS',
  'EVERY_6_HOURS',
  'HOURLY',
] as const;

export class SetBillingReminderScheduleDto {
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
}
