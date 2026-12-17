import { IsOptional, IsString, MaxLength } from 'class-validator';

export class ApproveSupportAccessGrantDto {
  /** Optional words from the bank, shown on the request. */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}
