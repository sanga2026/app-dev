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
import { BankSubscriptionEntity, BillingCycle } from './entities/bank-subscription.entity';
import { BranchSubscriptionEntity } from '../branches/entities/branch-subscription.entity';
import { UsageLogEntity } from './entities/usage-log.entity';
import { BankEntity } from './entities/bank.entity';
import { BranchEntity } from '../branches/entities/branch.entity';
import { UserEntity } from '../users/entities/user.entity';
import { classifyAction } from './constants/api-call-tiers.constant';

export const CYCLE_MONTHS: Record<string, number> = {
  [BillingCycle.MONTHLY]: 1,
  [BillingCycle.QUARTERLY]: 3,
  [BillingCycle.HALF_YEARLY]: 6,
  [BillingCycle.ANNUAL]: 12,
};

const r2 = (n: number) => Math.round(Number(n) * 100) / 100;

function addMonths(d: Date, months: number): Date {
  const x = new Date(d);
  x.setMonth(x.getMonth() + months);
  return x;
}

export type SubscriptionRef =
  | { kind: 'BANK'; sub: BankSubscriptionEntity }
  | { kind: 'BRANCH'; sub: BranchSubscriptionEntity };

export interface PeriodUsage {
  branches: number;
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
  ) {}

  // ── Usage and price ─────────────────────────────────────────────────────

  /** Metered calls in [from, to), plus today's branch and user counts. */
  async usageBetween(bankId: string, from: Date, to: Date): Promise<PeriodUsage> {
    const [branches, users, rows] = await Promise.all([
      this.branchRepo.count({ where: { bankId } }),
      this.userRepo.count({ where: { bankId } }),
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
    return { branches, users, reads: t.READ, writes: t.WRITE, workflowActions: t.WORKFLOW, sms: m('SMS'), whatsapp: m('WHATSAPP'), emails: m('EMAIL') };
  }

  /**
   * The priced lines for one period. Usage allowances are per month, so a
   * quarter includes three months' worth; branches and users are counts at
   * the time of billing, charged once per period.
   */
  priceBank(sub: BankSubscriptionEntity, usage: PeriodUsage) {
    const months = CYCLE_MONTHS[sub.billingCycle] ?? 1;
    const lines: SubscriptionBillLine[] = [];
    const base = r2(Number(sub.basePriceMonthly) * months);
    lines.push({ code: 'BASE', quantity: months, included: 0, chargeable: months, unitPrice: r2(Number(sub.basePriceMonthly)), amount: base });
    const discount = r2(Math.min(Number(sub.promotionDiscountAmount) || 0, base));
    if (discount > 0) lines.push({ code: 'DISCOUNT', quantity: 1, included: 0, chargeable: 1, unitPrice: -discount, amount: -discount });
    const meter = (code: string, used: number, included: number, price: number) => {
      const chargeable = Math.max(0, used - included);
      const amount = r2(chargeable * Number(price));
      lines.push({ code, quantity: used, included, chargeable, unitPrice: Number(price), amount });
      return amount;
    };
    const overage =
      meter('BRANCHES', usage.branches, Number(sub.includedBranches), Number(sub.overagePricePerBranch)) +
      meter('USERS', usage.users, Number(sub.includedUsers), Number(sub.overagePricePerUser)) +
      meter('READS', usage.reads, Number(sub.includedReadsPerMonth) * months, Number(sub.overagePricePerRead)) +
      meter('WRITES', usage.writes, Number(sub.includedWritesPerMonth) * months, Number(sub.overagePricePerWrite)) +
      meter('WORKFLOW', usage.workflowActions, Number(sub.includedWorkflowActionsPerMonth) * months, Number(sub.overagePricePerWorkflowAction)) +
      // Messages: a line only when the plan prices them (most plans include email free).
      (Number(sub.pricePerSms) > 0 || usage.sms ? meter('SMS', usage.sms ?? 0, Number(sub.includedSmsPerMonth ?? 0) * months, Number(sub.pricePerSms ?? 0)) : 0) +
      (Number(sub.pricePerWhatsapp) > 0 || usage.whatsapp ? meter('WHATSAPP', usage.whatsapp ?? 0, Number(sub.includedWhatsappPerMonth ?? 0) * months, Number(sub.pricePerWhatsapp ?? 0)) : 0) +
      (Number(sub.pricePerEmail) > 0 ? meter('EMAILS', usage.emails ?? 0, Number(sub.includedEmailsPerMonth ?? 0) * months, Number(sub.pricePerEmail ?? 0)) : 0);
    return { lines, base, discount, overage: r2(overage), total: r2(base - discount + overage) };
  }

  priceBranch(sub: BranchSubscriptionEntity) {
    const months = CYCLE_MONTHS[sub.billingCycle] ?? 1;
    const base = r2(Number(sub.basePriceMonthly) * months);
    const discount = r2(Math.min(Number(sub.promotionDiscountAmount) || 0, base));
    const lines: SubscriptionBillLine[] = [
      { code: 'BASE', quantity: months, included: 0, chargeable: months, unitPrice: r2(Number(sub.basePriceMonthly)), amount: base },
    ];
    if (discount > 0) lines.push({ code: 'DISCOUNT', quantity: 1, included: 0, chargeable: 1, unitPrice: -discount, amount: -discount });
    return { lines, base, discount, overage: 0, total: r2(base - discount) };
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
    const [row] = await this.dataSource.query(
      `SELECT COALESCE(MAX(CAST(SUBSTRING("billNumber" FROM ${prefix.length + 1}) AS INTEGER)), 0) AS n
         FROM subscription_bills WHERE "billNumber" LIKE $1`,
      [prefix + '%'],
    );
    return prefix + String(Number(row?.n ?? 0) + 1).padStart(6, '0');
  }

  /**
   * The bill for the subscription's CURRENT period (the one ending on
   * nextBillingDate), raised if it does not exist yet. `early` raises it
   * before the period ends — usage is then counted up to now, and the next
   * bill picks up from there.
   */
  async ensureBill(ref: SubscriptionRef, now: Date, early: boolean): Promise<SubscriptionBillEntity | null> {
    const { bankId, branchId } = this.scopeOf(ref);
    const periodEnd = new Date(ref.sub.nextBillingDate);
    if (!early && now < periodEnd) return null;
    const existing = await this.billRepo.findOne({ where: { ...this.whereScope(bankId, branchId), periodEnd } });
    if (existing) return existing;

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
    let planName = '';
    let model = 'FIXED';
    if (ref.kind === 'BANK') {
      const sub = await this.bankSubRepo.findOne({ where: { id: ref.sub.id }, relations: ['plan'] });
      const usage = await this.usageBetween(bankId, usageFrom, usageTo);
      priced = this.priceBank(ref.sub, usage);
      planName = sub?.plan?.name ?? 'Subscription';
      model = sub?.plan?.billingModel ?? 'TIERED';
    } else {
      const sub = await this.branchSubRepo.findOne({ where: { id: ref.sub.id }, relations: ['plan'] });
      priced = this.priceBranch(ref.sub);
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
      totalAmount: priced.total,
      amountPaid: 0,
      status: priced.total <= 0 ? SubscriptionBillStatus.PAID : SubscriptionBillStatus.OPEN,
      paidAt: priced.total <= 0 ? now : null,
    });
    const saved = await this.billRepo.save(bill);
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
    return r2(Number(p.amount) - used);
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
    for (let i = 0; i < 36; i++) {
      const due = now >= new Date(ref.sub.nextBillingDate);
      const credit = await this.credit(bankId, branchId);
      if (!due && credit <= 0.004) break;
      const bill = await this.ensureBill(ref, now, !due);
      await this.allocate(bankId, branchId, now);
      const fresh = bill ? await this.billRepo.findOne({ where: { id: bill.id } }) : null;
      if (!fresh || fresh.status !== SubscriptionBillStatus.PAID) break;
      const months = CYCLE_MONTHS[ref.sub.billingCycle] ?? 1;
      ref.sub.nextBillingDate = addMonths(new Date(ref.sub.nextBillingDate), months);
      ref.sub.lastReminderStage = null;
      ref.sub.lastReminderSentAt = null;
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
        if (branch?.suspendedForNonPaymentAt) {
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
    return {
      bills,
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
