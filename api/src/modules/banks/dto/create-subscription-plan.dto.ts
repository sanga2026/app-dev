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
  IsArray,
  IsIn,
  ArrayMaxSize,
} from 'class-validator';
import { OPTIONAL_PLAN_FEATURE_KEYS } from '../../feature-access/constants/plan-features.constant';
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

  // Branches and users (docs/plans.md): the most the bank may have.
  // null = no limit (extras are charged instead).
  @IsOptional() @IsInt() @Min(1) @Max(100_000)
  maxBranches?: number | null;

  @IsOptional() @IsInt() @Min(1) @Max(1_000_000)
  maxUsers?: number | null;

  // Users each branch gets, and the most one branch may have (null = no limit).
  @IsOptional() @IsInt() @Min(0) @Max(100_000)
  includedUsersPerBranch?: number | null;

  @IsOptional() @IsInt() @Min(1) @Max(100_000)
  maxUsersPerBranch?: number | null;

  // One-time amounts: the deposit a new bank pays before it goes live,
  // and the setup fee for each branch above the included number.
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100_000_000)
  onboardingFee?: number;

  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(10_000_000)
  branchSetupFee?: number;

  /** Optional features the plan includes (docs/plans.md). Leave out to
   * include every optional feature. */
  @IsOptional() @IsArray() @ArrayMaxSize(50)
  @IsIn(OPTIONAL_PLAN_FEATURE_KEYS, { each: true, message: 'Unknown plan feature.' })
  features?: string[];

  /** Full price for that billing frequency; leave out for monthly x months. */
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(99_999_999)
  priceQuarterly?: number | null;

  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(99_999_999)
  priceHalfYearly?: number | null;

  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(99_999_999)
  priceAnnual?: number | null;

  @IsOptional() @IsInt() @Min(0) @Max(10_000)
  sortOrder?: number;
}
