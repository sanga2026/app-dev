import { Entity, Column, Index, ManyToOne, JoinColumn } from 'typeorm';
import { BaseBankingEntity } from '../../../common/entities/base-banking.entity';
import { UserEntity } from '../../users/entities/user.entity';

export type NotificationType =
  | 'TICKET_REPLY'
  | 'TICKET_STATUS'
  | 'TICKET_ASSIGNED'
  | 'TICKET_CUSTOMER_UPDATE'
  | 'LOAN_PENDING_APPROVAL'
  | 'LOAN_APPROVED'
  | 'LOAN_REJECTED'
  | 'LOAN_DISBURSED'
  // The branch taking its own application back before anyone acted, and the
  // same application coming back for a second look after a rejection or a
  // withdrawal. Both are distinct from LOAN_PENDING_APPROVAL so an approver
  // can tell at a glance that a task has vanished, or that this is not a
  // fresh application (see MakerCheckerService.withdrawRequest/
  // resubmitRequest).
  | 'LOAN_WITHDRAWN'
  | 'LOAN_RESUBMITTED'
  | 'KYC_PENDING'
  | 'KYC_VERIFIED'
  | 'KYC_REJECTED'
  // Raised when a maker corrects a rejected customer and sends them back for
  // another review (CustomersService.resubmitKyc()) — distinct from
  // KYC_PENDING so the approver can see at a glance that this is a second
  // look, not a fresh onboarding.
  | 'KYC_RESUBMITTED'
  // A hand-entered voucher waiting for a second pair of eyes, and the two
  // decisions that end that wait. Addressed to the people the queue names as
  // waiting on it, and the decision ones back to whoever raised it.
  | 'VOUCHER_PENDING_APPROVAL'
  | 'VOUCHER_APPROVED'
  | 'VOUCHER_REJECTED'
  | 'LEDGER_ADJUSTMENT_PENDING'
  | 'LEDGER_ADJUSTMENT_APPROVED'
  | 'LEDGER_ADJUSTMENT_REJECTED'
  // A branch asking the bank for a ledger head, and the two decisions that
  // end that wait. Raised to whoever holds manageChart at bank level; the
  // decisions go back to the branch person who asked.
  | 'GL_HEAD_REQUEST_PENDING'
  | 'GL_HEAD_REQUEST_APPROVED'
  | 'GL_HEAD_REQUEST_REJECTED'
  | 'BILLING_REMINDER'
  | 'LOAN_OVERDUE_REMINDER'
  | 'DEPOSIT_RENEWED'
  | 'DEPOSIT_CLOSED'
  | 'INTEREST_CREDITED'
  | 'SUPPORT_ACCESS_GRANTED'
  | 'SUPPORT_ACCESS_REQUESTED'
  | 'SUPPORT_ACCESS_APPROVED'
  | 'SUPPORT_ACCESS_DENIED'
  | 'SUPPORT_ACCESS_REVOKED'
  | 'SUPPORT_ACCESS_ENTERED'
  | 'SUPPORT_ACCESS_ENDED'
  // A system log entry assigned to a platform team member.
  | 'SYSTEM_LOG_ASSIGNED';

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
