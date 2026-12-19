import { Injectable, Logger } from '@nestjs/common';
import { CodedNotFoundException } from '../../common/utils/coded-exception.util';
import { InjectRepository } from '@nestjs/typeorm';
import { In, LessThan, Repository } from 'typeorm';
import {
  NotificationEntity,
  NotificationType,
} from './entities/notification.entity';
import { UserEntity } from '../users/entities/user.entity';
import { GlobalSettingsService } from '../global-settings/global-settings.service';
import { RealtimeGateway } from '../../common/realtime/realtime.gateway';
import { SystemLoggingService } from '../system-logs/system-logging.service';
import { MessageTemplateEntity } from '../message-templates/entities/message-template.entity';
import { MessageTemplateDefaultEntity } from '../message-templates/entities/message-template-default.entity';
import { MessageSettingEntity } from '../message-templates/entities/message-setting.entity';
import { MessageCenterService } from '../message-templates/message-center.service';
import { EVENT_BY_KEY } from '../message-templates/message-catalog';
import { INAPP_BY_KEY, INAPP_BY_TYPE } from '../message-templates/inapp-catalog';
import { fill } from '../message-templates/message-render';

export interface NotifyInput {
  type: NotificationType;
  /** Fallback wording (English) if no template is found. */
  title: string;
  message: string;
  link?: string | null;
  /**
   * Which in-app alert this is (INAPP_… on the Communication page). Defaults to
   * the first alert for `type`. Its template gives the wording in the
   * recipient's language, its switch can turn it off for the bank, and its
   * `requires` permission decides who may receive it.
   */
  alert?: string;
  /** Values for the template ({{alert.*}}). */
  values?: Record<string, unknown>;
}

/** Why an alert was not delivered (for tests and logs). */
export type NotifySkip = 'NO_RECIPIENT' | 'SELF' | 'ALL_OFF' | 'USER_OFF' | 'SWITCHED_OFF' | 'NO_PERMISSION' | 'CANNOT_OPEN';

