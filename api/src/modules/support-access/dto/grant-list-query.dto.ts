import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';

/** Paging and filter for the support-access request lists. */
export class GrantListQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100)
  limit?: number;

  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(1_000_000)
  offset?: number;

  /** Screen status words; ACTIVE = approved and still running. */
  @IsOptional() @IsIn(['PENDING', 'ACTIVE', 'DENIED', 'EXPIRED', 'REVOKED'])
  status?: string;

  /** Open one request directly (the bell's link carries its id). */
  @IsOptional() @IsUUID()
  id?: string;
}
