import { Injectable, Logger } from '@nestjs/common';
import {
  CodedForbiddenException,
  CodedBadRequestException,
  CodedNotFoundException,
} from '../../common/utils/coded-exception.util';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In, LessThan, Not, IsNull } from 'typeorm';
import { ChatMessageEntity } from './entities/chat-message.entity';
import { ChatConversationEntity } from './entities/chat-conversation.entity';
import { ChatConversationMemberEntity } from './entities/chat-conversation-member.entity';
import { UserEntity } from '../users/entities/user.entity';
import { UserRole } from '../access-control/enums/user-role.enum';
import { RealtimeGateway } from '../../common/realtime/realtime.gateway';
import { GlobalSettingsService } from '../global-settings/global-settings.service';
import { SendChatMessageDto } from './dto/send-chat-message.dto';
import { UpdateChatPreferencesDto } from './dto/update-chat-preferences.dto';
import { CreateChatTeamDto, UpdateChatTeamDto } from './dto/chat-team.dto';
import { SystemLoggingService } from '../system-logs/system-logging.service';

/** A person shown in chat (contact list, member list, sender). */
/** Platform people bank staff can write to: roles with chat.helpDesk. */
const HELP_DESK_SQL = `u."roleId" IN (SELECT r.id FROM roles r WHERE (r.permissions->'chat'->>'helpDesk') = 'true')`;
/** Bank people platform staff can start a chat with: roles with chat.platformContact. */
const PLATFORM_CONTACT_SQL = `u."roleId" IN (SELECT r.id FROM roles r WHERE (r.permissions->'chat'->>'platformContact') = 'true')`;
const chatFlag = (u: UserEntity, key: 'helpDesk' | 'platformContact') => (u.role?.permissions as any)?.chat?.[key] === true;

export interface ChatPerson {
  id: string;
  firstName: string;
  lastName: string | null;
  roleType: string;
  roleName: string | null;
  branchId: string | null;
  branchName: string | null;
  /** The person's bank, shown to platform staff so they know who they are writing to. */
  bankName?: string | null;
  /** BANK = same-bank staff; PLATFORM = platform support. */
  group: 'BANK' | 'PLATFORM';
}

export interface ChatMemberView extends ChatPerson {
  memberRole: 'OWNER' | 'MEMBER';
}

export interface ChatConversationView {
  id: string;
  kind: 'DIRECT' | 'TEAM';
  name: string | null;
  description: string | null;
  bankId: string | null;
  ownerId: string | null;
  myRole: 'OWNER' | 'MEMBER';
  /** DIRECT: the other person. */
  other: ChatPerson | null;
  memberCount: number;
  lastMessage: ChatMessageView | null;
  lastMessageAt: Date | null;
  unreadCount: number;
}

export interface ChatMessageView {
  id: string;
  conversationId: string;
  senderId: string;
  senderName: string;
  recipientId: string | null;
  message: string | null;
  attachments: unknown[];
  readAt: Date | null;
  editedAt: Date | null;
  isDeleted: boolean;
  createdAt: Date;
  forwarded: boolean;
  eventType: string | null;
  eventData: Record<string, unknown> | null;
  replyTo: { id: string; senderId: string; senderName: string; message: string | null; hasAttachments: boolean; isDeleted: boolean } | null;
}

const MESSAGES_DEFAULT_LIMIT = 30;
const MESSAGES_MAX_LIMIT = 100;
const CONTACTS_DEFAULT_LIMIT = 30;
const CONTACTS_MAX_LIMIT = 100;
const TEAM_MAX_MEMBERS = 100;
const FORWARD_MAX_TARGETS = 10;

const fullName = (u: { firstName?: string | null; lastName?: string | null } | null | undefined) =>
  u ? `${u.firstName ?? ''} ${u.lastName ?? ''}`.trim() : '';

/**
 * Chat: one-to-one conversations and teams. See docs/chat.md.
 *
 * Who can talk to whom
 * - Bank staff: anyone active in their own bank, plus the platform support
 *   team (roleType SUPPORT).
 * - Platform users: other platform users, plus bank staff who are already in
 *   a conversation with them (bank staff start those; the platform cannot
 *   cold-message a bank's staff).
 *
 * Where messages live
 * - A conversation belongs to a bank (bankId) or to the platform (NULL).
 *   Its messages carry the same bankId, so a bank's chat stays the bank's
 *   data even when platform support takes part.
 * - chat_messages is locked to one bank per request by the database. A
 *   platform member of a bank conversation reaches its messages only after
 *   membership is checked here (enterBank sets that bank for the request).
 */
@Injectable()
export class ChatService {
  private readonly logger = new Logger(ChatService.name);

  constructor(
    @InjectRepository(ChatMessageEntity)
    private readonly repo: Repository<ChatMessageEntity>,
    @InjectRepository(ChatConversationEntity)
    private readonly convRepo: Repository<ChatConversationEntity>,
    @InjectRepository(ChatConversationMemberEntity)
    private readonly memberRepo: Repository<ChatConversationMemberEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    private readonly gateway: RealtimeGateway,
    private readonly globalSettings: GlobalSettingsService,
    private readonly systemLogging: SystemLoggingService,
  ) {}

  // ─── helpers ────────────────────────────────────────────────────────

  private logSecurityEvent(message: string, operation: string, requester: UserEntity, context?: Record<string, unknown>): void {
    this.systemLogging
      .logError({
        severity: 'WARNING',
        category: 'BUSINESS_LOGIC',
        message,
        operation,
        bankId: requester.bankId ?? null,
        branchId: requester.branchId ?? null,
        userId: requester.id,
        statusCode: 403,
        context,
      })
      .catch(() => {});
  }

