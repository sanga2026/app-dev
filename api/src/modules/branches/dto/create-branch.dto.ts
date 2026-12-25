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
  IsDateString,
  IsObject,
} from 'class-validator';
import { Type } from 'class-transformer';
import { AppValidators } from '../../../common/utils/app-validators.util';
import {
  IsBankPostalCode,
  IsBankName,
  IsBankMobile,
  IsBankPassword,
} from '../../../common/decorators/is-bank-validated.decorator';

/**
 * A new Branch Manager account, provisioned atomically with the branch —
 * mirrors OnboardBankAdminDto's shape/reasoning exactly (see that class's
 * doc comment), one level down the tenant hierarchy.
 */
export class OnboardBranchManagerDto {
  @IsBankName('first')
  firstName: string;

  @IsOptional()
  @IsBankName('middle')
  middleName?: string | null;

  @IsBankName('last')
  lastName: string;

  @IsEmail({}, { message: 'Invalid email address format' })
  @MaxLength(100, { message: 'Email cannot exceed 100 characters' })
  email: string;

  @IsOptional()
  @IsBankMobile()
  phoneNumber?: string;

  // Optional — see OnboardBankAdminDto's identical field for why (a random
  // password + emailed/texted set-your-password link is now the default
  // when this is omitted).
  @IsOptional()
  @IsBankPassword()
  password?: string;

  // Validated against the live platform language catalog in
  // UsersService.createUser() (assertValidLanguageCode()) — defaults to
  // 'en' when omitted.
  @IsOptional()
  @IsString()
  @MaxLength(10)
  language?: string;
}

// Mirrors BillingCycle in bank-subscription.entity.ts — kept as a literal
// list (not an @IsEnum against the real enum) purely so this DTO doesn't
// need to import a banks-module entity just for validation; the value is
// still checked against the real enum downstream in
// BranchSubscriptionService.createForBranch() -> assertActivePlan().
const BRANCH_BILLING_CYCLES = [
  'MONTHLY',
  'QUARTERLY',
  'HALF_YEARLY',
  'ANNUAL',
] as const;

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


export class CreateBranchDto {
  /** The bank accepts the plan's charges for a branch above the included number. */
  @IsOptional()
  @IsBoolean()
  acceptPlanCharges?: boolean;

  /** Make the branch's number series now (default yes). */
  @IsOptional()
  @IsBoolean()
  setupNumberRanges?: boolean;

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

  // --- 1b. SUBSCRIPTION — only mandatory when the parent bank has opted
  // into BranchBillingMode.BANK_AND_BRANCH (see BankEntity's own doc
  // comment on that enum); for the default BANK_ONLY mode these are simply
  // ignored. BranchesService.create() is what actually enforces the
  // mandatory check when it applies — this DTO can't know the bank's mode
  // itself, so both fields stay optional here. ---
  @IsOptional()
  @IsUUID()
  planId?: string;

  @IsOptional()
  @IsIn(BRANCH_BILLING_CYCLES, {
    message: `billingCycle must be one of: ${BRANCH_BILLING_CYCLES.join(', ')}`,
  })
  billingCycle?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  promoCode?: string;

  // --- 2. CORE IDENTITY ---

  // maxLength mirrors BranchEntity.name's varchar(255) — was previously
  // capped at 100, letting the UI reject valid names the DB column could
  // have safely held.
  @IsNotEmpty({
    message: 'Branch name is mandatory (e.g., Indiranagar Branch).',
  })
  @IsString()
  @MinLength(3, { message: 'Branch name must be at least 3 characters.' })
  @MaxLength(255)
  name: string;

  // Platform-managed reference list (Reference Data > BRANCH_TYPE).
  @IsNotEmpty({ message: 'Branch Type is mandatory.' })
  @IsString()
  @MaxLength(50)
  branchType: string;

  // 🚀 NEW: Added Opening Date
  @IsNotEmpty({ message: 'Inauguration date is mandatory.' })
  @IsDateString(
    {},
    { message: 'Must be a valid ISO date string (YYYY-MM-DD).' },
  )
  openingDate: string;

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

  @IsOptional()
  @IsString()
  @MaxLength(100)
  taluk?: string;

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

  // --- 5. OPERATIONAL DETAILS — real BranchEntity columns as of the 2026-08
  // metadata-to-real-columns migration; see that entity's own doc comment.
  // managerId/managerName are accepted here so UpdateBranchDto (a
  // PartialType of this class) can carry BranchGeneralComponent's own
  // manager-assignment picker — but BranchesService.create() always
  // overrides any client-supplied value at creation time (managerUser,
  // below, is the only way to get a manager onto a brand-new branch),
  // mirroring how isActive/activatedAt are handled the same way there. ---

  @IsOptional() @IsString() @MaxLength(255) managerName?: string;
  @IsOptional() @IsUUID() managerId?: string;

  @IsOptional()
  @IsIn(['METRO', 'URBAN', 'SEMI-URBAN', 'RURAL'])
  tier?: 'METRO' | 'URBAN' | 'SEMI-URBAN' | 'RURAL';

  @IsOptional()
  @IsString()
  @MaxLength(50)
  gstin?: string;

  @IsOptional()
  @IsNumber()
  @Min(0, { message: 'cashRetentionLimit cannot be negative.' })
  cashRetentionLimit?: number;

  @IsOptional()
  @ValidateNested()
  @Type(() => WeeklyScheduleDto)
  weeklySchedule?: WeeklyScheduleDto;

  @IsOptional()
  @IsBoolean()
  isAtmAvailable?: boolean;

  @IsOptional()
  @ValidateNested()
  @Type(() => OnboardBranchManagerDto)
  managerUser?: OnboardBranchManagerDto;

  // The branch's own name/address in the onboarding clerk's script, keyed
  // by language — same pattern as CreateBankDto.localizedNames. Shape is
  // checked server-side by sanitizeLocalizedNames() against
  // BRANCH_LOCALIZABLE_NAME_FIELDS.
  @IsOptional()
  @IsObject()
  localizedNames?: Record<string, Record<string, string>>;
}
