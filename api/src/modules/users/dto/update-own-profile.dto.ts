import { IsOptional, ValidateNested, IsObject } from 'class-validator';
import { Type } from 'class-transformer';
import {
  IsBankMobile,
  IsBankName,
} from '../../../common/decorators/is-bank-validated.decorator';
import { UserPreferencesDto } from './update-profile.dto';

/**
 * Deliberately narrow — self-service profile editing must never expose the
 * admin-only fields UpdateProfileDto carries (roleType, roleId, hierarchyLevel,
 * reportsToUserId, isLoanApprover, isKycApprover, isManager), or any
 * authenticated user could hand themselves those via their own profile page.
 * This is the whole reason PATCH /users/:id/profile exists as a separate route
 * from PATCH /users/:id rather than just opening that one up.
 */
export class UpdateOwnProfileDto {
  @IsOptional()
  @IsBankName('first')
  firstName?: string;

  @IsOptional()
  @IsBankName('middle')
  middleName?: string | null;

  @IsOptional()
  @IsBankName('last')
  lastName?: string;

  @IsOptional()
  @IsBankMobile()
  phoneNumber?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => UserPreferencesDto)
  preferences?: UserPreferencesDto;

  // Own name in the user's own script, keyed by language — same pattern as
  // CreateUserDto.localizedNames. Sanitized server-side by
  // sanitizeLocalizedNames() against USER_LOCALIZABLE_NAME_FIELDS.
  @IsOptional()
  @IsObject()
  localizedNames?: Record<string, Record<string, string>>;
}