const CACHE_MS = 60_000;

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);
  private cache: { at: number; templates: MessageTemplateEntity[]; settings: MessageSettingEntity[]; defaults: MessageTemplateDefaultEntity[] } | null = null;

  constructor(
    @InjectRepository(NotificationEntity)
    private readonly repo: Repository<NotificationEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    @InjectRepository(MessageTemplateEntity)
    private readonly templates: Repository<MessageTemplateEntity>,
    @InjectRepository(MessageTemplateDefaultEntity)
    private readonly defaults: Repository<MessageTemplateDefaultEntity>,
    @InjectRepository(MessageSettingEntity)
    private readonly settings: Repository<MessageSettingEntity>,
    private readonly globalSettings: GlobalSettingsService,
    private readonly realtimeGateway: RealtimeGateway,
    private readonly systemLogging: SystemLoggingService,
  ) {}

  /** Forget cached templates and switches (after a change on the Communication page). */
  forgetCache() {
    this.cache = null;
  }

  private async load() {
    if (this.cache && Date.now() - this.cache.at < CACHE_MS) return this.cache;
    const [templates, settings, defaults] = await Promise.all([
      this.templates.find({ where: { channel: 'IN_APP' as any } }),
      this.settings.find({ where: { channel: 'IN_APP' } }),
      this.defaults.find({ where: { channel: 'IN_APP' } }),
    ]);
    this.cache = { at: Date.now(), templates, settings, defaults };
    return this.cache;
  }

  /**
   * The link as the recipient's own screens spell it. Bank-admin screens
   * (/banks/…) are closed to branch users, so a branch user gets the branch
   * twin of the page — or null when the page has no branch twin.
   */
  static linkFor(recipient: Pick<UserEntity, 'bankId' | 'branchId'>, link: string | null | undefined): string | null | false {
    if (!link) return null;
    const branchUser = !!recipient.branchId;
    const bankUser = !!recipient.bankId && !recipient.branchId;
    let m = link.match(/^\/banks\/[^/]+\/branches\/[^/?]+\/(accounts|customers)\/([^/?]+)(\?.*)?$/);
    if (m && branchUser) return `/branch/${m[1]}/${m[2]}${m[3] ?? ''}`;
    m = link.match(/^\/banks\/[^/]+\/branches\/[^/?]+\?tab=subscription$/);
    if (m && branchUser) return '/branch/subscription';
    m = link.match(/^\/banks\/[^/?]+\?tab=subscription$/);
    if (m && bankUser) return '/bank/subscription';
    if (branchUser && /^\/banks(\/|$)/.test(link)) return false;
    return link;
  }

  /** May this user's role open the page? */
  static canOpen(recipient: UserEntity, requires?: { resource: string; action: string }): boolean {
    if (!requires) return true;
    const perms = (recipient.role as any)?.permissions?.[requires.resource];
    return !!perms && perms[requires.action] === true;
  }

  /**
   * The one entry point every feature calls to tell a user "something
   * happened while you weren't looking" — never throws, so a notification
   * failure can never break the action that triggered it.
   *
   * An alert is NOT delivered (each on its own) when: there is no recipient,
   * it is the person's own action, alerts are off for everyone (platform
   * setting) or for this person (their profile), the bank or platform
   * switched this alert off on the Communication page, or the person's role
   * cannot open the page the alert leads to.
   */
  async notify(
    recipientId: string | null | undefined,
    input: NotifyInput,
    actorId?: string,
  ): Promise<NotifySkip | 'SENT'> {
    try {
      if (!recipientId) return 'NO_RECIPIENT';
      if (recipientId === actorId) return 'SELF';

      const platform = await this.globalSettings.getAllSettings();
      if (platform['NOTIFICATIONS_ENABLED'] === false) return 'ALL_OFF';

      const recipient = await this.userRepo.findOne({ where: { id: recipientId }, relations: ['role'] });
      if (!recipient || recipient.isActive === false) return 'NO_RECIPIENT';
      if (recipient.preferences?.['notification_toggles']?.['in_app_alerts'] === false) return 'USER_OFF';

      const alert = (input.alert && INAPP_BY_KEY[input.alert]) || INAPP_BY_TYPE[input.type];
      const event = alert ? EVENT_BY_KEY[alert.key] : undefined;
      const cache = await this.load();
      if (event) {
        const bankSettings = recipient.bankId ? cache.settings.filter((x) => x.bankId === recipient.bankId) : [];
        const platformSettings = cache.settings.filter((x) => x.bankId === null);
        if (!MessageCenterService.isOn(event, 'IN_APP', recipient.bankId ?? null, bankSettings, platformSettings)) return 'SWITCHED_OFF';
      }
      if (!NotificationsService.canOpen(recipient, alert?.requires)) return 'NO_PERMISSION';
      const link = NotificationsService.linkFor(recipient, input.link);
      if (link === false) return 'CANNOT_OPEN';

      // Wording: the bank's chosen template, else the platform's, in the
      // person's own app language (else English); the caller's text if none.
      let title = input.title;
      let message = input.message;
      if (alert && input.values) {
        const lang = String(recipient.preferences?.['language'] ?? 'en');
        const chosen = recipient.bankId ? cache.defaults.filter((d) => d.bankId === recipient.bankId) : [];
        const list = cache.templates.filter((t) => t.eventKey === alert.key && (t.bankId === null || t.bankId === recipient.bankId));
        const tpl = MessageCenterService.pick(list as any, chosen, alert.key, 'IN_APP', ['en', 'kn', 'hi'].includes(lang) ? lang : 'en');
        if (tpl) {
          const useLang = ['en', 'kn', 'hi'].includes(lang) ? lang : 'en';
          const values: Record<string, unknown> = {};
          for (const [k, v] of Object.entries(input.values)) {
            // A value may come in each language ({ en, kn, hi }).
            const one = v && typeof v === 'object' && 'en' in (v as any) ? ((v as any)[useLang] ?? (v as any).en) : v;
            values[k] = one === null || one === undefined || one === '' ? '—' : one;
          }
          title = fill(tpl.subject ?? title, values).slice(0, 200) || input.title;
          message = fill(tpl.body, values) || input.message;
        }
      }

      const notification = this.repo.create({
        recipientId,
        type: input.type,
        title: title.slice(0, 200),
        message,
        link: link ?? null,
        // Who triggered this notification — undefined for system/cron runs.
        createdBy: actorId ?? undefined,
      });
      const saved = await this.repo.save(notification);

      const unreadCount = await this.repo.count({ where: { recipientId, isRead: false } });
      this.realtimeGateway.emitToUser(recipientId, 'notification:new', { notification: saved, unreadCount });
      return 'SENT';
    } catch (err) {
      this.logger.error(
        `Failed to create notification for user ${recipientId}: ${err instanceof Error ? err.message : err}`,
      );
      // Deliberately non-fatal (see above), but worth a leader seeing in System Logs.
      this.systemLogging
        .logError({
          severity: 'WARNING',
          category: 'EXTERNAL_SERVICE',
          message: `Failed to deliver an in-app notification (${input.type}).`,
          error: err,
          operation: 'NotificationsService.notify()',
          context: { recipientId, notificationType: input.type },
        })
        .catch(() => {});
      return 'NO_RECIPIENT';
    }
  }

  /** "Send me a test" from the Communication page: straight to the person's own bell. */
  async deliverTest(userId: string, title: string, message: string): Promise<void> {
    const saved = await this.repo.save(this.repo.create({ recipientId: userId, type: 'TICKET_REPLY', title: title.slice(0, 200), message, link: null, createdBy: userId }));
    const unreadCount = await this.repo.count({ where: { recipientId: userId, isRead: false } });
    this.realtimeGateway.emitToUser(userId, 'notification:new', { notification: saved, unreadCount });
  }

  async list(
    userId: string,
    opts: { limit: number; offset: number; unreadOnly?: boolean },
  ) {
    const where: any = { recipientId: userId };
    if (opts.unreadOnly) where.isRead = false;

    const [data, total] = await this.repo.findAndCount({
      where,
      order: { createdAt: 'DESC' },
      take: opts.limit,
      skip: opts.offset,
    });

    return {
      data,
      meta: {
        total,
        limit: opts.limit,
        offset: opts.offset,
        hasMore: opts.offset + data.length < total,
      },
    };
  }

  async unreadCount(userId: string): Promise<number> {
    return this.repo.count({ where: { recipientId: userId, isRead: false } });
  }

  async markRead(id: string, userId: string) {
    const notification = await this.repo.findOne({
      where: { id, recipientId: userId },
    });
    if (!notification) throw new CodedNotFoundException('NOTIFICATIONS.NOT_FOUND', 'Notification not found.');
    if (!notification.isRead) {
      notification.isRead = true;
      notification.readAt = new Date();
      notification.updatedBy = userId;
      await this.repo.save(notification);
    }
    return notification;
  }

  async markAllRead(userId: string): Promise<number> {
    const result = await this.repo.update(
      { recipientId: userId, isRead: false },
      { isRead: true, readAt: new Date(), updatedBy: userId },
    );
    return result.affected ?? 0;
  }

  async remove(id: string, userId: string): Promise<void> {
    const result = await this.repo.delete({ id, recipientId: userId });
    if (!result.affected)
      throw new CodedNotFoundException('NOTIFICATIONS.NOT_FOUND', 'Notification not found.');
  }

  async removeMany(ids: string[], userId: string): Promise<number> {
    const result = await this.repo.delete({ id: In(ids), recipientId: userId });
    return result.affected ?? 0;
  }

  async removeAll(userId: string): Promise<number> {
    const result = await this.repo.delete({ recipientId: userId });
    return result.affected ?? 0;
  }

  /** Retention sweep — mirrors ChatService.purgeOldMessages(): 0/unset = keep forever. */
  async purgeOldNotifications(): Promise<number> {
    const settings = await this.globalSettings.getAllSettings();
    const days = Number(settings['NOTIFICATION_RETENTION_DAYS']);
    if (!Number.isFinite(days) || days <= 0) return 0;

    const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const result = await this.repo.delete({ createdAt: LessThan(cutoff) });
    const affected = result.affected ?? 0;
    if (affected > 0) {
      this.logger.log(
        `Notification retention cleanup: purged ${affected} notification(s) older than ${days} day(s).`,
      );
    }
    return affected;
  }
}
