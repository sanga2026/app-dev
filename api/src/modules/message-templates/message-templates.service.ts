import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, Repository } from 'typeorm';
import { UserEntity } from '../users/entities/user.entity';
import { BankEntity } from '../banks/entities/bank.entity';
import { BankSubscriptionEntity } from '../banks/entities/bank-subscription.entity';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import { CodedBadRequestException, CodedForbiddenException, CodedNotFoundException } from '../../common/utils/coded-exception.util';
import { MailService } from '../../common/mail/mail.service';
import { SmsWhatsappService } from '../../common/sms-whatsapp/sms-whatsapp.service';
import { FeatureAccessService } from '../feature-access/feature-access.service';
import { MessageTemplateEntity } from './entities/message-template.entity';
import { MessageTemplateDefaultEntity } from './entities/message-template-default.entity';
import { MessageSettingEntity } from './entities/message-setting.entity';
import { MessagePreferenceEntity } from './entities/message-preference.entity';
import { MessageLogEntity } from './entities/message-log.entity';
import {
  ALL_CHANNELS, EVENT_BY_KEY, LIMITS, MESSAGE_CHANNELS, MESSAGE_EVENTS, MESSAGE_LANGUAGES, MESSAGE_SECTIONS, MessageChannel,
  VALUE_GROUPS, channelsOf, sampleValues, valuesFor,
} from './message-catalog';
import { NotificationsService } from '../notifications/notifications.service';
import { dltText, emailHtml, emailPlain, fill, smsParts, smsVars, tokensIn } from './message-render';
import { MessageCenterService } from './message-center.service';
import {
  CopyMessageTemplateDto, CreateMessageTemplateDto, MessageLogQueryDto, PreviewMessageDto, SetMessageDefaultDto,
  SetMessageEnabledDto, SetMessagesEnabledDto, UpdateMessagePreferencesDto, UpdateMessageTemplateDto,
} from './dto/message-template.dto';

const FEATURE: Partial<Record<MessageChannel, string>> = { EMAIL: 'email-notifications', SMS: 'sms-notifications', WHATSAPP: 'whatsapp-notifications' };

/**
 * The Messages page — for the platform and for each bank.
 *
 *  - Templates delivered with the platform (bankId NULL with a code) are
 *    read-only for everyone: banks copy them, the platform may only fill in
 *    the provider's template id or switch one off.
 *  - The platform can write its own templates and choose which one every
 *    bank gets by default; banks write or copy their own and choose theirs.
 *  - Messages are on for a new bank; a bank switches its customer and staff
 *    messages off per channel (cost), the platform can switch any message off
 *    for every bank. Sign-in messages are always on.
 */
@Injectable()
export class MessageTemplatesService {
  constructor(
    @InjectRepository(MessageTemplateEntity) private readonly repo: Repository<MessageTemplateEntity>,
    @InjectRepository(MessageTemplateDefaultEntity) private readonly defaults: Repository<MessageTemplateDefaultEntity>,
    @InjectRepository(MessageSettingEntity) private readonly settings: Repository<MessageSettingEntity>,
    @InjectRepository(MessagePreferenceEntity) private readonly prefs: Repository<MessagePreferenceEntity>,
    @InjectRepository(MessageLogEntity) private readonly logs: Repository<MessageLogEntity>,
    @InjectRepository(BankEntity) private readonly banks: Repository<BankEntity>,
    @InjectRepository(BankSubscriptionEntity) private readonly subs: Repository<BankSubscriptionEntity>,
    private readonly mail: MailService,
    private readonly sms: SmsWhatsappService,
    private readonly featureAccess: FeatureAccessService,
    private readonly center: MessageCenterService,
    private readonly dataSource: DataSource,
    private readonly notifications: NotificationsService,
  ) {}

  private bankOf(user: UserEntity): string | null {
    return TenantScope.isPlatformUser(user) ? null : user.bankId ?? null;
  }

  private assertStaff(user: UserEntity) {
    if (!TenantScope.isPlatformUser(user) && !user.bankId) {
      throw new CodedForbiddenException('MESSAGES.NO_BANK', 'Only bank or platform staff can manage messages.');
    }
  }

  // ── What exists ─────────────────────────────────────────────────────────

