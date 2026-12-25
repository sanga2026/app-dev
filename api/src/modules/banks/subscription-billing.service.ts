import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, Repository } from 'typeorm';
import {
  SubscriptionBillEntity,
  SubscriptionBillLine,
  SubscriptionBillStatus,
} from './entities/subscription-bill.entity';
import {
  SubscriptionPaymentEntity,
  SubscriptionPaymentType,
} from './entities/subscription-payment.entity';
import { BankSubscriptionEntity, PendingCharge, BillingCycle } from './entities/bank-subscription.entity';
import { BranchSubscriptionEntity } from '../branches/entities/branch-subscription.entity';
import { UsageLogEntity } from './entities/usage-log.entity';
import { BankEntity } from './entities/bank.entity';
import { BranchEntity } from '../branches/entities/branch.entity';
import { UserEntity } from '../users/entities/user.entity';
import { CodedConflictException } from '../../common/utils/coded-exception.util';
import { cycleBaseOf, PLAN_CYCLE_MONTHS } from './plan-terms.util';
import { billPayBy } from './pay-by.util';
import { classifyAction } from './constants/api-call-tiers.constant';
import { PromotionsService } from './promotion.service';
import { PromotionDiscountType } from './entities/promotion.entity';

export const CYCLE_MONTHS: Record<string, number> = {
  [BillingCycle.MONTHLY]: 1,
  [BillingCycle.QUARTERLY]: 3,
  [BillingCycle.HALF_YEARLY]: 6,
  [BillingCycle.ANNUAL]: 12,
};

const r2 = (n: number) => Math.round(Number(n) * 100) / 100;
/** A monthly free allowance for `months` (whole units; the unlimited cap stays unlimited). */
const allow = (perMonth: number | null | undefined, months: number) => {
  const m = Number(perMonth ?? 0);
  return m >= 999_999_999 ? m : Math.floor(m * months);
};

/** A 'YYYY-MM-DD' date column as local midnight. */
export function localDay(d: string | Date): Date {
  if (d instanceof Date) return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const [y, m, day] = String(d).slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, day);
}

/** True when a live branch's onboarding deposit is unpaid and its pay-by
 * date has passed (the reminder job then stops the branch after the grace
 * days, and paying a bill alone does not start it again). */
export function branchDepositOverdue(
  sub: { onboardingFee?: number | string | null; initialDepositCollectedAt?: Date | null; depositDueDate?: string | null },
  now: Date,
): boolean {
  const fee = sub.onboardingFee == null ? 0 : Number(sub.onboardingFee);
  if (!(fee > 0) || sub.initialDepositCollectedAt || !sub.depositDueDate) return false;
  return localDay(now).getTime() > localDay(sub.depositDueDate).getTime();
}

export function addMonths(d: Date, months: number): Date {
  const x = new Date(d);
  x.setMonth(x.getMonth() + months);
  return x;
}

export type SubscriptionRef =
  | { kind: 'BANK'; sub: BankSubscriptionEntity }
  | { kind: 'BRANCH'; sub: BranchSubscriptionEntity };

export interface PeriodUsage {
  branches: number;
  /** When each live branch was opened, oldest first (extra branches are billed from that day). */
  branchStarts?: { name: string; at: Date }[];
  /** Active head-office users, and active users in each branch. */
  bankUsers?: number;
  usersPerBranch?: number[];
  users: number;
  reads: number;
  writes: number;
  workflowActions: number;
  /** Messages sent (SMS counted in parts — each part is charged). */
  sms: number;
  whatsapp: number;
  emails: number;
}

export interface SettleResult {
  /** Cycles closed (bill fully paid) by this settlement. */
  advanced: number;
  reactivated: boolean;
  /** Unpaid total across the subscription's bills afterwards. */
  outstanding: number;
  /** Money received but not yet allocated to any bill (an advance). */
  credit: number;
}

/**
 * Bills and payment allocation for bank and branch subscriptions.
 *
 * The rule, for every plan type:
 *  - FIXED (tiered / custom) plans bill the plan price for the period, plus
 *    any branch/user/usage beyond what the plan includes;
 *  - PAY AS YOU GO bills the usage actually logged in the period at the
 *    plan's unit prices (its base price is zero);
 *  - a branch subscription bills its base price for the period.
 * A bill is raised when its period ends (the reminder job does this), or
 * early when money arrives for a period still running. Payments are
 * allocated to the oldest unpaid bills first; whatever is left is held as
 * an advance and applied to the next bill. A cycle only moves forward —
 * and a non-payment suspension only lifts — once its bill is fully paid.
 */
@Injectable()
export class SubscriptionBillingService {
  private readonly logger = new Logger(SubscriptionBillingService.name);

  constructor(
    @InjectRepository(SubscriptionBillEntity) private readonly billRepo: Repository<SubscriptionBillEntity>,
    @InjectRepository(SubscriptionPaymentEntity) private readonly paymentRepo: Repository<SubscriptionPaymentEntity>,
    @InjectRepository(BankSubscriptionEntity) private readonly bankSubRepo: Repository<BankSubscriptionEntity>,
    @InjectRepository(BranchSubscriptionEntity) private readonly branchSubRepo: Repository<BranchSubscriptionEntity>,
    @InjectRepository(UsageLogEntity) private readonly usageRepo: Repository<UsageLogEntity>,
    @InjectRepository(BankEntity) private readonly bankRepo: Repository<BankEntity>,
    @InjectRepository(BranchEntity) private readonly branchRepo: Repository<BranchEntity>,
    @InjectRepository(UserEntity) private readonly userRepo: Repository<UserEntity>,
    private readonly dataSource: DataSource,
    private readonly promotions: PromotionsService,
  ) {}

  // ── Usage and price ─────────────────────────────────────────────────────

