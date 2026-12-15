import { Entity, Column, Index, Unique, ManyToOne, JoinColumn } from 'typeorm';
import { BaseBankingEntity } from '../../../common/entities/base-banking.entity';
import { UserEntity } from '../../users/entities/user.entity';

/**
 * The "voucher approval table" for a branch: which users may actually pass a
 * hand-entered voucher into the books there. The third of the same family as
 * LoanApprovalLimitEntity and KycApproverEntity, with the same empty-table
 * rule the branch manager already knows from those screens:
 *
 *   · No active row for a branch  -> no voucher workflow is configured, so a
 *     voucher raised there posts straight to the books (exactly as a new loan
 *     auto-approves, and a new customer auto-verifies, at a branch with no
 *     table).
 *   · At least one active row     -> the voucher waits, and is routed ONLY to
 *     those people — never to everyone in the bank who happens to hold the
 *     approveVoucher permission.
 *
 * The permission remains the ELIGIBILITY gate — it says "this person may
 * approve vouchers at all" — while this table is the ASSIGNMENT: of the
 * eligible people, who actually handles this branch. Being permitted alone
 * routes nobody anything, which is the same two-level split loans and KYC
 * already draw.
 *
 * Like a KYC approver and unlike a loan approver there is no per-row amount:
 * how much a voucher may be is the bank's own voucherApprovalThreshold, a
 * policy about the voucher rather than about the person, so every configured
 * approver at a branch sees that branch's whole queue.
 */
@Entity('voucher_approvers')
@Unique('UQ_VOUCHER_APPROVER_BRANCH_APPROVER', ['branchId', 'approverId'])
export class VoucherApproverEntity extends BaseBankingEntity {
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

  // Stands an approver down without losing the row — someone on leave. An
  // inactive row never routes work and never counts toward "is a workflow
  // configured here", so standing the last one down returns the branch to
  // posting straight away. Mirrors the other two tables exactly.
  @Column({ type: 'boolean', default: true })
  isActive: boolean;
}