  catalog(user: UserEntity) {
    const platform = TenantScope.isPlatformUser(user);
    return {
      isPlatform: platform,
      channels: ALL_CHANNELS,
      languages: MESSAGE_LANGUAGES,
      limits: LIMITS,
      sections: MESSAGE_SECTIONS,
      events: MESSAGE_EVENTS.map((e) => ({
        ...e,
        values: valuesFor(e.key),
        groups: e.groups.map((g) => ({ key: g, label: VALUE_GROUPS[g]?.label ?? g, values: VALUE_GROUPS[g]?.values ?? [] })),
      })),
      providers: {
        EMAIL: this.mail.status().configured,
        SMS: this.sms.smsAccountReady(),
        WHATSAPP: this.sms.whatsappAccountReady(),
        IN_APP: true,
      },
    };
  }

  /** Every message with, per channel: on/off, who may change it, and the
   * template in use per language. */
  async overview(user: UserEntity) {
    this.assertStaff(user);
    this.notifications.forgetCache();
    const bankId = this.bankOf(user);
    const [templates, platformSettings, bankSettings, chosen, excluded, counts] = await Promise.all([
      this.repo.find({ where: bankId ? [{ bankId: IsNull() }, { bankId }] : [{ bankId: IsNull() }] }),
      this.settings.find({ where: { bankId: IsNull() } }),
      bankId ? this.settings.find({ where: { bankId } }) : Promise.resolve([]),
      bankId ? this.defaults.find({ where: { bankId } }) : Promise.resolve([]),
      bankId ? this.featureAccess.getExcludedFeaturesForBank(bankId).catch(() => [] as string[]) : Promise.resolve([] as string[]),
      this.monthCounts(bankId),
    ]);
    const bellCounts = await this.bellCounts(bankId);
    return MESSAGE_EVENTS.map((e) => ({
      key: e.key,
      channels: Object.fromEntries(
        channelsOf(e).map((ch) => {
          const platformOff = platformSettings.some((s) => s.eventKey === e.key && s.channel === ch && !s.enabled);
          const own = bankSettings.find((s) => s.eventKey === e.key && s.channel === ch);
          const notInPlan = !!bankId && !!FEATURE[ch] && excluded.includes(FEATURE[ch]!);
          const lock = e.required ? 'REQUIRED'
            : bankId && (e.audience === 'BANK' || e.audience === 'PLATFORM') ? 'PLATFORM'
            : bankId && platformOff ? 'PLATFORM_OFF'
            : notInPlan ? 'NOT_IN_PLAN' : null;
          const enabled = e.required ? true
            : notInPlan ? false
            : bankId ? !platformOff && (e.audience === 'BANK' || e.audience === 'PLATFORM' || (own ? own.enabled : true))
            : !platformOff;
          const list = templates.filter((t) => t.eventKey === e.key && t.channel === ch);
          const inUse = Object.fromEntries(
            MESSAGE_LANGUAGES.map((lang) => {
              const t = MessageCenterService.pick(list, chosen, e.key, ch, lang);
              return [lang, t ? { id: t.id, name: t.name, language: t.language, standard: t.bankId === null, ownChoice: chosen.some((c) => c.eventKey === e.key && c.channel === ch && c.language === lang) } : null];
            }),
          );
          const sent = ch === 'IN_APP' ? bellCounts[e.inApp?.type ?? ''] ?? 0 : counts[`${e.key}|${ch}`] ?? 0;
          return [ch, { enabled, lock, inUse, templates: list.length, sentThisMonth: sent }];
        }),
      ),
    }));
  }

  /** Bell messages delivered this month, per notification type (for this bank's staff). */
  private async bellCounts(bankId: string | null): Promise<Record<string, number>> {
    const from = new Date();
    from.setDate(1);
    from.setHours(0, 0, 0, 0);
    const rows: { type: string; n: number }[] = await this.dataSource.query(
      `SELECT n.type, COUNT(*)::int AS n FROM notifications n JOIN users u ON u.id = n."recipientId"
        WHERE n.created_at >= $1 AND ($2::uuid IS NULL OR u."bankId" = $2) GROUP BY n.type`,
      [from, bankId],
    );
    return Object.fromEntries(rows.map((r) => [r.type, Number(r.n)]));
  }

