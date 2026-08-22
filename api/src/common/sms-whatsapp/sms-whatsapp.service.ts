import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/**
 * Minimal MSG91-backed SMS/WhatsApp sender, config-driven off the MSG91_*
 * vars in .env.example — same contract as MailService (mail.service.ts):
 * no queue/retry, never throws, unconfigured-safe (logs + returns false
 * instead of attempting a call). Callers must treat send failures as
 * non-fatal to whatever triggered them.
 *
 * Both India SMS (DLT) and WhatsApp Business messaging require a
 * pre-registered template on the provider side before a real send will
 * succeed — that's an MSG91-dashboard step the operator does separately,
 * not something this client can bypass. Each template here is assumed to
 * expose exactly one free-text variable (SMS: `VAR1`; WhatsApp: the body
 * placeholder) that the full rendered message is passed into — adjust the
 * variable name/template shape to match whatever templates actually get
 * registered.
 */
@Injectable()
export class SmsWhatsappService {
  private readonly logger = new Logger(SmsWhatsappService.name);

  private readonly authKey: string | undefined;
  private readonly senderId: string | undefined;
  private readonly smsTemplateId: string | undefined;
  private readonly whatsappIntegratedNumber: string | undefined;
  private readonly whatsappNamespace: string | undefined;
  private readonly whatsappTemplateName: string | undefined;

  constructor(private readonly config: ConfigService) {
    this.authKey = this.config.get<string>('MSG91_AUTH_KEY');
    this.senderId = this.config.get<string>('MSG91_SENDER_ID');
    this.smsTemplateId = this.config.get<string>('MSG91_SMS_TEMPLATE_ID');
    this.whatsappIntegratedNumber = this.config.get<string>('MSG91_WHATSAPP_INTEGRATED_NUMBER');
    this.whatsappNamespace = this.config.get<string>('MSG91_WHATSAPP_NAMESPACE');
    this.whatsappTemplateName = this.config.get<string>('MSG91_WHATSAPP_TEMPLATE_NAME');
  }

  /** `to` is a country-code-prefixed number as stored on UserEntity.phoneNumber
   * (e.g. "+919876543210") — MSG91 wants the digits only, no leading `+`. */
  async sendSms(to: string, message: string): Promise<boolean> {
    if (!this.authKey || !this.senderId || !this.smsTemplateId) {
      this.logger.warn(
        `SMS not configured (MSG91_AUTH_KEY/MSG91_SENDER_ID/MSG91_SMS_TEMPLATE_ID unset) — could not send to ${to}.`,
      );
      return false;
    }
    try {
      const res = await fetch('https://control.msg91.com/api/v5/flow/', {
        method: 'POST',
        headers: { authkey: this.authKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          template_id: this.smsTemplateId,
          short_url: '0',
          recipients: [{ mobiles: this.stripPlus(to), VAR1: message }],
        }),
      });
      if (!res.ok) {
        this.logger.error(`MSG91 SMS send to ${to} failed: HTTP ${res.status} ${await res.text()}`);
        return false;
      }
      return true;
    } catch (err) {
      this.logger.error(`Failed to send SMS to ${to}: ${err}`);
      return false;
    }
  }

  async sendWhatsapp(to: string, message: string): Promise<boolean> {
    if (!this.authKey || !this.whatsappIntegratedNumber || !this.whatsappNamespace || !this.whatsappTemplateName) {
      this.logger.warn(
        `WhatsApp not configured (MSG91_AUTH_KEY/MSG91_WHATSAPP_INTEGRATED_NUMBER/MSG91_WHATSAPP_NAMESPACE/MSG91_WHATSAPP_TEMPLATE_NAME unset) — could not send to ${to}.`,
      );
      return false;
    }
    try {
      const res = await fetch('https://control.msg91.com/api/v5/whatsapp/whatsapp-outbound-message/', {
        method: 'POST',
        headers: { authkey: this.authKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          integrated_number: this.whatsappIntegratedNumber,
          content_type: 'template',
          payload: {
            messaging_product: 'whatsapp',
            type: 'template',
            template: {
              name: this.whatsappTemplateName,
              language: { code: 'en', policy: 'deterministic' },
              namespace: this.whatsappNamespace,
              to_and_components: [
                { to: [this.stripPlus(to)], components: { body_1: { type: 'text', value: message } } },
              ],
            },
          },
        }),
      });
      if (!res.ok) {
        this.logger.error(`MSG91 WhatsApp send to ${to} failed: HTTP ${res.status} ${await res.text()}`);
        return false;
      }
      return true;
    } catch (err) {
      this.logger.error(`Failed to send WhatsApp message to ${to}: ${err}`);
      return false;
    }
  }

  private stripPlus(phone: string): string {
    return phone.replace(/^\+/, '').replace(/\s+/g, '');
  }
}
