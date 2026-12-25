import { Injectable, Logger } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, Repository } from 'typeorm';
import { PaymentOrderEntity } from './payment-order.entity';
import { gatewayFromEnv, GatewayEvent, MockGateway, ONLINE_PAY_MODES, OnlinePayMode, PaymentGateway, RazorpayGateway } from './payment-gateway';
import { BankSubscriptionService } from '../bank-subscription.service';
import { SubscriptionBillingService } from '../subscription-billing.service';
import { BankSubscriptionEntity } from '../entities/bank-subscription.entity';
import { SubscriptionPaymentType } from '../entities/subscription-payment.entity';
import { runAsPlatform } from '../../../common/tenant/run-as-platform.util';
import { SystemLoggingService } from '../../system-logs/system-logging.service';
import { NotificationsService } from '../../notifications/notifications.service';
import { alertMoney } from '../../notifications/alert-values';
import { CodedBadRequestException, CodedNotFoundException } from '../../../common/utils/coded-exception.util';
import { getErrorMessage } from '../../../common/utils/error-handler.util';

const round2 = (n: number) => Math.round(n * 100) / 100;
const MODE_WORDS: Record<string, string> = { UPI: 'UPI', CREDIT_CARD: 'credit card', DEBIT_CARD: 'debit card', NETBANKING: 'net banking', WALLET: 'wallet' };

/**
 * Online payment of the platform's bills (docs/payments.md). The bank admin
 * starts a checkout; the gateway confirms it (signed webhook, or Razorpay's
 * signed return in the browser); the money is then recorded exactly like a
 * payment the platform records by hand, so bills, credit, reminders and
 * reactivation all follow the same rules. A gateway payment is recorded at
 * most once, however many times it is confirmed.
 */
@Injectable()
export class OnlinePaymentService {
  private readonly logger = new Logger(OnlinePaymentService.name);
  /** Read per call so a changed environment takes effect after a restart only. */
  private gw: PaymentGateway | null | undefined;

  constructor(
    @InjectRepository(PaymentOrderEntity) private readonly orders: Repository<PaymentOrderEntity>,
    @InjectRepository(BankSubscriptionEntity) private readonly subs: Repository<BankSubscriptionEntity>,
    private readonly dataSource: DataSource,
    private readonly subscriptions: BankSubscriptionService,
    private readonly billing: SubscriptionBillingService,
    private readonly systemLogging: SystemLoggingService,
    private readonly notifications: NotificationsService,
    private readonly moduleRef: ModuleRef,
  ) {}

  /** The branch subscription service (in the branches module, which imports this one). */
  private branchSubs(): any {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { BranchSubscriptionService } = require('../../branches/branch-subscription.service');
    return this.moduleRef.get(BranchSubscriptionService, { strict: false });
  }

  /** The branch's own plan row, or null. */
  private async branchSub(branchId: string) {
    const [row] = await this.dataSource.query(
      `SELECT id, "bankId", "branchId", "onboardingFee"::float AS fee, "initialDepositCollectedAt", "cyclePrice"::float AS "cyclePrice",
              "basePriceMonthly"::float AS monthly, "billingCycle"
         FROM branch_subscriptions WHERE "branchId" = $1 AND deleted_at IS NULL`, [branchId]);
    return row ?? null;
  }

  gateway(): PaymentGateway | null {
    if (this.gw === undefined) this.gw = gatewayFromEnv();
    return this.gw;
  }

  /** The platform's own switch (Platform Settings → Online payments). Off by
   * default: until the platform turns it on, banks and branches pay by cash,
   * UPI or bank transfer and the platform team records it. */
  async switchedOn(): Promise<boolean> {
    const [row] = await this.dataSource.query(
      `SELECT value FROM global_settings WHERE key = 'ONLINE_PAYMENTS_ENABLED'`).catch(() => []);
    return String(row?.value ?? '').trim().toLowerCase() === 'true';
  }

