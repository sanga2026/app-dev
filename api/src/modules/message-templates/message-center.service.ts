import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, IsNull } from 'typeorm';
import { runInTransaction, Propagation } from 'typeorm-transactional';
import { MailService } from '../../common/mail/mail.service';
import { MessagePurpose, SmsWhatsappService } from '../../common/sms-whatsapp/sms-whatsapp.service';
import { GlobalSettingsService } from '../global-settings/global-settings.service';
import { FeatureAccessService } from '../feature-access/feature-access.service';
import { OutboundQueueService } from '../../common/messaging/outbound-queue.service';
import { AfterCommit } from '../../common/tenant/after-commit';
import { runAsPlatform } from '../../common/tenant/run-as-platform.util';
import { BankEntity } from '../banks/entities/bank.entity';
import { BranchEntity } from '../branches/entities/branch.entity';
import { MessageTemplateEntity } from './entities/message-template.entity';
import { MessageTemplateDefaultEntity } from './entities/message-template-default.entity';
import { MessageSettingEntity } from './entities/message-setting.entity';
import { MessagePreferenceEntity } from './entities/message-preference.entity';
import { MessageLogEntity, MessageLogStatus } from './entities/message-log.entity';
import { EVENT_BY_KEY, MESSAGE_CHANNELS, MESSAGE_LANGUAGES, OutsideChannel as MessageChannel, MessageEventInfo } from './message-catalog';
import { emailHtml, emailPlain, fill, smsParts, smsVars } from './message-render';

export interface MessageRecipient {
  userId?: string | null;
  email?: string | null;
  phone?: string | null;
  /** en / kn / hi — wins over the bank's language choice. */
  language?: string | null;
}

export interface MessageRequest {
  event: string;
  /** null = a platform message with no bank. */
  bankId: string | null;
  branchId?: string | null;
  to: MessageRecipient;
  /** The event's values, already formatted (see msgMoney / msgDate). */
  values: Record<string, unknown>;
  /** In-app path for {{app.link}}. */
  link?: string;
  /** Only these channels (default: every channel). */
  channels?: MessageChannel[];
  /** Variables in the order an older per-purpose SMS/WhatsApp template
   * expects — used only when the template has no provider id of its own. */
  legacyVars?: string[];
}

export interface MessageTally {
  sent: number;
  queued: number;
  failed: number;
  skipped: number;
}