  private async monthCounts(bankId: string | null): Promise<Record<string, number>> {
    const from = new Date();
    from.setDate(1);
    from.setHours(0, 0, 0, 0);
    const qb = this.logs.createQueryBuilder('l')
      .select('l.eventKey', 'eventKey').addSelect('l.channel', 'channel').addSelect('COUNT(*)::int', 'n')
      .where(`l.status = 'SENT'`).andWhere('l.createdAt >= :from', { from })
      .groupBy('l.eventKey').addGroupBy('l.channel');
    if (bankId) qb.andWhere('l.bankId = :bankId', { bankId });
    const rows = await qb.getRawMany<{ eventKey: string; channel: string; n: number }>();
    return Object.fromEntries(rows.map((r) => [`${r.eventKey}|${r.channel}`, Number(r.n)]));
  }

  // ── Templates ───────────────────────────────────────────────────────────

  async list(user: UserEntity, q: { eventKey?: string; channel?: string; language?: string }) {
    this.assertStaff(user);
    const bankId = this.bankOf(user);
    const f: any = {};
    if (q.eventKey) f.eventKey = q.eventKey;
    if (q.channel) f.channel = q.channel;
    if (q.language) f.language = q.language;
    const rows = await this.repo.find({
      where: bankId ? [{ ...f, bankId: IsNull() }, { ...f, bankId }] : [{ ...f, bankId: IsNull() }],
      order: { eventKey: 'ASC', channel: 'ASC', language: 'ASC', name: 'ASC' },
      take: 1000,
    });
    const chosen = bankId ? await this.defaults.find({ where: { bankId } }) : [];
    return rows.map((r) => this.view(r, bankId, chosen));
  }

  async get(id: string, user: UserEntity) {
    this.notifications.forgetCache();
    const t = await this.findVisible(id, user);
    const bankId = this.bankOf(user);
    const chosen = bankId ? await this.defaults.find({ where: { bankId } }) : [];
    return this.view(t, bankId, chosen);
  }

  private view(t: MessageTemplateEntity, bankId: string | null, chosen: MessageTemplateDefaultEntity[]) {
    const delivered = t.bankId === null && !!t.code;
    return {
      id: t.id, bankId: t.bankId, code: t.code, eventKey: t.eventKey, channel: t.channel, language: t.language,
      name: t.name, subject: t.subject, body: t.body, providerTemplateId: t.providerTemplateId,
      isDefault: t.isDefault, isActive: t.isActive, copiedFromId: t.copiedFromId, updatedAt: t.updatedAt,
      standard: t.bankId === null, delivered,
      inUseByBank: !!bankId && chosen.some((c) => c.templateId === t.id),
      // What this user may change: the wording, or only the provider id / on-off.
      canEdit: bankId ? t.bankId === bankId : t.bankId === null && !delivered,
      canEditProviderId: bankId ? t.bankId === bankId : t.bankId === null,
      canDelete: bankId ? t.bankId === bankId : t.bankId === null && !delivered,
      dltText: t.channel === 'SMS' ? dltText(t.body) : null,
    };
  }

  private async findVisible(id: string, user: UserEntity) {
    this.assertStaff(user);
    const bankId = this.bankOf(user);
    const t = await this.repo.findOne({ where: bankId ? [{ id, bankId: IsNull() }, { id, bankId }] : [{ id, bankId: IsNull() }] });
    if (!t) throw new CodedNotFoundException('MESSAGES.TEMPLATE_NOT_FOUND', 'Message template not found.');
    return t;
  }

