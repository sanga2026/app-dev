import {
  IsString,
  IsOptional,
  IsEnum,
  IsNumber,
  IsDateString,
  IsObject,
  IsNotEmpty,
  IsArray,
  ValidateNested,
  MaxLength,
  Min,
  Max,
  IsInt,
  IsPositive,
  IsUUID,
} from 'class-validator';
import { Type } from 'class-transformer';
import {
  AccountType,
  AccountStatus,
  InterestRateType,
  InterestPayoutFreq,
} from '../entities/account.entity';
import { TransactionChannel } from '../entities/transaction.entity';
import { CompoundingFreq } from '../../account-products/entities/account-product.entity';
import { AccountNomineeDto } from './account-nominee.dto';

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

export class ReverseTransactionDto {
  // Mandatory — see AccountsService.reverseTransaction()'s own doc comment
  // on why a reversal always needs a human-readable "why", not just the
  // fact that it happened.
  @IsString()
  @IsNotEmpty({ message: 'A reason is required to reverse a transaction.' })
  @MaxLength(255)
  reason: string;
}

// Every field is optional (a submission only needs to touch the ones it's
// actually changing), but at least one must be present — enforced in
// AccountsService.updateLoanTerms() itself, since class-validator has no
// clean built-in for "at least one of these N fields". `reason` is the only
// always-required field — see LoanTermsChangeLogEntity's own doc comment on
// why every edit needs one.
export class UpdateLoanTermsDto {
  @IsOptional()
  @IsDateString({}, { message: 'Due date must be a valid date.' })
  dueDate?: string;

  @IsOptional()
  @IsNumber({}, { message: 'Interest rate must be a number.' })
  @Min(0, { message: 'Interest rate cannot be negative.' })
  @Max(100, { message: 'Interest rate cannot exceed 100%.' })
  interestRate?: number;

  @IsOptional()
  @IsNumber({}, { message: 'Penal interest rate must be a number.' })
  @Min(0, { message: 'Penal interest rate cannot be negative.' })
  @Max(100, { message: 'Penal interest rate cannot exceed 100%.' })
  penalInterestRate?: number;

  @IsOptional()
  @IsEnum(CompoundingFreq, {
    message: `Interest accrual frequency must be one of: ${Object.values(CompoundingFreq).join(', ')}.`,
  })
  interestAccrualFrequency?: CompoundingFreq;

  @IsOptional()
  @IsEnum(['ROLLING_24H', 'CALENDAR_BOUNDARY'], {
    message: 'Accrual timing mode must be either ROLLING_24H or CALENDAR_BOUNDARY.',
  })
  accrualTimingMode?: 'ROLLING_24H' | 'CALENDAR_BOUNDARY';

  @IsString()
  @IsNotEmpty({ message: 'A reason is required to edit this loan\'s terms.' })
  @MaxLength(500)
  reason: string;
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

  /**
   * PIGMY only — the agent who calls on this depositor.
   *
   * Whitelisted on the UPDATE DTO as well as create, and deliberately: agents
   * leave, retire and swap rounds, so reassigning one is ordinary branch
   * housekeeping rather than a reason to close the account. It also has to be
   * here because the account form submits the same shape for both, and
   * forbidNonWhitelisted would reject an edit that carried a field the update
   * DTO had never heard of.
   */
  @IsOptional()
  @IsUUID('4', { message: 'Agent must be a valid user.' })
  agentUserId?: string | null;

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

  // Multiple nominees, each with their own relationship — see
  // AccountNomineeEntity's own doc comment. Optional at the DTO level (like
  // LoanGuarantorDto's array on CreateLoanApplicationDto) since mandatory-
  // ness depends on the resolved accountType, checked in AccountsService.
  // create() against NOMINEE_REQUIRED_ACCOUNT_TYPES rather than here.
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => AccountNomineeDto)
  nominees?: AccountNomineeDto[];

  @IsOptional()
  @IsObject()
  metadata?: Record<string, any>;
  /** The bank's own custom fields: { fieldKey: value }. Checked against
   *  the bank's field list by CustomFieldsService. */
  @IsOptional()
  @IsObject()
  customFields?: Record<string, any>;
}

export class UpdateAccountDto {

  /**
   * PIGMY only — the agent who calls on this depositor.
   *
   * Whitelisted on the UPDATE DTO as well as create, and deliberately: agents
   * leave, retire and swap rounds, so reassigning one is ordinary branch
   * housekeeping rather than a reason to close the account. It also has to be
   * here because the account form submits the same shape for both, and
   * forbidNonWhitelisted would reject an edit that carried a field the update
   * DTO had never heard of.
   */
  @IsOptional()
  @IsUUID('4', { message: 'Agent must be a valid user.' })
  agentUserId?: string | null;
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
  @IsObject()
  metadata?: Record<string, any>;}

export class UpdateAccountStatusDto {
  @IsEnum(AccountStatus, {
    message: `Status must be one of: ${Object.values(AccountStatus).join(', ')}.`,
  })
  status: AccountStatus;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  statusReasonCode?: string;

  /** Free-text detail. Mandatory when statusReasonCode is OTHER, and the
   *  service requires a reason of some kind for every non-ACTIVE status. */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  statusReasonNote?: string;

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