/** 1234.5 → "1,234.50" (Indian grouping). */
export const msgMoney = (n: unknown) =>
  Number(n ?? 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** → "17-12-2026". */
export const msgDate = (d: unknown) => {
  if (!d) return '';
  const x = new Date(d as any);
  if (isNaN(x.getTime())) return String(d);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(x.getDate())}-${p(x.getMonth() + 1)}-${x.getFullYear()}`;
};

export const msgTime = (d: unknown) => {
  const x = new Date((d as any) ?? Date.now());
  return x.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' });
};

/** "SB001006" → "XX1006". */
export const maskAccount = (n: unknown) => {
  const s = String(n ?? '');
  return s.length > 4 ? `XX${s.slice(-4)}` : s;
};

const maskPhone = (p: string) => {
  const d = p.replace(/\D/g, '');
  return d.length > 4 ? `…${d.slice(-4)}` : d;
};
const maskEmail = (e: string) => {
  const [u, dom] = e.split('@');
  return dom ? `${u.slice(0, 2)}…@${dom}` : '…';
};

interface BankCache {
  bank: BankEntity | null;
  prefs: MessagePreferenceEntity | null;
  settings: MessageSettingEntity[];
  defaults: MessageTemplateDefaultEntity[];
  excluded: string[];
  branches: Map<string, BranchEntity | null>;
}

/**
 * Sends the platform's messages by email, SMS and WhatsApp, in the bank's
 * chosen wording and language, and only on channels that are switched on.
 *
 * A message is NOT sent when (each on its own channel):
 *  - the platform switched the channel off for everyone (Platform settings),
 *  - the bank does not have the channel (feature exclusions on the bank),
 *  - the platform or the bank switched that message off (Messages page —
 *    never for sign-in messages, and banks cannot switch off messages from
 *    the platform),
 *  - the person has no email / mobile number on file,
 *  - the channel's provider is not set up, or an SMS/WhatsApp has no
 *    approved provider template (logged so the bank can see why).
 *
 * Always call it AFTER the database work (use later()): a slow provider must
 * never hold a transaction open.
 */
@Injectable()
export class MessageCenterService {
  private readonly logger = new Logger(MessageCenterService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly mail: MailService,
    private readonly sms: SmsWhatsappService,
    private readonly settings: GlobalSettingsService,
    private readonly featureAccess: FeatureAccessService,
    private readonly queue: OutboundQueueService,
  ) {}

  /** Send once the current request's transaction has committed. Never throws. */
  later(requests: MessageRequest | MessageRequest[], operation: string): void {
    const list = Array.isArray(requests) ? requests : [requests];
    if (!list.length) return;
    AfterCommit.add(() => {
      this.send(list, operation)
        .catch((e) => this.logger.warn(`${operation}: messages not sent: ${e?.message ?? e}`));
    });
  }

  /**
   * Sends now. Always on its own connection, never inside the caller's
   * transaction: its reads switch on platform scope (to see the bank's
   * settings and the platform's templates), which must never leak into a
   * user's request.
   */
  async send(requests: MessageRequest | MessageRequest[], operation: string): Promise<MessageTally> {
    return runInTransaction(() => this.sendNow(requests, operation), { propagation: Propagation.NOT_SUPPORTED });
  }

  private async sendNow(requests: MessageRequest | MessageRequest[], operation: string): Promise<MessageTally> {
    const list = Array.isArray(requests) ? requests : [requests];
    const tally: MessageTally = { sent: 0, queued: 0, failed: 0, skipped: 0 };
    if (!list.length) return tally;

    const global = await this.settings.getAllSettings().catch(() => ({} as Record<string, any>));
    const platformSettings = await runAsPlatform(this.dataSource, () =>
      this.dataSource.getRepository(MessageSettingEntity).find({ where: { bankId: IsNull() } }),
    );
    const banks = new Map<string, BankCache>();
    const templates = new Map<string, MessageTemplateEntity[]>();

    for (const req of list) {
      const event = EVENT_BY_KEY[req.event];
      if (!event) {
        this.logger.warn(`Unknown message ${req.event} — not sent.`);
        continue;
      }
      try {
        const cache = await this.bankCache(req.bankId, banks);
        const branch = req.branchId ? await this.branch(req.bankId, req.branchId, cache) : null;
        const values = this.baseValues(req, cache, branch);
        const language = this.language(req, cache, branch);
        const tplKey = `${req.bankId ?? ''}|${req.event}`;
        if (!templates.has(tplKey)) templates.set(tplKey, await this.templatesFor(req.bankId, req.event));

        for (const channel of req.channels ?? MESSAGE_CHANNELS) {
          const outcome = await this.sendOne(req, event, channel, language, values, cache, platformSettings, global, templates.get(tplKey)!, operation);
          if (outcome) tally[outcome]++;
        }
      } catch (e: any) {
        this.logger.warn(`${operation}: ${req.event} not sent: ${e?.message ?? e}`);
        tally.failed++;
      }
    }
    if (tally.sent || tally.queued || tally.failed) {
      this.logger.log(`${operation}: ${tally.sent} sent, ${tally.queued} waiting to send again, ${tally.failed} failed, ${tally.skipped} not sent.`);
    }
    return tally;
  }

  /** Is this message switched on for this bank and channel? */
  static isOn(event: MessageEventInfo, channel: string, bankId: string | null, bankSettings: MessageSettingEntity[], platformSettings: MessageSettingEntity[]): boolean {
    if (event.required) return true;
    const platform = platformSettings.find((s) => s.eventKey === event.key && s.channel === channel);
    if (platform && !platform.enabled) return false;
    if (event.audience === 'BANK' || !bankId) return true;
    const own = bankSettings.find((s) => s.eventKey === event.key && s.channel === channel);
    return own ? own.enabled : true;
  }

  /** The template a bank sends: its own choice, else the platform's
   * default, else any delivered one — in the language, else in English. */
  static pick(list: MessageTemplateEntity[], defaults: MessageTemplateDefaultEntity[], eventKey: string, channel: string, language: string): MessageTemplateEntity | null {
    for (const lang of language === 'en' ? ['en'] : [language, 'en']) {
      const own = defaults.find((d) => d.eventKey === eventKey && d.channel === channel && d.language === lang);
      const chosen = own && list.find((t) => t.id === own.templateId && t.isActive);
      if (chosen) return chosen;
      const of = list.filter((t) => t.bankId === null && t.channel === channel && t.language === lang && t.isActive);
      const platformDefault = of.find((t) => t.isDefault) ?? of.find((t) => t.code);
      if (platformDefault) return platformDefault;
    }
    return null;
  }

  private async sendOne(
    req: MessageRequest, event: MessageEventInfo, channel: MessageChannel, language: string, values: Record<string, unknown>,
    cache: BankCache, platformSettings: MessageSettingEntity[], global: Record<string, any>, list: MessageTemplateEntity[], operation: string,
  ): Promise<keyof MessageTally | null> {
    const address = channel === 'EMAIL' ? req.to.email?.trim() : req.to.phone?.trim();
    if (!address) return null; // nothing on file — nothing to do
    const globalKey = channel === 'EMAIL' ? 'EMAIL_NOTIFICATIONS_ENABLED' : channel === 'SMS' ? 'SMS_NOTIFICATIONS_ENABLED' : 'WHATSAPP_NOTIFICATIONS_ENABLED';
    if (global[globalKey] === false) return null;
    const feature = channel === 'EMAIL' ? 'email-notifications' : channel === 'SMS' ? 'sms-notifications' : 'whatsapp-notifications';
    if (cache.excluded.includes(feature)) return null;
    if (!MessageCenterService.isOn(event, channel, req.bankId, cache.settings, platformSettings)) return null;
    const ready = channel === 'EMAIL' ? this.mail.status().configured : channel === 'SMS' ? this.sms.smsAccountReady() : this.sms.whatsappAccountReady();
    if (!ready) return null; // provider not set up: Platform settings shows it

    const template = MessageCenterService.pick(list, cache.defaults, event.key, channel, language);
    const log: Partial<MessageLogEntity> = {
      bankId: req.bankId, branchId: req.branchId ?? null, eventKey: event.key, channel,
      recipient: channel === 'EMAIL' ? maskEmail(address) : maskPhone(address),
      language: template?.language ?? language, templateId: template?.id ?? null, parts: 1,
    };
    if (!template) return this.log(log, 'SKIPPED', 'No active template for this message.') as Promise<'skipped'>;

    if (channel === 'EMAIL') {
      const subject = fill(template.subject ?? '', values).slice(0, 200) || event.label;
      const body = fill(template.body, values);
      const sender = cache.prefs?.senderName?.trim() || cache.bank?.name || 'Banking OS';
      const html = emailHtml(subject, body, {
        sender, accent: cache.prefs?.accentColor ?? undefined,
        footer: cache.prefs?.emailFooter?.trim() || `This is an automatic message from ${sender}. Please do not reply to it.`,
      });
      const text = emailPlain(body);
      const ok = await this.mail.send(address, subject, text, html);
      if (ok) return this.log(log, 'SENT') as Promise<'sent'>;
      const row = await this.log(log, 'QUEUED', 'Not delivered yet — it will be sent again automatically.', true);
      await this.queue.keep({ channel: 'EMAIL', recipient: address, subject, text, html, operation, bankId: req.bankId, userId: req.to.userId ?? null, messageLogId: row });
      return 'queued';
    }

    const text = fill(template.body, values);
    const purpose: MessagePurpose = event.legacyPurpose ?? 'GENERAL';
    const own = template.providerTemplateId?.trim() || null;
    if (!own && !(channel === 'SMS' ? this.sms.hasSmsTemplate(purpose) : this.sms.hasWhatsappTemplate(purpose))) {
      return this.log(log, 'SKIPPED', `No approved ${channel === 'SMS' ? 'SMS (DLT)' : 'WhatsApp'} template id on "${template.name}".`) as Promise<'skipped'>;
    }
    const vars = own ? smsVars(template.body, values) : (req.legacyVars ?? smsVars(template.body, values));
    const templated = { purpose, vars, templateId: own };
    log.parts = channel === 'SMS' ? Math.max(1, smsParts(text).parts) : 1;
    const ok = channel === 'SMS' ? await this.sms.sendSms(address, text, templated) : await this.sms.sendWhatsapp(address, text, templated);
    if (ok) return this.log(log, 'SENT') as Promise<'sent'>;
    const row = await this.log(log, 'QUEUED', 'Not delivered yet — it will be sent again automatically.', true);
    await this.queue.keep({ channel, recipient: address, text, template: templated, operation, bankId: req.bankId, userId: req.to.userId ?? null, messageLogId: row });
    return 'queued';
  }

  private async log(row: Partial<MessageLogEntity>, status: MessageLogStatus, reason?: string, returnId = false): Promise<any> {
    try {
      const saved = await this.dataSource.getRepository(MessageLogEntity).save({
        ...row, status, reason: reason?.slice(0, 300) ?? null, sentAt: status === 'SENT' ? new Date() : null,
      });
      if (returnId) return saved.id;
    } catch (e: any) {
      this.logger.warn(`Message log not written: ${e?.message ?? e}`);
      if (returnId) return null;
    }
    return status === 'SENT' ? 'sent' : status === 'QUEUED' ? 'queued' : status === 'FAILED' ? 'failed' : 'skipped';
  }

  private async bankCache(bankId: string | null, banks: Map<string, BankCache>): Promise<BankCache> {
    const key = bankId ?? '';
    if (banks.has(key)) return banks.get(key)!;
    const cache: BankCache = { bank: null, prefs: null, settings: [], defaults: [], excluded: [], branches: new Map() };
    if (bankId) {
      await runAsPlatform(this.dataSource, async () => {
        cache.bank = await this.dataSource.getRepository(BankEntity).findOne({ where: { id: bankId } });
        cache.prefs = await this.dataSource.getRepository(MessagePreferenceEntity).findOne({ where: { bankId } });
        cache.settings = await this.dataSource.getRepository(MessageSettingEntity).find({ where: { bankId } });
        cache.defaults = await this.dataSource.getRepository(MessageTemplateDefaultEntity).find({ where: { bankId } });
      }, bankId);
      cache.excluded = await this.featureAccess.getExcludedFeaturesForBank(bankId).catch(() => []);
    }
    banks.set(key, cache);
    return cache;
  }

  private async branch(bankId: string | null, branchId: string, cache: BankCache): Promise<BranchEntity | null> {
    if (!cache.branches.has(branchId)) {
      const b = await runAsPlatform(this.dataSource, () => this.dataSource.getRepository(BranchEntity).findOne({ where: { id: branchId } }), bankId);
      cache.branches.set(branchId, b);
    }
    return cache.branches.get(branchId) ?? null;
  }

  private async templatesFor(bankId: string | null, eventKey: string): Promise<MessageTemplateEntity[]> {
    return runAsPlatform(this.dataSource, () =>
      this.dataSource.getRepository(MessageTemplateEntity).find({
        where: bankId ? [{ bankId, eventKey }, { bankId: IsNull(), eventKey }] : [{ bankId: IsNull(), eventKey }],
      }), bankId);
  }

  private language(req: MessageRequest, cache: BankCache, branch: BranchEntity | null): string {
    const ok = (l?: string | null) => !!l && (MESSAGE_LANGUAGES as readonly string[]).includes(l);
    if (ok(req.to.language)) return req.to.language!;
    const pref = cache.prefs?.language ?? 'BRANCH';
    if (pref !== 'BRANCH' && ok(pref)) return pref;
    if (ok(branch?.dataEntryLanguage)) return branch!.dataEntryLanguage;
    return 'en';
  }

  private baseValues(req: MessageRequest, cache: BankCache, branch: BranchEntity | null): Record<string, unknown> {
    const appUrl = (process.env.FRONTEND_URL || 'http://localhost:4200').replace(/\/$/, '');
    const b = cache.bank;
    return {
      'bank.name': b?.name ?? '',
      'bank.phone': b?.hqPhone ?? '',
      'bank.email': b?.hqEmail ?? '',
      'bank.website': b?.website ?? '',
      'branch.name': branch?.name ?? '',
      'branch.code': branch?.branchCode ?? '',
      'branch.ifsc': branch?.ifsc ?? '',
      'branch.phone': branch?.phone ?? b?.hqPhone ?? '',
      'branch.city': branch?.city ?? '',
      'app.signIn': `${appUrl}/login`,
      'app.link': req.link ? `${appUrl}${req.link}` : appUrl,
      ...req.values,
    };
  }
}