  private checkBody(eventKey: string, channel: string, subject: string | null | undefined, body: string) {
    const e = EVENT_BY_KEY[eventKey];
    if (!e || !channelsOf(e).includes(channel as MessageChannel)) {
      throw new CodedBadRequestException('MESSAGES.WRONG_CHANNEL', 'This message is not sent on that channel.');
    }
    const max = channel === 'EMAIL' ? LIMITS.emailBody : channel === 'SMS' ? LIMITS.smsBody : channel === 'IN_APP' ? LIMITS.inAppBody : LIMITS.whatsappBody;
    if (!body.trim()) throw new CodedBadRequestException('MESSAGES.BODY_REQUIRED', 'Write the message text.');
    if (body.length > max) throw new CodedBadRequestException('MESSAGES.BODY_TOO_LONG', `This message is too long (at most ${max} characters).`, { max });
    if (channel === 'EMAIL' && !subject?.trim()) throw new CodedBadRequestException('MESSAGES.SUBJECT_REQUIRED', 'Write the email subject.');
    if (channel === 'IN_APP' && !subject?.trim()) throw new CodedBadRequestException('MESSAGES.TITLE_REQUIRED', 'Write the alert title.');
    if (channel === 'IN_APP' && (subject ?? '').length > LIMITS.inAppTitle) {
      throw new CodedBadRequestException('MESSAGES.TITLE_TOO_LONG', `The alert title is too long (at most ${LIMITS.inAppTitle} characters).`, { max: LIMITS.inAppTitle });
    }
    const allowed = new Set(valuesFor(eventKey).map((v) => v.key));
    const unknown = [...tokensIn(body), ...tokensIn(subject ?? '')].filter((k) => !allowed.has(k));
    if (unknown.length) {
      throw new CodedBadRequestException('MESSAGES.UNKNOWN_VALUE', `This message cannot use {{${unknown[0]}}}. Pick values from the list.`, { value: `{{${unknown[0]}}}` });
    }
    // A password never goes in an email: email is often read on shared
    // computers and kept for years. It goes only to the user's own phone.
    if (channel !== 'SMS' && channel !== 'WHATSAPP' && [...tokensIn(body), ...tokensIn(subject ?? '')].includes('staff.password')) {
      throw new CodedBadRequestException('MESSAGES.NO_PASSWORD_IN_EMAIL', 'The temporary password can only be sent by SMS or WhatsApp, never by email.');
    }
  }

  async create(dto: CreateMessageTemplateDto, user: UserEntity) {
    this.assertStaff(user);
    const bankId = this.bankOf(user);
    this.checkBody(dto.eventKey, dto.channel, dto.subject, dto.body);
    const saved = await this.repo.save(this.repo.create({
      bankId, code: null, eventKey: dto.eventKey, channel: dto.channel as any, language: dto.language,
      name: dto.name.trim(), subject: dto.channel === 'EMAIL' || dto.channel === 'IN_APP' ? dto.subject?.trim() ?? null : null,
      body: dto.body, providerTemplateId: dto.channel === 'EMAIL' || dto.channel === 'IN_APP' ? null : dto.providerTemplateId?.trim() || null,
      isDefault: false, isActive: true, createdById: user.id, updatedById: user.id,
    }));
    return this.get(saved.id, user);
  }

  async update(id: string, dto: UpdateMessageTemplateDto, user: UserEntity) {
    const t = await this.findVisible(id, user);
    const bankId = this.bankOf(user);
    const v = this.view(t, bankId, []);
    const wording = dto.name !== undefined || dto.subject !== undefined || dto.body !== undefined || dto.language !== undefined;
    if (wording && !v.canEdit) {
      throw new CodedForbiddenException(
        v.delivered ? 'MESSAGES.DELIVERED_READ_ONLY' : 'MESSAGES.NOT_YOURS',
        v.delivered ? 'Messages delivered with the platform cannot be changed. Copy it and change the copy.' : 'Only the bank that made this message can change it.',
      );
    }
    if ((dto.providerTemplateId !== undefined || dto.isActive !== undefined || dto.isDefault !== undefined) && !v.canEditProviderId) {
      throw new CodedForbiddenException('MESSAGES.NOT_YOURS', 'Only the bank that made this message can change it.');
    }
    if (dto.name !== undefined) t.name = dto.name.trim();
    if (dto.language !== undefined) t.language = dto.language;
    if (dto.subject !== undefined && (t.channel === 'EMAIL' || t.channel === 'IN_APP')) t.subject = dto.subject.trim();
    if (dto.body !== undefined) t.body = dto.body;
    if (wording) this.checkBody(t.eventKey, t.channel, t.subject, t.body);
    if (dto.providerTemplateId !== undefined && t.channel !== 'EMAIL' && t.channel !== 'IN_APP') t.providerTemplateId = dto.providerTemplateId.trim() || null;
    if (dto.isActive !== undefined) {
      if (!dto.isActive && t.isDefault) throw new CodedBadRequestException('MESSAGES.DEFAULT_CANNOT_BE_OFF', 'Choose another message to send by default before switching this one off.');
      if (!dto.isActive && (await this.defaults.count({ where: { templateId: t.id } }))) {
        throw new CodedBadRequestException('MESSAGES.IN_USE', 'This message is chosen for sending. Choose another one first.');
      }
      t.isActive = dto.isActive;
    }
    t.updatedById = user.id;
    await this.repo.save(t);
    if (dto.isDefault && t.bankId === null) await this.makePlatformDefault(t);
    return this.get(t.id, user);
  }

