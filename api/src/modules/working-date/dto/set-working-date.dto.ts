import { IsOptional, Matches, ValidateIf } from 'class-validator';

export class SetWorkingDateDto {
  /** 'YYYY-MM-DD' to work on a past day; null/omitted to return to today. */
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'date must be YYYY-MM-DD' })
  date?: string | null;
}
