import {
  IsString,
  IsNotEmpty,
  IsOptional,
  IsUUID,
  IsInt,
  Min,
  Max,
  MaxLength,
  IsObject,
} from 'class-validator';

// Column lengths mirror NumberRangeEntity exactly (type varchar(50), prefix
// varchar(10), separator varchar(5)) — without these, an oversized value
// reached Postgres unvalidated and surfaced as a raw "value too long for
// type character varying(10)" 500 instead of a clean 400.
export class CreateNumberRangeDto {
  // Resolved server-side from the caller's own bankId when omitted — see
  // NumberRangeController.create(). Only a Platform Owner may set this
  // explicitly to target a different bank.
  @IsOptional()
  @IsUUID('4')
  bankId?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  type: string;

  @IsOptional()
  @IsString()
  @MaxLength(10)
  prefix?: string;

  @IsOptional()
  @IsString()
  @MaxLength(5)
  separator?: string;

  @IsOptional()
  @IsInt({ message: 'startNumber must be a whole number.' })
  @Min(0, { message: 'startNumber cannot be negative.' })
  startNumber?: number;

  @IsOptional()
  @IsInt({ message: 'endNumber must be a whole number.' })
  @Min(0, { message: 'endNumber cannot be negative.' })
  endNumber?: number;

  @IsOptional()
  @IsInt({ message: 'padding must be a whole number.' })
  @Min(1, { message: 'padding must be at least 1 digit.' })
  @Max(20, { message: 'padding cannot exceed 20 digits.' })
  padding?: number;

  // Deliberately loose (no @ValidateNested/strict shape) — an open bag of
  // display-only hints (lastResetDate, resetCycle, sampleOutput, etc.) that
  // evolves independently of this DTO, same reasoning as CreateRoleDto's
  // permissions field.
  @IsOptional()
  @IsObject()
  metadata?: Record<string, any>;
}