  /** Metered calls in [from, to), plus today's branch and user counts. */
  async usageBetween(bankId: string, from: Date, to: Date): Promise<PeriodUsage> {
    const [branchRows, userRows, rows] = await Promise.all([
      this.branchRepo.find({ where: { bankId }, select: ['id', 'name', 'createdAt'], order: { createdAt: 'ASC' } }),
      this.userRepo.find({ where: { bankId, isActive: true }, select: ['id', 'branchId'] }),
      this.usageRepo
        .createQueryBuilder('u')
        .select('u.action', 'action')
        .addSelect('COUNT(*)', 'count')
        .where('u.bankId = :bankId', { bankId })
        .andWhere('u.createdAt >= :from AND u.createdAt < :to', { from, to })
        .groupBy('u.action')
        .getRawMany<{ action: string; count: string }>(),
    ]);
    const t = { READ: 0, WRITE: 0, WORKFLOW: 0 } as Record<string, number>;
    for (const r of rows) t[classifyAction(r.action)] += Number(r.count);
    const msgs: { channel: string; n: string }[] = await this.dataSource.query(
      `SELECT channel, COALESCE(SUM(CASE WHEN channel = 'SMS' THEN parts ELSE 1 END), 0) AS n
         FROM message_log WHERE "bankId" = $1 AND status = 'SENT' AND created_at >= $2 AND created_at < $3
        GROUP BY channel`,
      [bankId, from, to],
    ).catch(() => []);
    const m = (ch: string) => Number(msgs.find((x) => x.channel === ch)?.n ?? 0);
    const branches = branchRows.length;
    const users = userRows.length;
    const bankUsers = userRows.filter((u) => !u.branchId).length;
    const per = new Map<string, number>();
    for (const u of userRows) if (u.branchId) per.set(u.branchId, (per.get(u.branchId) ?? 0) + 1);
    // Every live branch, with 0 for a branch that has no users yet.
    const usersPerBranch = branchRows.map((b) => per.get(b.id) ?? 0);
    const branchStarts = branchRows.map((b) => ({ name: b.name, at: new Date(b.createdAt) }));
    return { branches, branchStarts, users, bankUsers, usersPerBranch, reads: t.READ, writes: t.WRITE, workflowActions: t.WORKFLOW, sms: m('SMS'), whatsapp: m('WHATSAPP'), emails: m('EMAIL') };
  }

  /**
   * The priced lines for one period. Usage allowances are per month, so a
   * quarter includes three months' worth; branches and users are counts at
   * the time of billing, charged once per period.
   */
  /**
   * `share` is the part of the period being billed: 1 for a whole period,
   * less when the bank switches plan part-way (closePeriodNow). The plan fee,
   * the discount and the free allowances all shrink by the same share; usage
   * is what was actually used.
   */
  priceBank(sub: BankSubscriptionEntity, usage: PeriodUsage, share = 1, oneTime: PendingCharge[] = [], period?: { start: Date; end: Date }) {
    const f = Math.min(1, Math.max(0, share));
    const fullMonths = CYCLE_MONTHS[sub.billingCycle] ?? 1;
    const months = f === 1 ? fullMonths : Math.round(fullMonths * f * 100) / 100;
    const lines: SubscriptionBillLine[] = [];
    const base = r2(cycleBaseOf(sub) * f);
    lines.push({ code: f === 1 ? 'BASE' : 'BASE_PART', quantity: months, included: 0, chargeable: months, unitPrice: r2(cycleBaseOf(sub) / fullMonths), amount: base });
    const discount = r2(Math.min((Number(sub.promotionDiscountAmount) || 0) * f, base));
    if (discount > 0) lines.push({ code: 'DISCOUNT', quantity: 1, included: 0, chargeable: 1, unitPrice: -discount, amount: -discount });
    const meter = (code: string, used: number, included: number, price: number) => {
      const chargeable = Math.max(0, used - included);
      const amount = r2(chargeable * Number(price));
      lines.push({ code, quantity: used, included, chargeable, unitPrice: Number(price), amount });
      return amount;
    };
    // Branches and users above the plan are priced per month, so a longer
    // period charges them for every month in it.
    const perMonth = (code: string, used: number, included: number, price: number) => {
      const chargeable = Math.max(0, used - included);
      const amount = r2(chargeable * Number(price) * months);
      lines.push({ code, quantity: used, included, chargeable, unitPrice: Number(price), amount, months });
      return amount;
    };
    // Extra branches are billed from the day each one opened: a branch
    // opened part-way through the period pays only for its days, then
    // renews with the bank's plan on the same due date.
    const extraBranches = () => {
      const included = Number(sub.includedBranches);
      const price = Number(sub.overagePricePerBranch);
      const starts = usage.branchStarts;
      if (!period || !starts || starts.length !== usage.branches) return perMonth('BRANCHES', usage.branches, included, price);
      const start = period.start.getTime();
      const fullSpan = period.end.getTime() - start;
      const billedEnd = start + fullSpan * f;
      const extras = starts.slice(Math.max(0, included));
      let branchMonths = 0;
      const partial: string[] = [];
      for (const b of extras) {
        const from = Math.max(start, b.at.getTime());
        const frac = fullSpan > 0 ? Math.max(0, Math.min(billedEnd, period.end.getTime()) - from) / fullSpan : 0;
        branchMonths += frac * fullMonths;
        if (b.at.getTime() > start) partial.push(`${b.name} ${Math.round(Math.max(0, billedEnd - from) / 86_400_000)}/${Math.round(fullSpan / 86_400_000)}d`);
      }
      const amount = r2(branchMonths * price);
      lines.push({ code: 'BRANCHES', quantity: usage.branches, included, chargeable: extras.length, unitPrice: price, amount, months,
        ...(partial.length ? { note: partial.join(', ') } : {}) });
      return amount;
    };
    // Users: by level when the plan gives each branch its own users (head
    // office against "bank-level users included", each branch against
    // "users per branch"); otherwise one pool against "users included".
    const extraUsers = () => {
      const price = Number(sub.overagePricePerUser);
      const perBranch = sub.includedUsersPerBranch;
      if (perBranch === null || perBranch === undefined || usage.bankUsers === undefined || !usage.usersPerBranch) {
        return perMonth('USERS', usage.users, Number(sub.includedUsers), price);
      }
      const extraBank = Math.max(0, usage.bankUsers - Number(sub.includedUsers));
      const extraBranch = usage.usersPerBranch.reduce((a, n) => a + Math.max(0, n - Number(perBranch)), 0);
      const chargeable = extraBank + extraBranch;
      const amount = r2(chargeable * price * months);
      lines.push({ code: 'USERS', quantity: usage.users, included: Number(sub.includedUsers) + Number(perBranch) * usage.usersPerBranch.length,
        chargeable, unitPrice: price, amount, months,
        note: `head office ${usage.bankUsers}/${Number(sub.includedUsers)}, ${usage.usersPerBranch.length} branch(es) × ${Number(perBranch)}` });
      return amount;
    };
    const oneTimeTotal = oneTime.reduce((t, c) => {
      const amount = r2(Number(c.amount) || 0);
      if (amount > 0) lines.push({ code: c.code, quantity: 1, included: 0, chargeable: 1, unitPrice: amount, amount, note: c.branchName });
      return t + amount;
    }, 0);
    const overage =
      oneTimeTotal +
      extraBranches() +
      extraUsers() +
      meter('READS', usage.reads, allow(sub.includedReadsPerMonth, months), Number(sub.overagePricePerRead)) +
      meter('WRITES', usage.writes, allow(sub.includedWritesPerMonth, months), Number(sub.overagePricePerWrite)) +
      meter('WORKFLOW', usage.workflowActions, allow(sub.includedWorkflowActionsPerMonth, months), Number(sub.overagePricePerWorkflowAction)) +
      // Messages: a line only when the plan prices them (most plans include email free).
      (Number(sub.pricePerSms) > 0 || usage.sms ? meter('SMS', usage.sms ?? 0, allow(sub.includedSmsPerMonth, months), Number(sub.pricePerSms ?? 0)) : 0) +
      (Number(sub.pricePerWhatsapp) > 0 || usage.whatsapp ? meter('WHATSAPP', usage.whatsapp ?? 0, allow(sub.includedWhatsappPerMonth, months), Number(sub.pricePerWhatsapp ?? 0)) : 0) +
      (Number(sub.pricePerEmail) > 0 ? meter('EMAILS', usage.emails ?? 0, allow(sub.includedEmailsPerMonth, months), Number(sub.pricePerEmail ?? 0)) : 0);
    return { lines, base, discount, overage: r2(overage), total: r2(base - discount + overage) };
  }

