import { Entity, Column, Index, Unique, ManyToOne, JoinColumn } from 'typeorm';
import { BaseBankingEntity } from '../../../common/entities/base-banking.entity';
import { UserEntity } from '../../users/entities/user.entity';

/**
 * The "KYC approval table" for a branch: which users may actually verify/reject
 * customer KYC there. The deliberate twin of LoanApprovalLimitEntity, with the
 * same routing semantics and the same empty-table rule:
 *
 *   · No row for a branch  -> that branch has no KYC workflow configured, so a
 *     new customer there auto-verifies on creation (exactly as a new loan
 *     auto-approves at a branch with no approval table).
 *   · At least one row     -> every new customer there stays PENDING and is
 *     routed ONLY to that branch's configured KYC approvers — never to every
 *     user in the bank who merely has the isKycApprover profile flag set.
 *
 * The profile flag (UserEntity.isKycApprover) remains the ELIGIBILITY gate —
 * it says "this person is allowed to do KYC work at all" — while this table is
 * the ASSIGNMENT: of the eligible people, who actually handles this branch.
 * Same two-level split loans already draw between isLoanApprover and the
 * approval table. Being flagged alone no longer routes anyone anything.
 *
 * Unlike a loan approver there is no per-row amount: a KYC decision has no
 * value attached to size it against, so every configured approver at a branch
 * sees that branch's whole pending queue.
 */
@Entity('kyc_approvers')
@Unique('UQ_KYC_APPROVER_BRANCH_APPROVER', ['branchId', 'approverId'])
export class KycApproverEntity extends BaseBankingEntity {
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

  // Lets a branch temporarily stand an approver down (someone on leave)
  // without losing the row — mirrors LoanApprovalLimitEntity.isActive, and
  // an inactive row never routes work or counts toward "is a workflow
  // configured here".
  @Column({ type: 'boolean', default: true })
  isActive: boolean;
}
