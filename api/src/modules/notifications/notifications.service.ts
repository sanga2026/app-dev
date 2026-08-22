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

export interface NotifyInput {
  type: NotificationType;
  title: string;
  message: string;
  link?: string | null;
}

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    @InjectRepository(NotificationEntity)
    private readonly repo: Repository<NotificationEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    private readonly globalSettings: GlobalSettingsService,
    private readonly realtimeGateway: RealtimeGateway,
    private readonly systemLogging: SystemLoggingService,
  ) {}

  /**
   * The one entry point every feature (tickets, loans, KYC, and whatever's
   * next) calls to tell a user "something happened while you weren't
   * looking" — never throws, so a notification failure can never break the
   * ticket reply / loan decision / KYC decision that triggered it. Silently
   * no-ops for a self-notification (actorId === recipientId) since you don't
   * need to be told about your own action.
   */
  async notify(
    recipientId: string | null | undefined,
    input: NotifyInput,
    actorId?: string,
  ): Promise<void> {
    try {
      if (!recipientId || recipientId === actorId) return;

      const settings = await this.globalSettings.getAllSettings();
      if (settings['NOTIFICATIONS_ENABLED'] === false) return;

      const recipient = await this.userRepo.findOne({
        where: { id: recipientId },
      });
      if (!recipient) return;
      if (
        recipient.preferences?.['notification_toggles']?.['in_app_alerts'] ===
        false
      )
        return;

      const notification = this.repo.create({
        recipientId,
        type: input.type,
        title: input.title,
        message: input.message,
        link: input.link ?? null,
        // Who triggered this notification (e.g. whoever replied to a ticket)
        // — undefined for system/cron-triggered notifications (interest
        // crediting, billing reminders), which correctly has no actor.
        createdBy: actorId ?? undefined,
      });
      const saved = await this.repo.save(notification);

      const unreadCount = await this.repo.count({
        where: { recipientId, isRead: false },
      });
      this.realtimeGateway.emitToUser(recipientId, 'notification:new', {
        notification: saved,
        unreadCount,
      });
    } catch (err) {
      this.logger.error(
        `Failed to create notification for user ${recipientId}: ${err instanceof Error ? err.message : err}`,
      );
      // This catch is deliberately non-fatal (see the doc comment above —
      // never let a notification failure break the real action that
      // triggered it), which previously meant a genuine delivery failure
      // was only ever visible in the console. Still an "interrupted
      // service" worth a leader seeing in System Logs, just not worth
      // failing the request over.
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
    }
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
