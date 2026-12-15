import { IsString, IsNotEmpty, IsOptional, IsNumber, Min, Max, MaxLength, IsArray, ValidateNested, IsObject } from 'class-validator';
import { Type } from 'class-transformer';
import { IsBankName, IsBankMobile } from '../../../common/decorators/is-bank-validated.decorator';

// One nominee on an account — see AccountNomineeEntity's own doc comment.
// Name/phone validation mirrors LoanGuarantorDto's exact decorators (same
// IsBankName()/IsBankMobile() regexes) — a nominee isn't a customer, but
// there's no reason a real person's name/phone should be held to a looser
// standard here than anywhere else in the app. `relationship` (unlike a
// guarantor's `guaranteedAmount`) is mandatory on every row — a nominee
// with no stated relationship to the account holder is not a usable one.
export class AccountNomineeDto {
  @IsString()
  @IsNotEmpty({ message: "Nominee's First Name is mandatory." })
  @MaxLength(100)
  @IsBankName('first')
  firstName: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  @IsBankName('middle')
  middleName?: string;

  @IsString()
  @IsNotEmpty({ message: "Nominee's Last Name is mandatory." })
  @MaxLength(100)
  @IsBankName('last')
  lastName: string;

  // Sent as the full dialing-code-prefixed string (e.g. "+919876543210") —
  // same shape LoanGuarantorDto.phoneNumber stores. Optional — a name alone
  // isn't enough to actually reach a nominee later, but this app has no
  // independent KYC step for one, so it's collected best-effort.
  @IsOptional()
  @IsString()
  @MaxLength(20)
  @IsBankMobile()
  phoneNumber?: string;

  @IsString()
  @IsNotEmpty({ message: "Nominee's Relationship is mandatory." })
  @MaxLength(30)
  relationship: string;

  // Mandatory on every row — see AccountNomineeEntity.sharePercentage for the
  // sum-must-equal-100 rule this feeds (checked in AccountsService, not here,
  // since it's a cross-row rule class-validator can't express per field).
  @IsNumber({}, { message: "Nominee's Share % must be a number." })
  @Min(0.01, { message: "Nominee's Share % must be greater than zero." })
  @Max(100, { message: "Nominee's Share % cannot exceed 100." })
  sharePercentage: number;

  // This nominee's name in the society's own script, keyed by language.
  // Shape is checked server-side by sanitizeLocalizedNames(), so a browser
  // cannot park arbitrary keys here.
  @IsOptional()
  @IsObject()
  localizedNames?: Record<string, Record<string, string>>;

}

// Full-replace payload — see AccountNomineeEntity's own doc comment on why
// editing nominees is whole-list resubmission, not a diff/patch.
export class UpdateAccountNomineesDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => AccountNomineeDto)
  nominees: AccountNomineeDto[];
}
