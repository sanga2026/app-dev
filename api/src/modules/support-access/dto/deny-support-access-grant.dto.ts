import { IsOptional, IsString, MaxLength } from 'class-validator';

export class DenySupportAccessGrantDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}