  async copy(id: string, dto: CopyMessageTemplateDto, user: UserEntity) {
    const src = await this.findVisible(id, user);
    const bankId = this.bankOf(user);
    const saved = await this.repo.save(this.repo.create({
      bankId, code: null, eventKey: src.eventKey, channel: src.channel, language: dto.language ?? src.language,
      name: (dto.name?.trim() || `${src.name} (copy)`).slice(0, 150), subject: src.subject, body: src.body,
      // A copy is new wording: it needs its own approved SMS/WhatsApp template.
      providerTemplateId: null, isDefault: false, isActive: true, copiedFromId: src.id, createdById: user.id, updatedById: user.id,
    }));
    return this.get(saved.id, user);
  }

  async remove(id: string, user: UserEntity) {
    const t = await this.findVisible(id, user);
    if (!this.view(t, this.bankOf(user), []).canDelete) {
      throw new CodedForbiddenException('MESSAGES.DELIVERED_CANNOT_DELETE', 'Messages delivered with the platform cannot be deleted. Switch it off instead.');
    }
    if (t.isDefault) throw new CodedBadRequestException('MESSAGES.DEFAULT_CANNOT_DELETE', 'This message is sent by default. Choose another one first.');
    if (await this.defaults.count({ where: { templateId: t.id } })) {
      throw new CodedBadRequestException('MESSAGES.IN_USE', 'This message is chosen for sending. Choose another one first.');
    }
    await this.repo.delete({ id: t.id });
    return { success: true };
  }

  private async makePlatformDefault(t: MessageTemplateEntity) {
    if (!t.isActive) throw new CodedBadRequestException('MESSAGES.INACTIVE', 'Switch this message on before choosing it.');
    await this.repo.update({ bankId: IsNull(), eventKey: t.eventKey, channel: t.channel, language: t.language, isDefault: true }, { isDefault: false });
    await this.repo.update({ id: t.id }, { isDefault: true });
  }

  /** Bank: which template goes out. Platform: which one every bank gets. */
  async setDefault(dto: SetMessageDefaultDto, user: UserEntity) {
    this.assertStaff(user);
    const bankId = this.bankOf(user);
    if (!bankId) {
      if (!dto.templateId) throw new CodedBadRequestException('MESSAGES.TEMPLATE_REQUIRED', 'Choose the message to send.');
      const t = await this.findVisible(dto.templateId, user);
      this.assertMatches(t, dto);
      await this.makePlatformDefault(t);
      return this.overview(user);
    }
    if (!dto.templateId) {
      await this.defaults.delete({ bankId, eventKey: dto.eventKey, channel: dto.channel, language: dto.language });
      return this.overview(user);
    }
    const t = await this.findVisible(dto.templateId, user);
    this.assertMatches(t, dto);
    if (!t.isActive) throw new CodedBadRequestException('MESSAGES.INACTIVE', 'Switch this message on before choosing it.');
    // The platform's default needs no saved choice: the bank keeps following it.
    if (t.bankId === null && t.isDefault) {
      await this.defaults.delete({ bankId, eventKey: dto.eventKey, channel: dto.channel, language: dto.language });
      return this.overview(user);
    }
    const existing = await this.defaults.findOne({ where: { bankId, eventKey: dto.eventKey, channel: dto.channel, language: dto.language } });
    if (existing) {
      existing.templateId = t.id;
      existing.updatedById = user.id;
      await this.defaults.save(existing);
    } else {
      await this.defaults.save(this.defaults.create({ bankId, eventKey: dto.eventKey, channel: dto.channel, language: dto.language, templateId: t.id, updatedById: user.id }));
    }
    return this.overview(user);
  }

