import { IsString, IsOptional, IsObject, IsIn, IsBoolean, MaxLength, IsNotEmpty, IsUUID } from 'class-validator';
import { Type } from 'class-transformer';
import { IsBankMobile, IsBankName, IsBankEmail } from '../../../common/decorators/is-bank-validated.decorator';

// Allowed preferences shape
export class UserPreferencesDto {
  @IsOptional() @IsString() @IsIn(['light', 'dark', 'system'])
  theme?: string;

  @IsOptional() @IsString()
  language?: string;

  @IsOptional() @IsString()
  dashboard_layout?: string;

  @IsOptional() @IsBoolean()
  is_sidebar_collapsed?: boolean;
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
  isManager?: boolean;

  @IsOptional()
  @IsObject({ message: 'Preferences must be a valid JSON object.' })
  preferences?: Record<string, any>;
}