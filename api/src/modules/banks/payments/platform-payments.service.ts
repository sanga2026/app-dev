import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { runAsPlatform, runAsPlatformCommitted } from '../../../common/tenant/run-as-platform.util';
import { CodedBadRequestException, CodedNotFoundException } from '../../../common/utils/coded-exception.util';
import { getErrorMessage } from '../../../common/utils/error-handler.util';
import { codedMessage } from '../../../common/utils/coded-message.util';
import { SystemLoggingService } from '../../system-logs/system-logging.service';
import { NotificationsService } from '../../notifications/notifications.service';
import { OnlinePaymentService } from './online-payment.service';
import { alertMoney } from '../../notifications/alert-values';

const r2 = (n: number) => Math.round(n * 100) / 100;
export const REFUND_METHODS = ['GATEWAY', 'CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE', 'OTHER'] as const;

/**
 * The platform's view of every payment, online attempt and refund across
 * banks, and refunds themselves (docs/payments.md). A refund only gives back
 * money the bank is not using: unused credit (paid ahead or paid twice) or
 * the onboarding deposit. Money already used to pay a bill cannot be
 * refunded, so no bill is ever left half-paid without anyone noticing.
 */
@Injectable()
export class PlatformPaymentsService {
  private readonly logger = new Logger(PlatformPaymentsService.name);
  constructor(
    private readonly dataSource: DataSource,
    private readonly online: OnlinePaymentService,
    private readonly systemLogging: SystemLoggingService,
    private readonly notifications: NotificationsService,
  ) {}

  private page(o: { page?: any; limit?: any }) {
    const limit = Math.min(100, Math.max(1, Number(o.limit) || 25));
    const page = Math.max(1, Number(o.page) || 1);
    return { limit, offset: (page - 1) * limit, page };
  }

  /** Unused part of a payment: what can still be refunded. */
  private refundable(p: any): number {
    const used = (p.allocations ?? []).reduce((s: number, a: any) => s + Number(a.amount), 0);
    return r2(Math.max(0, Number(p.amount) - (p.paymentType === 'RECURRING' ? used : 0) - Number(p.refundedAmount)));
  }

  async payments(o: { bankId?: string; method?: string; type?: string; search?: string; from?: string; to?: string; page?: any; limit?: any }) {
    const { limit, offset, page } = this.page(o);
    const where: string[] = [`p.deleted_at IS NULL`, `p."branchId" IS NULL`];
    const args: any[] = [];
    const add = (sql: string, v: any) => { args.push(v); where.push(sql.replace('?', `$${args.length}`)); };
    if (o.bankId) add(`p."bankId" = ?::uuid`, o.bankId);
    if (o.method) add(`p.method = ?`, o.method);
    if (o.type) add(`p."paymentType"::text = ?`, o.type);
    if (o.from) add(`p."paymentDate" >= ?::date`, o.from);
    if (o.to) add(`p."paymentDate" < (?::date + 1)`, o.to);
    if (o.search) { args.push(`%${o.search}%`); const n = args.length; where.push(`(b.name ILIKE $${n} OR p."referenceNumber" ILIKE $${n} OR p.notes ILIKE $${n})`); }
    return runAsPlatform(this.dataSource, async () => {
      const rows = await this.dataSource.query(`
        SELECT p.id, p."bankId", b.name AS "bankName", p."paymentType", p.amount::float, p."refundedAmount"::float AS "refundedAmount",
               p."paymentDate", p.method, p.gateway, p."referenceNumber", p.notes, p.allocations, COUNT(*) OVER()::int AS total
          FROM subscription_payments p JOIN banks b ON b.id = p."bankId"
         WHERE ${where.join(' AND ')}
         ORDER BY p."paymentDate" DESC, p.created_at DESC LIMIT ${limit} OFFSET ${offset}`, args);
      const [sum] = await this.dataSource.query(`
        SELECT COALESCE(SUM(p.amount),0)::float AS received, COALESCE(SUM(p."refundedAmount"),0)::float AS refunded
          FROM subscription_payments p JOIN banks b ON b.id = p."bankId" WHERE ${where.join(' AND ')}`, args);
      return {
        items: rows.map(({ total, allocations, ...r }: any) => ({
          ...r, paidBills: (allocations ?? []).map((a: any) => a.billNumber), refundable: this.refundable({ ...r, allocations }),
        })),
        total: rows[0]?.total ?? 0, page, limit,
        summary: { received: r2(sum.received), refunded: r2(sum.refunded), net: r2(sum.received - sum.refunded) },
      };
    }, null);
  }