  private isPlatform(u: { bankId: string | null }): boolean {
    return !u.bankId;
  }

  /** A platform user reading a bank conversation's messages: set that bank
   * for the rest of this request (membership is checked before). Bank users
   * already work inside their own bank. */
  private async enterBank(user: UserEntity, bankId: string | null): Promise<void> {
    if (user.bankId) return;
    await this.repo.query(`SELECT set_config('app.current_bank_id', $1, true)`, [bankId ?? '']);
  }

  /** Runs fn once per bank for platform users (their conversations span
   * banks); for bank users runs it once. */
  private async perBank<T>(user: UserEntity, bankIds: (string | null)[], fn: (bankId: string | null) => Promise<T[]>): Promise<T[]> {
    if (user.bankId) return fn(user.bankId);
    const out: T[] = [];
    for (const b of [...new Set(bankIds)]) {
      await this.enterBank(user, b);
      out.push(...(await fn(b)));
    }
    await this.enterBank(user, null);
    return out;
  }

  private personOf(u: UserEntity): ChatPerson {
    return {
      id: u.id,
      firstName: u.firstName,
      lastName: u.lastName ?? null,
      roleType: u.roleType,
      roleName: u.role?.name ?? null,
      branchId: u.branchId ?? null,
      branchName: u.branch?.name ?? null,
      bankName: u.bank?.name ?? null,
      group: u.bankId ? 'BANK' : 'PLATFORM',
    };
  }

  /** Can `me` start a conversation with (or add to a team) `other`? */
  private canReach(me: UserEntity, other: UserEntity): boolean {
    if (!other.isActive || other.roleType === UserRole.CUSTOMER || other.id === me.id) return false;
    if (me.bankId) {
      if (other.bankId === me.bankId) return true;
      return !other.bankId && chatFlag(other, 'helpDesk');
    }
    // Platform staff: colleagues, and the people who run a bank or branch
    // (for support and billing follow-ups). Never customers or other staff.
    return !other.bankId || chatFlag(other, 'platformContact');
  }

  private async loadUsers(ids: string[]): Promise<UserEntity[]> {
    if (!ids.length) return [];
    return this.userRepo.find({ where: { id: In(ids) }, relations: ['role', 'branch', 'bank'] });
  }

  private async requireMember(user: UserEntity, conversationId: string): Promise<{ conv: ChatConversationEntity; member: ChatConversationMemberEntity }> {
    const conv = await this.convRepo.findOne({ where: { id: conversationId } });
    const member = conv ? await this.memberRepo.findOne({ where: { conversationId, userId: user.id } }) : null;
    if (!conv || !member) {
      if (conv) {
        this.logSecurityEvent(`${user.email} tried to open a chat they are not a member of.`, 'ChatService.requireMember', user, { conversationId });
      }
      throw new CodedNotFoundException('CHAT.CONVERSATION_NOT_FOUND', 'This chat could not be found, or you are no longer a member.');
    }
    if (user.bankId && conv.bankId !== user.bankId) {
      throw new CodedNotFoundException('CHAT.CONVERSATION_NOT_FOUND', 'This chat could not be found, or you are no longer a member.');
    }
    await this.enterBank(user, conv.bankId);
    return { conv, member };
  }

  private requireTeamOwner(user: UserEntity, conv: ChatConversationEntity, member: ChatConversationMemberEntity): void {
    if (conv.kind !== 'TEAM') {
      throw new CodedBadRequestException('CHAT.NOT_A_TEAM', 'This is a one-to-one chat, not a team.');
    }
    if (member.role !== 'OWNER') {
      throw new CodedForbiddenException('CHAT.ORGANISER_ONLY', 'Only the team organiser can do this.');
    }
  }

  private async memberIds(conversationId: string): Promise<string[]> {
    const rows = await this.memberRepo.find({ where: { conversationId }, select: { userId: true } });
    return rows.map((r) => r.userId);
  }

  private emitTo(userIds: string[], event: string, payload: unknown): void {
    for (const id of new Set(userIds)) this.gateway.emitToUser(id, event, payload);
  }

  /** Message rows → views with sender names and reply previews. */
  private async toViews(rows: ChatMessageEntity[]): Promise<ChatMessageView[]> {
    if (!rows.length) return [];
    const replyIds = [...new Set(rows.map((r) => r.replyToId).filter((x): x is string => !!x))];
    const replies = replyIds.length ? await this.repo.find({ where: { id: In(replyIds) } }) : [];
    const replyById = new Map(replies.map((r) => [r.id, r]));
    const userIds = [...new Set([...rows.map((r) => r.senderId), ...replies.map((r) => r.senderId)])];
    const users = await this.userRepo.find({ where: { id: In(userIds) }, select: { id: true, firstName: true, lastName: true }, withDeleted: true });
    const nameById = new Map(users.map((u) => [u.id, fullName(u)]));
    return rows.map((m) => {
      const r = m.replyToId ? replyById.get(m.replyToId) : undefined;
      return {
        id: m.id,
        conversationId: m.conversationId as string,
        senderId: m.senderId,
        senderName: nameById.get(m.senderId) ?? '',
        recipientId: m.recipientId,
        message: m.message,
        attachments: m.attachments ?? [],
        readAt: m.readAt,
        editedAt: m.editedAt,
        isDeleted: m.isDeleted,
        createdAt: m.createdAt,
        forwarded: !!m.forwardedFromId,
        eventType: m.eventType ?? null,
        eventData: m.eventData ?? null,
        replyTo: r
          ? {
              id: r.id,
              senderId: r.senderId,
              senderName: nameById.get(r.senderId) ?? '',
              message: r.isDeleted ? null : (r.message ?? '').slice(0, 200) || null,
              hasAttachments: !r.isDeleted && (r.attachments?.length ?? 0) > 0,
              isDeleted: r.isDeleted,
            }
          : null,
      };
    });
  }