  /** What the bank can pay online right now, and how this user last chose to pay. */
  async options(bankId: string, userId?: string, branchId: string | null = null) {
    const gatewayReady = !!this.gateway();
    const platformOn = await this.switchedOn();
    // Online only when the platform has switched it on AND a gateway is set up.
    const g = platformOn ? this.gateway() : null;
    let enabled: boolean, outstanding: number, depositDue: number, advanceUpTo: number;
    if (branchId) {
      // A branch's own bill (plans per branch, docs/plans.md).
      const bs = await this.branchSub(branchId);
      enabled = !!g && !!bs;
      outstanding = bs ? round2(await this.billing.outstanding(bankId, branchId)) : 0;
      const [dep] = await this.dataSource.query(
        `SELECT COALESCE(SUM(amount), 0)::float AS s FROM subscription_payments
          WHERE "branchId" = $1 AND "paymentType" = 'INITIAL_DEPOSIT' AND deleted_at IS NULL`, [branchId]);
      depositDue = bs && !bs.initialDepositCollectedAt && bs.fee != null ? round2(Math.max(0, Number(bs.fee) - Number(dep?.s ?? 0))) : 0;
      const months = ({ MONTHLY: 1, QUARTERLY: 3, HALF_YEARLY: 6, ANNUAL: 12 } as Record<string, number>)[bs?.billingCycle] ?? 1;
      advanceUpTo = bs ? round2(bs.cyclePrice ?? Number(bs.monthly) * months) : 0;
    } else {
      const sub = await this.subs.findOne({ where: { bankId } });
      enabled = !!g && !!sub && !sub.convertedAt;
      outstanding = sub ? round2(await this.billing.outstanding(bankId, null)) : 0;
      depositDue = sub && !sub.initialDepositCollectedAt && sub.onboardingFee != null
        ? round2(Math.max(0, Number(sub.onboardingFee) - (await this.subscriptions.depositsPaid(bankId)))) : 0;
      advanceUpTo = sub && !sub.endsAt ? round2(Math.max(0, Number(sub.cyclePrice ?? 0))) : 0;
      // An ended bank plan can still be paid while a bill is open.
      if (sub?.convertedAt && outstanding > 0) enabled = !!g;
    }
    const recent = await this.orders.find({ where: { bankId, branchId: branchId ?? IsNull() }, order: { createdAt: 'DESC' }, take: 10 });
    let preferredMode: string | null = null;
    if (userId) {
      const [u] = await this.dataSource.query(`SELECT preferences->>'payMode' AS m FROM users WHERE id = $1`, [userId]);
      preferredMode = (ONLINE_PAY_MODES as readonly string[]).includes(u?.m) || u?.m === 'CASH' ? u.m : null;
    }
    // Cash and bank transfer: paid to the platform team, who record it.
    const settings: { key: string; value: string }[] = await this.dataSource.query(
      `SELECT key, value FROM global_settings WHERE key = ANY($1)`, [['SUPPORT_EMAIL', 'PLATFORM_EMAIL', 'PLATFORM_PHONE', 'PLATFORM_LEGAL_NAME']]).catch(() => []);
    const st = (k: string) => (settings.find((r) => r.key === k)?.value || '').trim() || null;
    return {
      enabled,
      /** Why online is off: 'PLATFORM_OFF' (switch off) or 'NO_GATEWAY' (no keys set up). */
      offReason: platformOn ? (gatewayReady ? null : 'NO_GATEWAY') : 'PLATFORM_OFF',
      branchId,
      provider: g?.name ?? null,
      testMode: g?.testMode ?? false,
      outstanding,
      depositDue,
      /** Paying ahead: up to one billing period's plan price above what is owed. */
      maxRecurring: round2(outstanding + advanceUpTo),
      modes: [...ONLINE_PAY_MODES],
      preferredMode,
      canRemember: !!g?.ensureCustomer,
      offline: { payee: st('PLATFORM_LEGAL_NAME'), email: st('PLATFORM_EMAIL') ?? st('SUPPORT_EMAIL'), phone: st('PLATFORM_PHONE') },
      recent: recent.map((o) => ({ id: o.id, paymentType: o.paymentType, amount: o.amount, provider: o.provider, payMode: o.payMode, status: o.status, failureReason: o.failureReason, createdAt: o.createdAt, paidAt: o.paidAt })),
    };
  }

