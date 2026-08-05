import {
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  IsBoolean,
  IsNumber,
  Min,
  Length,
  MinLength,
  Matches,
  MaxLength,
  IsEmail,
  IsIn,
  ValidateNested,
  ValidateIf,
  IsEnum,
  IsDateString,
} from 'class-validator';
import { Type } from 'class-transformer';
import { AppValidators } from '../../../common/utils/app-validators.util';
import { IsBankPostalCode } from '../../../common/decorators/is-bank-validated.decorator';
import { BranchType } from '../entities/branch.entity';

class DayScheduleDto {
  @IsBoolean() isOpen: boolean;

  // Required only when the branch is actually open that day.
  @ValidateIf((o) => o.isOpen)
  @Matches(AppValidators.TIME_REGEX, {
    message: 'openTime must be in HH:mm 24-hour format.',
  })
  openTime?: string;

  @ValidateIf((o) => o.isOpen)
  @Matches(AppValidators.TIME_REGEX, {
    message: 'closeTime must be in HH:mm 24-hour format.',
  })
  closeTime?: string;
}

class WeeklyScheduleDto {
  @ValidateNested() @Type(() => DayScheduleDto) MONDAY: DayScheduleDto;
  @ValidateNested() @Type(() => DayScheduleDto) TUESDAY: DayScheduleDto;
  @ValidateNested() @Type(() => DayScheduleDto) WEDNESDAY: DayScheduleDto;
  @ValidateNested() @Type(() => DayScheduleDto) THURSDAY: DayScheduleDto;
  @ValidateNested() @Type(() => DayScheduleDto) FRIDAY: DayScheduleDto;
  @ValidateNested() @Type(() => DayScheduleDto) SATURDAY: DayScheduleDto;
  @ValidateNested() @Type(() => DayScheduleDto) SUNDAY: DayScheduleDto;
}

class BranchMetadataDto {
  @IsOptional() @IsString() @MaxLength(100) managerName?: string;
  @IsOptional() @IsUUID() managerId?: string;
  @IsOptional()
  @Matches(AppValidators.TIME_REGEX, {
    message: 'openingTime must be in HH:mm 24-hour format.',
  })
  openingTime?: string;
  @IsOptional()
  @Matches(AppValidators.TIME_REGEX, {
    message: 'closingTime must be in HH:mm 24-hour format.',
  })
  closingTime?: string;
  @IsOptional()
  @ValidateNested()
  @Type(() => WeeklyScheduleDto)
  weeklySchedule?: WeeklyScheduleDto;
  @IsOptional() @IsBoolean() isAtmAvailable?: boolean;
  @IsOptional() @IsIn(['METRO', 'URBAN', 'SEMI-URBAN', 'RURAL']) tier?:
    | 'METRO'
    | 'URBAN'
    | 'SEMI-URBAN'
    | 'RURAL';
  @IsOptional() @IsString() @MaxLength(15) gstin?: string;
  @IsOptional()
  @IsNumber()
  @Min(0, { message: 'cashRetentionLimit cannot be negative.' })
  cashRetentionLimit?: number;
}

export class CreateBranchDto {
  // --- 1. TENANT HIERARCHY ---

  @IsOptional()
  @IsUUID()
  bankId?: string;

  // Which branch this one organizationally reports to (e.g. a RETAIL_BRANCH
  // reporting to its REGIONAL_OFFICE) — must belong to the same bank,
  // enforced in BranchesService.create()/update().
  @IsOptional()
  @IsUUID()
  parentBranchId?: string;

  // --- 2. CORE IDENTITY ---

  @IsNotEmpty({
    message: 'Branch name is mandatory (e.g., Indiranagar Branch).',
  })
  @IsString()
  @MinLength(3, { message: 'Branch name must be at least 3 characters.' })
  @MaxLength(100)
  name: string;

  // 🚀 NEW: Added Branch Type
  @IsNotEmpty({ message: 'Branch Type is mandatory.' })
  @IsEnum(BranchType, { message: 'Invalid Branch Type provided.' })
  branchType: BranchType;

  // 🚀 NEW: Added Opening Date
  @IsNotEmpty({ message: 'Inauguration date is mandatory.' })
  @IsDateString(
    {},
    { message: 'Must be a valid ISO date string (YYYY-MM-DD).' },
  )
  openingDate: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  @Matches(/^[a-z0-9-]+$/, {
    message: 'Slug can only contain lowercase letters, numbers, and hyphens.',
  })
  slug?: string;

  // --- 3. BANKING ROUTING & CODES ---

  // Optional — a branch belonging to a cooperative bank/credit society that
  // isn't a NEFT/RTGS participant has no IFSC at all. Format is still
  // enforced whenever a value IS provided.
  @IsOptional()
  @IsString()
  @Length(11, 11, {
    message: 'Standard Violation: IFSC must be exactly 11 characters.',
  })
  @Matches(/^[A-Z]{4}0[A-Z0-9]{6}$/, {
    message:
      'Invalid IFSC format. Expected 4 letters, then 0, then 6 alphanumeric characters (e.g., SBIN0012345).',
  })
  ifsc?: string;

  // 🚀 NEW: Added MICR Code
  @IsOptional()
  @IsString()
  @Matches(AppValidators.MICR_CODE_REGEX, {
    message: 'MICR code must be exactly 9 digits.',
  })
  micrCode?: string;

  // 🚀 NEW: Added SWIFT Code
  @IsOptional()
  @IsString()
  @Matches(AppValidators.SWIFT_CODE_REGEX, {
    message: 'SWIFT code must be 8 or 11 alphanumeric characters.',
  })
  swiftCode?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  // --- 4. CONTACT & LOCATION ---

  @IsNotEmpty({ message: 'Address Line 1 is mandatory.' })
  @IsString()
  @MaxLength(255)
  addressLine1: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  addressLine2?: string;

  @IsNotEmpty({ message: 'City is mandatory.' })
  @IsString()
  @MaxLength(100)
  city: string;

  // 🚀 NEW: Added Village
  @IsOptional()
  @IsString()
  @MaxLength(100)
  village?: string;

  @IsNotEmpty({ message: 'State is mandatory.' })
  @IsString()
  @MaxLength(100)
  state: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  country?: string;

  // Column is char(6) (BranchEntity.postalCode) — must mirror the same
  // exactly-6-digit rule bank onboarding uses (was previously a bare
  // @MaxLength(10), which let a 7-10 digit value pass DTO validation and
  // then fail at the database with an opaque truncation error).
  @IsNotEmpty({ message: 'Postal Code is mandatory.' })
  @IsBankPostalCode()
  postalCode: string;

  @IsNotEmpty({ message: 'Phone number is mandatory.' })
  @IsString()
  @MaxLength(20)
  phone: string;

  @IsOptional()
  @IsEmail(
    {},
    { message: 'If provided, branch email must be a valid email address.' },
  )
  @MaxLength(150)
  email?: string;

  // --- 5. EXTENSIBILITY ---

  @IsOptional()
  @ValidateNested()
  @Type(() => BranchMetadataDto)
  metadata?: BranchMetadataDto;
}
