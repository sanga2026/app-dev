import { createHmac, randomBytes, timingSafeEqual } from 'crypto';

/**
 * Payment gateways behind one shape (docs/payments.md). The platform picks
 * one with PAYMENT_GATEWAY = razorpay | stripe | mock | none. Keys live in
 * the environment only, never in the database or the browser (except
 * Razorpay's public key id, which its checkout needs).
 */
export interface GatewayOrder {
  providerOrderId: string;
  /** What the browser needs to take the payment. */
  checkout: { kind: 'RAZORPAY'; keyId: string; orderId: string; amountPaise: number; currency: string; method?: string; customerId?: string; remember?: boolean }
    | { kind: 'REDIRECT'; url: string }
    | { kind: 'MOCK'; orderId: string };
}

/** A confirmed (or failed) payment, from a webhook or the browser's return. */
export interface GatewayEvent {
  providerOrderId: string;
  providerPaymentId: string;
  amountPaise: number;
  status: 'PAID' | 'FAILED';
  failureReason?: string;
}

/** The ways to pay the pop-up offers; the gateway handles each (cards are one 'card' method to it). */
export const ONLINE_PAY_MODES = ['UPI', 'CREDIT_CARD', 'DEBIT_CARD', 'NETBANKING', 'WALLET'] as const;
export type OnlinePayMode = (typeof ONLINE_PAY_MODES)[number];

export interface OrderInput {
  amountPaise: number; currency: string; receipt: string; description: string; orderRef: string; returnUrl: string;
  mode?: OnlinePayMode;
  /** The gateway's saved customer, so it can offer the cards it remembered. */
  customerId?: string | null;
  remember?: boolean;
}

export interface PaymentGateway {
  readonly name: 'razorpay' | 'stripe' | 'mock';
  readonly testMode: boolean;
  createOrder(input: OrderInput): Promise<GatewayOrder>;
  /** A customer record at the gateway (it, not us, keeps any saved card). Null when the gateway has none. */
  ensureCustomer?(name: string, email: string | null): Promise<string | null>;
  /** Give money back on a gateway payment. PENDING = accepted, the gateway is still sending it. */
  refund(providerPaymentId: string, amountPaise: number, note: string): Promise<{ refundId: string; status: 'DONE' | 'PENDING' }>;
  /** Checks the webhook signature on the exact bytes received; null = not a payment event we use. Throws on a bad signature. */
  parseWebhook(rawBody: Buffer, headers: Record<string, string | string[] | undefined>): GatewayEvent | null;
}

export class GatewaySignatureError extends Error {}

const h = (headers: Record<string, string | string[] | undefined>, name: string) => {
  const v = headers[name.toLowerCase()];
  return Array.isArray(v) ? v[0] : v;
};
const hmac = (secret: string, data: string | Buffer) => createHmac('sha256', secret).update(data).digest('hex');
export const sameHex = (a: string, b: string) => {
  const x = Buffer.from(a || '', 'hex'), y = Buffer.from(b || '', 'hex');
  return x.length > 0 && x.length === y.length && timingSafeEqual(x, y);
};