  // ─── contacts ───────────────────────────────────────────────────────

  /**
   * People this user can chat with, name-searchable and paged.
   * group=BANK (own bank's staff) or group=PLATFORM (platform support), or
   * both when no group is given (bank staff first).
   */
  async listContacts(
    user: UserEntity,
    query: { search?: string; group?: string; limit?: number; offset?: number } = {},
  ): Promise<{ data: ChatPerson[]; meta: { total: number; limit: number; offset: number; hasMore: boolean } }> {
    const limit = Math.min(query.limit && query.limit > 0 ? query.limit : CONTACTS_DEFAULT_LIMIT, CONTACTS_MAX_LIMIT);
    const offset = query.offset && query.offset > 0 ? query.offset : 0;
    const qb = this.userRepo
      .createQueryBuilder('u')
      .leftJoinAndSelect('u.role', 'role')
      .leftJoinAndSelect('u.branch', 'branch')
      .leftJoinAndSelect('u.bank', 'bank')
      .where('u."isActive" = true')
      .andWhere('u.id != :me', { me: user.id })
      .andWhere('u."roleType" != :customer', { customer: UserRole.CUSTOMER });

    const group = query.group === 'BANK' || query.group === 'PLATFORM' ? query.group : null;
    if (user.bankId) {
      if (group === 'BANK') qb.andWhere('u."bankId" = :bankId', { bankId: user.bankId });
      else if (group === 'PLATFORM') qb.andWhere(`u."bankId" IS NULL AND ${HELP_DESK_SQL}`);
      else qb.andWhere(`(u."bankId" = :bankId OR (u."bankId" IS NULL AND ${HELP_DESK_SQL}))`, { bankId: user.bankId });
    } else {
      // Platform: platform colleagues, plus bank staff already chatting with me.
      const partnerSql = `u.id IN (SELECT m2."userId" FROM chat_conversation_members m1
          JOIN chat_conversation_members m2 ON m2."conversationId" = m1."conversationId"
          WHERE m1."userId" = :me AND m2."userId" != :me)`;
      // ...and every bank admin and branch manager, for follow-ups.
      const leadSql = PLATFORM_CONTACT_SQL;
      if (group === 'PLATFORM') qb.andWhere('u."bankId" IS NULL');
      else if (group === 'BANK') qb.andWhere(`u."bankId" IS NOT NULL AND (${partnerSql} OR ${leadSql})`);
      else qb.andWhere(`(u."bankId" IS NULL OR ${partnerSql} OR ${leadSql})`);
    }
    const s = query.search?.trim();
    if (s) {
      qb.andWhere(`(u."firstName" ILIKE :s OR u."lastName" ILIKE :s OR (u."firstName" || ' ' || COALESCE(u."lastName", '')) ILIKE :s)`, { s: `%${s}%` });
    }
    // Bank staff see their colleagues first; platform users their own team first.
    if (!user.bankId) {
      // Platform staff: people already chatting with me come first, so a
      // bank user who wrote in is never pushed off the first page by the
      // list of every bank admin and branch manager.
      qb.addSelect(
        `CASE WHEN u.id IN (SELECT m2."userId" FROM chat_conversation_members m1
           JOIN chat_conversation_members m2 ON m2."conversationId" = m1."conversationId"
           WHERE m1."userId" = :me AND m2."userId" != :me) THEN 0 ELSE 1 END`,
        'partner_rank',
      ).orderBy('partner_rank', 'ASC').addOrderBy('u.bankId', 'ASC', 'NULLS FIRST');
    } else {
      qb.orderBy('u.bankId', 'ASC', 'NULLS LAST');
    }
    qb.addOrderBy('u.firstName', 'ASC').addOrderBy('u.lastName', 'ASC');
    // limit/offset (not take/skip): every join here is many-to-one, and
    // TypeORM can't page with take/skip on a computed sort column.
    const [rows, total] = await qb.limit(limit).offset(offset).getManyAndCount();
    return { data: rows.map((u) => this.personOf(u)), meta: { total, limit, offset, hasMore: offset + rows.length < total } };
  }

  // ─── conversations ──────────────────────────────────────────────────

