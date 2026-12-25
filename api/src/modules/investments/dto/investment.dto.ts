import {
  IsString, IsOptional, IsUUID, IsIn, IsNumber, Min, Max,
  MaxLength, IsDateString, IsBoolean, ValidateIf,
} from 'class-validator';
import { Type } from 'class-transformer';
import { InstrumentType, InterestPayout } from '../entities/investment.entity';

const INSTRUMENTS = Object.values(InstrumentType);
const PAYOUTS = Object.values(InterestPayout);
/** CASH = cash in hand, BANK = the general bank balance head, ACCOUNT = a named account (send its head id). */
const SOURCES = ['BANK', 'CASH', 'ACCOUNT'];
const MAX_MONEY = 999_999_999_999;

export class CreateInvestmentDto {
  @IsOptional() @IsUUID() branchId?: string;

  @IsIn(INSTRUMENTS)
  instrumentType: InstrumentType;

  /** The ledger institution it is placed with; its own heads are opened on first use. */
  @IsOptional() @IsUUID() institutionId?: string;

  /** Who holds it, as printed. Defaults to the institution's name. */
  @IsOptional() @IsString() @MaxLength(150)
  counterparty?: string;

  @IsOptional() @IsString() @MaxLength(60)
  instrumentReference?: string;

  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(MAX_MONEY)
  principal: number;

  @IsOptional() @IsNumber({ maxDecimalPlaces: 3 }) @Min(0) @Max(100)
  interestRate?: number;

  @IsDateString()
  investedOn: string;

  @IsOptional() @IsDateString()
  maturityDate?: string;

  @IsOptional() @IsIn(PAYOUTS)
  interestPayout?: InterestPayout;

  @IsOptional() @IsNumber({ maxDecimalPlaces: 4 }) @Min(0) @Max(MAX_MONEY)
  units?: number;

  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(MAX_MONEY)
  instalmentAmount?: number;

  @IsOptional() @IsIn(SOURCES)
  fundedFrom?: string;

  @ValidateIf((o) => o.fundedFrom === 'ACCOUNT') @IsUUID()
  fundingAccountId?: string;

  @IsOptional() @IsString() @MaxLength(500)
  notes?: string;
}

export class AddMoneyDto {
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(MAX_MONEY)
  amount: number;

  @IsOptional() @IsDateString()
  on?: string;

  @IsOptional() @IsNumber({ maxDecimalPlaces: 4 }) @Min(0) @Max(MAX_MONEY)
  units?: number;

  @IsOptional() @IsIn(SOURCES)
  fundedFrom?: string;

  @ValidateIf((o) => o.fundedFrom === 'ACCOUNT') @IsUUID()
  fundingAccountId?: string;
}

export class RecordInterestDto {
  /** Gross — what the institution's statement shows before tax. */
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(MAX_MONEY)
  amount: number;

  /** Tax the institution kept back. */
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(MAX_MONEY)
  tds?: number;

  @IsOptional() @IsIn(['INTEREST', 'DIVIDEND'])
  kind?: string;

  /** Leave it in the investment (a cumulative deposit) instead of receiving it. */
  @IsOptional() @IsBoolean()
  reinvest?: boolean;

  @IsOptional() @IsDateString()
  receivedOn?: string;

  @IsOptional() @IsIn(SOURCES)
  receivedInto?: string;

  @ValidateIf((o) => o.receivedInto === 'ACCOUNT') @IsUUID()
  receivedAccountId?: string;
}

export class AccrueInterestDto {
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(MAX_MONEY)
  amount: number;

  @IsOptional() @IsDateString()
  on?: string;
}

export class RedeemInvestmentDto {
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(MAX_MONEY)
  amountReceived: number;

  /** How much of the money placed this takes out. */
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(MAX_MONEY)
  cost: number;

  @IsOptional() @IsNumber({ maxDecimalPlaces: 4 }) @Min(0) @Max(MAX_MONEY)
  units?: number;

  @IsOptional() @IsDateString()
  on?: string;