  async orders(o: { bankId?: string; status?: string; page?: any; limit?: any }) {
    const { limit, offset, page } = this.page(o);
    const where: string[] = ['TRUE'];
    const args: any[] = [];
    if (o.bankId) { args.push(o.bankId); where.push(`o."bankId" = $${args.length}::uuid`); }
    if (o.status) { args.push(o.status); where.push(`o.status = $${args.length}`); }
    return runAsPlatform(this.dataSource, async () => {
      const rows = await this.dataSource.query(`
        SELECT o.id, o."bankId", b.name AS "bankName", o."paymentType", o.amount::float, o.provider, o.status, o."failureReason",
               o."providerPaymentId", o.created_at AS "createdAt", o."paidAt", COUNT(*) OVER()::int AS total
          FROM payment_orders o JOIN banks b ON b.id = o."bankId" WHERE ${where.join(' AND ')}
         ORDER BY o.created_at DESC LIMIT ${limit} OFFSET ${offset}`, args);
      return { items: rows.map(({ total, ...r }: any) => r), total: rows[0]?.total ?? 0, page, limit };
    }, null);
  }

  async refunds(o: { bankId?: string; page?: any; limit?: any }) {
    const { limit, offset, page } = this.page(o);
    const args: any[] = [];
    let where = 'TRUE';
    if (o.bankId) { args.push(o.bankId); where = `r."bankId" = $1::uuid`; }
    return runAsPlatform(this.dataSource, async () => {
      const rows = await this.dataSource.query(`
        SELECT r.id, r."bankId", b.name AS "bankName", r."paymentId", p."referenceNumber" AS "paymentReference", r.amount::float, r.reason, r.method,
               r.reference, r.status, r."gatewayRefundId", r."failureReason", r.created_at AS "createdAt", COUNT(*) OVER()::int AS total
          FROM subscription_refunds r JOIN banks b ON b.id = r."bankId" JOIN subscription_payments p ON p.id = r."paymentId"
         WHERE ${where} ORDER BY r.created_at DESC LIMIT ${limit} OFFSET ${offset}`, args);
      return { items: rows.map(({ total, ...r }: any) => r), total: rows[0]?.total ?? 0, page, limit };
    }, null);
  }