  async listConversations(
    user: UserEntity,
    query: { kind?: string; search?: string; limit?: number; offset?: number } = {},
  ): Promise<{ data: ChatConversationView[]; meta: { total: number; limit: number; offset: number; hasMore: boolean } }> {
    const limit = Math.min(query.limit && query.limit > 0 ? query.limit : 50, 100);
    const offset = query.offset && query.offset > 0 ? query.offset : 0;
    const mine = await this.memberRepo.find({ where: { userId: user.id } });
    if (!mine.length) return { data: [], meta: { total: 0, limit, offset, hasMore: false } };
    const myByConv = new Map(mine.map((m) => [m.conversationId, m]));
    let convs = await this.convRepo.find({ where: { id: In([...myByConv.keys()]) } });
    if (user.bankId) convs = convs.filter((c) => c.bankId === user.bankId);
    if (query.kind === 'DIRECT' || query.kind === 'TEAM') convs = convs.filter((c) => c.kind === query.kind);

    const allMembers = convs.length ? await this.memberRepo.find({ where: { conversationId: In(convs.map((c) => c.id)) } }) : [];
    const membersByConv = new Map<string, ChatConversationMemberEntity[]>();
    for (const m of allMembers) {
      const list = membersByConv.get(m.conversationId) ?? [];
      list.push(m);
      membersByConv.set(m.conversationId, list);
    }
    // The other person of each one-to-one chat.
    const otherIds = convs
      .filter((c) => c.kind === 'DIRECT')
      .map((c) => (membersByConv.get(c.id) ?? []).find((m) => m.userId !== user.id)?.userId)
      .filter((x): x is string => !!x);
    const others = new Map((await this.loadUsers([...new Set(otherIds)])).map((u) => [u.id, u]));

    const s = query.search?.trim().toLowerCase();
    if (s) {
      convs = convs.filter((c) => {
        if (c.kind === 'TEAM') return (c.name ?? '').toLowerCase().includes(s);
        const oid = (membersByConv.get(c.id) ?? []).find((m) => m.userId !== user.id)?.userId;
        const o = oid ? others.get(oid) : undefined;
        return fullName(o).toLowerCase().includes(s);
      });
    }
    convs.sort((a, b) => {
      const at = (a.lastMessageAt ?? a.createdAt).getTime();
      const bt = (b.lastMessageAt ?? b.createdAt).getTime();
      return bt - at;
    });
    const total = convs.length;
    const page = convs.slice(offset, offset + limit);

    // Last message and unread count, read inside each conversation's bank.
    const lastById = new Map<string, ChatMessageEntity>();
    const unreadById = new Map<string, number>();
    const byBank = new Map<string | null, ChatConversationEntity[]>();
    for (const c of page) {
      const l = byBank.get(c.bankId) ?? [];
      l.push(c);
      byBank.set(c.bankId, l);
    }
    await this.perBank(user, [...byBank.keys()], async (bankId) => {
      const list = byBank.get(bankId) ?? [];
      if (!list.length) return [];
      const ids = list.map((c) => c.id);
      const last: ChatMessageEntity[] = await this.repo.query(
        `SELECT DISTINCT ON ("conversationId") id FROM chat_messages WHERE "conversationId" = ANY($1) ORDER BY "conversationId", created_at DESC`,
        [ids],
      );
      if (last.length) {
        const rows = await this.repo.find({ where: { id: In(last.map((r) => r.id)) } });
        for (const r of rows) lastById.set(r.conversationId as string, r);
      }
      const unread: { conversationId: string; n: string }[] = await this.repo.query(
        `SELECT m."conversationId", COUNT(*)::int n FROM chat_messages m
          JOIN chat_conversation_members me ON me."conversationId" = m."conversationId" AND me."userId" = $2
          WHERE m."conversationId" = ANY($1) AND m."senderId" != $2 AND m."isDeleted" = false AND m."eventType" IS NULL
            AND (me."lastReadAt" IS NULL OR m.created_at > me."lastReadAt")
          GROUP BY m."conversationId"`,
        [ids, user.id],
      );
      for (const u of unread) unreadById.set(u.conversationId, Number(u.n));
      return [];
    });
    const lastViews = new Map((await this.toViews([...lastById.values()])).map((v) => [v.conversationId, v]));

    const data: ChatConversationView[] = page.map((c) => {
      const members = membersByConv.get(c.id) ?? [];
      const oid = c.kind === 'DIRECT' ? members.find((m) => m.userId !== user.id)?.userId : undefined;
      const o = oid ? others.get(oid) : undefined;
      return {
        id: c.id,
        kind: c.kind,
        name: c.name,
        description: c.description,
        bankId: c.bankId,
        ownerId: c.ownerId,
        myRole: myByConv.get(c.id)?.role ?? 'MEMBER',
        other: o ? this.personOf(o) : null,
        memberCount: members.length,
        lastMessage: lastViews.get(c.id) ?? null,
        lastMessageAt: c.lastMessageAt,
        unreadCount: unreadById.get(c.id) ?? 0,
      };
    });
    return { data, meta: { total, limit, offset, hasMore: offset + page.length < total } };
  }

  /** Find the one-to-one chat with `otherUserId`, creating it if needed. */
  async openDirect(user: UserEntity, otherUserId: string): Promise<ChatConversationView> {
    const conv = await this.findOrCreateDirect(user, otherUserId);
    return this.getConversation(user, conv.id);
  }

  private async findOrCreateDirect(user: UserEntity, otherUserId: string): Promise<ChatConversationEntity> {
    if (otherUserId === user.id) {
      throw new CodedBadRequestException('CHAT.CANNOT_MESSAGE_SELF', 'You cannot send a message to yourself.');
    }
    const other = await this.userRepo.findOne({ where: { id: otherUserId } });
    if (!other) throw new CodedNotFoundException('CHAT.COLLEAGUE_NOT_FOUND', 'That colleague could not be found.');
    const directKey = [user.id, other.id].sort().join(':');
    const existing = await this.convRepo.findOne({ where: { directKey } });
    if (existing) {
      // Re-joining an existing chat is allowed even if the platform user could
      // not start it (the bank side did).
      if (!other.isActive) throw new CodedNotFoundException('CHAT.COLLEAGUE_NOT_FOUND', 'That colleague could not be found.');
      return existing;
    }
    if (!this.canReach(user, other)) {
      this.logSecurityEvent(`${user.email} tried to start a chat with someone they cannot reach.`, 'ChatService.findOrCreateDirect', user, { targetUserId: other.id, targetBankId: other.bankId });
      throw new CodedForbiddenException(
        user.bankId ? 'CHAT.CROSS_BANK_DENIED' : 'CHAT.PLATFORM_CANNOT_START',
        user.bankId
          ? 'Access Denied: You can only chat with colleagues at your own bank and with platform support.'
          : 'Bank staff start chats with platform support. You can reply once they have written to you.',
      );
    }
    const bankId = user.bankId ?? other.bankId ?? null;
    const conv = await this.convRepo.save(this.convRepo.create({ kind: 'DIRECT', bankId, directKey, createdById: user.id }));
    await this.memberRepo.save([
      this.memberRepo.create({ conversationId: conv.id, userId: user.id, bankId, role: 'MEMBER', addedById: user.id }),
      this.memberRepo.create({ conversationId: conv.id, userId: other.id, bankId, role: 'MEMBER', addedById: user.id }),
    ]);
    return conv;
  }