  private assertMatches(t: MessageTemplateEntity, dto: { eventKey: string; channel: string; language: string }) {
    if (t.eventKey !== dto.eventKey || t.channel !== dto.channel) {
      throw new CodedBadRequestException('MESSAGES.TYPE_MISMATCH', 'That template is for a different message or channel.');
    }
    if (t.language !== dto.language) {
      throw new CodedBadRequestException('MESSAGES.LANGUAGE_MISMATCH', 'That template is in a different language.');
    }
  }

  // ── On / off ────────────────────────────────────────────────────────────

  async setEnabled(dto: SetMessageEnabledDto, user: UserEntity) {
    this.assertStaff(user);
    const bankId = this.bankOf(user);
    const e = EVENT_BY_KEY[dto.eventKey];
    if (e.required) throw new CodedBadRequestException('MESSAGES.REQUIRED', 'Sign-in messages cannot be switched off: without them a new user cannot sign in.');
    if (bankId && (e.audience === 'BANK' || e.audience === 'PLATFORM')) throw new CodedForbiddenException('MESSAGES.PLATFORM_ONLY', 'Messages from the platform can only be switched off by the platform.');
    if (!channelsOf(e).includes(dto.channel as MessageChannel)) throw new CodedBadRequestException('MESSAGES.WRONG_CHANNEL', 'This message is not sent on that channel.');
    await this.saveSetting(bankId, dto.eventKey, dto.channel, dto.enabled, user.id);
    return this.overview(user);
  }

  /** Every message of a section (and channel) on or off at once. */
  async setManyEnabled(dto: SetMessagesEnabledDto, user: UserEntity) {
    this.assertStaff(user);
    const bankId = this.bankOf(user);
    const events = MESSAGE_EVENTS.filter((e) => !e.required && (!dto.section || e.section === dto.section) && !(bankId && (e.audience === 'BANK' || e.audience === 'PLATFORM')));
    for (const e of events) {
      const chs = channelsOf(e);
      for (const ch of dto.channel ? [dto.channel].filter((c) => chs.includes(c as MessageChannel)) : chs) await this.saveSetting(bankId, e.key, ch, dto.enabled, user.id);
    }
    return this.overview(user);
  }

  private async saveSetting(bankId: string | null, eventKey: string, channel: string, enabled: boolean, userId: string) {
    const existing = await this.settings.findOne({ where: { bankId: bankId ?? IsNull(), eventKey, channel } });
    if (existing) {
      existing.enabled = enabled;
      existing.updatedById = userId;
      await this.settings.save(existing);
    } else {
      await this.settings.save(this.settings.create({ bankId, eventKey, channel, enabled, updatedById: userId }));
    }
  }

  // ── Look and language ───────────────────────────────────────────────────

  async getPreferences(user: UserEntity) {
    const bankId = this.bankOf(user);
    if (!bankId) return null;
    const p = await this.prefs.findOne({ where: { bankId } });
    const bank = await this.banks.findOne({ where: { id: bankId } });
    return { language: p?.language ?? 'BRANCH', senderName: p?.senderName ?? '', accentColor: p?.accentColor ?? '', emailFooter: p?.emailFooter ?? '', bankName: bank?.name ?? '' };
  }

  async setPreferences(dto: UpdateMessagePreferencesDto, user: UserEntity) {
    const bankId = this.bankOf(user);
    if (!bankId) throw new CodedForbiddenException('MESSAGES.BANK_ONLY', 'Only a bank sets how its own messages look.');
    const p = (await this.prefs.findOne({ where: { bankId } })) ?? this.prefs.create({ bankId });
    if (dto.language !== undefined) p.language = dto.language;
    if (dto.senderName !== undefined) p.senderName = dto.senderName.trim() || null;
    if (dto.accentColor !== undefined) p.accentColor = dto.accentColor || null;
    if (dto.emailFooter !== undefined) p.emailFooter = dto.emailFooter.trim() || null;
    p.updatedById = user.id;
    await this.prefs.save(p);
    return this.getPreferences(user);
  }

  // ── Preview and test ────────────────────────────────────────────────────

