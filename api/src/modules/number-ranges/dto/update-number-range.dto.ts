import {
  IsString,
  IsOptional,
  IsInt,
  Min,
  Max,
  MaxLength,
  IsObject,
  IsBoolean,
} from 'class-validator';

// Hand-declared rather than PartialType(OmitType(CreateNumberRangeDto, [...]))
// — bankId/type are immutable once a sequence exists (reassigning either
// would corrupt which tenant/entity the counter belongs to), so they're
// simply never declared here at all, sidestepping the whole
// OmitType+forbidNonWhitelisted class of bug entirely (see
// feedback_omittype_forbidnonwhitelisted_bug in project memory — the same
// pattern already used for UpdateLoanApprovalLimitDto).
export class UpdateNumberRangeDto {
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

  // The live counter itself — editable so an admin can correct a
  // misconfigured sequence, but NumberRangeService.update() still refuses to
  // move it backwards (see its own "Audit Conflict" check).
  @IsOptional()
  @IsInt({ message: 'currentNumber must be a whole number.' })
  @Min(0, { message: 'currentNumber cannot be negative.' })
  currentNumber?: number;

  @IsOptional()
  @IsInt({ message: 'endNumber must be a whole number.' })
  @Min(0, { message: 'endNumber cannot be negative.' })
  @Max(2000000000, { message: 'endNumber is too large.' })
  endNumber?: number;

  @IsOptional()
  @IsInt({ message: 'padding must be a whole number.' })
  @Min(1, { message: 'padding must be at least 1 digit.' })
  @Max(20, { message: 'padding cannot exceed 20 digits.' })
  padding?: number;

  @IsOptional()
  @IsObject()
  metadata?: Record<string, any>;

  /** The number the next item gets (must be higher than the last issued). */
  @IsOptional()
  @IsInt({ message: 'nextNumber must be a whole number.' })
  @Min(1, { message: 'nextNumber must be at least 1.' })
  @Max(2000000000, { message: 'nextNumber is too large.' })
  nextNumber?: number;

  @IsOptional() @IsBoolean() showBranch?: boolean;
  @IsOptional() @IsBoolean() showYear?: boolean;
  @IsOptional() @IsBoolean() resetEachYear?: boolean;
}
