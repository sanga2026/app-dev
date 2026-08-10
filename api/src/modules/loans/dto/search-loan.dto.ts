import {
  IsOptional,
  IsString,
  IsNumber,
  IsInt,
  Min,
  Max,
  IsNotEmpty,
} from 'class-validator';
import { Type } from 'class-transformer';

export class SearchLoanDto {
  @IsOptional()
  @IsString()
  loanType?: string;

  @IsOptional()
  @IsString()
  status?: string;

  // --- LOGIC: CHANGED FROM UUID TO STRING ---
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  bankId?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  branchId?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  customerId?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  minAmount?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  maxAmount?: number;

  // Was entirely unbounded before — searchRequests() ran a bare .getMany()
  // with no LIMIT, and a platform user (bankId null) hitting this with no
  // filters got every loan across every bank in one response. The one real
  // portal caller always scopes tightly (customerId + branchId), so this
  // generous default never truncates it in practice.
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(500)
  limit?: number = 200;
}