  /** One-time charges waiting for this subscription's next bill (read fresh). */
  async pendingChargesOf(subId: string): Promise<PendingCharge[]> {
    const [row] = await this.dataSource.query(`SELECT "pendingCharges" FROM bank_subscriptions WHERE id = $1`, [subId]);
    return Array.isArray(row?.pendingCharges) ? row.pendingCharges : [];
  }

  /** Take billed one-time charges off the waiting list; later ones stay. */
  async clearPendingCharges(subId: string, billed: PendingCharge[]) {
    const keys = billed.map((c) => `${c.code}:${c.branchId}:${c.at}`);
    await this.dataSource.query(
      `UPDATE bank_subscriptions SET "pendingCharges" = (
         SELECT jsonb_agg(e) FROM jsonb_array_elements(COALESCE("pendingCharges", '[]'::jsonb)) e
          WHERE NOT ((e->>'code') || ':' || (e->>'branchId') || ':' || (e->>'at') = ANY($2::text[])))
        WHERE id = $1`, [subId, keys]);
  }

  /** Add a one-time charge (e.g. a new branch's setup fee) to the next bill. */
  async addPendingCharge(subId: string, charge: PendingCharge) {
    await this.dataSource.query(
      `UPDATE bank_subscriptions SET "pendingCharges" = COALESCE("pendingCharges", '[]'::jsonb) || $2::jsonb WHERE id = $1`,
      [subId, JSON.stringify([charge])]);
  }

  /**
   * A branch's bill for one period (docs/plans.md): the plan fee for its
   * frequency, users above what the plan includes per branch (per month),
   * and the messages this branch sent above the plan's free allowance.
   * `usage` is null for a branch from before plans were per branch.
   */
  priceBranch(sub: BranchSubscriptionEntity, usage: { users: number; sms: number; whatsapp: number; emails: number } | null = null) {
    const months = CYCLE_MONTHS[sub.billingCycle] ?? 1;
    const base = cycleBaseOf(sub as any);
    const discount = r2(Math.min(Number(sub.promotionDiscountAmount) || 0, base));
    const lines: SubscriptionBillLine[] = [
      { code: 'BASE', quantity: months, included: 0, chargeable: months, unitPrice: r2(base / months), amount: base },
    ];
    if (discount > 0) lines.push({ code: 'DISCOUNT', quantity: 1, included: 0, chargeable: 1, unitPrice: -discount, amount: -discount });
    let overage = 0;
    if (usage) {
      const included = sub.includedUsersPerBranch;
      const userPrice = Number(sub.overagePricePerUser) || 0;
      if (included !== null && included !== undefined) {
        const chargeable = Math.max(0, usage.users - Number(included));
        const amount = r2(chargeable * userPrice * months);
        lines.push({ code: 'USERS', quantity: usage.users, included: Number(included), chargeable, unitPrice: userPrice, amount, months });
        overage += amount;
      }
      const meter = (code: string, used: number, inc: number, price: number) => {
        const chargeable = Math.max(0, used - inc);
        const amount = r2(chargeable * price);
        lines.push({ code, quantity: used, included: inc, chargeable, unitPrice: price, amount });
        return amount;
      };
      if (Number(sub.pricePerSms) > 0 || usage.sms) overage += meter('SMS', usage.sms, allow(sub.includedSmsPerMonth, months), Number(sub.pricePerSms) || 0);
      if (Number(sub.pricePerWhatsapp) > 0 || usage.whatsapp) overage += meter('WHATSAPP', usage.whatsapp, allow(sub.includedWhatsappPerMonth, months), Number(sub.pricePerWhatsapp) || 0);
      if (Number(sub.pricePerEmail) > 0) overage += meter('EMAILS', usage.emails, allow(sub.includedEmailsPerMonth, months), Number(sub.pricePerEmail) || 0);
    }
    return { lines, base, discount, overage: r2(overage), total: r2(base - discount + overage) };
  }

