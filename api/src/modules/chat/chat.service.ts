import { Injectable, Logger } from '@nestjs/common';
import {
  CodedForbiddenException,
  CodedBadRequestException,
  CodedNotFoundException,
} from '../../common/utils/coded-exception.util';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, IsNull, In, LessThan } from 'typeorm';
import { ChatMessageEntity } from './entities/chat-message.entity';
import { UserEntity } from '../users/entities/user.entity';
import { RealtimeGateway } from '../../common/realtime/realtime.gateway';
import { GlobalSettingsService } from '../global-settings/global-settings.service';
import { SendChatMessageDto } from './dto/send-chat-message.dto';
import { UpdateChatPreferencesDto } from './dto/update-chat-preferences.dto';
import { SystemLoggingService } from '../system-logs/system-logging.service';

export interface ChatContact {
  id: string;
  firstName: string;
  lastName: string | null;
  roleType: string;
  roleName: string | null;
  roleDescription: string | null;
  branchId: string | null;
  lastMessage: ChatMessageEntity | null;
  unreadCount: number;
}

export interface PageMeta {
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
}

export interface ListContactsQuery {
  search?: string;
  limit?: number;
  offset?: number;
}

export interface GetConversationQuery {
  before?: string;
  limit?: number;
}

const CONTACTS_DEFAULT_LIMIT = 30;
const CONTACTS_MAX_LIMIT = 100;
const MESSAGES_DEFAULT_LIMIT = 30;
const MESSAGES_MAX_LIMIT = 100;

@Injectable()
export class ChatService {
  private readonly logger = new Logger(ChatService.name);

  constructor(
    @InjectRepository(ChatMessageEntity)
    private readonly repo: Repository<ChatMessageEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    private readonly gateway: RealtimeGateway,
    private readonly globalSettings: GlobalSettingsService,
    private readonly systemLogging: SystemLoggingService,
  ) {}

  /** Fire-and-forget System Log capture — mirrors the identical helper
   * already proven in BranchesService/RolesService/TicketsService/etc. */
  private logSecurityEvent(params: {
    message: string;
    operation: string;
    requester: UserEntity;
    context?: Record<string, unknown>;
  }): void {
    this.systemLogging
      .logError({
        severity: 'WARNING',
        category: 'BUSINESS_LOGIC',
        message: params.message,
        operation: params.operation,
        bankId: params.requester.bankId ?? null,
        branchId: params.requester.branchId ?? null,
        userId: params.requester.id,
        statusCode: 403,
        context: params.context,
      })
      .catch(() => {});
  }

  // A plain `string | null` read of user.bankId doesn't narrow across the
  // await boundaries below, so every method that needs a guaranteed bankId
  // goes through this helper instead of re-checking `!user.bankId` inline.
  private requireBankId(user: UserEntity): string {
    if (!user.bankId) {
      throw new CodedForbiddenException(
        'CHAT.STAFF_ONLY',
        'Chat is only available to bank and branch staff accounts.',
      );
    }
    return user.bankId;
  }

  // Single source of truth for "can these two people chat" — same bank,
  // neither is the platform team (no bankId), and the target account is real
  // and active. Never trusts a client-supplied bankId; always re-derives from
  // the actual user rows.
  private async assertSameBank(
    user: UserEntity,
    otherUserId: string,
  ): Promise<UserEntity> {
    const bankId = this.requireBankId(user);
    const other = await this.userRepo.findOne({ where: { id: otherUserId } });
    if (!other || !other.isActive) {
      throw new CodedNotFoundException('CHAT.COLLEAGUE_NOT_FOUND', 'That colleague could not be found.');
    }
    if (other.bankId !== bankId) {
      this.logSecurityEvent({
        message: `Tenant bypass attempt: ${user.email} tried to open a chat with a user outside their own bank.`,
        operation: 'ChatService.assertSameBank',
        requester: user,
        context: { targetUserId: other.id, targetBankId: other.bankId },
      });
      throw new CodedForbiddenException(
        'CHAT.CROSS_BANK_DENIED',
        'Access Denied: You can only chat with colleagues at your own bank.',
      );
    }
    return other;
  }

