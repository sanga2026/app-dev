import { Entity, Column, Index, ManyToOne, JoinColumn } from 'typeorm';
import { BaseBankingEntity } from '../../../common/entities/base-banking.entity';
import { UserEntity } from '../../users/entities/user.entity';

export type NotificationType =
  | 'TICKET_REPLY'
  | 'LOAN_PENDING_APPROVAL'
  | 'LOAN_APPROVED'
  | 'LOAN_REJECTED'
  | 'LOAN_DISBURSED'
  | 'KYC_PENDING'
  | 'KYC_VERIFIED'
  | 'KYC_REJECTED'
  | 'BILLING_REMINDER'
  | 'DEPOSIT_RENEWED'
  | 'INTEREST_CREDITED'
  | 'SUPPORT_ACCESS_GRANTED'
  | 'SUPPORT_ACCESS_REQUESTED'
  | 'SUPPORT_ACCESS_APPROVED'
  | 'SUPPORT_ACCESS_DENIED';

/**
 * One generic, reusable notification row — every feature that needs to tell a
 * user "something happened while you weren't looking" (a ticket reply, a loan
 * decision, a KYC decision, and whatever comes next) creates one of these via
 * NotificationsService.notify() rather than growing its own bespoke inbox.
 */
@Entity('notifications')
export class NotificationEntity extends BaseBankingEntity {
  @Index()
  @Column({ type: 'uuid' })
  recipientId: string;

  @ManyToOne(() => UserEntity, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'recipientId' })
  recipient: UserEntity;

  @Column({ type: 'varchar', length: 50 })
  type: NotificationType;

  @Column({ type: 'varchar', length: 200 })
  title: string;

  @Column({ type: 'text' })
  message: string;

  // Frontend route to deep-link into when the notification is clicked (e.g.
  // '/tickets/abc-123'). Null when there's nowhere meaningful to send the user.
  @Column({ type: 'varchar', length: 255, nullable: true })
  link: string | null;

  @Index()
  @Column({ type: 'boolean', default: false })
  isRead: boolean;

  @Column({ type: 'timestamptz', nullable: true })
  readAt: Date | null;
}
