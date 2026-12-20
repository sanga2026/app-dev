import { Injectable, Logger } from '@nestjs/common';
import { MailService } from '../mail/mail.service';
import { SmsWhatsappService, TemplatedMessage } from '../sms-whatsapp/sms-whatsapp.service';
import { GlobalSettingsService } from '../../modules/global-settings/global-settings.service';
import { FeatureAccessService } from '../../modules/feature-access/feature-access.service';
import { SystemLoggingService } from '../../modules/system-logs/system-logging.service';
import { OutboundQueueService } from './outbound-queue.service';

/** One message to one person, outside the app (the in-app notification is
 * created separately by the caller). */
export interface OutboundNotice {
  userId: string;
  bankId: string | null;
  /** The branch the notice is about, when it is about one branch. */
  branchId?: string | null;
  email: string | null;
  phone: string | null;
  subject: string;
  /** Plain-text body; also the source of the HTML version. */
  text: string;
  /** In-app path (e.g. "/banks/…?tab=subscription") linked from the email. */
  link?: string;
  /** Also send by SMS/WhatsApp — reserved for messages that need action
   * now (payment due today, overdue, suspended): those cost money and
   * people stop reading them if they come for every small thing. */
  sms?: TemplatedMessage;
  /** Send through the Messages page's templates instead of the text above
   * (see MessageCenterService): which message, and its values. */
  message?: { event: string; values: Record<string, unknown>; emailOnly?: boolean };
}

export interface DeliveryTally {
  email: number;
  sms: number;
  whatsapp: number;
  failed: number;
}

/**
 * Sends notices by email (and SMS/WhatsApp when asked), honouring the same
 * switches the welcome message does: the platform-wide
 * EMAIL/SMS/WHATSAPP_NOTIFICATIONS_ENABLED settings and each bank's
 * email-/sms-/whatsapp-notifications feature exclusions.
 *
 * Call it only AFTER the database work is done (never inside a transaction):
 * a slow mail server must not hold a transaction open — that is what made
 * bank onboarding fail after 58 s.
 */
@Injectable()
export class NoticeDeliveryService {
  private readonly logger = new Logger(NoticeDeliveryService.name);

  constructor(
    private readonly mail: MailService,
    private readonly sms: SmsWhatsappService,
    private readonly settings: GlobalSettingsService,
    private readonly featureAccess: FeatureAccessService,
    private readonly systemLogging: SystemLoggingService,
    private readonly queue: OutboundQueueService,
  ) {}

  async deliver(notices: OutboundNotice[], operation: string): Promise<DeliveryTally> {
    const tally: DeliveryTally = { email: 0, sms: 0, whatsapp: 0, failed: 0 };
    if (notices.length === 0) return tally;

    const settings = await this.settings.getAllSettings();
    const exclusions = new Map<string, string[]>();
    const excludedFor = async (bankId: string | null) => {
      const key = bankId ?? '';
      if (!exclusions.has(key)) {
        exclusions.set(key, await this.featureAccess.getExcludedFeaturesForBank(bankId).catch(() => []));
      }
      return exclusions.get(key)!;
    };
    const baseUrl = (process.env.FRONTEND_URL || 'http://localhost:4200').replace(/\/$/, '');
    const failures: string[] = [];
    const smsReady = this.sms.smsStatus().configured;
    const whatsappReady = this.sms.whatsappStatus().configured;

    for (const n of notices) {
      const excluded = await excludedFor(n.bankId);

      if (n.email && this.mail.status().configured && settings['EMAIL_NOTIFICATIONS_ENABLED'] !== false && !excluded.includes('email-notifications')) {
        const url = n.link ? `${baseUrl}${n.link}` : baseUrl;
        const text = `${n.text}\n\nOpen Banking OS: ${url}`;
        const html = this.html(n.subject, n.text, url);
        const ok = await this.mail.send(n.email, n.subject, text, html);
        if (ok) tally.email++;
        else {
          failures.push(`email to user ${n.userId}`);
          // No internet / mail server down: keep it and send it later.
          await this.queue.keep({ channel: 'EMAIL', recipient: n.email, subject: n.subject, text, html, operation, bankId: n.bankId, userId: n.userId });
        }
      }

      // A channel that isn't set up at all is skipped quietly — a warning
      // for it on every run would bury the real failures.
      if (n.sms && n.phone) {
        if (smsReady && settings['SMS_NOTIFICATIONS_ENABLED'] !== false && !excluded.includes('sms-notifications')) {
          if (await this.sms.sendSms(n.phone, n.text, n.sms)) tally.sms++;
          else {
            failures.push(`SMS to user ${n.userId}`);
            await this.queue.keep({ channel: 'SMS', recipient: n.phone, text: n.text, template: n.sms, operation, bankId: n.bankId, userId: n.userId });
          }
        }
        if (whatsappReady && settings['WHATSAPP_NOTIFICATIONS_ENABLED'] !== false && !excluded.includes('whatsapp-notifications')) {
          if (await this.sms.sendWhatsapp(n.phone, n.text, n.sms)) tally.whatsapp++;
          else {
            failures.push(`WhatsApp to user ${n.userId}`);
            await this.queue.keep({ channel: 'WHATSAPP', recipient: n.phone, text: n.text, template: n.sms, operation, bankId: n.bankId, userId: n.userId });
          }
        }
      }
    }

    tally.failed = failures.length;
    if (failures.length > 0) {
      this.systemLogging
        .logError({
          message: `${failures.length} of the messages from ${operation} were not delivered yet (${failures.slice(0, 5).join(', ')}${failures.length > 5 ? ', …' : ''}); they will be sent again automatically. Check Email & SMS under Platform settings if this keeps happening.`,
          severity: 'WARNING',
          category: 'SYSTEM',
          operation,
        })
        .catch(() => undefined);
    }
    this.logger.log(`${operation}: ${tally.email} email, ${tally.sms} SMS, ${tally.whatsapp} WhatsApp sent; ${tally.failed} not delivered.`);
    return tally;
  }

  private html(subject: string, text: string, url: string): string {
    const esc = (v: string) =>
      v.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
    return (
      `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#1f2937;line-height:1.6;max-width:560px">` +
      `<h2 style="font-size:17px;margin:0 0 12px">${esc(subject)}</h2>` +
      `<p style="margin:0 0 16px">${esc(text)}</p>` +
      `<p style="margin:0 0 24px"><a href="${esc(url)}" style="display:inline-block;background:#2563eb;color:#fff;text-decoration:none;padding:9px 16px;border-radius:6px">Open Banking OS</a></p>` +
      `<p style="margin:0;font-size:12px;color:#6b7280">This is an automatic message from Banking OS. Please do not reply to it.</p>` +
      `</div>`
    );
  }
}
