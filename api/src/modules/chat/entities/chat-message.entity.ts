import { Entity, Column, Index, ManyToOne, JoinColumn } from 'typeorm';
import { BaseBankingEntity } from '../../../common/entities/base-banking.entity';
import { UserEntity } from '../../users/entities/user.entity';
import { UploadedAttachment } from '../../../common/uploads/uploads.util';

/**
 * A single direct message between two staff members of the SAME bank. There is
 * no separate "conversation" row — a thread between two users is just every
 * row where {senderId, recipientId} matches that pair in either direction,
 * which is cheap to query given a bank's staff headcount. Group chat is
 * explicitly out of scope for v1 (1:1 only).
 */
@Entity('chat_messages')
export class ChatMessageEntity extends BaseBankingEntity {
  // Both participants must share this bankId — enforced in ChatService, never
  // trusted from the client. Also lets a bank's data be wiped/exported as a unit.
  // The conversation's bank; NULL only for platform-only conversations.
  @Index()
  @Column({ type: 'uuid', nullable: true })
  bankId: string | null;

  @Index()
  @Column({ type: 'uuid', nullable: true })
  conversationId: string | null;

  /** The message this one replies to (same conversation). */
  @Column({ type: 'uuid', nullable: true })
  replyToId: string | null;

  /** The message this one was forwarded from. */
  @Column({ type: 'uuid', nullable: true })
  forwardedFromId: string | null;

  /** Team events ("X added Y"): CREATED, ADDED, REMOVED, LEFT, RENAMED. */
  @Column({ type: 'varchar', length: 20, nullable: true })
  eventType: string | null;

  @Column({ type: 'jsonb', nullable: true })
  eventData: Record<string, unknown> | null;

  @Index()
  @Column({ type: 'uuid' })
  senderId: string;

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'senderId' })
  sender: UserEntity;

  // DIRECT conversations only (kept for read ticks); NULL in teams.
  @Index()
  @Column({ type: 'uuid', nullable: true })
  recipientId: string | null;

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'recipientId' })
  recipient: UserEntity;

  // Nullable so an attachment-only message (no caption) is valid.
  @Column({ type: 'text', nullable: true })
  message: string | null;

  @Column({ type: 'jsonb', default: [] })
  attachments: UploadedAttachment[];

  // null = unread. Set the moment the recipient opens the thread.
  @Column({ type: 'timestamptz', nullable: true })
  readAt: Date | null;

  // Set the moment the sender edits the text — surfaced as an "(edited)" tag.
  @Column({ type: 'timestamptz', nullable: true })
  editedAt: Date | null;

  // A dedicated flag rather than BaseBankingEntity's inherited soft-delete
  // (@DeleteDateColumn) — that column makes TypeORM silently exclude the row
  // from every default find()/query, which would break conversation history
  // continuity (read receipts, ordering, "X deleted a message" placeholders).
  // Deleting here clears `message`/`attachments` content but keeps the row.
  @Column({ type: 'boolean', default: false })
  isDeleted: boolean;
}
