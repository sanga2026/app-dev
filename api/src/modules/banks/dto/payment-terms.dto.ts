import { IsDateString, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';

/** Platform: payment terms and/or a later pay-by date for a bank (docs/plans.md). */
export class PaymentTermsDto {
  /** Days the bank has to pay after each period ends. */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(90)
  paymentTermsDays?: number;

  /** A later pay-by date for the current bill (YYYY-MM-DD); null removes it. */
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsDateString()
  extendUntil?: string | null;

  /** Why; the bank sees it. */
  @IsString()
  @MinLength(5)
  @MaxLength(300)
  reason: string;
}