  async getConversation(user: UserEntity, conversationId: string): Promise<ChatConversationView & { members: ChatMemberView[] }> {
    const { conv, member } = await this.requireMember(user, conversationId);
    const members = await this.memberRepo.find({ where: { conversationId } });
    const users = new Map((await this.loadUsers(members.map((m) => m.userId))).map((u) => [u.id, u]));
    const memberViews: ChatMemberView[] = members
      .map((m) => {
        const u = users.get(m.userId);
        return u ? { ...this.personOf(u), memberRole: m.role } : null;
      })
      .filter((x): x is ChatMemberView => !!x)
      .sort((a, b) => (a.memberRole === b.memberRole ? fullName(a).localeCompare(fullName(b)) : a.memberRole === 'OWNER' ? -1 : 1));
    const other = conv.kind === 'DIRECT' ? memberViews.find((m) => m.id !== user.id) ?? null : null;
    return {
      id: conv.id,
      kind: conv.kind,
      name: conv.name,
      description: conv.description,
      bankId: conv.bankId,
      ownerId: conv.ownerId,
      myRole: member.role,
      other,
      memberCount: memberViews.length,
      lastMessage: null,
      lastMessageAt: conv.lastMessageAt,
      unreadCount: 0,
      members: memberViews,
    };
  }

  /** Newest page first; pass the oldest loaded message's createdAt as `before`. */
  async listMessages(user: UserEntity, conversationId: string, query: { before?: string; limit?: number } = {}): Promise<{ data: ChatMessageView[]; meta: { hasMore: boolean } }> {
    const { conv } = await this.requireMember(user, conversationId);
    const limit = Math.min(query.limit && query.limit > 0 ? query.limit : MESSAGES_DEFAULT_LIMIT, MESSAGES_MAX_LIMIT);
    const qb = this.repo
      .createQueryBuilder('m')
      .where('m."conversationId" = :cid', { cid: conv.id })
      .orderBy('m.createdAt', 'DESC')
      .limit(limit + 1);
    if (query.before) {
      const d = new Date(query.before);
      if (isNaN(d.getTime())) throw new CodedBadRequestException('CHAT.BAD_CURSOR', 'The paging cursor is not a valid date.');
      qb.andWhere('m.createdAt < :before', { before: d });
    }
    const rows = await qb.getMany();
    const hasMore = rows.length > limit;
    const page = rows.slice(0, limit).reverse();
    if (!query.before) await this.markRead(user, conversationId);
    return { data: await this.toViews(page), meta: { hasMore } };
  }

  async markRead(user: UserEntity, conversationId: string): Promise<{ markedCount: number }> {
    const { conv, member } = await this.requireMember(user, conversationId);
    const now = new Date();
    await this.memberRepo.update({ id: member.id }, { lastReadAt: now });
    let ids: string[] = [];
    if (conv.kind === 'DIRECT') {
      const unread = await this.repo.find({ where: { conversationId, recipientId: user.id, readAt: IsNull() }, select: { id: true, senderId: true } });
      ids = unread.map((m) => m.id);
      if (ids.length) {
        await this.repo.update({ id: In(ids) }, { readAt: now });
        const senders = [...new Set(unread.map((m) => m.senderId))];
        this.emitTo(senders, 'chat:read', { conversationId, readerId: user.id, messageIds: ids, readAt: now });
      }
    }
    this.gateway.emitToUser(user.id, 'chat:conversation-read', { conversationId });
    return { markedCount: ids.length };
  }

  // ─── messages ───────────────────────────────────────────────────────

  async sendMessage(user: UserEntity, dto: SendChatMessageDto): Promise<ChatMessageView> {
    if (!dto.message?.trim() && !(dto.attachments && dto.attachments.length)) {
      throw new CodedBadRequestException('CHAT.MESSAGE_OR_ATTACHMENT_REQUIRED', 'A message or at least one attachment is required.');
    }
    let conversationId = dto.conversationId;
    if (!conversationId) {
      if (!dto.recipientId) throw new CodedBadRequestException('CHAT.TARGET_REQUIRED', 'Choose a person or a team to send this to.');
      conversationId = (await this.findOrCreateDirect(user, dto.recipientId)).id;
    }
    const { conv } = await this.requireMember(user, conversationId);
    if (dto.replyToId) {
      const parent = await this.repo.findOne({ where: { id: dto.replyToId } });
      if (!parent || parent.conversationId !== conv.id || parent.eventType) {
        throw new CodedBadRequestException('CHAT.REPLY_NOT_IN_CHAT', 'You can only reply to a message in the same chat.');
      }
    }
    return this.postMessage(user, conv, {
      message: dto.message?.trim() || null,
      attachments: dto.attachments ?? [],
      replyToId: dto.replyToId ?? null,
    });
  }

  private async postMessage(
    user: UserEntity,
    conv: ChatConversationEntity,
    body: { message: string | null; attachments: unknown[]; replyToId?: string | null; forwardedFromId?: string | null; eventType?: string | null; eventData?: Record<string, unknown> | null },
  ): Promise<ChatMessageView> {
    const ids = await this.memberIds(conv.id);
    const recipientId = conv.kind === 'DIRECT' ? ids.find((i) => i !== user.id) ?? null : null;
    const saved = await this.repo.save(
      this.repo.create({
        bankId: conv.bankId,
        conversationId: conv.id,
        senderId: user.id,
        recipientId,
        message: body.message,
        attachments: (body.attachments ?? []) as ChatMessageEntity['attachments'],
        replyToId: body.replyToId ?? null,
        forwardedFromId: body.forwardedFromId ?? null,
        eventType: body.eventType ?? null,
        eventData: body.eventData ?? null,
        createdBy: user.id,
      }),
    );
    await this.convRepo.update({ id: conv.id }, { lastMessageAt: saved.createdAt });
    // The sender has read everything up to their own message.
    if (!body.eventType) await this.memberRepo.update({ conversationId: conv.id, userId: user.id }, { lastReadAt: saved.createdAt });
    const [view] = await this.toViews([saved]);
    this.emitTo(ids, 'chat:message', view);
    return view;
  }