  private buildColleagueQuery(bankId: string, meId: string, search?: string) {
    const qb = this.userRepo
      .createQueryBuilder('u')
      .leftJoinAndSelect('u.role', 'role')
      .where('u."bankId" = :bankId', { bankId })
      .andWhere('u."isActive" = true')
      .andWhere('u.id != :me', { me: meId });
    const trimmed = search?.trim();
    if (trimmed) {
      qb.andWhere(
        '(u."firstName" ILIKE :search OR u."lastName" ILIKE :search)',
        { search: `%${trimmed}%` },
      );
    }
    return qb;
  }

  /**
   * Same-bank colleagues, paginated and (optionally) name-searched at the DB
   * level rather than loading every staff member up front — a bank with a
   * large headcount would otherwise mean one unbounded query on every panel
   * open. Ordered by most recent conversation activity first (a correlated
   * subquery against chat_messages), then alphabetically for contacts never
   * messaged yet.
   */
  async listContacts(
    user: UserEntity,
    query: ListContactsQuery = {},
  ): Promise<{ data: ChatContact[]; meta: PageMeta }> {
    if (!user.bankId)
      return {
        data: [],
        meta: { total: 0, limit: 0, offset: 0, hasMore: false },
      };

    const limit = Math.min(
      query.limit && query.limit > 0 ? query.limit : CONTACTS_DEFAULT_LIMIT,
      CONTACTS_MAX_LIMIT,
    );
    const offset = query.offset && query.offset > 0 ? query.offset : 0;

    const total = await this.buildColleagueQuery(
      user.bankId,
      user.id,
      query.search,
    ).getCount();
    if (total === 0)
      return { data: [], meta: { total: 0, limit, offset, hasMore: false } };

    const others = await this.buildColleagueQuery(
      user.bankId,
      user.id,
      query.search,
    )
      .addSelect(
        `(SELECT MAX(m."created_at") FROM chat_messages m
          WHERE (m."senderId" = u.id AND m."recipientId" = :currentUserId AND m."isDeleted" = false)
             OR (m."senderId" = :currentUserId AND m."recipientId" = u.id AND m."isDeleted" = false))`,
        'lastActivity',
      )
      .setParameter('currentUserId', user.id)
      .orderBy('"lastActivity"', 'DESC', 'NULLS LAST')
      .addOrderBy('u."firstName"', 'ASC')
      .limit(limit)
      .offset(offset)
      .getMany();

    if (!others.length)
      return { data: [], meta: { total, limit, offset, hasMore: false } };

    const otherIds = others.map((c) => c.id);
    const [sentOrReceived, unreadRows] = await Promise.all([
      this.repo.find({
        where: [
          { bankId: user.bankId, senderId: user.id, recipientId: In(otherIds) },
          { bankId: user.bankId, senderId: In(otherIds), recipientId: user.id },
        ],
        order: { createdAt: 'DESC' },
      }),
      this.repo.find({
        where: {
          bankId: user.bankId,
          recipientId: user.id,
          senderId: In(otherIds),
          readAt: IsNull(),
        },
      }),
    ]);

    const lastMessageByContact = new Map<string, ChatMessageEntity>();
    for (const msg of sentOrReceived) {
      const contactId =
        msg.senderId === user.id ? msg.recipientId : msg.senderId;
      if (!lastMessageByContact.has(contactId))
        lastMessageByContact.set(contactId, msg);
    }
    const unreadCountByContact = new Map<string, number>();
    for (const msg of unreadRows) {
      unreadCountByContact.set(
        msg.senderId,
        (unreadCountByContact.get(msg.senderId) ?? 0) + 1,
      );
    }

    const data: ChatContact[] = others.map((c) => ({
      id: c.id,
      firstName: c.firstName,
      lastName: c.lastName ?? null,
      roleType: c.roleType,
      roleName: c.role?.name ?? null,
      roleDescription: c.role?.description ?? null,
      branchId: c.branchId,
      lastMessage: lastMessageByContact.get(c.id) ?? null,
      unreadCount: unreadCountByContact.get(c.id) ?? 0,
    }));

    return {
      data,
      meta: { total, limit, offset, hasMore: offset + others.length < total },
    };
  }