  /** One branch's users today and the messages it sent in [from, to). */
  async branchUsageBetween(bankId: string, branchId: string, from: Date, to: Date) {
    const users = await this.userRepo.count({ where: { bankId, branchId, isActive: true } });
    const msgs: { channel: string; n: string }[] = await this.dataSource.query(
      `SELECT channel, COALESCE(SUM(CASE WHEN channel = 'SMS' THEN parts ELSE 1 END), 0) AS n
         FROM message_log WHERE "bankId" = $1 AND "branchId" = $2 AND status = 'SENT' AND created_at >= $3 AND created_at < $4
        GROUP BY channel`, [bankId, branchId, from, to]);
    const m = (ch: string) => Number(msgs.find((x) => x.channel === ch)?.n ?? 0);
    return { users, sms: m('SMS'), whatsapp: m('WHATSAPP'), emails: m('EMAIL') };
  }

  // ── Bills ───────────────────────────────────────────────────────────────

  private scopeOf(ref: SubscriptionRef) {
    return ref.kind === 'BANK'
      ? { bankId: ref.sub.bankId, branchId: null as string | null }
      : { bankId: ref.sub.bankId, branchId: ref.sub.branchId };
  }

  private whereScope(bankId: string, branchId: string | null) {
    return branchId ? { bankId, branchId } : { bankId, branchId: IsNull() };
  }

  /** BILL-2026-000123 — the highest number so far plus one, under a lock. */
  private async nextBillNumber(): Promise<string> {
    const year = new Date().getFullYear();
    const prefix = `BILL-${year}-`;
    await this.dataSource.query(`SELECT pg_advisory_xact_lock(hashtext('subscription_bills_number'))`);
    // Bill numbers are unique across all banks, but a bank admin's request
    // only sees its own bank's bills (row-level security). Read the highest
    // number with platform scope for this one query, then put the request's
    // own scope back, so a bank-side plan switch can't reuse a number.
    const [prev] = await this.dataSource.query(`SELECT current_setting('app.platform_scope', true) AS ps`);
    await this.dataSource.query(`SELECT set_config('app.platform_scope', 'on', true)`);
    let row: { n: number } | undefined;
    try {
      [row] = await this.dataSource.query(
        `SELECT COALESCE(MAX(CAST(SUBSTRING("billNumber" FROM ${prefix.length + 1}) AS INTEGER)), 0) AS n
           FROM subscription_bills WHERE "billNumber" LIKE $1`,
        [prefix + '%'],
      );
    } finally {
      await this.dataSource.query(`SELECT set_config('app.platform_scope', $1, true)`, [prev?.ps ?? '']);
    }
    return prefix + String(Number(row?.n ?? 0) + 1).padStart(6, '0');
  }

  /**
   * The bill for the subscription's CURRENT period (the one ending on
   * nextBillingDate), raised if it does not exist yet. `early` raises it
   * before the period ends — usage is then counted up to now, and the next
   * bill picks up from there.
   */
  /**
   * One more bill has had the offer's discount. When the offer's agreed
   * number of bills is used up, the discount ends and the next bill is at
   * the full price. Changes the in-memory subscription too, so a later save
   * of it keeps the count.
   */
  private async countDownOffer(ref: SubscriptionRef): Promise<void> {
    const sub = ref.sub as any;
    if (sub.promotionCyclesLeft === null || sub.promotionCyclesLeft === undefined) return;
    const left = Math.max(0, Number(sub.promotionCyclesLeft) - 1);
    const table = ref.kind === 'BANK' ? 'bank_subscriptions' : 'branch_subscriptions';
    if (left > 0) {
      sub.promotionCyclesLeft = left;
      await this.dataSource.query(`UPDATE ${table} SET "promotionCyclesLeft" = $2 WHERE id = $1`, [sub.id, left]);
      return;
    }
    this.logger.log(`[OFFER_ENDED] ${sub.promotionCode} for ${ref.kind.toLowerCase()} ${ref.kind === 'BANK' ? sub.bankId : sub.branchId}: its bills are used up.`);
    Object.assign(sub, { promotionId: null, promotionCode: null, promotionName: null, promotionDiscountAmount: 0, promotionCyclesLeft: null });
    await this.dataSource.query(
      `UPDATE ${table} SET "promotionId" = NULL, "promotionCode" = NULL, "promotionName" = NULL,
         "promotionDiscountAmount" = 0, "promotionCyclesLeft" = NULL WHERE id = $1`, [sub.id]);
  }

  /**
   * At a bill, a subscriber with no offer picks up the best offer that
   * applies on its own AND is set to reach existing branches — one it has
   * never had before. Offers without that setting only reach sign-ups and
   * plan changes. See docs/offers.md.
   */
  private async pickRenewalOffer(ref: SubscriptionRef, bankId: string, branchId: string | null): Promise<void> {
    const sub = ref.sub as any;
    if (sub.promotionId) return;
    try {
      const base = cycleBaseOf({ basePriceMonthly: Number(sub.basePriceMonthly) || 0, cyclePrice: sub.cyclePrice ?? null, billingCycle: sub.billingCycle });
      if (base <= 0) return;
      const p = await this.promotions.resolveForSubscribe(sub.billingCycle, base, null, bankId, { branchId, renewalOnly: true });
      if (!p) return;
      const raw = p.discountType === PromotionDiscountType.PERCENTAGE ? base * (Number(p.discountValue) / 100) : Number(p.discountValue);
      const amount = Math.round(Math.min(raw, base) * 100) / 100;
      Object.assign(sub, {
        promotionId: p.id, promotionCode: p.code, promotionName: p.name,
        promotionDiscountAmount: amount, promotionCyclesLeft: p.durationCycles ?? null,
      });
      const table = ref.kind === 'BANK' ? 'bank_subscriptions' : 'branch_subscriptions';
      await this.dataSource.query(
        `UPDATE ${table} SET "promotionId" = $2, "promotionCode" = $3, "promotionName" = $4,
           "promotionDiscountAmount" = $5, "promotionCyclesLeft" = $6 WHERE id = $1`,
        [sub.id, p.id, p.code, p.name, amount, p.durationCycles ?? null]);
      await this.promotions.recordRedemption({
        promotionId: p.id, bankId, branchId, kind: ref.kind, newCustomer: false,
        discountPerBill: amount, billingCycle: sub.billingCycle, source: 'RENEWAL',
      });
      this.logger.log(`[OFFER_AT_RENEWAL] ${p.code} for ${ref.kind.toLowerCase()} ${branchId ?? bankId}: ₹${amount} off.`);
    } catch (e: any) {
      // An offer must never stop a bill from being raised.
      this.logger.warn(`[OFFER_AT_RENEWAL_SKIPPED] ${branchId ?? bankId}: ${e?.message ?? e}`);
    }
  }

