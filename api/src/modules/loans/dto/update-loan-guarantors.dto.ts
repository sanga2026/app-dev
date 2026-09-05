import { IsArray, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { LoanGuarantorDto } from './loan-guarantor.dto';

// Full-replace payload — see LoanGuarantorEntity's own doc comment on why
// editing guarantors is whole-list resubmission, not a diff/patch.
export class UpdateLoanGuarantorsDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => LoanGuarantorDto)
  guarantors: LoanGuarantorDto[];
}
