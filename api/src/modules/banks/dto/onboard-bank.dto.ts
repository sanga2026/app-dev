// src/modules/banks/dto/onboard-bank.dto.ts

import {
  IsUUID,
  IsOptional,
  IsEnum,
  IsString,
  MaxLength,
} from 'class-validator';
import { CreateBankDto } from './create-bank.dto';
import { BillingCycle } from '../entities/bank-subscription.entity';

/**
 * 🏦 The Master Onboarding Payload
 * Inherits all standard Bank fields from CreateBankDto, and adds the
 * chosen subscription plan + billing cycle required for onboarding.
 * `planId` references a row in the platform's subscription_plans catalog
 * (SubscriptionPlanEntity) rather than a fixed enum — plans are now a
 * Super-Admin-managed table, not a hardcoded SILVER/GOLD/PLATINUM list.
 * BanksService uses this to create the bank's BankSubscriptionEntity row
 * alongside the bank itself — see BankSubscriptionService.createForBank().
 */
export class OnboardBankDto extends CreateBankDto {
  @IsUUID(undefined, {
    message:
      'planId must be a valid subscription plan ID — fetch the active catalog from GET /subscription-plans?activeOnly=true.',
  })
  planId: string;

  @IsOptional()
  @IsEnum(BillingCycle, {
    message: 'billingCycle must be one of MONTHLY, QUARTERLY, or ANNUAL.',
  })
  billingCycle?: BillingCycle;

  // Optional code-gated promotion applied at onboarding — see
  // UpdateBankSubscriptionDto's identical field for the resolution rules.
  @IsOptional()
  @IsString()
  @MaxLength(50)
  promoCode?: string;
}
