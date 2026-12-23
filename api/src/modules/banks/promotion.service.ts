import { Injectable, Logger, HttpException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';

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
    private readonly dataSource: DataSource,
  ) {}

  /** An offer for chosen banks must name at least one real bank. */
  private async assertAudience(audience: string | undefined, bankIds: string[] | null | undefined) {
    if (audience !== 'SELECTED') return;
    const ids = [...new Set(bankIds ?? [])];
    if (!ids.length) {
      throw new CodedBadRequestException('PROMOTIONS.BANKS_REQUIRED', 'Choose at least one bank for an offer meant for chosen banks.');
    }
    const [{ n }] = await this.dataSource.query(`SELECT COUNT(*)::int AS n FROM banks WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL`, [ids]);
    if (n !== ids.length) {
      throw new CodedBadRequestException('PROMOTIONS.BANK_NOT_FOUND', 'One of the chosen banks no longer exists. Choose the banks again.');
    }
  }

  /** How many times an offer has been used. */
  async usesOf(promotionId: string): Promise<number> {
    const [{ n }] = await this.dataSource.query(`SELECT COUNT(*)::int AS n FROM promotion_redemptions WHERE "promotionId" = $1`, [promotionId]);
    return n;
  }

  /**
   * Note one use of an offer: a bank or branch took a plan with it.
   * `newCustomer` = its first plan ever (the offer helped win it).
   */
  /** The offer row itself, or null — no permission or validity checks. */
  async findRaw(id: string): Promise<PromotionEntity | null> {
    return this.promoRepo.findOne({ where: { id } });
  }

  async recordRedemption(r: {
    promotionId: string | null; bankId: string; branchId?: string | null; kind: 'BANK' | 'BRANCH';
    newCustomer: boolean; discountPerBill: number; billingCycle?: string | null; userId?: string | null;
    /** SUBSCRIBE (sign-up / plan change), RENEWAL (picked at a bill), APPLIED (added later by hand). */
    source?: 'SUBSCRIBE' | 'RENEWAL' | 'APPLIED'; reason?: string | null;
  }): Promise<void> {
    if (!r.promotionId) return;
    await this.dataSource.query(
      `INSERT INTO promotion_redemptions ("promotionId", "bankId", "branchId", kind, "newCustomer", "discountPerBill", "billingCycle", "redeemedById", source, reason)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [r.promotionId, r.bankId, r.branchId ?? null, r.kind, r.newCustomer, r.discountPerBill || 0, r.billingCycle ?? null, r.userId ?? null,
       r.source ?? 'SUBSCRIBE', r.reason ?? null],
    );
    this.logger.log(`[PROMOTION_USED]: ${r.promotionId} by bank ${r.bankId}${r.branchId ? ' branch ' + r.branchId : ''}`);
  }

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
  /**
   * Offer dates are whole days in India time: an offer starts at the first
   * moment of its start date and runs to the last moment of its end date, so
   * "valid until 31 March" includes all of 31 March. A full timestamp is kept as is.
   */
  static dayStart(v: string | Date): Date {
    return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00.000+05:30`) : new Date(v);
  }
  static dayEnd(v: string | Date): Date {
    return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T23:59:59.999+05:30`) : new Date(v);
  }

  private assertValidWindow(
    validFrom?: string | Date | null,
    validUntil?: string | Date | null,
    endChanged = true,
    windowChanged = true,
  ) {
    if (!validFrom || !validUntil) return; // update() with neither field touched — nothing to re-check
    const from = PromotionsService.dayStart(validFrom), until = PromotionsService.dayEnd(validUntil);
    if (from > until) {
      throw new CodedBadRequestException('PROMOTIONS.VALID_UNTIL_BEFORE_FROM', 'The end date must be on or after the start date.');
    }
    // A new or changed end date can't already be over: switch the offer off instead.
    if (endChanged && until.getTime() < Date.now()) {
      throw new CodedBadRequestException('PROMOTIONS.END_IN_PAST', 'The end date has already passed. Pick today or a later date.');
    }
    if (windowChanged && until.getTime() - from.getTime() > 5 * 366 * 86400000) {
      throw new CodedBadRequestException('PROMOTIONS.WINDOW_TOO_LONG', 'An offer can run for at most 5 years.');
    }
  }

  async findAll(activeOnly = false) {
    const where = activeOnly ? { isActive: true } : {};
    const promotions = await this.promoRepo.find({
      where,
      order: { createdAt: 'DESC' },
    });
    // Names of the banks an offer is for, so the screen can list them.
    const ids = [...new Set(promotions.flatMap((p) => (p.audience === 'SELECTED' ? p.bankIds ?? [] : [])))];
    const names = new Map<string, string>(
      ids.length
        ? (await this.dataSource.query(`SELECT id, name FROM banks WHERE id = ANY($1::uuid[])`, [ids])).map((r: any) => [r.id, r.name])
        : [],
    );
    const data = promotions.map((p) => ({
      ...p,
      banks: p.audience === 'SELECTED' ? (p.bankIds ?? []).map((id) => ({ id, name: names.get(id) ?? '—' })) : [],
    }));
    return { success: true, data };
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
      await this.assertAudience(dto.audience, dto.bankIds);

      const promo = this.promoRepo.create({
        ...dto,
        code,
        applicableBillingCycles: dto.applicableBillingCycles ?? null,
        autoApply: dto.autoApply ?? false,
        forExisting: (dto.autoApply ?? false) && (dto.forExisting ?? false),
        audience: dto.audience ?? 'ALL',
        bankIds: dto.audience === 'SELECTED' ? [...new Set(dto.bankIds ?? [])] : null,
        maxRedemptions: dto.maxRedemptions ?? null,
        durationCycles: dto.durationCycles ?? null,
        validFrom: dto.validFrom ? PromotionsService.dayStart(dto.validFrom) : null,
        validUntil: dto.validUntil ? PromotionsService.dayEnd(dto.validUntil) : null,
        isActive: true,
        createdBy: requesterId,
        updatedBy: requesterId,
      });
      const saved = await this.promoRepo.save(promo);

      this.logger.log(`[PROMOTION_CREATED]: ${saved.code} by ${requesterId}`);
      return {
        success: true,
        ...codedMessage('PROMOTIONS.CREATED', `Offer '${saved.name}' created.`, { name: saved.name }),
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
        dto.validUntil !== undefined && PromotionsService.dayEnd(dto.validUntil).getTime() !== new Date(promo.validUntil as any).getTime(),
        (dto.validUntil !== undefined && PromotionsService.dayEnd(dto.validUntil).getTime() !== new Date(promo.validUntil as any).getTime())
          || (dto.validFrom !== undefined && PromotionsService.dayStart(dto.validFrom).getTime() !== new Date(promo.validFrom as any).getTime()),
      );
      const audience = dto.audience ?? promo.audience;
      await this.assertAudience(audience, dto.bankIds !== undefined ? dto.bankIds : promo.bankIds);
      if (dto.maxRedemptions !== undefined && dto.maxRedemptions !== null) {
        const used = await this.usesOf(promo.id);
        if (dto.maxRedemptions < used) {
          throw new CodedBadRequestException('PROMOTIONS.LIMIT_BELOW_USED',
            `This offer has already been used ${used} times, so uses allowed cannot be less than ${used}.`, { used });
        }
      }
      if (audience === 'ALL') dto.bankIds = null;
      // Reaching existing branches only makes sense for offers that apply on their own.
      if ((dto.autoApply ?? promo.autoApply) === false) dto.forExisting = false;

      const merged = this.promoRepo.merge(promo, {
        ...dto,
        ...(dto.validFrom !== undefined
          ? { validFrom: dto.validFrom ? PromotionsService.dayStart(dto.validFrom) : null }
          : {}),
        ...(dto.validUntil !== undefined
          ? { validUntil: dto.validUntil ? PromotionsService.dayEnd(dto.validUntil) : null }
          : {}),
        updatedBy: requesterId,
      });
      const saved = await this.promoRepo.save(merged);

      return {
        success: true,
        ...codedMessage('PROMOTIONS.UPDATED', `Offer '${saved.name}' updated. Branches that already took it keep the discount they got.`, { name: saved.name }),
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
        `Offer '${saved.name}' is now switched ${isActive ? 'on' : 'off'}.`,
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
    bankId?: string | null,
    opts: { branchId?: string | null; currentPromotionId?: string | null; renewalOnly?: boolean } = {},
  ): Promise<PromotionEntity | null> {
    const now = new Date();
    // One use per branch (or per bank, for bank-level plans): an offer that
    // ran out for this subscriber can't be taken again. The offer it is on
    // right now is not "taken before".
    const tookBefore = async (p: PromotionEntity) => {
      if (!bankId || p.id === opts.currentPromotionId) return false;
      const rows = await this.dataSource.query(
        `SELECT 1 FROM promotion_redemptions WHERE "promotionId" = $1 AND "bankId" = $2
           AND "branchId" IS NOT DISTINCT FROM $3 LIMIT 1`, [p.id, bankId, opts.branchId ?? null]);
      return rows.length > 0;
    };
    const forThisBank = (p: PromotionEntity) =>
      p.audience !== 'SELECTED' || (!!bankId && (p.bankIds ?? []).includes(bankId));
    const isEligible = (p: PromotionEntity) =>
      p.isActive &&
      (!p.validFrom || p.validFrom <= now) &&
      (!p.validUntil || p.validUntil >= now) &&
      (!p.applicableBillingCycles ||
        p.applicableBillingCycles.includes(billingCycle)) &&
      forThisBank(p);
    const hasUsesLeft = async (p: PromotionEntity) =>
      p.maxRedemptions === null || p.maxRedemptions === undefined || (await this.usesOf(p.id)) < p.maxRedemptions;

    if (code) {
      const promo = await this.promoRepo.findOne({
        where: { code: code.toUpperCase() },
      });
      if (!promo || !isEligible(promo)) {
        throw new CodedBadRequestException(
          'PROMOTIONS.CODE_NOT_VALID',
          `Offer code '${code}' is not valid for this bank and billing frequency right now.`,
          { code },
        );
      }
      if (await tookBefore(promo)) {
        throw new CodedBadRequestException('PROMOTIONS.ALREADY_USED', `Offer code '${code}' was already used here once and can't be used again.`, { code });
      }
      if (promo.id !== opts.currentPromotionId && !(await hasUsesLeft(promo))) {
        throw new CodedBadRequestException('PROMOTIONS.USED_UP', `Offer code '${code}' has been used as many times as allowed.`, { code });
      }
      return promo;
    }

    const autoApplyCandidates = await this.promoRepo.find({
      where: { isActive: true, autoApply: true, ...(opts.renewalOnly ? { forExisting: true } : {}) },
    });
    const candidates: PromotionEntity[] = [];
    for (const p of autoApplyCandidates.filter(isEligible)) {
      if ((await hasUsesLeft(p)) && !(await tookBefore(p))) candidates.push(p);
    }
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

  /**
   * Offers dashboard: per offer, how often it was used, how many new
   * branches and banks it helped win, the discount given and the money
   * billed and collected on discounted bills; plus totals and 12 months of
   * uses. Money figures — the route is for the billing team and owner.
   */
  async stats() {
    const q = (sql: string, params: any[] = []) => this.dataSource.query(sql, params);
    const [uses, active, bills, trend] = await Promise.all([
      q(`SELECT "promotionId" AS id, COUNT(*)::int AS uses, COUNT(DISTINCT "bankId")::int AS banks,
                COUNT(*) FILTER (WHERE "newCustomer" AND kind = 'BRANCH')::int AS "newBranches",
                COUNT(*) FILTER (WHERE "newCustomer" AND kind = 'BANK')::int AS "newBankPlans",
                COUNT(DISTINCT "bankId") FILTER (WHERE "newCustomer")::int AS "banksWon",
                MAX("redeemedAt") AS "lastUsedAt"
           FROM promotion_redemptions GROUP BY "promotionId"`),
      q(`SELECT "promotionId" AS id, COUNT(*)::int AS n FROM (
           SELECT "promotionId" FROM bank_subscriptions WHERE "promotionId" IS NOT NULL
           UNION ALL SELECT "promotionId" FROM branch_subscriptions WHERE "promotionId" IS NOT NULL) x GROUP BY "promotionId"`),
      q(`SELECT "promotionId" AS id, COUNT(*)::int AS bills,
                COALESCE(SUM("discountAmount"), 0)::numeric AS discount,
                COALESCE(SUM("totalAmount"), 0)::numeric AS billed,
                COALESCE(SUM("amountPaid"), 0)::numeric AS collected
           FROM subscription_bills WHERE "promotionId" IS NOT NULL AND deleted_at IS NULL GROUP BY "promotionId"`),
      q(`SELECT to_char(date_trunc('month', "redeemedAt"), 'YYYY-MM') AS month, COUNT(*)::int AS uses,
                COUNT(*) FILTER (WHERE "newCustomer")::int AS "newCustomers"
           FROM promotion_redemptions WHERE "redeemedAt" >= date_trunc('month', now()) - interval '11 months'
          GROUP BY 1 ORDER BY 1`),
    ]);
    const by = (rows: any[]) => new Map(rows.map((r: any) => [r.id, r]));
    const U = by(uses), A = by(active), B = by(bills);
    const promos = await this.promoRepo.find({ order: { createdAt: 'DESC' } });
    const now = new Date();
    const r2 = (n: any) => Math.round(Number(n || 0) * 100) / 100;
    const offers = promos.map((p) => {
      const u: any = U.get(p.id) ?? {}, b: any = B.get(p.id) ?? {};
      const live = p.isActive && (!p.validFrom || p.validFrom <= now) && (!p.validUntil || p.validUntil >= now);
      const used = u.uses ?? 0;
      return {
        id: p.id, code: p.code, name: p.name, audience: p.audience ?? 'ALL',
        state: !p.isActive ? 'OFF' : p.validFrom && p.validFrom > now ? 'UPCOMING' : !live ? 'ENDED'
          : p.maxRedemptions != null && used >= p.maxRedemptions ? 'USED_UP' : 'LIVE',
        uses: used, usesLeft: p.maxRedemptions != null ? Math.max(0, p.maxRedemptions - used) : null,
        banks: u.banks ?? 0, newBranches: u.newBranches ?? 0, banksWon: u.banksWon ?? 0,
        onOfferNow: (A.get(p.id) as any)?.n ?? 0, lastUsedAt: u.lastUsedAt ?? null,
        bills: b.bills ?? 0, discountGiven: r2(b.discount), billed: r2(b.billed), collected: r2(b.collected),
      };
    });
    const sum = (k: string) => offers.reduce((a, o: any) => a + (o[k] || 0), 0);
    // Last 12 months, every month present (0 when quiet).
    const months: { month: string; uses: number; newCustomers: number }[] = [];
    const t = new Map(trend.map((r: any) => [r.month, r]));
    for (let k = 11; k >= 0; k--) {
      const d = new Date(now.getFullYear(), now.getMonth() - k, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const r: any = t.get(key);
      months.push({ month: key, uses: r?.uses ?? 0, newCustomers: r?.newCustomers ?? 0 });
    }
    return {
      success: true,
      data: {
        totals: {
          offers: offers.length, live: offers.filter((o) => o.state === 'LIVE').length,
          uses: sum('uses'), newBranches: sum('newBranches'), onOfferNow: sum('onOfferNow'),
          banksReached: (await q(`SELECT COUNT(DISTINCT "bankId")::int AS n FROM promotion_redemptions`))[0].n,
          discountGiven: r2(sum('discountGiven')), billed: r2(sum('billed')), collected: r2(sum('collected')),
        },
        offers, trend: months,
      },
    };
  }

  /**
   * Offers a bank can use now: offers made for it, and offers that apply on
   * their own. Shown to the bank (code included) so it can pick one when it
   * opens a branch or changes a plan.
   */
  async forBank(bankId: string) {
    const now = new Date();
    const rows = await this.promoRepo.find({ where: { isActive: true }, order: { validUntil: 'ASC' } });
    const out: any[] = [];
    for (const p of rows) {
      if (p.validFrom && p.validFrom > now) continue;
      if (p.validUntil && p.validUntil < now) continue;
      const mine = p.audience === 'SELECTED' && (p.bankIds ?? []).includes(bankId);
      // Offers for chosen banks only reach those banks; every other live offer (code or automatic) is listed for all.
      if (p.audience === 'SELECTED' && !mine) continue;
      if (p.maxRedemptions != null && (await this.usesOf(p.id)) >= p.maxRedemptions) continue;
      out.push({
        id: p.id, code: p.code, name: p.name, description: p.description, discountType: p.discountType,
        discountValue: Number(p.discountValue), applicableBillingCycles: p.applicableBillingCycles,
        durationCycles: p.durationCycles, validUntil: p.validUntil, forYou: mine, appliesOnItsOwn: p.autoApply,
      });
    }
    out.sort((x, y) => Number(y.forYou) - Number(x.forYou));
    return { success: true, data: out };
  }
}
