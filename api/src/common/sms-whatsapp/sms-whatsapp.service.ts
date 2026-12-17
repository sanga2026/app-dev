import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/**
 * What a message is for. India's SMS rules (TRAI DLT) only deliver text that
 * matches a template registered in advance, with fixed wording and short
 * {#var#} slots — one free-text template carrying the whole message is
 * rejected by operators. So every kind of message has its OWN template,
 * configured per purpose:
 *
 *   MSG91_SMS_TEMPLATE_<PURPOSE>        MSG91 Flow id for the DLT template
 *   MSG91_WHATSAPP_TEMPLATE_<PURPOSE>   Meta-approved WhatsApp template name
 *
 * The template's variables are filled in order as var1, var2, … (SMS) and
 * body_1, body_2, … (WhatsApp). deploy/MESSAGING.md lists the suggested
 * wording and variable order for each purpose.
 *
 * MSG91_SMS_TEMPLATE_ID / MSG91_WHATSAPP_TEMPLATE_NAME remain a fallback: a
 * single-variable template that receives the whole rendered message (works
 * for WhatsApp and for testing; not DLT-safe for production SMS).
 */
export type MessagePurpose = 'WELCOME_PASSWORD' | 'WELCOME_LINK' | 'BILLING' | 'GENERAL' | 'TEST';

export interface TemplatedMessage {
  purpose: MessagePurpose;
  /** Values for the template's variables, in order. */
  vars: string[];
  /** The provider's template to use (a bank's own DLT/Meta template from
   * the Messages page). When set it wins over the per-purpose setting. */
  templateId?: string | null;
}

export interface ChannelStatus {
  configured: boolean;
  /** Purposes that have their own template configured. */
  templates: MessagePurpose[];
  /** True when a single catch-all template is configured. */
  fallback: boolean;
}

const PURPOSES: MessagePurpose[] = ['WELCOME_PASSWORD', 'WELCOME_LINK', 'BILLING', 'GENERAL', 'TEST'];

/**
 * MSG91-backed SMS/WhatsApp sender. Same contract as MailService: never
 * throws, unconfigured-safe (logs + returns false), callers treat a failed
 * send as non-fatal.
 */
@Injectable()
export class SmsWhatsappService {
  private readonly logger = new Logger(SmsWhatsappService.name);

  private readonly authKey: string | undefined;
  private readonly senderId: string | undefined;
  private readonly whatsappNumber: string | undefined;
  private readonly whatsappNamespace: string | undefined;
  private readonly whatsappLanguage: string;

  constructor(private readonly config: ConfigService) {
    this.authKey = this.env('MSG91_AUTH_KEY');
    this.senderId = this.env('MSG91_SENDER_ID');
    this.whatsappNumber = this.env('MSG91_WHATSAPP_INTEGRATED_NUMBER');
    this.whatsappNamespace = this.env('MSG91_WHATSAPP_NAMESPACE');
    this.whatsappLanguage = this.env('MSG91_WHATSAPP_LANGUAGE') ?? 'en';
  }

  /** Unset, empty, or still the "<placeholder>" from .env.example → undefined. */
  private env(key: string): string | undefined {
    const v = this.config.get<string>(key)?.trim();
    return v && !v.startsWith('<') ? v : undefined;
  }

  private smsTemplate(purpose: MessagePurpose): { id: string; own: boolean } | null {
    const own = this.env(`MSG91_SMS_TEMPLATE_${purpose}`);
    if (own) return { id: own, own: true };
    const fallback = this.env('MSG91_SMS_TEMPLATE_ID');
    return fallback ? { id: fallback, own: false } : null;
  }

  private whatsappTemplate(purpose: MessagePurpose): { name: string; own: boolean } | null {
    const own = this.env(`MSG91_WHATSAPP_TEMPLATE_${purpose}`);
    if (own) return { name: own, own: true };
    const fallback = this.env('MSG91_WHATSAPP_TEMPLATE_NAME');
    return fallback ? { name: fallback, own: false } : null;
  }

  /** A per-purpose (or catch-all) template is set up in the environment. */
  hasSmsTemplate(purpose: MessagePurpose): boolean {
    return this.smsAccountReady() && !!this.smsTemplate(purpose);
  }

  hasWhatsappTemplate(purpose: MessagePurpose): boolean {
    return this.whatsappAccountReady() && !!this.whatsappTemplate(purpose);
  }

  /** Account details are set (a template id may still come per message). */
  smsAccountReady(): boolean {
    return !!this.authKey && !!this.senderId;
  }

  whatsappAccountReady(): boolean {
    return !!this.authKey && !!this.whatsappNumber && !!this.whatsappNamespace;
  }

