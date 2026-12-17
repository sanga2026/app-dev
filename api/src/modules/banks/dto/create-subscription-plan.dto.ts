import {
  IsString,
  IsOptional,
  IsNumber,
  IsEnum,
  Min,
  MinLength,
  MaxLength,
  Matches,
  IsInt,
  Max,
} from 'class-validator';
import { BillingModel } from '../entities/subscription-plan.entity';

export class CreateSubscriptionPlanDto {
  @IsString()
  @MinLength(2, { message: 'Plan name must be at least 2 characters.' })
  @MaxLength(100, { message: 'Plan name cannot exceed 100 characters.' })
  name: string;

  // See BillingModel's doc comment on the entity — determines how
  // SubscriptionPlansService normalizes the included-caps/overage fields
  // below (e.g. a PAY_AS_YOU_GO plan always gets its included caps forced
  // to 0 server-side, regardless of what the client submits — the client
  // form adapts its own fields for UX, but the server is the actual
  // source of truth per the "core logic must live in the API" rule).
  @IsEnum(BillingModel, {
    message: 'billingModel must be one of TIERED, PAY_AS_YOU_GO, or CUSTOM.',
  })
  billingModel: BillingModel;

  // Uppercase alnum + underscore — matches the style of other short system
  // codes in this app (bank slugs, product codes). Immutable after
  // creation (see UpdateSubscriptionPlanDto) since bank_subscriptions rows
  // only ever reference `planId`, but the code is still user-facing enough
  // (badge styling, exports) that changing it later would be confusing.
  @IsString()
  @Matches(/^[A-Z0-9_]{2,50}$/, {
    message:
      'Plan code must be 2-50 uppercase letters, numbers, or underscores (e.g. GOLD, ENTERPRISE_2027).',
  })
  code: string;

  @IsOptional()
  @IsString()
  @MaxLength(500, { message: 'Description cannot exceed 500 characters.' })
  description?: string;

  @IsNumber({}, { message: 'basePriceMonthly must be a number.' })
  @Min(0, { message: 'basePriceMonthly cannot be negative.' })
  basePriceMonthly: number;

  @IsNumber({}, { message: 'includedBranches must be a number.' })
  @Min(0)
  includedBranches: number;

  @IsNumber({}, { message: 'includedUsers must be a number.' })
  @Min(0)
  includedUsers: number;

  @IsNumber({}, { message: 'includedConcurrentSessions must be a number.' })
  @Min(0)
  includedConcurrentSessions: number;

  // Every 'read' API call, any resource/feature in the app — see
  // api-call-tiers.constant.ts.
  @IsNumber({}, { message: 'includedReadsPerMonth must be a number.' })
  @Min(0)
  includedReadsPerMonth: number;

  // create/update/delete calls, any resource.
  @IsNumber({}, { message: 'includedWritesPerMonth must be a number.' })
  @Min(0)
  includedWritesPerMonth: number;

  // approve/disburse/reject/export/changepassword calls, any resource.
  @IsNumber(
    {},
    { message: 'includedWorkflowActionsPerMonth must be a number.' },
  )
  @Min(0)
  includedWorkflowActionsPerMonth: number;

  @IsNumber({}, { message: 'overagePricePerBranch must be a number.' })
  @Min(0)
  overagePricePerBranch: number;

  @IsNumber({}, { message: 'overagePricePerUser must be a number.' })
  @Min(0)
  overagePricePerUser: number;

  @IsNumber({}, { message: 'overagePricePerRead must be a number.' })
  @Min(0)
  overagePricePerRead: number;

  @IsNumber({}, { message: 'overagePricePerWrite must be a number.' })
  @Min(0)
  overagePricePerWrite: number;

  @IsNumber({}, { message: 'overagePricePerWorkflowAction must be a number.' })
  @Min(0)
  overagePricePerWorkflowAction: number;

  // Messages (optional — older clients leave them out; zero = free).
  @IsOptional() @IsInt() @Min(0) @Max(100_000_000)
  includedSmsPerMonth?: number;

  @IsOptional() @IsInt() @Min(0) @Max(100_000_000)
  includedWhatsappPerMonth?: number;

  @IsOptional() @IsInt() @Min(0) @Max(100_000_000)
  includedEmailsPerMonth?: number;

  @IsOptional() @IsNumber() @Min(0) @Max(1000)
  pricePerSms?: number;

  @IsOptional() @IsNumber() @Min(0) @Max(1000)
  pricePerWhatsapp?: number;

  @IsOptional() @IsNumber() @Min(0) @Max(1000)
  pricePerEmail?: number;
}
