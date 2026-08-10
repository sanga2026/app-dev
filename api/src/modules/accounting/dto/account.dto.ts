import {
  IsString,
  IsOptional,
  IsEnum,
  IsNumber,
  IsBoolean,
  IsDateString,
  IsObject,
  MaxLength,
  Min,
  Max,
  IsInt,
  IsPositive,
  IsUUID,
} from 'class-validator';
import {
  AccountType,
  AccountStatus,
  InterestRateType,
  InterestPayoutFreq,
} from '../entities/account.entity';
import { TransactionChannel } from '../entities/transaction.entity';

export class CreateTransactionDto {
  @IsEnum(['CREDIT', 'DEBIT'], {
    message: 'Transaction type must be either CREDIT or DEBIT.',
  })
  type: 'CREDIT' | 'DEBIT';

  @IsNumber(
    { maxDecimalPlaces: 2 },
    { message: 'Amount must be a number with up to 2 decimal places.' },
  )
  @IsPositive({ message: 'Amount must be greater than zero.' })
  amount: number;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  note?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  reference?: string;

  // Defaults to BRANCH (teller entry) when omitted.
  @IsOptional()
  @IsEnum(TransactionChannel)
  channel?: TransactionChannel;

  // Accounting/effective date — defaults to today when omitted. Only
  // meaningfully differs from the posting timestamp for cheque/NEFT clearing
  // (posted today, value date T+1/T+2).
  @IsOptional()
  @IsDateString()
  valueDate?: string;
}

export class CreateAccountDto {
  @IsEnum(AccountType, {
    message: `Account type must be one of: ${Object.values(AccountType).join(', ')}.`,
  })
  accountType: AccountType;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  accountSubtype?: string;

  // Which account-products catalog entry this account was opened against —
  // lets AccountProductsService refuse to delete a product still in use.
  @IsOptional()
  @IsUUID('4', { message: 'Product ID must be a valid UUID v4.' })
  productId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(3)
  currency?: string;

  @IsOptional()
  @IsNumber({}, { message: 'Minimum balance must be a number.' })
  @Min(0, { message: 'Minimum balance cannot be negative.' })
  minimumBalance?: number;

  @IsOptional()
  @IsNumber({}, { message: 'Interest rate must be a number.' })
  @Min(0, { message: 'Interest rate cannot be negative.' })
  @Max(100, { message: 'Interest rate cannot exceed 100%.' })
  interestRate?: number;

  @IsOptional()
  @IsEnum(InterestRateType)
  interestRateType?: InterestRateType;

  @IsOptional()
  @IsEnum(InterestPayoutFreq)
  interestPayoutFreq?: InterestPayoutFreq;

  @IsOptional()
  @IsDateString({}, { message: 'Maturity date must be a valid date.' })
  maturityDate?: string;

  @IsOptional()
  @IsNumber({}, { message: 'Daily withdrawal limit must be a number.' })
  @Min(0, { message: 'Daily withdrawal limit cannot be negative.' })
  dailyWithdrawalLimit?: number;

  @IsOptional()
  @IsNumber({}, { message: 'ATM daily limit must be a number.' })
  @Min(0, { message: 'ATM daily limit cannot be negative.' })
  atmDailyLimit?: number;

  @IsOptional()
  @IsNumber({}, { message: 'Online transaction daily limit must be a number.' })
  @Min(0, { message: 'Online transaction daily limit cannot be negative.' })
  onlineTxnDailyLimit?: number;

  @IsOptional()
  @IsNumber({}, { message: 'Overdraft limit must be a number.' })
  @Min(0, { message: 'Overdraft limit cannot be negative.' })
  overdraftLimit?: number;

  @IsOptional()
  @IsString()
  @MaxLength(10)
  riskCategory?: string;

  @IsOptional()
  @IsInt({ message: 'CIBIL score must be a whole number.' })
  @Min(300, { message: 'CIBIL score must be at least 300.' })
  @Max(900, { message: 'CIBIL score cannot exceed 900.' })
  cibilScore?: number;

  @IsOptional()
  @IsDateString({}, { message: 'Opened date must be a valid date.' })
  openedAt?: string;