  /** Copy a message I can see into other chats (one-to-one or teams). */
  async forwardMessage(user: UserEntity, messageId: string, targets: { conversationIds?: string[]; userIds?: string[] }): Promise<{ forwarded: number }> {
    const convIds = [...new Set(targets.conversationIds ?? [])];
    const userIds = [...new Set(targets.userIds ?? [])];
    if (!convIds.length && !userIds.length) throw new CodedBadRequestException('CHAT.TARGET_REQUIRED', 'Choose a person or a team to send this to.');
    if (convIds.length + userIds.length > FORWARD_MAX_TARGETS) {
      throw new CodedBadRequestException('CHAT.FORWARD_TOO_MANY', `You can forward to at most ${FORWARD_MAX_TARGETS} chats at once.`, { max: FORWARD_MAX_TARGETS });
    }
    const src = await this.findMessage(user, messageId);
    const { conv: srcConv } = await this.requireMember(user, src.conversationId as string);
    const fresh = await this.repo.findOne({ where: { id: messageId } });
    if (!fresh || fresh.isDeleted || fresh.eventType) {
      throw new CodedBadRequestException('CHAT.CANNOT_FORWARD', 'This message was deleted and cannot be forwarded.');
    }
    for (const uid of userIds) convIds.push((await this.findOrCreateDirect(user, uid)).id);
    let n = 0;
    for (const cid of [...new Set(convIds)]) {
      const { conv } = await this.requireMember(user, cid);
      // A bank's message never leaves that bank's chats.
      if (conv.bankId !== srcConv.bankId) {
        throw new CodedForbiddenException('CHAT.FORWARD_OTHER_BANK', 'A message can only be forwarded to chats of the same bank.');
      }
      await this.postMessage(user, conv, { message: fresh.message, attachments: fresh.attachments ?? [], forwardedFromId: fresh.id });
      n++;
    }
    return { forwarded: n };
  }

  /** A message in one of my chats. For a platform user the row is only
   * readable inside its bank, so look in each bank of my chats. */
  private async findMessage(user: UserEntity, messageId: string): Promise<ChatMessageEntity> {
    let message = await this.repo.findOne({ where: { id: messageId } });
    if (!message && !user.bankId) {
      const mine = await this.memberRepo.find({ where: { userId: user.id }, select: { conversationId: true, bankId: true } });
      for (const b of [...new Set(mine.map((m) => m.bankId))]) {
        await this.enterBank(user, b);
        message = await this.repo.findOne({ where: { id: messageId } });
        if (message) break;
      }
    }
    if (!message || !message.conversationId) throw new CodedNotFoundException('CHAT.MESSAGE_NOT_FOUND', 'Message not found.');
    return message;
  }

  private async findOwnMessage(user: UserEntity, messageId: string): Promise<{ message: ChatMessageEntity; conv: ChatConversationEntity }> {
    const message = await this.findMessage(user, messageId);
    if (message.senderId !== user.id) {
      throw new CodedForbiddenException('CHAT.NOT_OWN_MESSAGE', 'You can only edit or delete your own messages.');
    }
    if (message.eventType) throw new CodedBadRequestException('CHAT.CANNOT_CHANGE_EVENT', 'Team notices cannot be changed.');
    const { conv } = await this.requireMember(user, message.conversationId as string);
    return { message, conv };
  }

  async editMessage(user: UserEntity, messageId: string, newText: string): Promise<ChatMessageView> {
    const { message, conv } = await this.findOwnMessage(user, messageId);
    if (message.isDeleted) {
      throw new CodedBadRequestException('CHAT.CANNOT_EDIT_DELETED', 'This message was deleted and can no longer be edited.');
    }
    const text = (newText ?? '').trim();
    if (!text && !(message.attachments?.length)) {
      throw new CodedBadRequestException('CHAT.MESSAGE_OR_ATTACHMENT_REQUIRED', 'A message or at least one attachment is required.');
    }
    message.message = text || null;
    message.editedAt = new Date();
    message.updatedBy = user.id;
    const saved = await this.repo.save(message);
    const [view] = await this.toViews([saved]);
    this.emitTo(await this.memberIds(conv.id), 'chat:message-updated', view);
    return view;
  }

  async deleteMessage(user: UserEntity, messageId: string): Promise<{ id: string }> {
    const { message, conv } = await this.findOwnMessage(user, messageId);
    if (!message.isDeleted) {
      message.isDeleted = true;
      message.message = null;
      message.attachments = [];
      message.updatedBy = user.id;
      await this.repo.save(message);
    }
    this.emitTo(await this.memberIds(conv.id), 'chat:message-deleted', { id: message.id, conversationId: conv.id, senderId: message.senderId });
    return { id: message.id };
  }

