// src/modules/banks/dto/onboard-bank.dto.ts

import {
  IsUUID,
  IsOptional,
  IsEnum,
  IsString,
  IsEmail,
  MaxLength,
  ValidateNested,
  IsIn,
  ValidateIf,
} from 'class-validator';
import { Type } from 'class-transformer';
import { HOSTING_MODELS } from '../../tenant-lifecycle/lifecycle.constants';
import { CreateBankDto } from './create-bank.dto';
import { BillingCycle } from '../entities/bank-subscription.entity';
import {
  IsBankName,
  IsBankMobile,
  IsBankPassword,
} from '../../../common/decorators/is-bank-validated.decorator';

/**
 * The bank's first Bank Admin, provisioned atomically with the bank itself.
 * Required — since branches/users/roles/number-ranges are now walled off
 * from Platform Owner's standing access (mirrors customers/loans/accounting),
 * onboarding is the ONLY moment Platform Owner ever touches a specific bank's
 * user record. Everything after this (first branch, further staff, roles,
 * number ranges, the deploy checklist itself) is this admin's own job once
 * they log in — see BanksService.onboardTenant()'s internal
 * usersService.createUser() call, which bypasses the standing-access grant
 * check specifically for this one bootstrapping write.
 */
export class OnboardBankAdminDto {
  @IsBankName('first')
  firstName: string;

  @IsOptional()
  @IsBankName('middle')
  middleName?: string | null;

  @IsBankName('last')
  lastName: string;

  @IsEmail({}, { message: 'Invalid email address format' })
  @MaxLength(100, { message: 'Email cannot exceed 100 characters' })
  email: string;

  @IsOptional()
  @IsBankMobile()
  phoneNumber?: string;

  // Optional — when omitted, UsersService.createUser() generates a random
  // password nobody ever sees and emails/texts a one-time "set your
  // password" link instead (see its own doc comment). Kept accepting a
  // direct value for API flexibility; no portal UI offers this field
  // anymore.
  @IsOptional()
  @IsBankPassword()
  password?: string;

  // Validated against the live platform language catalog in
  // BanksService.onboardTenant() (UsersService.assertValidLanguageCode()) —
  // defaults to 'en' when omitted.
  @IsOptional()
  @IsString()
  @MaxLength(10)
  language?: string;
}

/**
 * 🏦 The Master Onboarding Payload
 * Inherits all standard Bank fields from CreateBankDto, and adds the
 * chosen subscription plan + billing cycle required for onboarding.
 * `planId` references a row in the platform's subscription_plans catalog
 * (SubscriptionPlanEntity) rather than a fixed enum — plans are now a
 * Platform-Owner-managed table, not a hardcoded SILVER/GOLD/PLATINUM list.
 * BanksService uses this to create the bank's BankSubscriptionEntity row
 * alongside the bank itself — see BankSubscriptionService.createForBank().
 */
export class OnboardBankDto extends CreateBankDto {
  /**
   * Where the bank's system runs (docs/on-premise.md). CLOUD: hosted by us.
   * ON_PREMISE on our cloud: a customer record only (licences, analytics),
   * the admin is kept as a contact with no cloud login, no subscription
   * plan is needed, and the bank is never deployed here. On an office
   * server itself it is always ON_PREMISE.
   */
  @IsOptional()
  @IsIn(HOSTING_MODELS as unknown as string[])
  hostingModel?: 'CLOUD' | 'ON_PREMISE';

  // Optional here; BanksService asks for a plan (BANKS.PLAN_REQUIRED) when the bank runs on the cloud.
  @ValidateIf((o) => o.planId !== undefined && o.planId !== null && o.planId !== '')
  @IsUUID(undefined, {
    message:
      'planId must be a valid subscription plan ID — fetch the active catalog from GET /subscription-plans?activeOnly=true.',
  })
  planId?: string;

  @IsOptional()
  @IsEnum(BillingCycle, {
    message:
      'billingCycle must be one of MONTHLY, QUARTERLY, HALF_YEARLY, or ANNUAL.',
  })
  billingCycle?: BillingCycle;

  // Optional code-gated promotion applied at onboarding — see
  // UpdateBankSubscriptionDto's identical field for the resolution rules.
  @IsOptional()
  @IsString()
  @MaxLength(50)
  promoCode?: string;

  @ValidateNested()
  @Type(() => OnboardBankAdminDto)
  adminUser: OnboardBankAdminDto;
}

/** Answers the onboarding window checks for duplicates, step by step. All optional. */
export class OnboardCheckDto {
  @IsOptional() @IsString() @MaxLength(255) name?: string;
  @IsOptional() @IsString() @MaxLength(25) registrationNumber?: string;
  @IsOptional() @IsString() @MaxLength(20) taxIdentifier?: string;
  @IsOptional() @IsString() @MaxLength(11) ifscPrefix?: string;
  @IsOptional() @IsString() @MaxLength(50) rbiLicenseNumber?: string;
  @IsOptional() @IsString() @MaxLength(11) swiftCode?: string;
  @IsOptional() @IsString() @MaxLength(10) panNumber?: string;
  @IsOptional() @IsString() @MaxLength(100) hqEmail?: string;
  @IsOptional() @IsString() @MaxLength(100) adminEmail?: string;
}
