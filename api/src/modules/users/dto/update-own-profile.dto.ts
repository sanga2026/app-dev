import { IsString, IsOptional, IsObject } from 'class-validator';
import { IsBankMobile, IsBankName } from '../../../common/decorators/is-bank-validated.decorator';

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
  @IsObject({ message: 'Preferences must be a valid JSON object.' })
  preferences?: Record<string, any>;
}