  async ensureBill(ref: SubscriptionRef, now: Date, early: boolean): Promise<SubscriptionBillEntity | null> {
    const { bankId, branchId } = this.scopeOf(ref);
    const periodEnd = new Date(ref.sub.nextBillingDate);
    if (!early && now < periodEnd) return null;
    const existing = await this.billRepo.findOne({ where: { ...this.whereScope(bankId, branchId), periodEnd } });
    if (existing) return existing;
    if (!early) await this.pickRenewalOffer(ref, bankId, branchId);

    const months = CYCLE_MONTHS[ref.sub.billingCycle] ?? 1;
    const periodStart = addMonths(periodEnd, -months);
    const last = await this.billRepo.findOne({
      where: this.whereScope(bankId, branchId),
      order: { periodEnd: 'DESC' },
    });
    // Continue exactly where the previous bill stopped counting, so a bill
    // raised early never loses the rest of its period's usage.
    const usageFrom = last && new Date(last.periodEnd).getTime() === periodStart.getTime()
      ? new Date(last.usageTo)
      : periodStart;
    const usageTo = now < periodEnd ? now : periodEnd;

    let priced: ReturnType<SubscriptionBillingService['priceBranch']>;
    let charges: PendingCharge[] = [];
    let planName = '';
    let model = 'FIXED';
    if (ref.kind === 'BANK') {
      const sub = await this.bankSubRepo.findOne({ where: { id: ref.sub.id }, relations: ['plan'] });
      const usage = await this.usageBetween(bankId, usageFrom, usageTo);
      charges = await this.pendingChargesOf(ref.sub.id);
      priced = this.priceBank(ref.sub, usage, 1, charges, { start: periodStart, end: periodEnd });
      planName = sub?.plan?.name ?? 'Subscription';
      model = sub?.plan?.billingModel ?? 'TIERED';
    } else {
      const sub = await this.branchSubRepo.findOne({ where: { id: ref.sub.id }, relations: ['plan'] });
      // Users and messages are billed only for branches on per-branch terms.
      const usage = (ref.sub as any).termsSnapshotAt
        ? await this.branchUsageBetween(bankId, branchId!, usageFrom, usageTo) : null;
      priced = this.priceBranch(ref.sub, usage);
      planName = sub?.plan?.name ?? 'Branch subscription';
      model = 'BRANCH';
    }

    const bill = this.billRepo.create({
      bankId, branchId,
      billNumber: await this.nextBillNumber(),
      periodStart, periodEnd, usageFrom, usageTo,
      planName, billingModel: model, billingCycle: ref.sub.billingCycle,
      lines: priced.lines,
      baseAmount: priced.base, discountAmount: priced.discount, overageAmount: priced.overage,
      promotionId: priced.discount > 0 ? ((ref.sub as any).promotionId ?? null) : null,
      totalAmount: priced.total,
      amountPaid: 0,
      status: priced.total <= 0 ? SubscriptionBillStatus.PAID : SubscriptionBillStatus.OPEN,
      paidAt: priced.total <= 0 ? now : null,
    });
    const saved = await this.billRepo.save(bill);
    if (charges.length) await this.clearPendingCharges(ref.sub.id, charges);
    if (saved.promotionId) await this.countDownOffer(ref);
    this.logger.log(`[BILL_RAISED] ${saved.billNumber} ${branchId ? 'branch ' + branchId : 'bank ' + bankId} ₹${saved.totalAmount} (${periodStart.toISOString().slice(0, 10)} → ${periodEnd.toISOString().slice(0, 10)})`);
    return saved;
  }

  /** Recurring money received but not yet allocated to a bill. */
  async credit(bankId: string, branchId: string | null): Promise<number> {
    const pays = await this.paymentRepo.find({
      where: { ...this.whereScope(bankId, branchId), paymentType: SubscriptionPaymentType.RECURRING },
    });
    return r2(pays.reduce((s, p) => s + this.unallocated(p), 0));
  }

  private unallocated(p: SubscriptionPaymentEntity): number {
    const used = (p.allocations ?? []).reduce((s, a) => s + Number(a.amount), 0);
    // Money given back (or being given back) is no longer the bank's credit.
    return r2(Number(p.amount) - used - Number((p as any).refundedAmount ?? 0));
  }

