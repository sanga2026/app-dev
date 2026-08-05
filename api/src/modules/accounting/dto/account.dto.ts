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
  @IsEnum(['CREDIT', 'DEBIT'])
  type: 'CREDIT' | 'DEBIT';

  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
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
  @IsEnum(AccountType)
  accountType: AccountType;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  accountSubtype?: string;

  // Which account-products catalog entry this account was opened against —
  // lets AccountProductsService refuse to delete a product still in use.
  @IsOptional()
  @IsUUID('4')
  productId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(3)
  currency?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  minimumBalance?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  interestRate?: number;

  @IsOptional()
  @IsEnum(InterestRateType)
  interestRateType?: InterestRateType;

  @IsOptional()
  @IsEnum(InterestPayoutFreq)
  interestPayoutFreq?: InterestPayoutFreq;

  @IsOptional()
  @IsDateString()
  maturityDate?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  dailyWithdrawalLimit?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  atmDailyLimit?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  onlineTxnDailyLimit?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  overdraftLimit?: number;

  @IsOptional()
  @IsString()
  @MaxLength(10)
  riskCategory?: string;

  @IsOptional()
  @IsInt()
  @Min(300)
  @Max(900)
  cibilScore?: number;

  @IsOptional()
  @IsDateString()
  openedAt?: string;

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
  @IsNumber()
  @Min(0)
  minimumBalance?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  interestRate?: number;

  @IsOptional()
  @IsEnum(InterestRateType)
  interestRateType?: InterestRateType;

  @IsOptional()
  @IsEnum(InterestPayoutFreq)
  interestPayoutFreq?: InterestPayoutFreq;

  @IsOptional()
  @IsDateString()
  maturityDate?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  dailyWithdrawalLimit?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  atmDailyLimit?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  onlineTxnDailyLimit?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  overdraftLimit?: number;

  @IsOptional()
  @IsString()
  @MaxLength(10)
  riskCategory?: string;

  @IsOptional()
  @IsInt()
  @Min(300)
  @Max(900)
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
  @IsEnum(AccountStatus)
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
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0)
  @Max(100)
  newInterestRate: number;

  @IsInt()
  @Min(1)
  @Max(600)
  newTenureMonths: number;
}
