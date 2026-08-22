import { AppDataSource } from '../../config/data-source';
import {
  PromotionEntity,
  PromotionDiscountType,
} from '../../modules/banks/entities/promotion.entity';
import { BillingCycle } from '../../modules/banks/entities/bank-subscription.entity';

/**
 * Seeds the starter promotions — these two rows replace what used to be a
 * hardcoded BILLING_CYCLE_DISCOUNTS constant (a flat 5%/15% off for
 * Quarterly/Annual, baked into code). Marking them `autoApply: true` means
 * they behave exactly as before with zero migration needed for existing
 * behavior — a bank subscribing/changing to Quarterly or Annual still gets
 * the discount automatically, no code required — except now a Platform Owner
 * can edit the rate, retire it, or add entirely new time-boxed/code-gated
 * campaigns from the Promotions admin screen instead of a code change.
 * Idempotent by `code`, same pattern as every other seed in this directory
 * — never overwrites a promotion a Platform Owner has since edited.
 *
 * Validity is mandatory on every promotion now (see CreatePromotionDto) —
 * even a "standing" incentive like these two needs an explicit window, not
 * an indefinite one, so it comes up for conscious renewal rather than
 * running forever unreviewed. A long far-future date is still the right
 * choice for a standing policy; it just isn't infinite.
 */
export async function seedPromotions() {
  const repo = AppDataSource.getRepository(PromotionEntity);
  const validFrom = new Date('2020-01-01');
  const validUntil = new Date('2035-12-31');

  const promotions: Partial<PromotionEntity>[] = [
    {
      code: 'QUARTERLY5',
      name: 'Quarterly Commitment Discount',
      description:
        'Standing 5% discount for banks that commit to Quarterly billing — applied automatically, no code needed.',
      discountType: PromotionDiscountType.PERCENTAGE,
      discountValue: 5,
      applicableBillingCycles: [BillingCycle.QUARTERLY],
      autoApply: true,
      validFrom,
      validUntil,
      isActive: true,
    },
    {
      code: 'ANNUAL15',
      name: 'Annual Commitment Discount',
      description:
        'Standing 15% discount for banks that commit to Annual billing — applied automatically, no code needed.',
      discountType: PromotionDiscountType.PERCENTAGE,
      discountValue: 15,
      applicableBillingCycles: [BillingCycle.ANNUAL],
      autoApply: true,
      validFrom,
      validUntil,
      isActive: true,
    },
  ];

  for (const promo of promotions) {
    const exists = await repo.findOne({ where: { code: promo.code! } });
    if (!exists) {
      await repo.save(repo.create(promo));
    }
  }

  console.log(`✅ Promotions seeded (${promotions.length} entries)`);
}