  /**
   * Thread history, newest window first. With no `before` cursor, returns the
   * most recent page; pass the oldest currently-loaded message's `createdAt`
   * as `before` to page further back (classic "scroll up to load older"
   * infinite-scroll pattern) instead of ever fetching the whole history at once.
   */
  async getConversation(
    user: UserEntity,
    otherUserId: string,
    query: GetConversationQuery = {},
  ): Promise<{ data: ChatMessageEntity[]; meta: { hasMore: boolean } }> {
    const bankId = this.requireBankId(user);
    const other = await this.assertSameBank(user, otherUserId);
    const limit = Math.min(
      query.limit && query.limit > 0 ? query.limit : MESSAGES_DEFAULT_LIMIT,
      MESSAGES_MAX_LIMIT,
    );

    const qb = this.repo
      .createQueryBuilder('m')
      .where(
        '((m."senderId" = :me AND m."recipientId" = :other) OR (m."senderId" = :other AND m."recipientId" = :me))',
        { me: user.id, other: other.id },
      )
      .andWhere('m."bankId" = :bankId', { bankId })
      .orderBy('m.createdAt', 'DESC')
      .limit(limit + 1); // fetch one extra row purely to detect "more remain" without a second query

    if (query.before) {
      qb.andWhere('m.createdAt < :before', { before: new Date(query.before) });
    }

    const rows = await qb.getMany();
    const hasMore = rows.length > limit;
    const page = rows.slice(0, limit).reverse(); // oldest-first for direct rendering

    // Opening the thread (i.e. the initial, non-"before" page) marks every
    // message the OTHER person sent me as read — standard chat UX, and
    // deliberately decoupled from pagination: it always covers the WHOLE
    // unread set, not just whatever page happened to be fetched.
    if (!query.before) {
      const readIds = await this.markThreadRead(user, other, bankId);
      for (const m of page) {
        if (readIds.includes(m.id)) m.readAt = new Date();
      }
    }

    return { data: page, meta: { hasMore } };
  }

  /**
   * Flips every unread message FROM `other` TO `user` to read and notifies
   * `other` over the socket. Split out from getConversation() so a new
   * message arriving while a thread is already open can be marked read
   * without re-fetching (and thereby resetting) whatever page of history the
   * client currently has loaded.
   */
  private async markThreadRead(
    user: UserEntity,
    other: UserEntity,
    bankId: string,
  ): Promise<string[]> {
    const unread = await this.repo.find({
      where: {
        bankId,
        senderId: other.id,
        recipientId: user.id,
        readAt: IsNull(),
      },
      select: { id: true },
    });
    if (!unread.length) return [];
    const readAt = new Date();
    const ids = unread.map((m) => m.id);
    await this.repo.update({ id: In(ids) }, { readAt });
    this.gateway.emitToUser(other.id, 'chat:read', {
      readerId: user.id,
      messageIds: ids,
      readAt,
    });
    return ids;
  }

  async markRead(
    user: UserEntity,
    otherUserId: string,
  ): Promise<{ markedCount: number }> {
    const bankId = this.requireBankId(user);
    const other = await this.assertSameBank(user, otherUserId);
    const ids = await this.markThreadRead(user, other, bankId);
    return { markedCount: ids.length };
  }

  async sendMessage(
    user: UserEntity,
    dto: SendChatMessageDto,
  ): Promise<ChatMessageEntity> {
    if (dto.recipientId === user.id) {
      throw new CodedBadRequestException('CHAT.CANNOT_MESSAGE_SELF', 'You cannot send a message to yourself.');
    }
    if (!dto.message?.trim() && !(dto.attachments && dto.attachments.length)) {
      throw new CodedBadRequestException(
        'CHAT.MESSAGE_OR_ATTACHMENT_REQUIRED',
        'A message or at least one attachment is required.',
      );
    }
    const bankId = this.requireBankId(user);
    const recipient = await this.assertSameBank(user, dto.recipientId);

    const saved = await this.repo.save(
      this.repo.create({
        bankId,
        senderId: user.id,
        recipientId: recipient.id,
        message: dto.message?.trim() || null,
        attachments: dto.attachments ?? [],
        createdBy: user.id,
      }),
    );

    // Push to the recipient (unread badge / live bubble) and echo back to the
    // sender's own other tabs/devices so every open session stays in sync.
    this.gateway.emitToUser(recipient.id, 'chat:message', saved);
    this.gateway.emitToUser(user.id, 'chat:message', saved);

    return saved;
  }