  async getUnreadSummary(user: UserEntity): Promise<{ totalUnread: number }> {
    const mine = await this.memberRepo.find({ where: { userId: user.id }, select: { conversationId: true, bankId: true } });
    if (!mine.length) return { totalUnread: 0 };
    const banks = user.bankId ? [user.bankId] : mine.map((m) => m.bankId);
    const counts = await this.perBank(user, banks, async () => {
      const r: { n: number }[] = await this.repo.query(
        `SELECT COUNT(*)::int n FROM chat_messages m
          JOIN chat_conversation_members me ON me."conversationId" = m."conversationId" AND me."userId" = $1
          WHERE m."senderId" != $1 AND m."isDeleted" = false AND m."eventType" IS NULL
            AND (me."lastReadAt" IS NULL OR m.created_at > me."lastReadAt")`,
        [user.id],
      );
      return [Number(r[0]?.n ?? 0)];
    });
    return { totalUnread: counts.reduce((a, b) => a + b, 0) };
  }

  // ─── teams ──────────────────────────────────────────────────────────

  private async assertAddable(user: UserEntity, userIds: string[]): Promise<UserEntity[]> {
    const users = await this.loadUsers(userIds);
    if (users.length !== userIds.length) {
      throw new CodedNotFoundException('CHAT.COLLEAGUE_NOT_FOUND', 'That colleague could not be found.');
    }
    const bad = users.find((u) => !this.canReach(user, u));
    if (bad) {
      this.logSecurityEvent(`${user.email} tried to add someone they cannot reach to a chat team.`, 'ChatService.assertAddable', user, { targetUserId: bad.id });
      throw new CodedForbiddenException(
        'CHAT.MEMBER_NOT_ALLOWED',
        "'{name}' can't be added: a team can only have your own bank's staff and platform support.",
        { name: fullName(bad) },
      );
    }
    return users;
  }

  private cleanName(name: string | undefined | null): string {
    const n = (name ?? '').trim().replace(/\s+/g, ' ');
    if (n.length < 2) throw new CodedBadRequestException('CHAT.TEAM_NAME_REQUIRED', 'Give the team a name of at least 2 letters.');
    return n.slice(0, 80);
  }

  async createTeam(user: UserEntity, dto: CreateChatTeamDto): Promise<ChatConversationView & { members: ChatMemberView[] }> {
    const name = this.cleanName(dto.name);
    const ids = [...new Set((dto.memberIds ?? []).filter((i) => i !== user.id))];
    if (!ids.length) throw new CodedBadRequestException('CHAT.TEAM_MEMBERS_REQUIRED', 'Add at least one other person to the team.');
    if (ids.length + 1 > TEAM_MAX_MEMBERS) {
      throw new CodedBadRequestException('CHAT.TEAM_TOO_BIG', `A team can have at most ${TEAM_MAX_MEMBERS} people.`, { max: TEAM_MAX_MEMBERS });
    }
    const added = await this.assertAddable(user, ids);
    const bankId = user.bankId ?? null;
    const conv = await this.convRepo.save(
      this.convRepo.create({ kind: 'TEAM', bankId, name, description: dto.description?.trim().slice(0, 255) || null, ownerId: user.id, createdById: user.id }),
    );
    await this.memberRepo.save([
      this.memberRepo.create({ conversationId: conv.id, userId: user.id, bankId, role: 'OWNER', addedById: user.id }),
      ...ids.map((uid) => this.memberRepo.create({ conversationId: conv.id, userId: uid, bankId, role: 'MEMBER', addedById: user.id })),
    ]);
    await this.enterBank(user, bankId);
    await this.postMessage(user, conv, { message: null, attachments: [], eventType: 'CREATED', eventData: { name, names: added.map(fullName) } });
    const view = await this.getConversation(user, conv.id);
    this.emitTo([user.id, ...ids], 'chat:conversation', { id: conv.id, action: 'ADDED' });
    return view;
  }

  async updateTeam(user: UserEntity, conversationId: string, dto: UpdateChatTeamDto): Promise<ChatConversationView & { members: ChatMemberView[] }> {
    const { conv, member } = await this.requireMember(user, conversationId);
    this.requireTeamOwner(user, conv, member);
    const patch: Partial<ChatConversationEntity> = {};
    if (dto.name !== undefined) {
      const name = this.cleanName(dto.name);
      if (name !== conv.name) patch.name = name;
    }
    if (dto.description !== undefined) {
      const d = dto.description?.trim().slice(0, 255) || null;
      if (d !== conv.description) patch.description = d;
    }
    if (!Object.keys(patch).length) throw new CodedBadRequestException('CHAT.NOTHING_CHANGED', 'Nothing was changed.');
    await this.convRepo.update({ id: conv.id }, patch);
    if (patch.name) {
      await this.postMessage(user, { ...conv, ...patch } as ChatConversationEntity, { message: null, attachments: [], eventType: 'RENAMED', eventData: { from: conv.name, to: patch.name } });
    }
    this.emitTo(await this.memberIds(conv.id), 'chat:conversation', { id: conv.id, action: 'UPDATED' });
    return this.getConversation(user, conv.id);
  }

  async addMembers(user: UserEntity, conversationId: string, userIds: string[]): Promise<ChatConversationView & { members: ChatMemberView[] }> {
    const { conv, member } = await this.requireMember(user, conversationId);
    this.requireTeamOwner(user, conv, member);
    const current = await this.memberIds(conv.id);
    const ids = [...new Set(userIds)].filter((i) => !current.includes(i));
    if (!ids.length) throw new CodedBadRequestException('CHAT.ALREADY_MEMBERS', 'Everyone you chose is already in this team.');
    if (current.length + ids.length > TEAM_MAX_MEMBERS) {
      throw new CodedBadRequestException('CHAT.TEAM_TOO_BIG', `A team can have at most ${TEAM_MAX_MEMBERS} people.`, { max: TEAM_MAX_MEMBERS });
    }
    const added = await this.assertAddable(user, ids);
    await this.memberRepo.save(ids.map((uid) => this.memberRepo.create({ conversationId: conv.id, userId: uid, bankId: conv.bankId, role: 'MEMBER', addedById: user.id })));
    await this.postMessage(user, conv, { message: null, attachments: [], eventType: 'ADDED', eventData: { names: added.map(fullName) } });
    this.emitTo([...current, ...ids], 'chat:conversation', { id: conv.id, action: 'UPDATED' });
    this.emitTo(ids, 'chat:conversation', { id: conv.id, action: 'ADDED' });
    return this.getConversation(user, conv.id);
  }

