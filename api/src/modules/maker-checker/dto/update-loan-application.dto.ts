import {
  IsArray,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Min,
  MaxLength,
  IsBoolean,
  ValidateNested,
  IsObject,
} from 'class-validator';
import { Type } from 'class-transformer';
import { LoanGuarantorDto } from '../../loans/dto/loan-guarantor.dto';
import { LoanDeductionDto } from '../../loans/dto/loan-deduction.dto';

/**
 * Correcting an application that has not moved any money yet.
 *
 * Every field is optional: an edit that only changes the amount should not
 * have to resend the product, and one that only swaps the product should not
 * have to restate the tenure. What is omitted keeps the value it has.
 *
 * The real rules — which statuses may be edited, the product's own amount and
 * tenure bounds, guarantors still summing to the loan, deduction heads being
 * postable — need the loan and the live chart, so they live in
 * MakerCheckerService.updateApplication() rather than in decorators here.
 */
export class UpdateLoanApplicationDto {
  @IsOptional()
  @IsUUID('4', { message: 'productId must be a valid UUID.' })
  productId?: string;

  @IsOptional()
  @IsNumber()
  @Min(1, { message: 'The requested amount must be greater than zero.' })
  requestedAmount?: number;

  @IsOptional()
  @IsNumber()
  @Min(1, { message: 'The term must be greater than zero.' })
  termInMonths?: number;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;

  // Sent WITH the edit rather than separately: guarantor amounts must sum to
  // the loan, so changing the amount necessarily breaks them, and an edit
  // that leaves the application invalid is not an edit.
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => LoanGuarantorDto)
  guarantors?: LoanGuarantorDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => LoanDeductionDto)
  deductions?: LoanDeductionDto[];

  /** Send it straight back for approval instead of leaving it parked. */
  @IsOptional()
  @IsBoolean()
  resubmit?: boolean;}
