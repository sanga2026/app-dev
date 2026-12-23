import { Entity, Column, PrimaryGeneratedColumn, CreateDateColumn, UpdateDateColumn, Index } from 'typeorm';

export type ChatConversationKind = 'DIRECT' | 'TEAM';

/**
 * One chat: a one-to-one conversation (DIRECT) or a team (TEAM).
 * bankId = the bank the conversation belongs to; NULL = platform-only.
 * A bank team can include platform support users; their messages still
 * belong to the bank. See docs/chat.md.
 */
@Entity('chat_conversations')
export class ChatConversationEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 10 })
  kind: ChatConversationKind;

  @Index()
  @Column({ type: 'uuid', nullable: true })
  bankId: string | null;

  @Column({ type: 'varchar', length: 80, nullable: true })
  name: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  description: string | null;

  /** The team organiser (TEAM only). */
  @Column({ type: 'uuid', nullable: true })
  ownerId: string | null;

  /** DIRECT only: the two user ids sorted and joined, unique. */
  @Column({ type: 'varchar', length: 80, nullable: true })
  directKey: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  lastMessageAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  createdById: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
