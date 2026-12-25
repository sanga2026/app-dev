import {
  IsString,
  IsOptional,
  IsIn,
  IsBoolean,
  MaxLength,
  IsUUID,
  ValidateNested,
  IsObject,
} from 'class-validator';
import { Type } from 'class-transformer';
import {
  IsBankMobile,
  IsBankName,
  IsBankEmail,
} from '../../../common/decorators/is-bank-validated.decorator';

// Mirrors the shape profile.component.ts actually sends (onUpdateProfile()).
export class NotificationTogglesDto {
  @IsOptional()
  @IsBoolean()
  email_alerts?: boolean;

  @IsOptional()
  @IsBoolean()
  sms_alerts?: boolean;

  @IsOptional()
  @IsBoolean()
  in_app_alerts?: boolean;

  @IsOptional()
  @IsBoolean()
  sound_enabled?: boolean;

  @IsOptional()
  @IsString()
  sound_preset?: string;
}

// Allowed preferences shape
export class UserPreferencesDto {
  @IsOptional()
  @IsString()
  @IsIn(['light', 'dark', 'system'])
  theme?: string;

  @IsOptional()
  @IsString()
  language?: string;

  @IsOptional()
  @IsString()
  dashboard_layout?: string;

  @IsOptional()
  @IsBoolean()
  is_sidebar_collapsed?: boolean;

  @IsOptional()
  @IsString()
  @IsIn(['sidebar', 'topbar'])
  nav_layout?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => NotificationTogglesDto)
  notification_toggles?: NotificationTogglesDto;
}

export class UpdateProfileDto {
  @IsOptional()
  @IsBankName('first')
  firstName?: string;

  @IsOptional()
  @IsBankName('middle')
  middleName?: string | null;

  @IsOptional()
  @IsBankName('last')
  lastName?: string;

  // Length must mirror UserEntity.email's varchar(100) — was previously out
  // of sync at 150, which would let a 101-150 char email pass DTO
  // validation and then fail at the database with a truncation error.
  @IsOptional()
  @IsBankEmail()
  @MaxLength(100)
  email?: string | null;

  @IsOptional()
  @IsBankMobile()
  phoneNumber?: string;

  @IsOptional()
  @IsString()
  roleType?: string;

  @IsOptional()
  @IsUUID('4', { message: 'roleId must be a valid UUID.' })
  roleId?: string | null;

  @IsOptional()
  @IsUUID('4', { message: 'reportsToUserId must be a valid UUID v4' })
  reportsToUserId?: string | null;

  @IsOptional()
  @IsBoolean()
  isLoanApprover?: boolean;

  @IsOptional()
  @IsBoolean()
  isKycApprover?: boolean;

  @IsOptional()
  @IsBoolean()
  isVoucherApprover?: boolean;

  @IsOptional()
  @IsBoolean()
  isAdjustmentApprover?: boolean;

  @IsOptional()
  @IsBoolean()
  isPigmyCollector?: boolean;

  @IsOptional()
  @IsBoolean()
  isManager?: boolean;

  @IsOptional()
  @ValidateNested()
  @Type(() => UserPreferencesDto)
  preferences?: UserPreferencesDto;

  // The user's own name in the clerk's script, keyed by language — same
  // pattern as CreateUserDto.localizedNames. Shape is checked server-side
  // by sanitizeLocalizedNames() against USER_LOCALIZABLE_NAME_FIELDS.
  @IsOptional()
  @IsObject()
  localizedNames?: Record<string, Record<string, string>>;}
