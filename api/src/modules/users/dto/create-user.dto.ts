// src/modules/users/dto/create-user.dto.ts

import {
  IsOptional,
  IsUUID,
  IsBoolean,
  MaxLength,
  IsString,
  IsNotEmpty,
  IsEmail,
  ValidateNested,
  IsObject,
} from 'class-validator';
import { Type } from 'class-transformer';
// 🚀 Reusing our centralized "Banking-Grade" decorators!
import {
  IsBankName,
  IsBankMobile,
  IsBankPassword,
} from '../../../common/decorators/is-bank-validated.decorator';
import { UserRole } from '../../access-control/enums/user-role.enum';
import { UserPreferencesDto } from './update-profile.dto';

export class CreateUserDto {
  /* =========================================================================
   * 1. CORE IDENTITY
   * ========================================================================= */

  @IsBankName('first') // Ensures 3-100 chars, no weird symbols
  firstName: string;

  // Unified with UpdateProfileDto/UpdateOwnProfileDto's middleName rule
  // (both already use this same decorator) — this DTO previously had its
  // own separate inline pattern here, permissive enough to accept values
  // (e.g. leading punctuation) that the update path would then reject the
  // moment anyone tried to save any other edit on that same user.
  @IsOptional()
  @IsBankName('middle')
  middleName?: string | null;

  @IsBankName('last') // Ensures 1-100 chars, no weird symbols
  lastName: string;

  // Length must mirror UserEntity.email's varchar(100).
  @IsOptional()
  @IsEmail({}, { message: 'Invalid email address format' })
  @MaxLength(100, { message: 'Email cannot exceed 100 characters' })
  email?: string | null;

  @IsOptional()
  @IsBankMobile() // Strips +91 and enforces exactly 10 digits
  phoneNumber?: string;

  // 🛡️ Hacker-Free: Limits size to prevent buffer/database overflow
  @IsOptional()
  @IsString()
  @MaxLength(10, { message: 'Staff ID cannot exceed 10 characters' })
  staffId?: string;

  /* =========================================================================
   * 2. SECURITY
   * ========================================================================= */

  // Optional — when omitted, UsersService.createUser() generates a random
  // password nobody ever sees and emails/texts a one-time "set your
  // password" link instead. Kept accepting a direct value for API
  // flexibility; no portal UI offers this field anymore.
  @IsOptional()
  @IsBankPassword() // Enforces 8-25 chars, Upper, Lower, Number, Special
  password?: string;

  /* =========================================================================
   * 3. TENANCY & ROLE HIERARCHY
   * ========================================================================= */

  @IsOptional()
  @IsUUID('4', { message: 'Bank ID must be a valid UUID v4' })
  bankId?: string | null;

  @IsOptional()
  @IsUUID('4', { message: 'Branch ID must be a valid UUID v4' })
  branchId?: string | null;

  // Role resolution at creation is purely roleType-driven (see
  // UsersService.createUser(), which looks the role up by this slug and
  // ignores everything else) — a roleId or a separate role-enum field here
  // would only ever be silently ignored, so neither exists on this DTO.
  @IsString()
  @IsNotEmpty({ message: 'Role is mandatory' })
  roleType?: UserRole | null;

  /* =========================================================================
   * 3b. ORGANIZATIONAL HIERARCHY
   * ========================================================================= */

  // hierarchyLevel is NOT client-settable — it's a derived fact of bankId/
  // branchId/role, computed server-side via RoleHierarchy.computeLevel() in
  // UsersService.createUser(). The "is this level allowed" and "is Reports To
  // mandatory for this level" checks now both happen in the service, against
  // that computed value, once bankId/branchId/role are all resolved.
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

  /* =========================================================================
   * 4. STATUS & PREFERENCES
   * ========================================================================= */

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @ValidateNested()
  @Type(() => UserPreferencesDto)
  preferences?: UserPreferencesDto;

  // The staff/admin's own name in the onboarding clerk's script, keyed by
  // language — same pattern as CreateBankDto.localizedNames. Shape is
  // checked server-side by sanitizeLocalizedNames() against
  // USER_LOCALIZABLE_NAME_FIELDS.
  @IsOptional()
  @IsObject()
  localizedNames?: Record<string, Record<string, string>>;
  /** The bank's own custom fields: { fieldKey: value }. Checked against
   *  the bank's field list by CustomFieldsService. */
  @IsOptional()
  @IsObject()
  customFields?: Record<string, any>;
}
