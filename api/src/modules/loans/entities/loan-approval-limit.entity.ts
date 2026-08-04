import { Entity, Column, Index, Unique, ManyToOne, JoinColumn } from 'typeorm';
import { BaseBankingEntity } from '../../../common/entities/base-banking.entity';
import { UserEntity } from '../../users/entities/user.entity';

/**
 * The "approval table" for a branch: which users are designated loan approvers
 * there, and up to what amount. Absence of any row for a branch means the
 * branch has no approval workflow configured — new loans there auto-approve.
 * Presence of at least one row means every new loan in that branch goes
 * PENDING and is routed to the branch's configured approver(s).
 */
@Entity('loan_approval_limits')
@Unique('UQ_APPROVAL_LIMIT_BRANCH_APPROVER', ['branchId', 'approverId'])
export class LoanApprovalLimitEntity extends BaseBankingEntity {
  @Index()
  @Column({ type: 'uuid' })
  bankId: string;

  @Index()
  @Column({ type: 'uuid' })
  branchId: string;

  @Index()
  @Column({ type: 'uuid' })
  approverId: string;

  @ManyToOne(() => UserEntity)
  @JoinColumn({ name: 'approverId' })
  approver: UserEntity;

  // This approver may approve loans in this branch up to (and including) this amount.
  @Column({ type: 'decimal', precision: 15, scale: 2 })
  maxApprovalAmount: number;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;
}