  private async sample(eventKey: string, user: UserEntity) {
    const values: Record<string, unknown> = sampleValues(eventKey);
    const bankId = this.bankOf(user);
    if (bankId) {
      const bank = await this.banks.findOne({ where: { id: bankId } });
      if (bank) {
        values['bank.name'] = bank.name;
        if (bank.hqPhone) values['bank.phone'] = bank.hqPhone;
        if (bank.hqEmail) values['bank.email'] = bank.hqEmail;
        if (bank.website) values['bank.website'] = bank.website;
      }
    }
    return values;
  }

  async preview(dto: PreviewMessageDto, user: UserEntity) {
    this.assertStaff(user);
    const values = await this.sample(dto.eventKey, user);
    const allowed = new Set(valuesFor(dto.eventKey).map((v) => v.key));
    const unknown = [...tokensIn(dto.body), ...tokensIn(dto.subject ?? '')].filter((k) => !allowed.has(k));
    const text = fill(dto.body, values);
    if (dto.channel === 'IN_APP') return { subject: fill(dto.subject ?? '', values), text, unknown };
    if (dto.channel === 'EMAIL') {
      const p = await this.getPreferences(user);
      const sender = p?.senderName || p?.bankName || 'Banking OS';
      const subject = fill(dto.subject ?? '', values);
      return {
        subject, text: emailPlain(text), unknown,
        html: emailHtml(subject, text, { sender, accent: p?.accentColor || undefined, footer: p?.emailFooter || `This is an automatic message from ${sender}. Please do not reply to it.` }),
      };
    }
    const parts = smsParts(text);
    return { text, unknown, ...parts, dltText: dltText(dto.body), vars: smsVars(dto.body, values) };
  }

  /** Sends one template to the signed-in user, with sample values. */
  async testSend(id: string, user: UserEntity) {
    const t = await this.findVisible(id, user);
    if (t.channel === 'IN_APP') {
      const values = await this.sample(t.eventKey, user);
      await this.notifications.deliverTest(user.id, `[Test] ${fill(t.subject ?? '', values)}`, fill(t.body, values));
      return { success: true, to: 'bell' };
    }
    const address = t.channel === 'EMAIL' ? user.email : user.phoneNumber;
    if (!address) {
      throw t.channel === 'EMAIL'
        ? new CodedBadRequestException('MESSAGES.TEST_NO_EMAIL', 'Your user has no email address to send the test to.')
        : new CodedBadRequestException('MESSAGES.TEST_NO_PHONE', 'Your user has no mobile number to send the test to.');
    }
    const values = await this.sample(t.eventKey, user);
    let ok = false;
    if (t.channel === 'EMAIL') {
      if (!this.mail.status().configured) throw new CodedBadRequestException('MESSAGES.EMAIL_NOT_SET_UP', 'Email sending is not set up on this server yet.');
      const p = await this.getPreferences(user);
      const sender = p?.senderName || p?.bankName || 'Banking OS';
      const subject = `[Test] ${fill(t.subject ?? '', values)}`;
      const body = fill(t.body, values);
      ok = await this.mail.send(address, subject, emailPlain(body), emailHtml(subject, body, { sender, accent: p?.accentColor || undefined }));
    } else {
      const ready = t.channel === 'SMS' ? this.sms.smsAccountReady() : this.sms.whatsappAccountReady();
      if (!ready) {
        throw t.channel === 'SMS'
          ? new CodedBadRequestException('MESSAGES.SMS_NOT_SET_UP', 'SMS sending is not set up on this server yet.')
          : new CodedBadRequestException('MESSAGES.WHATSAPP_NOT_SET_UP', 'WhatsApp sending is not set up on this server yet.');
      }
      if (!t.providerTemplateId) throw new CodedBadRequestException('MESSAGES.NO_PROVIDER_ID', 'Enter the approved template id from your SMS/WhatsApp provider first.');
      const templated = { purpose: 'GENERAL' as const, vars: smsVars(t.body, values), templateId: t.providerTemplateId };
      const text = fill(t.body, values);
      ok = t.channel === 'SMS' ? await this.sms.sendSms(address, text, templated) : await this.sms.sendWhatsapp(address, text, templated);
    }
    if (!ok) throw new CodedBadRequestException('MESSAGES.TEST_FAILED', 'The test message was not accepted by the provider. Check the server log.');
    return { success: true, to: t.channel === 'EMAIL' ? address : `…${address.replace(/\D/g, '').slice(-4)}` };
  }