  /** Oldest unpaid bills first, oldest unallocated money first. */
  async allocate(bankId: string, branchId: string | null, now: Date): Promise<void> {
    const bills = await this.billRepo.find({
      where: this.whereScope(bankId, branchId),
      order: { periodEnd: 'ASC' },
    });
    const open = bills.filter((b) => b.status !== SubscriptionBillStatus.PAID);
    if (!open.length) return;
    const pays = (await this.paymentRepo.find({
      where: { ...this.whereScope(bankId, branchId), paymentType: SubscriptionPaymentType.RECURRING },
      order: { paymentDate: 'ASC', createdAt: 'ASC' } as any,
    })).filter((p) => this.unallocated(p) > 0.004);
    for (const bill of open) {
      for (const p of pays) {
        const due = r2(Number(bill.totalAmount) - Number(bill.amountPaid));
        if (due <= 0.004) break;
        const avail = this.unallocated(p);
        if (avail <= 0.004) continue;
        const take = r2(Math.min(avail, due));
        p.allocations = [...(p.allocations ?? []), { billId: bill.id, billNumber: bill.billNumber, amount: take }];
        bill.amountPaid = r2(Number(bill.amountPaid) + take);
        await this.paymentRepo.save(p);
      }
      const left = r2(Number(bill.totalAmount) - Number(bill.amountPaid));
      bill.status = left <= 0.004 ? SubscriptionBillStatus.PAID
        : Number(bill.amountPaid) > 0 ? SubscriptionBillStatus.PARTIALLY_PAID : SubscriptionBillStatus.OPEN;
      if (bill.status === SubscriptionBillStatus.PAID && !bill.paidAt) bill.paidAt = now;
      await this.billRepo.save(bill);
    }
  }

  /**
   * The due date after a plan or cycle change, keeping bills back-to-back:
   * a last bill still unpaid stays the one due; after a paid last bill the
   * new period runs from its end; with no bill yet, from the start of the
   * period running now; for a brand-new subscription, from now.
   */
  async dueDateAfterChange(
    bankId: string,
    branchId: string | null,
    current: { nextBillingDate?: Date | null; billingCycle?: string | null } | null,
    newCycle: string,
    now: Date,
  ): Promise<Date> {
    const months = CYCLE_MONTHS[newCycle] ?? 1;
    const last = await this.billRepo.findOne({ where: this.whereScope(bankId, branchId), order: { periodEnd: 'DESC' } });
    if (last) {
      return last.status === SubscriptionBillStatus.PAID
        ? addMonths(new Date(last.periodEnd), months)
        : new Date(last.periodEnd);
    }
    if (current?.nextBillingDate) {
      const start = addMonths(new Date(current.nextBillingDate), -(CYCLE_MONTHS[current.billingCycle ?? 'MONTHLY'] ?? 1));
      return addMonths(start, months);
    }
    return addMonths(now, months);
  }

  async outstanding(bankId: string, branchId: string | null): Promise<number> {
    const bills = await this.billRepo.find({ where: this.whereScope(bankId, branchId) });
    return r2(bills.reduce((s, b) => s + Math.max(0, Number(b.totalAmount) - Number(b.amountPaid)), 0));
  }

  /** True when any raised bill is unpaid past its pay-by date. */
  async outstandingOverdue(
    bankId: string, branchId: string | null,
    terms: { paymentTermsDays?: number | null; paymentExtendedUntil?: Date | string | null } = {},
    now = new Date(),
  ): Promise<boolean> {
    const bills = await this.billRepo.find({ where: this.whereScope(bankId, branchId) });
    return bills.some((b) => Number(b.totalAmount) - Number(b.amountPaid) > 0.004
      && billPayBy(b.periodEnd, terms).getTime() < now.getTime());
  }

  /**
   * Bring a subscription up to date: raise any bill that is due (or early,
   * when there is money waiting for it), allocate money to bills, and move
   * the cycle forward for each bill now fully paid. `onAdvance` lets the
   * caller refresh anything tied to a new cycle (the promotion snapshot).
   * A non-payment suspension is lifted only when nothing due is left unpaid.
   */
  async settle(
    ref: SubscriptionRef,
    now: Date,
    actorId: string | null,
    onAdvance?: (sub: any) => Promise<void>,
  ): Promise<SettleResult> {
    const { bankId, branchId } = this.scopeOf(ref);
    let advanced = 0;
    // Money received always goes to bills already raised first, even when the
    // loop below stops early (e.g. a plan switch is planned).
    await this.allocate(bankId, branchId, now);
    for (let i = 0; i < 36; i++) {
      const due = now >= new Date(ref.sub.nextBillingDate);
      const credit = await this.credit(bankId, branchId);
      if (!due && credit <= 0.004) break;
      // Money paid in advance never buys a period past a planned plan
      // switch: that period is billed on the new plan, once it applies.
      if (!due && (ref.sub as any).pendingFrom
          && new Date(ref.sub.nextBillingDate) > new Date((ref.sub as any).pendingFrom)) break;
      // A bank-level plan that has ended (branches now on their own plans)
      // raises no bill for any period after its end.
      if (ref.kind === 'BANK' && (ref.sub as any).endsAt
          && new Date(ref.sub.nextBillingDate).getTime() > new Date((ref.sub as any).endsAt).getTime()) break;
      const bill = await this.ensureBill(ref, now, !due);
      await this.allocate(bankId, branchId, now);
      const fresh = bill ? await this.billRepo.findOne({ where: { id: bill.id } }) : null;
      if (!fresh || fresh.status !== SubscriptionBillStatus.PAID) break;
      const months = CYCLE_MONTHS[ref.sub.billingCycle] ?? 1;
      ref.sub.nextBillingDate = addMonths(new Date(ref.sub.nextBillingDate), months);
      ref.sub.lastReminderStage = null;
      ref.sub.lastReminderSentAt = null;
      // A later pay-by date was granted for the bill just paid; it ends with it.
      if (ref.kind === 'BRANCH' && (ref.sub as any).paymentExtendedUntil) {
        (ref.sub as any).paymentExtendedUntil = null;
        (ref.sub as any).paymentExtensionReason = null;
      }
      if (ref.kind === 'BANK' && (ref.sub as any).paymentExtendedUntil) {
        (ref.sub as any).paymentExtendedUntil = null;
        (ref.sub as any).paymentExtensionReason = null;
        (ref.sub as any).paymentExtendedBy = null;
      }
      if (actorId) ref.sub.updatedBy = actorId;
      if (onAdvance) await onAdvance(ref.sub);
      advanced++;
    }
    if (advanced) {
      if (ref.kind === 'BANK') await this.bankSubRepo.save(ref.sub);
      else await this.branchSubRepo.save(ref.sub);
    }

    const outstanding = await this.outstanding(bankId, branchId);
    const stillOverdue = now >= new Date(ref.sub.nextBillingDate);
    let reactivated = false;
    if (advanced && !stillOverdue) {
      if (ref.kind === 'BANK') {
        const bank = await this.bankRepo.findOne({ where: { id: bankId } });
        if (bank?.suspendedForNonPaymentAt) {
          bank.isActive = true;
          bank.suspendedForNonPaymentAt = null;
          if (actorId) bank.updatedBy = actorId;
          await this.bankRepo.save(bank);
          reactivated = true;
        }
      } else {
        const branch = await this.branchRepo.findOne({ where: { id: branchId! } });
        // An overdue onboarding deposit keeps the branch stopped even when
        // its bills are paid.
        if (branch?.suspendedForNonPaymentAt && !branchDepositOverdue(ref.sub as BranchSubscriptionEntity, now)) {
          branch.isActive = true;
          branch.suspendedForNonPaymentAt = null;
          if (actorId) branch.updatedBy = actorId;
          await this.branchRepo.save(branch);
          reactivated = true;
        }
      }
    }
    return { advanced, reactivated, outstanding, credit: await this.credit(bankId, branchId) };
  }