async function call(url: string, init: RequestInit, what: string): Promise<any> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(15000) });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${what} failed (${res.status}): ${body?.error?.description || body?.error?.message || 'no detail'}`);
  return body;
}

/** Razorpay: an order, its checkout in the browser, then a signed webhook or signed return. */
export class RazorpayGateway implements PaymentGateway {
  readonly name = 'razorpay' as const;
  constructor(private keyId: string, private keySecret: string, private webhookSecret: string) {}
  get testMode() { return this.keyId.startsWith('rzp_test_'); }

  async ensureCustomer(name: string, email: string | null): Promise<string | null> {
    const body = await call('https://api.razorpay.com/v1/customers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Basic ' + Buffer.from(`${this.keyId}:${this.keySecret}`).toString('base64') },
      body: JSON.stringify({ name: name.slice(0, 50), ...(email ? { email } : {}), fail_existing: '0' }),
    }, 'Razorpay customer');
    return body?.id ?? null;
  }

  async createOrder(i: OrderInput): Promise<GatewayOrder> {
    const body = await call('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Basic ' + Buffer.from(`${this.keyId}:${this.keySecret}`).toString('base64') },
      body: JSON.stringify({ amount: i.amountPaise, currency: i.currency, receipt: i.receipt.slice(0, 40), notes: { orderRef: i.orderRef } }),
    }, 'Razorpay order');
    const method = i.mode === 'UPI' ? 'upi' : i.mode === 'NETBANKING' ? 'netbanking' : i.mode === 'WALLET' ? 'wallet' : i.mode ? 'card' : undefined;
    return { providerOrderId: body.id, checkout: {
      kind: 'RAZORPAY', keyId: this.keyId, orderId: body.id, amountPaise: i.amountPaise, currency: i.currency,
      method, customerId: i.customerId ?? undefined, remember: !!i.remember && !!i.customerId,
    } };
  }

  async refund(paymentId: string, amountPaise: number, note: string) {
    const body = await call(`https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}/refund`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Basic ' + Buffer.from(`${this.keyId}:${this.keySecret}`).toString('base64') },
      body: JSON.stringify({ amount: amountPaise, notes: { reason: note.slice(0, 250) } }),
    }, 'Razorpay refund');
    return { refundId: body.id as string, status: (body.status === 'processed' ? 'DONE' : 'PENDING') as 'DONE' | 'PENDING' };
  }

  /** The browser's return after checkout: signature = HMAC(order_id|payment_id, key secret). */
  verifyReturn(orderId: string, paymentId: string, signature: string): boolean {
    return sameHex(hmac(this.keySecret, `${orderId}|${paymentId}`), signature);
  }

  parseWebhook(raw: Buffer, headers: Record<string, string | string[] | undefined>): GatewayEvent | null {
    const sig = h(headers, 'x-razorpay-signature') || '';
    if (!this.webhookSecret || !sameHex(hmac(this.webhookSecret, raw), sig)) throw new GatewaySignatureError('Bad Razorpay signature');
    const e = JSON.parse(raw.toString('utf8'));
    const p = e?.payload?.payment?.entity;
    if (!p?.order_id) return null;
    if (e.event === 'payment.captured' || e.event === 'order.paid') {
      return { providerOrderId: p.order_id, providerPaymentId: p.id, amountPaise: Number(p.amount), status: 'PAID' };
    }
    if (e.event === 'payment.failed') {
      return { providerOrderId: p.order_id, providerPaymentId: p.id, amountPaise: Number(p.amount), status: 'FAILED', failureReason: p.error_description ?? 'Payment failed' };
    }
    return null;
  }
}

/** Stripe: a Checkout Session (hosted page), then the signed checkout.session.completed webhook. */
export class StripeGateway implements PaymentGateway {
  readonly name = 'stripe' as const;
  constructor(private secretKey: string, private webhookSecret: string) {}
  get testMode() { return this.secretKey.startsWith('sk_test_'); }

  async createOrder(i: OrderInput): Promise<GatewayOrder> {
    const f = new URLSearchParams();
    f.set('mode', 'payment');
    f.set('line_items[0][quantity]', '1');
    f.set('line_items[0][price_data][currency]', i.currency.toLowerCase());
    f.set('line_items[0][price_data][unit_amount]', String(i.amountPaise));
    f.set('line_items[0][price_data][product_data][name]', i.description.slice(0, 250));
    f.set('client_reference_id', i.orderRef);
    f.set('metadata[orderRef]', i.orderRef);
    f.set('success_url', `${i.returnUrl}${i.returnUrl.includes('?') ? '&' : '?'}payOrder=${i.orderRef}`);
    f.set('cancel_url', `${i.returnUrl}${i.returnUrl.includes('?') ? '&' : '?'}payOrder=${i.orderRef}&cancelled=1`);
    const body = await call('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: `Bearer ${this.secretKey}` },
      body: f.toString(),
    }, 'Stripe checkout');
    return { providerOrderId: body.id, checkout: { kind: 'REDIRECT', url: body.url } };
  }

  async refund(paymentIntent: string, amountPaise: number, note: string) {
    const f = new URLSearchParams();
    f.set('payment_intent', paymentIntent);
    f.set('amount', String(amountPaise));
    f.set('metadata[reason]', note.slice(0, 250));
    const body = await call('https://api.stripe.com/v1/refunds', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: `Bearer ${this.secretKey}` },
      body: f.toString(),
    }, 'Stripe refund');
    return { refundId: body.id as string, status: (body.status === 'succeeded' ? 'DONE' : 'PENDING') as 'DONE' | 'PENDING' };
  }

  parseWebhook(raw: Buffer, headers: Record<string, string | string[] | undefined>): GatewayEvent | null {
    const sig = h(headers, 'stripe-signature') || '';
    const parts = Object.fromEntries(sig.split(',').map((x) => x.split('=') as [string, string]));
    const t = Number(parts.t);
    if (!this.webhookSecret || !t || Math.abs(Date.now() / 1000 - t) > 300 || !sameHex(hmac(this.webhookSecret, `${t}.${raw.toString('utf8')}`), parts.v1)) {
      throw new GatewaySignatureError('Bad Stripe signature');
    }
    const e = JSON.parse(raw.toString('utf8'));
    const o = e?.data?.object;
    if (e.type === 'checkout.session.completed' && o?.payment_status === 'paid') {
      return { providerOrderId: o.id, providerPaymentId: o.payment_intent || o.id, amountPaise: Number(o.amount_total), status: 'PAID' };
    }
    if (e.type === 'checkout.session.expired' || e.type === 'checkout.session.async_payment_failed') {
      return { providerOrderId: o.id, providerPaymentId: o.payment_intent || o.id, amountPaise: Number(o.amount_total), status: 'FAILED', failureReason: 'Payment not completed' };
    }
    return null;
  }
}

/** Test gateway for development and demos: no money moves. Never used in production. */
export class MockGateway implements PaymentGateway {
  readonly name = 'mock' as const;
  readonly testMode = true;
  constructor(readonly secret: string) {}
  async createOrder(): Promise<GatewayOrder> {
    const id = 'mock_order_' + randomBytes(8).toString('hex');
    return { providerOrderId: id, checkout: { kind: 'MOCK', orderId: id } };
  }
  sign(raw: string) { return hmac(this.secret, raw); }
  /** A refund note containing "FAIL" fails, so the failure path can be tested. */
  async refund(_id: string, _amountPaise: number, note: string) {
    if (/FAIL/.test(note)) throw new Error('Test gateway refused the refund');
    return { refundId: 'mock_rfnd_' + randomBytes(6).toString('hex'), status: 'DONE' as const };
  }
  parseWebhook(raw: Buffer, headers: Record<string, string | string[] | undefined>): GatewayEvent | null {
    if (!sameHex(hmac(this.secret, raw), h(headers, 'x-mock-signature') || '')) throw new GatewaySignatureError('Bad test signature');
    const e = JSON.parse(raw.toString('utf8'));
    if (!e?.orderId) return null;
    return { providerOrderId: e.orderId, providerPaymentId: e.paymentId, amountPaise: Number(e.amountPaise), status: e.status === 'FAILED' ? 'FAILED' : 'PAID', failureReason: e.reason };
  }
}

/** The gateway chosen in the environment, or null when online payment is off. */
export function gatewayFromEnv(env: NodeJS.ProcessEnv = process.env): PaymentGateway | null {
  const which = (env.PAYMENT_GATEWAY || 'none').toLowerCase();
  if (which === 'razorpay' && env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET) {
    return new RazorpayGateway(env.RAZORPAY_KEY_ID, env.RAZORPAY_KEY_SECRET, env.RAZORPAY_WEBHOOK_SECRET || '');
  }
  if (which === 'stripe' && env.STRIPE_SECRET_KEY) return new StripeGateway(env.STRIPE_SECRET_KEY, env.STRIPE_WEBHOOK_SECRET || '');
  if (which === 'mock' && env.NODE_ENV !== 'production') return new MockGateway(env.MOCK_GATEWAY_SECRET || 'mock-gateway-secret');
  return null;
}