  // ── What went out ───────────────────────────────────────────────────────

  async log(user: UserEntity, q: MessageLogQueryDto) {
    this.assertStaff(user);
    const bankId = this.bankOf(user) ?? q.bankId ?? null;
    const qb = this.logs.createQueryBuilder('l').orderBy('l.createdAt', 'DESC').take(q.limit ?? 50).skip(q.offset ?? 0);
    if (bankId) qb.andWhere('l.bankId = :bankId', { bankId });
    if (q.channel) qb.andWhere('l.channel = :channel', { channel: q.channel });
    if (q.status) qb.andWhere('l.status = :status', { status: q.status });
    if (q.eventKey) qb.andWhere('l.eventKey = :eventKey', { eventKey: q.eventKey });
    const [rows, total] = await qb.getManyAndCount();
    const bankNames = new Map<string, string>();
    if (!this.bankOf(user)) {
      const ids = [...new Set(rows.map((r) => r.bankId).filter(Boolean))] as string[];
      if (ids.length) for (const b of await this.banks.findByIds(ids)) bankNames.set(b.id, b.name);
    }
    return {
      total,
      items: rows.map((r) => ({ ...r, bankName: r.bankId ? bankNames.get(r.bankId) ?? null : null })),
    };
  }

  /** This month: messages sent per channel and what they add to the bill. */
  async usage(user: UserEntity) {
    this.assertStaff(user);
    const bankId = this.bankOf(user);
    const from = new Date();
    from.setDate(1);
    from.setHours(0, 0, 0, 0);
    const qb = this.logs.createQueryBuilder('l')
      .select('l.channel', 'channel')
      .addSelect(`COUNT(*) FILTER (WHERE l.status = 'SENT')::int`, 'sent')
      .addSelect(`COALESCE(SUM(l.parts) FILTER (WHERE l.status = 'SENT'), 0)::int`, 'parts')
      .addSelect(`COUNT(*) FILTER (WHERE l.status = 'QUEUED')::int`, 'queued')
      .addSelect(`COUNT(*) FILTER (WHERE l.status IN ('FAILED','SKIPPED'))::int`, 'notSent')
      .where('l.createdAt >= :from', { from })
      .groupBy('l.channel');
    if (bankId) qb.andWhere('l.bankId = :bankId', { bankId });
    const rows = await qb.getRawMany<{ channel: string; sent: number; parts: number; queued: number; notSent: number }>();
    const sub = bankId ? await this.subs.findOne({ where: { bankId } }) : null;
    const price = (ch: string) => {
      if (!sub) return { included: 0, unitPrice: 0 };
      if (ch === 'SMS') return { included: Number(sub.includedSmsPerMonth ?? 0), unitPrice: Number(sub.pricePerSms ?? 0) };
      if (ch === 'WHATSAPP') return { included: Number(sub.includedWhatsappPerMonth ?? 0), unitPrice: Number(sub.pricePerWhatsapp ?? 0) };
      return { included: Number(sub.includedEmailsPerMonth ?? 0), unitPrice: Number(sub.pricePerEmail ?? 0) };
    };
    const channels = MESSAGE_CHANNELS.map((ch) => {
      const r = rows.find((x) => x.channel === ch);
      const used = ch === 'SMS' ? Number(r?.parts ?? 0) : Number(r?.sent ?? 0);
      const p = price(ch);
      const chargeable = Math.max(0, used - p.included);
      return {
        channel: ch, sent: Number(r?.sent ?? 0), parts: Number(r?.parts ?? 0), queued: Number(r?.queued ?? 0), notSent: Number(r?.notSent ?? 0),
        included: p.included, unitPrice: p.unitPrice, chargeable, estimatedCharge: Math.round(chargeable * p.unitPrice * 100) / 100,
      };
    });
    return { from, channels, total: Math.round(channels.reduce((s, c) => s + c.estimatedCharge, 0) * 100) / 100, hasPlan: !!sub };
  }
}