  // ── Plan switches (docs/plans.md) ─────────────────────────────────────

  /** The bill a "switch now" would raise for the days used so far in the
   * current period, without saving anything. null when the current period
   * has already ended (its bill is the normal one; the new plan simply
   * starts with the next period). */
  async previewClosePeriod(sub: BankSubscriptionEntity, now: Date) {
    const periodEnd = new Date(sub.nextBillingDate);
    if (now >= periodEnd) return null;
    const months = CYCLE_MONTHS[sub.billingCycle] ?? 1;
    const periodStart = addMonths(periodEnd, -months);
    const span = periodEnd.getTime() - periodStart.getTime();
    const share = span > 0 ? Math.min(1, Math.max(0, (now.getTime() - periodStart.getTime()) / span)) : 1;
    const last = await this.billRepo.findOne({ where: this.whereScope(sub.bankId, null), order: { periodEnd: 'DESC' } });
    const usageFrom = last && new Date(last.periodEnd).getTime() === periodStart.getTime()
      ? new Date(last.usageTo) : periodStart;
    const usage = await this.usageBetween(sub.bankId, usageFrom, now);
    const charges = await this.pendingChargesOf(sub.id);
    const priced = this.priceBank(sub, usage, share, charges, { start: periodStart, end: periodEnd });
    const days = Math.max(0, Math.round((now.getTime() - periodStart.getTime()) / 86_400_000));
    const periodDays = Math.round(span / 86_400_000);
    return { periodStart, periodEnd: now, usageFrom, share, days, periodDays, charges, ...priced };
  }

  /**
   * "Switch now": end the current period today. A bill for the days used is
   * raised (the plan fee shrinks to the days used; usage is what was used)
   * and the subscription's due date becomes today, so the reminders and
   * the 5-day grace work exactly as for any bill. The caller then copies the
   * new plan's terms on; once this bill is paid, the next period (on the new
   * plan) runs from today. Refused when the current period was already billed
   * in advance: that period is paid for, so the switch waits for renewal.
   */
  async closePeriodNow(sub: BankSubscriptionEntity, now: Date): Promise<SubscriptionBillEntity | null> {
    const ref: SubscriptionRef = { kind: 'BANK', sub };
    const periodEnd = new Date(sub.nextBillingDate);
    if (now >= periodEnd) {
      // The period is over already: its normal bill, raised now if missing.
      return this.ensureBill(ref, now, false);
    }
    const billed = await this.billRepo.findOne({ where: { ...this.whereScope(sub.bankId, null), periodEnd } });
    if (billed) {
      throw new CodedConflictException(
        'BILLING.SWITCH_PERIOD_BILLED',
        'This period is already billed in advance, so the new plan starts when it ends. Choose "When this period ends".',
      );
    }
    const p = await this.previewClosePeriod(sub, now);
    if (!p) return null;
    const plan = await this.bankSubRepo.findOne({ where: { id: sub.id }, relations: ['plan'] });
    const bill = this.billRepo.create({
      bankId: sub.bankId, branchId: null,
      billNumber: await this.nextBillNumber(),
      periodStart: p.periodStart, periodEnd: now, usageFrom: p.usageFrom, usageTo: now,
      planName: plan?.plan?.name ?? 'Subscription', billingModel: plan?.plan?.billingModel ?? 'TIERED', billingCycle: sub.billingCycle,
      lines: p.lines,
      baseAmount: p.base, discountAmount: p.discount, overageAmount: p.overage,
      promotionId: p.discount > 0 ? (sub.promotionId ?? null) : null,
      totalAmount: p.total, amountPaid: 0,
      status: p.total <= 0 ? SubscriptionBillStatus.PAID : SubscriptionBillStatus.OPEN,
      paidAt: p.total <= 0 ? now : null,
    });
    const saved = await this.billRepo.save(bill);
    if (p.charges.length) await this.clearPendingCharges(sub.id, p.charges);
    sub.nextBillingDate = now;
    this.logger.log(`[BILL_RAISED_SWITCH] ${saved.billNumber} bank ${sub.bankId} ₹${saved.totalAmount} (${p.days}/${p.periodDays} days)`);
    return saved;
  }

