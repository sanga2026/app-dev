import {
  IsUUID,
  IsOptional,
  IsEnum,
  IsString,
  MaxLength,
} from 'class-validator';
import { BillingCycle } from '../entities/bank-subscription.entity';

export class UpdateBankSubscriptionDto {
  @IsUUID(undefined, {
    message: 'planId must be a valid subscription plan ID.',
  })
  planId: string;

  @IsOptional()
  @IsEnum(BillingCycle, {
    message:
      'billingCycle must be one of MONTHLY, QUARTERLY, HALF_YEARLY, or ANNUAL.',
  })
  billingCycle?: BillingCycle;

  // Optional code-gated promotion — if omitted, the best active AUTO_APPLY
  // promotion for the chosen cycle is used automatically (if any). An
  // invalid/expired/ineligible code is rejected outright rather than
  // silently ignored — see PromotionsService.resolveForSubscribe().
  @IsOptional()
  @IsString()
  @MaxLength(50)
  promoCode?: string;
}