  @IsOptional() @IsIn(SOURCES)
  receivedInto?: string;

  @ValidateIf((o) => o.receivedInto === 'ACCOUNT') @IsUUID()
  receivedAccountId?: string;
}

export class CloseInvestmentDto {
  /** What reached the account. */
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(MAX_MONEY)
  amountReceived: number;

  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(MAX_MONEY)
  tds?: number;

  @IsOptional() @IsDateString()
  closedOn?: string;

  @IsOptional() @IsIn(SOURCES)
  receivedInto?: string;

  @ValidateIf((o) => o.receivedInto === 'ACCOUNT') @IsUUID()
  receivedAccountId?: string;

  @IsOptional() @IsBoolean()
  early?: boolean;
}

export class RenewInvestmentDto {
  /** What the old one was worth at maturity — principal plus interest, before tax. */
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(MAX_MONEY)
  maturityAmount: number;

  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(MAX_MONEY)
  tds?: number;

  /** How much goes into the new one. The rest is paid into the account named. */
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(MAX_MONEY)
  reinvestAmount?: number;

  @IsOptional() @IsDateString()
  on?: string;

  @IsOptional() @IsNumber({ maxDecimalPlaces: 3 }) @Min(0) @Max(100)
  interestRate?: number;

  @IsOptional() @IsDateString()
  maturityDate?: string;

  @IsOptional() @IsIn(PAYOUTS)
  interestPayout?: InterestPayout;

  @IsOptional() @IsString() @MaxLength(60)
  instrumentReference?: string;

  @IsOptional() @IsIn(SOURCES)
  receivedInto?: string;

  @ValidateIf((o) => o.receivedInto === 'ACCOUNT') @IsUUID()
  receivedAccountId?: string;

  @IsOptional() @IsString() @MaxLength(500)
  notes?: string;
}

export class UpdateInvestmentDto {
  @IsOptional() @IsIn(INSTRUMENTS)
  instrumentType?: InstrumentType;

  @IsOptional() @IsString() @MaxLength(150)
  counterparty?: string;

  @IsOptional() @IsString() @MaxLength(60)
  instrumentReference?: string;

  @IsOptional() @IsNumber({ maxDecimalPlaces: 3 }) @Min(0) @Max(100)
  interestRate?: number;

  @IsOptional() @IsDateString()
  maturityDate?: string;

  @IsOptional() @IsIn([...PAYOUTS, null])
  interestPayout?: InterestPayout | null;

  @IsOptional() @IsNumber({ maxDecimalPlaces: 4 }) @Min(0) @Max(MAX_MONEY)
  units?: number;

  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(MAX_MONEY)
  instalmentAmount?: number;

  /** Memo only — never posted. Send null to clear it. */
  @IsOptional() @ValidateIf((o) => o.marketValue !== null) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(MAX_MONEY)
  marketValue?: number | null;

  @IsOptional() @IsDateString()
  marketValueOn?: string;

  @IsOptional() @IsString() @MaxLength(500)
  notes?: string;
}

export class WithdrawInvestmentDto {
  @IsString() @MaxLength(300)
  reason: string;
}

export class AddInstitutionDto {
  @IsString() @MaxLength(150) name: string;
  @IsOptional() @IsString() @MaxLength(60) shortName?: string;
  @IsOptional() @IsIn(['BANK', 'SOCIETY']) type?: string;
  @IsOptional() @IsString() @MaxLength(60) place?: string;
}

export class ListInvestmentsQuery {
  @IsOptional() @IsString() @MaxLength(20) status?: string;
  @IsOptional() @IsUUID() branchId?: string;
  @IsOptional() @IsString() @MaxLength(30) type?: string;
  @IsOptional() @IsString() @MaxLength(40) institutionId?: string;
  @IsOptional() @IsString() @MaxLength(100) search?: string;
  @IsOptional() @IsIn(['ALL', '30', '90', '365', 'OVERDUE']) maturing?: string;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(1) @Max(100000) page?: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(1) @Max(100) limit?: number;
}