  /**
   * Apply a switch the bank planned for the end of its period, once that
   * day has come. The old period's bill is raised first on the OLD terms;
   * then the new terms are copied on. Returns true when it applied (the
   * caller saves nothing more and tells the bank).
   */
  async applyPendingIfDue(sub: BankSubscriptionEntity, now: Date): Promise<boolean> {
    if (!sub.pendingTerms || !sub.pendingFrom) return false;
    const from = new Date(sub.pendingFrom);
    if (now < from) return false;
    if (new Date(sub.nextBillingDate).getTime() <= from.getTime()) {
      await this.ensureBill({ kind: 'BANK', sub }, now, false);
    }
    const { planId, billingCycle, ...terms } = sub.pendingTerms as any;
    const advancedPast = new Date(sub.nextBillingDate).getTime() > from.getTime();
    Object.assign(sub, terms, { planId, billingCycle });
    // Paid ahead already: the next period is the new plan's first, from the switch day.
    if (advancedPast) sub.nextBillingDate = addMonths(from, PLAN_CYCLE_MONTHS[billingCycle] ?? 1);
    sub.pendingTerms = null;
    sub.pendingFrom = null;
    sub.pendingRequestedBy = null;
    sub.pendingRequestedAt = null;
    sub.lastReminderStage = null;
    sub.lastReminderSentAt = null;
    delete (sub as any).plan;
    await this.bankSubRepo.save(sub);
    this.logger.log(`[PLAN_SWITCH_APPLIED] bank ${sub.bankId} now on plan ${planId} (${billingCycle})`);
    return true;
  }

  async applyBranchPendingIfDue(sub: BranchSubscriptionEntity, now: Date): Promise<boolean> {
    if (!sub.pendingTerms || !sub.pendingFrom) return false;
    const from = new Date(sub.pendingFrom);
    if (now < from) return false;
    if (new Date(sub.nextBillingDate).getTime() <= from.getTime()) {
      await this.settle({ kind: 'BRANCH', sub } as any, from, null);
    }
    const fresh = await this.branchSubRepo.findOne({ where: { id: sub.id } });
    if (!fresh?.pendingTerms) return false;
    const { planId, billingCycle, ...terms } = fresh.pendingTerms as any;
    const advancedPast = new Date(fresh.nextBillingDate).getTime() > from.getTime();
    Object.assign(fresh, terms, { planId, billingCycle, subscribedAt: from });
    if (advancedPast) fresh.nextBillingDate = addMonths(from, PLAN_CYCLE_MONTHS[billingCycle] ?? 1);
    fresh.pendingTerms = null;
    fresh.pendingFrom = null;
    fresh.pendingRequestedBy = null;
    fresh.pendingRequestedAt = null;
    fresh.lastReminderStage = null;
    fresh.lastReminderSentAt = null;
    await this.branchSubRepo.save(fresh);
    this.logger.log(`[BRANCH_PLAN_SWITCH_APPLIED] branch ${sub.branchId} now on plan ${planId} (${billingCycle})`);
    Object.assign(sub, fresh);
    return true;
  }

  /** The bank's own bill for the period ending on that date, if raised. */
  billForPeriodEnd(bankId: string, periodEnd: Date) {
    return this.billRepo.findOne({ where: { ...this.whereScope(bankId, null), periodEnd } });
  }

  /** Where the current period's usage count starts for a bank's own subscription. */
  async currentUsageFrom(bankId: string): Promise<Date> {
    const sub = await this.bankSubRepo.findOne({ where: { bankId } });
    if (!sub) throw new Error('no subscription');
    const months = CYCLE_MONTHS[sub.billingCycle] ?? 1;
    const periodStart = addMonths(new Date(sub.nextBillingDate), -months);
    const last = await this.billRepo.findOne({ where: this.whereScope(bankId, null), order: { periodEnd: 'DESC' } });
    return last && new Date(last.periodEnd) >= periodStart ? new Date(last.usageTo) : periodStart;
  }

  async listBills(bankId: string, branchId: string | null, limit = 12, offset = 0) {
    const [bills, total] = await this.billRepo.findAndCount({
      where: this.whereScope(bankId, branchId),
      order: { periodEnd: 'DESC' },
      take: Math.min(100, Math.max(1, limit)),
      skip: Math.max(0, offset),
    });
    const ids = bills.map((b) => b.id);
    const pays: any[] = ids.length ? await this.dataSource.query(
      `SELECT p.id, p."paymentDate", p.method, p.gateway, p."referenceNumber", p.notes, a->>'billId' AS "billId", (a->>'amount')::float AS amount,
              o."payMode"
         FROM subscription_payments p
         CROSS JOIN LATERAL jsonb_array_elements(COALESCE(p.allocations, '[]'::jsonb)) a
         LEFT JOIN payment_orders o ON o."paymentId" = p.id
        WHERE p.deleted_at IS NULL AND p."bankId" = $1 AND a->>'billId' = ANY($2)
        ORDER BY p."paymentDate", p.created_at`, [bankId, ids]) : [];
    const byBill = new Map<string, any[]>();
    for (const p of pays) {
      const list = byBill.get(p.billId) ?? [];
      list.push({ id: p.id, date: p.paymentDate, method: p.method ?? (p.gateway ? 'GATEWAY' : 'OTHER'), gateway: p.gateway, payMode: p.payMode ?? null,
        reference: p.referenceNumber, amount: Math.round(Number(p.amount) * 100) / 100 });
      byBill.set(p.billId, list);
    }
    return {
      bills: bills.map((b) => Object.assign(b, { payments: byBill.get(b.id) ?? [] })),
      total,
      summary: {
        outstanding: await this.outstanding(bankId, branchId),
        credit: await this.credit(bankId, branchId),
        openBills: (await this.billRepo.count({ where: { ...this.whereScope(bankId, branchId), status: SubscriptionBillStatus.OPEN } }))
          + (await this.billRepo.count({ where: { ...this.whereScope(bankId, branchId), status: SubscriptionBillStatus.PARTIALLY_PAID } })),
      },
    };
  }

  /** Unpaid total per bank (bank + branch bills) — for the platform overview. */
  async outstandingByBank(): Promise<Map<string, number>> {
    const rows = await this.dataSource.query(
      `SELECT "bankId", ROUND(SUM(GREATEST("totalAmount" - "amountPaid", 0))::numeric, 2) AS o
         FROM subscription_bills WHERE deleted_at IS NULL GROUP BY 1`,
    );
    return new Map(rows.map((r: any) => [r.bankId, Number(r.o)]));
  }
}
