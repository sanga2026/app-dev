import { IsInt, IsObject, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';
import { Type } from 'class-transformer';

export class CreateCashCountDto {
  /** Needed only for a bank-level user counting for a branch; branch staff are fixed to their own. */
  @IsOptional()
  @IsUUID()
  branchId?: string;

  /** Pieces per denomination key (see CASH_DENOMINATIONS). Checked key by key in the service. */
  @IsObject()
  denominations: Record<string, number>;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class ListCashCountsQuery {
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  offset?: number;
}
