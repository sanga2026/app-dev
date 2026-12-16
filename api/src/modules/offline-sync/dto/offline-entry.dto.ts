import { Type } from 'class-transformer';
import {
  IsDateString,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsObject,
  IsOptional,
  IsUUID,
  ValidateIf,
  IsPositive,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { OFFLINE_ENTRY_STATUSES } from '../entities/offline-entry.entity';

/** One entry taken on the Offline counter, as the PC sends it. The kind
 *  (deposit or loan repayment) comes from the route. */
export class SyncOfflineEntryDto {
  @IsString()
  @Matches(/^[A-Za-z0-9-]{8,64}$/, { message: 'Device ID is not valid.' })
  deviceId: string;

  /** Required unless `accountRef` names an account opened offline. */
  @ValidateIf((o) => !o.accountRef)
  @IsString()
  @IsNotEmpty({ message: 'Account number is required.' })
  @MaxLength(40)
  @Matches(/^[A-Za-z0-9/-]+$/, { message: 'Account number is not valid.' })
  accountNumber?: string;

  /** A deposit into an account that was itself opened offline: the id of
   *  that account-opening entry. Resolved to the real account when sent. */
  @IsOptional()
  @IsUUID('4')
  accountRef?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  customerName?: string;

  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'Amount must be a number with up to 2 decimal places.' })
  @IsPositive({ message: 'Amount must be greater than zero.' })
  @Max(9_999_999_999)
  amount: number;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  note?: string;

  @IsDateString({}, { message: 'The time the entry was taken is not valid.' })
  takenAt: string;

  @IsString()
  @MaxLength(60)
  @Matches(/^OFF-[A-Z0-9-]{4,56}$/, { message: 'Receipt number is not valid.' })
  provisionalNo: string;
}

export class RejectOfflineEntryDto {
  @IsString()
  @IsNotEmpty({ message: 'A reason is required to reject an offline entry.' })
  @MaxLength(255)
  reason: string;
}

export class ListOfflineEntriesQueryDto {
  @IsOptional()
  @IsIn([...OFFLINE_ENTRY_STATUSES, 'ALL'])
  status?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

/**
 * A new customer or an account opening taken offline. `payload` is the body
 * the normal screen would have sent online; it is checked against the very
 * same rules (CreateCustomerDto / CreateAccountDto) when it arrives.
 */
export class SyncOfflineRecordDto {
  @IsString()
  @Matches(/^[A-Za-z0-9-]{8,64}$/, { message: 'Device ID is not valid.' })
  deviceId: string;

  @IsDateString({}, { message: 'The time the entry was taken is not valid.' })
  takenAt: string;

  @IsString()
  @MaxLength(60)
  @Matches(/^OFF-[A-Z0-9-]{4,56}$/, { message: 'Receipt number is not valid.' })
  provisionalNo: string;

  @IsObject()
  payload: Record<string, any>;

  /** Account opening only: the existing customer it is opened for … */
  @IsOptional()
  @IsUUID('4')
  customerId?: string;

  /** … or the id of the new-customer entry taken offline before it. */
  @IsOptional()
  @IsUUID('4')
  customerRef?: string;

  /** Shown in the review list. */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  customerName?: string;
}
