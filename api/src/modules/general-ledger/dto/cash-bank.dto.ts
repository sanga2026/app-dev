import {
  IsIn, IsUUID, IsNumber, Min, IsOptional, IsDateString, IsString, MaxLength,
} from 'class-validator';

/** Which way the money went, from the society's own point of view. */
export const CASH_BANK_DIRECTIONS = ['DEPOSIT', 'WITHDRAW'] as const;

export class CashBankTransferDto {
  /** DEPOSIT: cash taken to the bank. WITHDRAW: cash drawn for the counter. */
  @IsIn(CASH_BANK_DIRECTIONS)
  direction: 'DEPOSIT' | 'WITHDRAW';

  /** Which of the society's own bank heads the money moves against. */
  @IsUUID()
  bankHeadId: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  amount: number;

  /** Defaults to today. The ledger refuses a future date, or one before the
   *  books were opened, on its own. */
  @IsOptional()
  @IsDateString()
  entryDate?: string;

  /** The challan, cheque or slip number — what a clerk matches the bank
   *  statement against later. */
  @IsOptional()
  @IsString()
  @MaxLength(60)
  reference?: string;

  /** Overrides the generated narration when the movement needs explaining. */
  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string;

  /** Ignored for a branch user, who is pinned to their own branch. */
  @IsOptional()
  @IsUUID()
  branchId?: string;
}