  async start(bankId: string, userId: string, input: { paymentType: string; amount?: number; mode?: string; remember?: boolean }, returnUrl: string, payerBranchId: string | null = null, branchId: string | null = null) {
    const g = (await this.switchedOn()) ? this.gateway() : null;
    if (!g) throw new CodedBadRequestException('PAYMENTS.ONLINE_OFF', 'Online payment is not switched on. Pay by UPI, bank transfer or cash and the platform team will record it.');
    const opt = await this.options(bankId, undefined, branchId);
    if (!opt.enabled) throw new CodedBadRequestException('BILLING.NO_SUBSCRIPTION_YET', 'This bank has no subscription plan yet.');
    const type = input.paymentType === 'INITIAL_DEPOSIT' ? 'INITIAL_DEPOSIT' : 'RECURRING';
    const max = type === 'INITIAL_DEPOSIT' ? opt.depositDue : opt.maxRecurring;
    const amount = round2(Number(input.amount ?? (type === 'INITIAL_DEPOSIT' ? opt.depositDue : opt.outstanding)));
    if (type === 'INITIAL_DEPOSIT' && max <= 0) {
      throw new CodedBadRequestException('PAYMENTS.NO_DEPOSIT_DUE', 'The onboarding deposit is already paid.');
    }
    if (!(amount >= 1)) throw new CodedBadRequestException('PAYMENTS.AMOUNT_TOO_SMALL', 'Enter at least ₹1.');
    if (amount > max + 0.004) {
      throw new CodedBadRequestException('PAYMENTS.AMOUNT_TOO_LARGE', `You can pay at most ₹${max.toFixed(2)} now.`, { max: max.toFixed(2) });
    }
    const mode = (ONLINE_PAY_MODES as readonly string[]).includes(String(input.mode)) ? (input.mode as OnlinePayMode) : 'UPI';
    // "Remember this way to pay": the user's own choice is kept on their
    // profile; a card itself is only ever saved by the gateway.
    if (input.remember) await this.rememberMode(userId, mode);
    let customerId: string | null = null;
    if (input.remember && g.ensureCustomer) {
      const sub = await this.subs.findOne({ where: { bankId } });
      customerId = sub?.gatewayCustomerId ?? null;
      if (!customerId) {
        try {
          const [b] = await this.dataSource.query(`SELECT name, email FROM banks WHERE id = $1`, [bankId]);
          customerId = await g.ensureCustomer(b?.name ?? 'Bank', b?.email ?? null);
          if (customerId && sub) await runAsPlatform(this.dataSource, () => this.subs.update({ id: sub.id }, { gatewayCustomerId: customerId }), null);
        } catch (e) {
          // Not remembering a card must never stop the payment itself.
          this.log('WARNING', `Could not create a ${g.name} customer for bank ${bankId}: ${getErrorMessage(e).slice(0, 200)}`, bankId);
          customerId = null;
        }
      }
    }
    const order = await this.orders.save(this.orders.create({
      bankId, branchId, paymentType: type, amount, currency: 'INR', provider: g.name, status: 'CREATED', createdBy: userId, payMode: mode, payerBranchId,
    }));
    try {
      const made = await g.createOrder({
        amountPaise: Math.round(amount * 100), currency: 'INR', receipt: order.id,
        description: type === 'INITIAL_DEPOSIT' ? 'Onboarding deposit' : 'Subscription payment',
        orderRef: order.id, returnUrl, mode, customerId, remember: !!input.remember,
      });
      order.providerOrderId = made.providerOrderId;
      await this.orders.save(order);
      return { orderId: order.id, provider: g.name, testMode: g.testMode, amount, mode, checkout: made.checkout };
    } catch (e) {
      order.status = 'FAILED';
      order.failureReason = getErrorMessage(e).slice(0, 300);
      await this.orders.save(order);
      this.log('ERROR', `Could not start an online payment of ₹${amount} for bank ${bankId} with ${g.name}: ${order.failureReason}`, bankId);
      throw new CodedBadRequestException('PAYMENTS.GATEWAY_DOWN', 'The payment service could not be reached. Please try again in a few minutes.');
    }
  }

  async hasBranchPlan(branchId: string): Promise<boolean> {
    return !!(await this.branchSub(branchId));
  }

  async branchOfBank(branchId: string, bankId: string): Promise<boolean> {
    if (!/^[0-9a-f-]{36}$/i.test(branchId)) return false;
    const [b] = await this.dataSource.query(`SELECT 1 FROM branches WHERE id = $1 AND "bankId" = $2 AND deleted_at IS NULL`, [branchId, bankId]);
    return !!b;
  }

