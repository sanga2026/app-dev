import {
  IsEnum,
  IsNumber,
  Min,
  IsOptional,
  IsDateString,
  IsString,
  MaxLength,
} from 'class-validator';
import { SubscriptionPaymentType } from '../entities/subscription-payment.entity';

export class RecordPaymentDto {
  @IsEnum(SubscriptionPaymentType, {
    message: 'paymentType must be INITIAL_DEPOSIT or RECURRING.',
  })
  paymentType: SubscriptionPaymentType;

  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'amount must be a number.' })
  @Min(0.01, { message: 'amount must be greater than zero.' })
  amount: number;

  // Defaults to now (set server-side) — only needed when logging a payment
  // that was actually received a few days before it's being entered.
  @IsOptional()
  @IsDateString()
  paymentDate?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  referenceNumber?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}
