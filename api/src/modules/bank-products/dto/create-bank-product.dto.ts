import {
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  IsBoolean,
  IsNumber,
  IsInt,
  Min,
  Max,
  MaxLength,
  IsIn,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

// Must mirror the portal's bank-product-onboard-modal `loanTypes` list exactly —
// that form is this DTO's only real caller, and its dropdown emits these codes.
const LOAN_PRODUCT_CODES = [
  'PERSONAL_LOAN',
  'HOME_LOAN',
  'AUTO_LOAN',
  'EDUCATION_LOAN',
  'GOLD_LOAN',
  'AGRICULTURE_LOAN',
  'MICROFINANCE',
  'CONSUMER_DURABLE_LOAN',
  'TERM_LOAN',
  'WORKING_CAPITAL',
  'TRADE_FINANCE',
  'SYNDICATED_LOAN',
  'BILL_DISCOUNTING',
  'LOAN_AGAINST_DEPOSIT',
] as const;

class BankProductMetadataDto {
  @IsOptional() @IsString({ each: true }) features?: string[];
  @IsOptional() @IsString() eligibility?: string;
  @IsOptional() @IsString() @MaxLength(500) termsAndConditionsUrl?: string;
  @IsOptional() @IsNumber() @Min(0) @Max(100) processingFeePercentage?: number;
}

export class CreateBankProductDto {
  // --- 1. TENANT HIERARCHY ---

  @IsOptional()
  @IsUUID()
  bankId?: string;

  // --- 2. CORE IDENTITY ---

  @IsNotEmpty({ message: 'Product name is mandatory.' })
  @IsString()
  @MaxLength(150)
  productName: string;

  @IsNotEmpty({ message: 'Product type is mandatory.' })
  @IsIn(LOAN_PRODUCT_CODES, {
    message: `productCode must be one of: ${LOAN_PRODUCT_CODES.join(', ')}`,
  })
  productCode: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  // --- 3. FINANCIAL SPECIFICATIONS ---

  @IsNotEmpty({ message: 'Interest rate is mandatory.' })
  @IsNumber(
    { maxDecimalPlaces: 2 },
    { message: 'Interest rate must be a number with up to 2 decimal places.' },
  )
  @Min(0, { message: 'Interest rate cannot be negative.' })
  @Max(100, { message: 'Interest rate cannot exceed 100%.' })
  interestRate: number;

  @IsNotEmpty({ message: 'Minimum loan amount is mandatory.' })
  @IsNumber(
    { maxDecimalPlaces: 2 },
    {
      message:
        'Minimum loan amount must be a number with up to 2 decimal places.',
    },
  )
  @Min(0, { message: 'Minimum loan amount cannot be negative.' })
  minLoanAmount: number;

  @IsOptional()
  @IsNumber(
    { maxDecimalPlaces: 2 },
    {
      message:
        'Maximum loan amount must be a number with up to 2 decimal places.',
    },
  )
  @Min(0, { message: 'Maximum loan amount cannot be negative.' })
  maxLoanAmount?: number;

  @IsNotEmpty({ message: 'Maximum tenure is mandatory.' })
  @IsInt({ message: 'Maximum tenure must be a whole number of months.' })
  @Min(1, { message: 'Maximum tenure must be at least 1 month.' })
  @Max(600, { message: 'Maximum tenure cannot exceed 600 months (50 years).' })
  maxTenureMonths: number;

  @IsOptional()
  @IsInt({ message: 'Minimum tenure must be a whole number of months.' })
  @Min(1, { message: 'Minimum tenure must be at least 1 month.' })
  @Max(600, { message: 'Minimum tenure cannot exceed 600 months (50 years).' })
  minTenureMonths?: number;

  @IsOptional()
  @IsString()
  @MaxLength(3)
  currency?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  // --- 3B. INTEREST ACCRUAL / FEE / SHARE-CREDIT CONFIG ---

  @IsOptional()
  @IsIn(['DAILY', 'WEEKLY', 'MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'YEARLY'], {
    message:
      'interestAccrualFrequency must be one of: DAILY, WEEKLY, MONTHLY, QUARTERLY, HALF_YEARLY, YEARLY',
  })
  interestAccrualFrequency?:
    | 'DAILY'
    | 'WEEKLY'
    | 'MONTHLY'
    | 'QUARTERLY'
    | 'HALF_YEARLY'
    | 'YEARLY';

  @IsOptional()
  @IsIn(['FLAT', 'PERCENTAGE'], {
    message: 'processingFeeType must be FLAT or PERCENTAGE',
  })
  processingFeeType?: 'FLAT' | 'PERCENTAGE';

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0)
  processingFeeValue?: number;

  @IsOptional()
  @IsIn(['FLAT', 'PERCENTAGE'], {
    message: 'shareCreditType must be FLAT or PERCENTAGE',
  })
  shareCreditType?: 'FLAT' | 'PERCENTAGE';

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0)
  shareCreditValue?: number;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0)
  @Max(100)
  penalInterestRate?: number;

  // --- 4. EXTENSIBILITY ---

  @IsOptional()
  @ValidateNested()
  @Type(() => BankProductMetadataDto)
  metadata?: BankProductMetadataDto;
}