  /**
   * Refund part or all of the unused money on one payment. Online payments
   * go back through the same gateway; others are recorded as paid back by
   * the method the platform used. The amount is reserved first, so it can
   * never be spent on a bill while the gateway is working.
   */
  async refund(paymentId: string, dto: { amount: number; reason: string; method?: string; reference?: string }, actorId: string) {
    const reason = (dto.reason ?? '').trim();
    if (reason.length < 5) throw new CodedBadRequestException('PAYMENTS.REFUND_REASON', 'Give a reason of at least 5 characters; the bank sees it.');
    const amount = r2(Number(dto.amount));
    if (!(amount >= 0.01)) throw new CodedBadRequestException('PAYMENTS.REFUND_AMOUNT', 'Enter an amount to refund.');

    // 1. Lock the payment, check, reserve the amount, note the refund as PENDING.
    const reserved = await runAsPlatformCommitted(this.dataSource, async () => {
      const [p] = await this.dataSource.query(`SELECT * FROM subscription_payments WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`, [paymentId]);
      if (!p) throw new CodedNotFoundException('PAYMENTS.PAYMENT_NOT_FOUND', 'Payment not found.');
      const can = this.refundable(p);
      if (can <= 0.004) {
        throw new CodedBadRequestException('PAYMENTS.NOTHING_TO_REFUND', 'All of this payment has been used to pay bills, so there is nothing to refund on it.');
      }
      if (amount > can + 0.004) {
        throw new CodedBadRequestException('PAYMENTS.REFUND_TOO_MUCH', `At most ₹${can.toFixed(2)} of this payment is unused and can be refunded.`, { max: can.toFixed(2) });
      }
      const method = p.gateway ? 'GATEWAY' : (dto.method ?? '');
      if (!p.gateway && !['CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE', 'OTHER'].includes(method)) {
        throw new CodedBadRequestException('PAYMENTS.REFUND_METHOD', 'Choose how the money was given back (cash, UPI, bank transfer, cheque or other).');
      }
      if (p.gateway && this.online.gateway()?.name !== p.gateway) {
        throw new CodedBadRequestException('PAYMENTS.REFUND_GATEWAY_OFF', `This was paid through ${p.gateway}, which is not switched on now. Refund it in the ${p.gateway} dashboard, then record it here as a bank transfer.`, { gateway: p.gateway });
      }
      await this.dataSource.query(`UPDATE subscription_payments SET "refundedAmount" = "refundedAmount" + $2 WHERE id = $1`, [paymentId, amount]);
      const [r] = await this.dataSource.query(
        `INSERT INTO subscription_refunds ("bankId","paymentId",amount,reason,method,reference,status,"createdBy")
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
        [p.bankId, paymentId, amount, reason.slice(0, 300), method, dto.reference?.slice(0, 100) ?? null, p.gateway ? 'PENDING' : 'DONE', actorId]);
      return { refundId: r.id as string, p };
    }, null);

    const { refundId, p } = reserved;
    let status = 'DONE', gatewayRefundId: string | null = null, failure: string | null = null;
    if (p.gateway) {
      try {
        const g = this.online.gateway()!;
        const res = await g.refund(p.gatewayPaymentId, Math.round(amount * 100), reason);
        status = res.status; gatewayRefundId = res.refundId;
      } catch (e) {
        status = 'FAILED'; failure = getErrorMessage(e).slice(0, 300);
      }
    }

    // 2. Finish: keep it, or give the reserved amount back to the bank's credit.
    await runAsPlatformCommitted(this.dataSource, async () => {
      if (status === 'FAILED') {
        await this.dataSource.query(`UPDATE subscription_payments SET "refundedAmount" = GREATEST(0, "refundedAmount" - $2) WHERE id = $1`, [paymentId, amount]);
      }
      if (p.gateway) {
        await this.dataSource.query(`UPDATE subscription_refunds SET status=$2, "gatewayRefundId"=$3, "failureReason"=$4, updated_at=now() WHERE id=$1`,
          [refundId, status, gatewayRefundId, failure]);
      }
      // A deposit refunded before the bank went live means the deposit is no longer fully paid.
      if (p.paymentType === 'INITIAL_DEPOSIT' && status !== 'FAILED') {
        await this.dataSource.query(`
          UPDATE bank_subscriptions s SET "initialDepositCollectedAt" = NULL
            FROM banks b
           WHERE s."bankId" = $1 AND b.id = s."bankId" AND b."deploymentStatus" <> 'ACTIVE' AND s."onboardingFee" IS NOT NULL
             AND (SELECT COALESCE(SUM(amount - "refundedAmount"),0) FROM subscription_payments
                   WHERE "bankId" = $1 AND "branchId" IS NULL AND "paymentType" = 'INITIAL_DEPOSIT' AND deleted_at IS NULL) + 0.005 < s."onboardingFee"`,
          [p.bankId]);
      }
    }, null);

    const msg = `Refund of ₹${amount.toFixed(2)} on payment ${p.referenceNumber ?? paymentId} for bank ${p.bankId}: ${status}${failure ? ` (${failure})` : ''}. Reason: ${reason}`;
    this.logger.log(`[REFUND] ${msg}`);
    this.systemLogging.logError({
      message: msg, severity: status === 'FAILED' ? 'ERROR' : 'INFO', category: status === 'FAILED' ? 'EXTERNAL_SERVICE' : 'BUSINESS_LOGIC',
      operation: 'PlatformPaymentsService.refund', bankId: p.bankId, branchId: null,
    } as any).catch(() => undefined);
    if (status === 'FAILED') {
      throw new CodedBadRequestException('PAYMENTS.REFUND_FAILED', 'The payment service refused the refund; nothing was refunded. Try again, or refund it in the gateway dashboard.');
    }
    await this.tellBank(p.bankId, amount, reason);
    return { success: true, ...codedMessage('PAYMENTS.REFUND_DONE', 'Refund recorded. The bank has been told.'), data: { refundId, status, amount } };
  }

  private async tellBank(bankId: string, amount: number, reason: string) {
    try {
      const admins = await runAsPlatform(this.dataSource, () => this.dataSource.query(
        `SELECT id FROM users WHERE "bankId" = $1 AND "branchId" IS NULL AND "isActive" = true AND deleted_at IS NULL`, [bankId]), bankId);
      for (const u of admins) {
        await this.notifications.notify(u.id, {
          type: 'BILLING_REMINDER', title: `Refund of ₹${amount.toFixed(2)}`,
          message: `The platform refunded ₹${amount.toFixed(2)} to your bank. Reason: ${reason}`,
          link: `/banks/${bankId}?tab=subscription`,
          alert: 'INAPP_REFUND_DONE', values: { 'alert.amount': alertMoney(amount), 'alert.reason': reason },
        });
      }
    } catch (e) {
      this.logger.warn(`[REFUND_NOTIFY] ${getErrorMessage(e)}`);
    }
  }
}
