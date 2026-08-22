import {
  IsString,
  IsOptional,
  IsNotEmpty,
  IsNumber,
  IsEnum,
  IsBoolean,
  IsArray,
  IsDateString,
  Min,
  MinLength,
  MaxLength,
  Matches,
} from 'class-validator';
import { PromotionDiscountType } from '../entities/promotion.entity';
import { BillingCycle } from '../entities/bank-subscription.entity';

export class CreatePromotionDto {
  @IsString()
  @MinLength(2, { message: 'Promotion name must be at least 2 characters.' })
  @MaxLength(100, { message: 'Promotion name cannot exceed 100 characters.' })
  name: string;

  // Uppercase alnum + underscore, matching the style of subscription plan
  // codes. Immutable after creation (see UpdatePromotionDto) — a bank may
  // already have this snapshotted as `promotionCode` on its subscription.
  @IsString()
  @Matches(/^[A-Z0-9_]{2,50}$/, {
    message:
      'Promotion code must be 2-50 uppercase letters, numbers, or underscores (e.g. ANNUAL15, LAUNCH2026).',
  })
  code: string;

  @IsOptional()
  @IsString()
  @MaxLength(500, { message: 'Description cannot exceed 500 characters.' })
  description?: string;

  @IsEnum(PromotionDiscountType, {
    message: 'discountType must be PERCENTAGE or FLAT_AMOUNT.',
  })
  discountType: PromotionDiscountType;

  // PERCENTAGE is capped at 100 in PromotionsService — a single decorator
  // can't conditionally cap based on another field's value.
  @IsNumber({}, { message: 'discountValue must be a number.' })
  @Min(0, { message: 'discountValue cannot be negative.' })
  discountValue: number;

  @IsOptional()
  @IsArray()
  @IsEnum(BillingCycle, {
    each: true,
    message:
      'applicableBillingCycles must each be MONTHLY, QUARTERLY, HALF_YEARLY, or ANNUAL.',
  })
  applicableBillingCycles?: BillingCycle[] | null;

  @IsOptional()
  @IsBoolean()
  autoApply?: boolean;

  // Validity is mandatory, not optional — every promotion must have an
  // explicit start and end date. An indefinite "always valid" promotion is
  // exactly the kind of forgotten discount that quietly outlives its
  // business justification; forcing a real window means someone has to
  // consciously extend it (or create a new one) rather than a stale
  // campaign running forever by default. Cross-field ordering
  // (validUntil > validFrom) is enforced in PromotionsService, not here —
  // class-validator decorators can't compare two fields against each other.
  @IsNotEmpty({
    message:
      'validFrom is mandatory — every promotion must have an explicit validity window.',
  })
  @IsDateString({}, { message: 'validFrom must be a valid date (YYYY-MM-DD).' })
  validFrom: string;

  @IsNotEmpty({
    message:
      'validUntil is mandatory — every promotion must have an explicit validity window.',
  })
  @IsDateString(
    {},
    { message: 'validUntil must be a valid date (YYYY-MM-DD).' },
  )
  validUntil: string;
}
