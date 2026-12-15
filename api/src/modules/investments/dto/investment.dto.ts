import {
  IsString, IsOptional, IsUUID, IsIn, IsNumber, Min, Max,
  MaxLength, IsDateString, IsBoolean,
} from 'class-validator';
import { InstrumentType } from '../entities/investment.entity';

const INSTRUMENTS = Object.values(InstrumentType);
/** Where the money comes from, and goes back to. */
const SOURCES = ['BANK', 'CASH'];

export class CreateInvestmentDto {
  @IsOptional() @IsUUID() branchId?: string;

  @IsIn(INSTRUMENTS)
  instrumentType: InstrumentType;

  /** The institution holding the society's money. */
  @IsString() @MaxLength(150)
  counterparty: string;

  /** Their receipt or certificate number. */
  @IsOptional() @IsString() @MaxLength(60)
  instrumentReference?: string;

  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01)
  principal: number;

  @IsOptional() @IsNumber({ maxDecimalPlaces: 3 }) @Min(0) @Max(100)
  interestRate?: number;

  @IsDateString()
  investedOn: string;

  @IsOptional() @IsDateString()
  maturityDate?: string;

  /** Paid out of the bank account by default; CASH when it left the till. */
  @IsOptional() @IsIn(SOURCES)
  fundedFrom?: string;

  @IsOptional() @IsString() @MaxLength(500)
  notes?: string;
}

export class RecordInterestDto {
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01)
  amount: number;

  @IsOptional() @IsDateString()
  receivedOn?: string;

  @IsOptional() @IsIn(SOURCES)
  receivedInto?: string;
}

export class CloseInvestmentDto {
  /** Everything received — principal plus whatever it earned. */
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01)
  amountReceived: number;

  @IsOptional() @IsDateString()
  closedOn?: string;

  @IsOptional() @IsIn(SOURCES)
  receivedInto?: string;

  /** Encashed before maturity rather than run to term. */
  @IsOptional() @IsBoolean()
  early?: boolean;
}

/**
 * Correcting the RECORD, not the money.
 *
 * Deliberately excludes principal, investedOn, branchId and fundedFrom:
 * those four are what the placing entry posted to the books. Letting an
 * operator retype the principal would leave the register saying one figure
 * and the ledger another, with nothing to reconcile them. Getting those
 * wrong is fixed by withdrawing the investment — which reverses the entry —
 * and placing it again.
 */
export class UpdateInvestmentDto {
  @IsOptional() @IsIn(INSTRUMENTS)
  instrumentType?: InstrumentType;

  @IsOptional() @IsString() @MaxLength(150)
  counterparty?: string;

  @IsOptional() @IsString() @MaxLength(60)
  instrumentReference?: string;

  /** The rate is descriptive — nothing is posted from it. */
  @IsOptional() @IsNumber({ maxDecimalPlaces: 3 }) @Min(0) @Max(100)
  interestRate?: number;

  @IsOptional() @IsDateString()
  maturityDate?: string;

  @IsOptional() @IsString() @MaxLength(500)
  notes?: string;
}

export class WithdrawInvestmentDto {
  /** Why the record should never have existed. Goes on the reversal. */
  @IsString() @MaxLength(300)
  reason: string;
}