  /** The organiser removes someone, or anyone leaves (userId = self). */
  async removeMember(user: UserEntity, conversationId: string, userId: string): Promise<{ left: boolean; deleted: boolean }> {
    const { conv, member } = await this.requireMember(user, conversationId);
    if (conv.kind !== 'TEAM') throw new CodedBadRequestException('CHAT.NOT_A_TEAM', 'This is a one-to-one chat, not a team.');
    const self = userId === user.id;
    if (!self) this.requireTeamOwner(user, conv, member);
    const target = self ? member : await this.memberRepo.findOne({ where: { conversationId, userId } });
    if (!target) throw new CodedNotFoundException('CHAT.NOT_A_MEMBER', 'That person is not in this team.');
    const before = await this.memberRepo.find({ where: { conversationId }, order: { createdAt: 'ASC' } });
    const rest = before.filter((m) => m.userId !== userId);
    if (!rest.length) {
      await this.deleteTeamRows(conv);
      this.emitTo([userId], 'chat:conversation', { id: conv.id, action: 'REMOVED' });
      return { left: self, deleted: true };
    }
    await this.memberRepo.delete({ id: target.id });
    const [u] = await this.loadUsers([userId]);
    let newOwner: ChatConversationMemberEntity | undefined;
    if (target.role === 'OWNER') {
      newOwner = rest[0];
      await this.memberRepo.update({ id: newOwner.id }, { role: 'OWNER' });
      await this.convRepo.update({ id: conv.id }, { ownerId: newOwner.userId });
    }
    const [owner] = newOwner ? await this.loadUsers([newOwner.userId]) : [];
    await this.postMessage(user, conv, {
      message: null,
      attachments: [],
      eventType: self ? 'LEFT' : 'REMOVED',
      eventData: { name: fullName(u), ...(owner ? { newOwner: fullName(owner) } : {}) },
    });
    this.emitTo(rest.map((m) => m.userId), 'chat:conversation', { id: conv.id, action: 'UPDATED' });
    this.emitTo([userId], 'chat:conversation', { id: conv.id, action: 'REMOVED' });
    return { left: self, deleted: false };
  }

  async transferOwner(user: UserEntity, conversationId: string, userId: string): Promise<ChatConversationView & { members: ChatMemberView[] }> {
    const { conv, member } = await this.requireMember(user, conversationId);
    this.requireTeamOwner(user, conv, member);
    if (userId === user.id) throw new CodedBadRequestException('CHAT.NOTHING_CHANGED', 'Nothing was changed.');
    const target = await this.memberRepo.findOne({ where: { conversationId, userId } });
    if (!target) throw new CodedNotFoundException('CHAT.NOT_A_MEMBER', 'That person is not in this team.');
    await this.memberRepo.update({ id: target.id }, { role: 'OWNER' });
    await this.memberRepo.update({ id: member.id }, { role: 'MEMBER' });
    await this.convRepo.update({ id: conv.id }, { ownerId: userId });
    const [u] = await this.loadUsers([userId]);
    await this.postMessage(user, conv, { message: null, attachments: [], eventType: 'OWNER', eventData: { name: fullName(u) } });
    this.emitTo(await this.memberIds(conv.id), 'chat:conversation', { id: conv.id, action: 'UPDATED' });
    return this.getConversation(user, conv.id);
  }

  async deleteTeam(user: UserEntity, conversationId: string): Promise<{ id: string }> {
    const { conv, member } = await this.requireMember(user, conversationId);
    this.requireTeamOwner(user, conv, member);
    const ids = await this.memberIds(conv.id);
    await this.deleteTeamRows(conv);
    this.emitTo(ids, 'chat:conversation', { id: conv.id, action: 'REMOVED' });
    return { id: conv.id };
  }

  /** Messages first (inside the team's bank), then members, then the team. */
  private async deleteTeamRows(conv: ChatConversationEntity): Promise<void> {
    await this.repo.delete({ conversationId: conv.id });
    await this.memberRepo.delete({ conversationId: conv.id });
    await this.convRepo.delete({ id: conv.id });
  }

  // ─── settings / retention ───────────────────────────────────────────

  async updatePreferences(user: UserEntity, dto: UpdateChatPreferencesDto): Promise<Record<string, any>> {
    const preferences = { ...(user.preferences || {}) };
    preferences.chat = { ...(preferences.chat || {}), ...dto };
    await this.userRepo.update(user.id, { preferences });
    return preferences;
  }

  /**
   * Hard-deletes chat_messages older than CHAT_HISTORY_RETENTION_DAYS.
   * Missing/zero/negative = keep everything. Team notices go too.
   */
  async purgeOldMessages(): Promise<number> {
    const settings = await this.globalSettings.getAllSettings();
    const days = Number(settings['CHAT_HISTORY_RETENTION_DAYS']);
    if (!Number.isFinite(days) || days <= 0) return 0;
    const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const result = await this.repo.delete({ createdAt: LessThan(cutoff), conversationId: Not(IsNull()) });
    const affected = result.affected ?? 0;
    if (affected > 0) this.logger.log(`Chat retention cleanup: purged ${affected} message(s) older than ${days} day(s).`);
    return affected;
  }
}