  private async findOwnMessage(
    user: UserEntity,
    messageId: string,
  ): Promise<ChatMessageEntity> {
    const message = await this.repo.findOne({ where: { id: messageId } });
    if (!message) throw new CodedNotFoundException('CHAT.MESSAGE_NOT_FOUND', 'Message not found.');
    if (message.senderId !== user.id) {
      throw new CodedForbiddenException(
        'CHAT.NOT_OWN_MESSAGE',
        'You can only edit or delete your own messages.',
      );
    }
    return message;
  }

  async editMessage(
    user: UserEntity,
    messageId: string,
    newText: string,
  ): Promise<ChatMessageEntity> {
    const message = await this.findOwnMessage(user, messageId);
    if (message.isDeleted) {
      throw new CodedBadRequestException(
        'CHAT.CANNOT_EDIT_DELETED',
        'This message was deleted and can no longer be edited.',
      );
    }
    message.message = newText.trim();
    message.editedAt = new Date();
    message.updatedBy = user.id;
    const saved = await this.repo.save(message);

    this.gateway.emitToUser(message.recipientId, 'chat:message-updated', saved);
    this.gateway.emitToUser(message.senderId, 'chat:message-updated', saved);
    return saved;
  }

  async deleteMessage(
    user: UserEntity,
    messageId: string,
  ): Promise<{ id: string }> {
    const message = await this.findOwnMessage(user, messageId);
    if (!message.isDeleted) {
      message.isDeleted = true;
      message.message = null;
      message.attachments = [];
      message.updatedBy = user.id;
      await this.repo.save(message);
    }

    const payload = {
      id: message.id,
      senderId: message.senderId,
      recipientId: message.recipientId,
    };
    this.gateway.emitToUser(
      message.recipientId,
      'chat:message-deleted',
      payload,
    );
    this.gateway.emitToUser(message.senderId, 'chat:message-deleted', payload);
    return { id: message.id };
  }

  async getUnreadSummary(user: UserEntity): Promise<{ totalUnread: number }> {
    if (!user.bankId) return { totalUnread: 0 };
    const totalUnread = await this.repo.count({
      where: { bankId: user.bankId, recipientId: user.id, readAt: IsNull() },
    });
    return { totalUnread };
  }

  async updatePreferences(
    user: UserEntity,
    dto: UpdateChatPreferencesDto,
  ): Promise<Record<string, any>> {
    const preferences = { ...(user.preferences || {}) };
    preferences.chat = { ...(preferences.chat || {}), ...dto };
    await this.userRepo.update(user.id, { preferences });
    return preferences;
  }

  /**
   * Hard-deletes chat_messages older than the platform's configured
   * retention window (CHAT_HISTORY_RETENTION_DAYS, in days). Missing/zero/
   * negative = retention disabled, keep everything. Called on a timer from
   * ChatModule — see chat.module.ts — rather than via @nestjs/schedule, to
   * avoid pulling in a new dependency for a single periodic job.
   */
  async purgeOldMessages(): Promise<number> {
    const settings = await this.globalSettings.getAllSettings();
    const days = Number(settings['CHAT_HISTORY_RETENTION_DAYS']);
    if (!Number.isFinite(days) || days <= 0) return 0;

    const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const result = await this.repo.delete({ createdAt: LessThan(cutoff) });
    const affected = result.affected ?? 0;
    if (affected > 0) {
      this.logger.log(
        `Chat retention cleanup: purged ${affected} message(s) older than ${days} day(s).`,
      );
    }
    return affected;
  }
}
