import { IsString, IsNotEmpty, IsOptional, IsNumber, Min, MaxLength, IsObject } from 'class-validator';
import { IsBankName, IsBankMobile } from '../../../common/decorators/is-bank-validated.decorator';

// One guarantor's share of a loan — see LoanGuarantorEntity's own doc
// comment for the sum-must-equal-requestedAmount rule this feeds. Name/
// phone validation mirrors CreateCustomerDto's exact decorators (same
// IsBankName()/IsBankMobile() regexes) — a guarantor isn't a customer, but
// there's no reason a real person's name/phone should be held to a looser
// standard here than anywhere else in the app.
export class LoanGuarantorDto {
  @IsString()
  @IsNotEmpty({ message: "Guarantor's First Name is mandatory." })
  @MaxLength(100)
  @IsBankName('first')
  firstName: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  @IsBankName('middle')
  middleName?: string;

  @IsString()
  @IsNotEmpty({ message: "Guarantor's Last Name is mandatory." })
  @MaxLength(100)
  @IsBankName('last')
  lastName: string;

  // Sent as the full dialing-code-prefixed string (e.g. "+919876543210") —
  // same shape CreateCustomerDto.phoneNumber stores. Still optional: a name
  // alone isn't enough to actually reach a guarantor later, but this app
  // has no independent KYC step for one, so it's collected best-effort.
  @IsOptional()
  @IsString()
  @MaxLength(20)
  @IsBankMobile()
  phoneNumber?: string;

  @IsNumber()
  @Min(0.01, { message: "Guarantor's Guaranteed Amount must be greater than zero." })
  guaranteedAmount: number;

  // This guarantor's name in the society's own script, keyed by language.
  // Shape is checked server-side by sanitizeLocalizedNames(), so a browser
  // cannot park arbitrary keys here.
  @IsOptional()
  @IsObject()
  localizedNames?: Record<string, Record<string, string>>;
}