  smsStatus(): ChannelStatus {
    const base = !!this.authKey && !!this.senderId;
    return {
      configured: base && PURPOSES.some((p) => this.smsTemplate(p)),
      templates: base ? PURPOSES.filter((p) => this.smsTemplate(p)?.own) : [],
      fallback: base && !!this.env('MSG91_SMS_TEMPLATE_ID'),
    };
  }

  whatsappStatus(): ChannelStatus {
    const base = !!this.authKey && !!this.whatsappNumber && !!this.whatsappNamespace;
    return {
      configured: base && PURPOSES.some((p) => this.whatsappTemplate(p)),
      templates: base ? PURPOSES.filter((p) => this.whatsappTemplate(p)?.own) : [],
      fallback: base && !!this.env('MSG91_WHATSAPP_TEMPLATE_NAME'),
    };
  }

  /**
   * `to` is a country-code-prefixed number as stored on UserEntity.phoneNumber
   * (e.g. "+919876543210"). `message` is the full text, used only by the
   * catch-all template; `templated` picks the purpose's own template.
   */
  async sendSms(to: string, message: string, templated?: TemplatedMessage): Promise<boolean> {
    const purpose = templated?.purpose ?? 'TEST';
    const template = !(this.authKey && this.senderId) ? null
      : templated?.templateId ? { id: templated.templateId, own: true } : this.smsTemplate(purpose);
    if (!template) {
      this.logger.warn(`SMS not configured for ${purpose} (MSG91_AUTH_KEY, MSG91_SENDER_ID, MSG91_SMS_TEMPLATE_${purpose}) — not sent to ${this.mask(to)}.`);
      return false;
    }
    const recipient: Record<string, string> = { mobiles: this.digits(to) };
    if (template.own && templated) {
      templated.vars.forEach((v, i) => (recipient[`var${i + 1}`] = v));
    } else {
      recipient.VAR1 = message;
    }
    return this.post(
      'https://control.msg91.com/api/v5/flow/',
      { template_id: template.id, sender: this.senderId, short_url: '0', recipients: [recipient] },
      `SMS ${purpose} to ${this.mask(to)}`,
    );
  }

  async sendWhatsapp(to: string, message: string, templated?: TemplatedMessage): Promise<boolean> {
    const purpose = templated?.purpose ?? 'TEST';
    const template = !(this.authKey && this.whatsappNumber && this.whatsappNamespace) ? null
      : templated?.templateId ? { name: templated.templateId, own: true } : this.whatsappTemplate(purpose);
    if (!template) {
      this.logger.warn(`WhatsApp not configured for ${purpose} — not sent to ${this.mask(to)}.`);
      return false;
    }
    const values = template.own && templated ? templated.vars : [message];
    const components: Record<string, { type: 'text'; value: string }> = {};
    values.forEach((v, i) => (components[`body_${i + 1}`] = { type: 'text', value: v }));
    return this.post(
      'https://control.msg91.com/api/v5/whatsapp/whatsapp-outbound-message/bulk/',
      {
        integrated_number: this.whatsappNumber,
        content_type: 'template',
        payload: {
          messaging_product: 'whatsapp',
          type: 'template',
          template: {
            name: template.name,
            language: { code: this.whatsappLanguage, policy: 'deterministic' },
            namespace: this.whatsappNamespace,
            to_and_components: [{ to: [this.digits(to)], components }],
          },
        },
      },
      `WhatsApp ${purpose} to ${this.mask(to)}`,
    );
  }

  /** MSG91 answers HTTP 200 with {"type":"error"} for many failures (bad
   * template, DLT mismatch, no balance) — both are treated as failure. */
  private async post(url: string, body: unknown, what: string): Promise<boolean> {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { authkey: this.authKey!, 'Content-Type': 'application/json', accept: 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
      });
      const text = await res.text();
      let parsed: { type?: string; message?: string } | null = null;
      try {
        parsed = JSON.parse(text);
      } catch {
        // not JSON — judged by the status code alone
      }
      if (!res.ok || parsed?.type === 'error') {
        this.logger.error(`MSG91 ${what} failed: HTTP ${res.status} ${text.slice(0, 300)}`);
        return false;
      }
      return true;
    } catch (err) {
      this.logger.error(`MSG91 ${what} failed: ${err}`);
      return false;
    }
  }

  private digits(phone: string): string {
    return phone.replace(/\D/g, '');
  }

  /** Logs show only the last 4 digits of a phone number. */
  private mask(phone: string): string {
    const d = this.digits(phone);
    return d.length > 4 ? `…${d.slice(-4)}` : d;
  }
}
