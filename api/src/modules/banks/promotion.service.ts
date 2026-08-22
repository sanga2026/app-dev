import { Injectable, Logger, HttpException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import {
  PromotionEntity,
  PromotionDiscountType,
} from './entities/promotion.entity';
import { BillingCycle } from './entities/bank-subscription.entity';
import { CreatePromotionDto } from './dto/create-promotion.dto';
import { UpdatePromotionDto } from './dto/update-promotion.dto';
import { getErrorMessage } from '../../common/utils/error-handler.util';
import { codedMessage } from '../../common/utils/coded-message.util';
import {
  CodedNotFoundException,
  CodedConflictException,
  CodedBadRequestException,
  CodedInternalServerErrorException,
} from '../../common/utils/coded-exception.util';

/**
 * PLATFORM PROMOTIONS CATALOG SERVICE
 *
 * CRUD for the promotions table (PromotionEntity) plus the resolution
 * logic BankSubscriptionService calls at subscribe/change-plan time to
 * decide what discount (if any) a new subscription snapshot gets — see
 * resolveForSubscribe() below. Every CRUD route is Platform-Owner-only (see
 * PromotionsController), same reasoning as the subscription plan catalog:
 * discounting policy is a platform business decision, never tenant-level.
 */
@Injectable()
export class PromotionsService {
  private readonly logger = new Logger(PromotionsService.name);

  constructor(
    @InjectRepository(PromotionEntity)
    private readonly promoRepo: Repository<PromotionEntity>,
  ) {}

  private assertValidDiscount(
    discountType?: PromotionDiscountType,
    discountValue?: number,
  ) {
    if (
      discountType === PromotionDiscountType.PERCENTAGE &&
      (discountValue ?? 0) > 100
    ) {
      throw new CodedBadRequestException(
        'PROMOTIONS.PERCENTAGE_EXCEEDS_100',
        'A percentage discount cannot exceed 100%.',
      );
    }
  }

  // Validity is mandatory on every promotion (see CreatePromotionDto) — the
  // decorators alone can't compare two fields against each other, so the
  // ordering check lives here.
  private assertValidWindow(
    validFrom?: string | Date | null,
    validUntil?: string | Date | null,
  ) {
    if (!validFrom || !validUntil) return; // update() with neither field touched — nothing to re-check
    if (new Date(validFrom) >= new Date(validUntil)) {
      throw new CodedBadRequestException('PROMOTIONS.VALID_UNTIL_BEFORE_FROM', 'validUntil must be after validFrom.');
    }
  }

  async findAll(activeOnly = false) {
    const where = activeOnly ? { isActive: true } : {};
    const promotions = await this.promoRepo.find({
      where,
      order: { createdAt: 'DESC' },
    });
    return { success: true, data: promotions };
  }

  async findOne(id: string) {
    const promo = await this.promoRepo.findOne({ where: { id } });
    if (!promo) throw new CodedNotFoundException('PROMOTIONS.NOT_FOUND', 'Promotion not found.');
    return { success: true, data: promo };
  }

  async create(dto: CreatePromotionDto, requesterId: string) {
    try {
      const code = dto.code.toUpperCase();
      const existing = await this.promoRepo.findOne({ where: { code } });
      if (existing)
        throw new CodedConflictException(
          'PROMOTIONS.CODE_ALREADY_EXISTS',
          `A promotion with code '${code}' already exists.`,
          { code },
        );
      this.assertValidDiscount(dto.discountType, dto.discountValue);
      this.assertValidWindow(dto.validFrom, dto.validUntil);

      const promo = this.promoRepo.create({
        ...dto,
        code,
        applicableBillingCycles: dto.applicableBillingCycles ?? null,
        autoApply: dto.autoApply ?? false,
        validFrom: dto.validFrom ? new Date(dto.validFrom) : null,
        validUntil: dto.validUntil ? new Date(dto.validUntil) : null,
        isActive: true,
        createdBy: requesterId,
        updatedBy: requesterId,
      });
      const saved = await this.promoRepo.save(promo);

      this.logger.log(`[PROMOTION_CREATED]: ${saved.code} by ${requesterId}`);
      return {
        success: true,
        ...codedMessage('PROMOTIONS.CREATED', `Promotion '${saved.name}' created.`, { name: saved.name }),
        data: saved,
      };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(`[PROMOTION_CREATE_ERROR]: ${getErrorMessage(error)}`);
      throw new CodedInternalServerErrorException('PROMOTIONS.CREATE_FAILED', 'Failed to create promotion.');
    }
  }

  async update(id: string, dto: UpdatePromotionDto, requesterId: string) {
    try {
      const result = await this.findOne(id);
      const promo = result.data;

      // `code` is immutable after creation — see CreatePromotionDto's own
      // doc comment for why. UpdatePromotionDto deliberately never declares
      // it, so this is the actual enforcement point.
      if ((dto as any).code !== undefined && (dto as any).code !== promo.code) {
        throw new CodedConflictException(
          'PROMOTIONS.CODE_IMMUTABLE',
          `Security Policy: A promotion's code ('${promo.code}') cannot be changed after creation.`,
          { code: promo.code },
        );
      }

      this.assertValidDiscount(
        dto.discountType ?? promo.discountType,
        dto.discountValue ?? Number(promo.discountValue),
      );
      this.assertValidWindow(
        dto.validFrom ?? promo.validFrom,
        dto.validUntil ?? promo.validUntil,
      );

      const merged = this.promoRepo.merge(promo, {
        ...dto,
        ...(dto.validFrom !== undefined
          ? { validFrom: dto.validFrom ? new Date(dto.validFrom) : null }
          : {}),
        ...(dto.validUntil !== undefined
          ? { validUntil: dto.validUntil ? new Date(dto.validUntil) : null }
          : {}),
        updatedBy: requesterId,
      });
      const saved = await this.promoRepo.save(merged);

      return {
        success: true,
        ...codedMessage('PROMOTIONS.UPDATED', `Promotion '${saved.name}' updated. Banks already subscribed under it keep their snapshotted discount.`, { name: saved.name }),
        data: saved,
      };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(`[PROMOTION_UPDATE_ERROR]: ${getErrorMessage(error)}`);
      throw new CodedInternalServerErrorException('PROMOTIONS.UPDATE_FAILED', 'Failed to update promotion.');
    }
  }

  async setActive(id: string, isActive: boolean, requesterId: string) {
    const result = await this.findOne(id);
    const promo = result.data;

    promo.isActive = isActive;
    promo.updatedBy = requesterId;
    const saved = await this.promoRepo.save(promo);

    return {
      success: true,
      ...codedMessage(
        isActive ? 'PROMOTIONS.ACTIVATED' : 'PROMOTIONS.DISABLED',
        `Promotion '${saved.name}' is now ${isActive ? 'active' : 'disabled'}.`,
        { name: saved.name },
      ),
      data: saved,
    };
  }

  /**
   * Called from BankSubscriptionService at subscribe/change-plan time.
   * `cycleBase` is the FULL cycle's base fee (basePriceMonthly × the
   * cycle's month count) — a PERCENTAGE discount is computed against this,
   * and a FLAT_AMOUNT discount is a one-time amount off it (never
   * multiplied by cycle length again).
   *
   *  - `code` supplied: must resolve to an active, date-window-valid,
   *    cycle-eligible promotion or the call fails outright — a typo'd or
   *    expired code is rejected, never silently dropped.
   *  - No code: the best (highest resulting discount amount) active
   *    AUTO_APPLY promotion eligible for this cycle is used, or null if
   *    none match — this is what makes the standing cycle incentive
   *    (Quarterly/Annual discounts) data-driven instead of hardcoded.
   */
  async resolveForSubscribe(
    billingCycle: BillingCycle,
    cycleBase: number,
    code?: string | null,
  ): Promise<PromotionEntity | null> {
    const now = new Date();
    const isEligible = (p: PromotionEntity) =>
      p.isActive &&
      (!p.validFrom || p.validFrom <= now) &&
      (!p.validUntil || p.validUntil >= now) &&
      (!p.applicableBillingCycles ||
        p.applicableBillingCycles.includes(billingCycle));

    if (code) {
      const promo = await this.promoRepo.findOne({
        where: { code: code.toUpperCase() },
      });
      if (!promo || !isEligible(promo)) {
        throw new CodedBadRequestException(
          'PROMOTIONS.CODE_NOT_VALID',
          `Promotion code '${code}' is not valid for this billing cycle right now.`,
          { code },
        );
      }
      return promo;
    }

    const autoApplyCandidates = await this.promoRepo.find({
      where: { isActive: true, autoApply: true },
    });
    const candidates = autoApplyCandidates.filter(isEligible);
    if (!candidates.length) return null;

    const amountFor = (p: PromotionEntity) =>
      p.discountType === PromotionDiscountType.PERCENTAGE
        ? cycleBase * (Number(p.discountValue) / 100)
        : Number(p.discountValue);

    return candidates.reduce(
      (best, p) => (amountFor(p) > amountFor(best) ? p : best),
      candidates[0],
    );
  }
}
