import { IsString, IsNotEmpty, IsNumber, IsOptional, IsPositive, IsEnum, MaxLength, Min } from 'class-validator';
import { Type } from 'class-transformer';
import { TransactionChannel } from '../entities/transaction.entity';

/**
 * An account-to-account transfer inside one bank. The source account is
 * identified by the route (bank/branch/customer/account); everything here
 * describes where the money is going.
 */
export class TransferFundsDto {
  @IsString()
  @IsNotEmpty({ message: 'Enter the beneficiary account number.' })
  @MaxLength(30)
  beneficiaryAccountNumber: string;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'Amount can have at most 2 decimal places.' })
  @IsPositive({ message: 'Transfer amount must be greater than zero.' })
  @Min(0.01)
  amount: number;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  note?: string;

  /**
   * The beneficiary name the teller actually saw and confirmed on screen,
   * echoed back so the server can refuse if the account changed hands between
   * the lookup and the submit. Optional — a caller that never showed a name
   * has nothing to confirm.
   */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  expectedBeneficiaryName?: string;

  @IsOptional()
  @IsEnum(TransactionChannel)
  channel?: TransactionChannel;
}