  // The lump-sum principal funded into the account the moment it's opened —
  // required for Fixed/Recurring Deposit (see RENEWABLE_DEPOSIT_TYPES; a
  // "fixed deposit" IS the principal, there's no such thing as opening one
  // empty and funding it later), optional for every other type (a Savings/
  // Current account can still be opened at ₹0 and funded whenever, same as
  // before this field existed). AccountsService.create() folds this straight
  // into currentBalance/availableBalance and records a matching "Opening
  // Deposit" CREDIT transaction, atomically with the account row itself.
  @IsOptional()
  @IsNumber(
    { maxDecimalPlaces: 2 },
    { message: 'Opening deposit must be a number with up to 2 decimal places.' },
  )
  @Min(0, { message: 'Opening deposit cannot be negative.' })
  openingDeposit?: number;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  nomineeName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  nomineeRelationship?: string;

  @IsOptional()
  @IsBoolean()
  nomineeRegistered?: boolean;

  @IsOptional()
  @IsObject()
  metadata?: Record<string, any>;
}

export class UpdateAccountDto {
  @IsOptional()
  @IsString()
  @MaxLength(30)
  accountSubtype?: string;

  @IsOptional()
  @IsNumber({}, { message: 'Minimum balance must be a number.' })
  @Min(0, { message: 'Minimum balance cannot be negative.' })
  minimumBalance?: number;

  @IsOptional()
  @IsNumber({}, { message: 'Interest rate must be a number.' })
  @Min(0, { message: 'Interest rate cannot be negative.' })
  @Max(100, { message: 'Interest rate cannot exceed 100%.' })
  interestRate?: number;

  @IsOptional()
  @IsEnum(InterestRateType)
  interestRateType?: InterestRateType;

  @IsOptional()
  @IsEnum(InterestPayoutFreq)
  interestPayoutFreq?: InterestPayoutFreq;

  @IsOptional()
  @IsDateString({}, { message: 'Maturity date must be a valid date.' })
  maturityDate?: string;

  @IsOptional()
  @IsNumber({}, { message: 'Daily withdrawal limit must be a number.' })
  @Min(0, { message: 'Daily withdrawal limit cannot be negative.' })
  dailyWithdrawalLimit?: number;

  @IsOptional()
  @IsNumber({}, { message: 'ATM daily limit must be a number.' })
  @Min(0, { message: 'ATM daily limit cannot be negative.' })
  atmDailyLimit?: number;

  @IsOptional()
  @IsNumber({}, { message: 'Online transaction daily limit must be a number.' })
  @Min(0, { message: 'Online transaction daily limit cannot be negative.' })
  onlineTxnDailyLimit?: number;

  @IsOptional()
  @IsNumber({}, { message: 'Overdraft limit must be a number.' })
  @Min(0, { message: 'Overdraft limit cannot be negative.' })
  overdraftLimit?: number;

  @IsOptional()
  @IsString()
  @MaxLength(10)
  riskCategory?: string;

  @IsOptional()
  @IsInt({ message: 'CIBIL score must be a whole number.' })
  @Min(300, { message: 'CIBIL score must be at least 300.' })
  @Max(900, { message: 'CIBIL score cannot exceed 900.' })
  cibilScore?: number;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  nomineeName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  nomineeRelationship?: string;

  @IsOptional()
  @IsBoolean()
  nomineeRegistered?: boolean;

  @IsOptional()
  @IsObject()
  metadata?: Record<string, any>;
}

export class UpdateAccountStatusDto {
  @IsEnum(AccountStatus, {
    message: `Status must be one of: ${Object.values(AccountStatus).join(', ')}.`,
  })
  status: AccountStatus;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  statusReasonCode?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  freezeReference?: string;
}

export class RenewDepositDto {
  @IsNumber(
    { maxDecimalPlaces: 4 },
    { message: 'New interest rate must be a number with up to 4 decimal places.' },
  )
  @Min(0, { message: 'New interest rate cannot be negative.' })
  @Max(100, { message: 'New interest rate cannot exceed 100%.' })
  newInterestRate: number;

  @IsInt({ message: 'New tenure must be a whole number of months.' })
  @Min(1, { message: 'New tenure must be at least 1 month.' })
  @Max(600, { message: 'New tenure cannot exceed 600 months (50 years).' })
  newTenureMonths: number;
}