  async rememberMode(userId: string, mode: string) {
    await runAsPlatform(this.dataSource, () => this.dataSource.query(
      `UPDATE users SET preferences = COALESCE(preferences, '{}'::jsonb) || jsonb_build_object('payMode', $2::text) WHERE id = $1`, [userId, mode]), null);
  }

  /** The bank's own order (for the page to check after a redirect back). */
  async order(bankId: string, id: string) {
    const o = await this.orders.findOne({ where: { id, bankId } });
    if (!o) throw new CodedNotFoundException('PAYMENTS.ORDER_NOT_FOUND', 'Payment not found.');
    return { id: o.id, status: o.status, amount: o.amount, paymentType: o.paymentType, payMode: o.payMode, failureReason: o.failureReason, paidAt: o.paidAt };
  }

  /** Razorpay's signed return from the browser checkout. */
  async razorpayReturn(bankId: string, b: { orderId: string; razorpayOrderId: string; razorpayPaymentId: string; razorpaySignature: string }) {
    const g = this.gateway();
    if (!(g instanceof RazorpayGateway)) throw new CodedBadRequestException('PAYMENTS.ONLINE_OFF', 'Online payment is not switched on.');
    const o = await this.orders.findOne({ where: { id: b.orderId, bankId } });
    if (!o || o.providerOrderId !== b.razorpayOrderId) throw new CodedNotFoundException('PAYMENTS.ORDER_NOT_FOUND', 'Payment not found.');
    if (!g.verifyReturn(b.razorpayOrderId, b.razorpayPaymentId, b.razorpaySignature)) {
      this.log('CRITICAL', `Razorpay return for bank ${bankId} had a wrong signature (order ${o.id}); nothing recorded.`, bankId);
      throw new CodedBadRequestException('PAYMENTS.BAD_SIGNATURE', 'The payment could not be confirmed. If money left your account, it will be recorded automatically.');
    }
    await this.confirm({ providerOrderId: b.razorpayOrderId, providerPaymentId: b.razorpayPaymentId, amountPaise: Math.round(o.amount * 100), status: 'PAID' }, 'browser');
    return this.order(bankId, o.id);
  }

  /** Test gateway only: finish a checkout as paid or failed, through the same path a webhook takes. */
  async mockFinish(bankId: string, orderId: string, outcome: 'PAID' | 'FAILED') {
    const g = this.gateway();
    if (!(g instanceof MockGateway)) throw new CodedBadRequestException('PAYMENTS.NOT_TEST', 'Only the test gateway can be finished this way.');
    const o = await this.orders.findOne({ where: { id: orderId, bankId } });
    if (!o?.providerOrderId) throw new CodedNotFoundException('PAYMENTS.ORDER_NOT_FOUND', 'Payment not found.');
    await this.confirm({
      providerOrderId: o.providerOrderId, providerPaymentId: 'mock_pay_' + o.id.slice(0, 8),
      amountPaise: Math.round(o.amount * 100), status: outcome, failureReason: outcome === 'FAILED' ? 'Declined in the test gateway' : undefined,
    }, 'test');
    return this.order(bankId, o.id);
  }

  /** Signed webhook from the gateway. Returns quietly for events we do not use. */
  async webhook(provider: string, raw: Buffer, headers: Record<string, any>) {
    const g = this.gateway();
    if (!g || g.name !== provider) return { received: false };
    const ev = g.parseWebhook(raw, headers); // throws on a bad signature
    if (ev) await this.confirm(ev, 'webhook');
    return { received: true };
  }

