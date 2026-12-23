import { Entity, Column, PrimaryGeneratedColumn, CreateDateColumn, Index, ManyToOne, JoinColumn } from 'typeorm';
import { UserEntity } from '../../users/entities/user.entity';

export type ChatMemberRole = 'OWNER' | 'MEMBER';

@Entity('chat_conversation_members')
@Index(['conversationId', 'userId'], { unique: true })
export class ChatConversationMemberEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  conversationId: string;

  @Index()
  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user: UserEntity;

  /** Copy of the conversation's bankId, for row-level security. */
  @Column({ type: 'uuid', nullable: true })
  bankId: string | null;

  @Column({ type: 'varchar', length: 10, default: 'MEMBER' })
  role: ChatMemberRole;

  /** Everything after this is unread for this member. */
  @Column({ type: 'timestamptz', nullable: true })
  lastReadAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  addedById: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
