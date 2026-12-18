import { Type } from 'class-transformer';
import {
  ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsNumber, IsOptional,
  IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateNested,
} from 'class-validator';
import { VoucherType } from '../entities/journal-entry.entity';

export class AdjustmentLineDto {
  @IsUUID()
  glAccountId: string;

  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }, { message: 'Amounts are in rupees and paise: at most two decimal places.' }) @Min(0) @Max(10_000_000_000_000)
  debit?: number;

  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }, { message: 'Amounts are in rupees and paise: at most two decimal places.' }) @Min(0) @Max(10_000_000_000_000)
  credit?: number;

  @IsOptional() @IsString() @MaxLength(300)
  particular?: string;

  @IsOptional() @IsString() @MaxLength(300)
  remarks?: string;
}

export class CreateLedgerAdjustmentDto {
  @IsIn(['ADD', 'CHANGE', 'REMOVE'])
  action: 'ADD' | 'CHANGE' | 'REMOVE';

  @Matches(/^\d{4}-\d{2}$/)
  financialYear: string;

  @IsOptional() @IsUUID()
  originalEntryId?: string;

  @IsOptional() @IsDateString()
  entryDate?: string;

  @IsOptional() @IsIn(Object.values(VoucherType))
  voucherType?: VoucherType;

  @IsOptional() @IsString() @MaxLength(1000)
  narration?: string;

  @IsString() @MinLength(5) @MaxLength(500)
  reason: string;

  @IsOptional() @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => AdjustmentLineDto)
  lines?: AdjustmentLineDto[];
}

/**
 * The same voucher as CreateLedgerAdjustmentDto, sent for a preview of its
 * effect before it is saved: the reason is not needed yet. A separate class
 * on purpose (not OmitType), so the whitelist is plain to read.
 */
export class PreviewLedgerAdjustmentDto {
  @IsIn(['ADD', 'CHANGE', 'REMOVE'])
  action: 'ADD' | 'CHANGE' | 'REMOVE';

  @Matches(/^\d{4}-\d{2}$/)
  financialYear: string;

  @IsOptional() @IsUUID()
  originalEntryId?: string;

  @IsOptional() @IsDateString()
  entryDate?: string;

  @IsOptional() @IsIn(Object.values(VoucherType))
  voucherType?: VoucherType;

  @IsOptional() @IsString() @MaxLength(1000)
  narration?: string;

  @IsOptional() @IsString() @MaxLength(500)
  reason?: string;

  @IsOptional() @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => AdjustmentLineDto)
  lines?: AdjustmentLineDto[];
}

export class LedgerAdjustmentListQueryDto {
  @IsOptional() @Matches(/^\d{4}-\d{2}$/)
  financialYear?: string;

  @IsOptional() @IsIn(['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'])
  status?: string;

  @IsOptional() @IsUUID()
  branchId?: string;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100)
  limit?: number;

  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(1_000_000)
  offset?: number;
}

export class DecideLedgerAdjustmentDto {
  @IsOptional() @IsString() @MaxLength(500)
  note?: string;
}

export class AddAdjustmentApproverDto {
  @IsUUID()
  approverId: string;

  /** Up to this amount (₹); leave out for no limit. */
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(10_000_000_000_000)
  maxAmount?: number | null;
}

/** Switch an approver on or off, and/or change their limit (null = no limit). */
export class SetAdjustmentApproverActiveDto {
  @IsOptional() @IsBoolean()
  isActive?: boolean;

  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(10_000_000_000_000)
  maxAmount?: number | null;
}