  /**
   * Record a confirmed payment once. The order row is locked, so a webhook
   * and the browser's return arriving together still record it once.
   */
  async confirm(ev: GatewayEvent, source: string) {
    const g = this.gateway()!;
    await runAsPlatform(this.dataSource, async () => {
      const [row] = await this.dataSource.query(
        `SELECT id FROM payment_orders WHERE provider = $1 AND "providerOrderId" = $2 FOR UPDATE`, [g.name, ev.providerOrderId]);
      if (!row) {
        this.log('WARNING', `${g.name} ${source}: no payment order ${ev.providerOrderId}; nothing recorded.`, null);
        return;
      }
      const o = (await this.orders.findOne({ where: { id: row.id } }))!;
      if (o.status === 'PAID') return; // already recorded
      if (ev.status === 'FAILED') {
        o.status = 'FAILED';
        o.providerPaymentId = ev.providerPaymentId;
        o.failureReason = (ev.failureReason ?? 'Payment failed').slice(0, 300);
        await this.orders.save(o);
        return;
      }
      if (Math.round(o.amount * 100) !== ev.amountPaise) {
        o.status = 'FAILED';
        o.failureReason = `Amount mismatch: expected ${Math.round(o.amount * 100)} paise, gateway said ${ev.amountPaise}`;
        await this.orders.save(o);
        this.log('CRITICAL', `${g.name}: ${o.failureReason} for bank ${o.bankId} (order ${o.id}). Check the gateway dashboard and record it by hand if the money arrived.`, o.bankId);
        return;
      }
      const dto = {
        paymentType: o.paymentType as SubscriptionPaymentType,
        amount: o.amount,
        referenceNumber: ev.providerPaymentId.slice(0, 100),
        notes: `Paid online (${g.name}${g.testMode ? ', test' : ''})${o.payMode ? ` by ${MODE_WORDS[o.payMode] ?? o.payMode}` : ''}${o.payerBranchId && !o.branchId ? ' from a branch' : ''}${o.branchId && !o.payerBranchId ? ' by head office' : ''}`,
        gateway: g.name, gatewayPaymentId: ev.providerPaymentId, gatewayOrderId: ev.providerOrderId,
      } as any;
      const actor = o.createdBy ?? '00000000-0000-0000-0000-000000000000';
      const res = o.branchId
        ? await this.branchSubs().recordPayment(o.branchId, o.bankId, dto, actor)
        : await this.subscriptions.recordPayment(o.bankId, dto, actor);
      o.status = 'PAID';
      o.providerPaymentId = ev.providerPaymentId;
      o.paymentId = (res as any)?.data?.id ?? null;
      o.paidAt = new Date();
      await this.orders.save(o);
      this.logger.log(`[ONLINE_PAYMENT] bank ${o.bankId}: ₹${o.amount} via ${g.name} (${source}) recorded.`);
      // Head office always; for a branch's bill, that branch's users too.
      const admins: { id: string; branchId: string | null }[] = await this.dataSource.query(
        `SELECT u.id, u."branchId" FROM users u JOIN roles r ON r.id = u."roleId"
          WHERE u."bankId" = $1 AND u."isActive" = true AND u.deleted_at IS NULL AND (r.permissions->'billing'->>'read') = 'true'
            AND (u."branchId" IS NULL OR ($2::uuid IS NOT NULL AND u."branchId" = $2::uuid))`, [o.bankId, o.branchId]);
      // A branch user who paid is told too, with a link to their own page.
      if (o.createdBy && !admins.some((a) => a.id === o.createdBy)) admins.push({ id: o.createdBy, branchId: o.payerBranchId });
      for (const u of admins) {
        const link = u.branchId ? '/branch/subscription'
          : o.branchId ? `/banks/${o.bankId}/branches/${o.branchId}?tab=subscription` : `/banks/${o.bankId}?tab=subscription`;
        await this.notifications.notify(u.id, {
          type: 'BILLING_REMINDER', title: `Payment received: ₹${o.amount.toFixed(2)}`,
          message: `We received your payment of ₹${o.amount.toFixed(2)} (reference ${ev.providerPaymentId}).`,
          link,
          alert: 'INAPP_PAYMENT_RECEIVED', values: { 'alert.amount': alertMoney(o.amount), 'alert.reference': ev.providerPaymentId },
        }).catch(() => undefined);
      }
    }, null);
  }

  private log(severity: 'CRITICAL' | 'ERROR' | 'WARNING', message: string, bankId: string | null) {
    this.logger.warn(`[ONLINE_PAYMENT] ${message}`);
    this.systemLogging.logError({ message, severity, category: 'EXTERNAL_SERVICE', operation: 'OnlinePaymentService', bankId, branchId: null } as any).catch(() => undefined);
  }
}
