import { Entity, Column, Index, ManyToOne, JoinColumn } from 'typeorm';
import { BaseBankingEntity } from '../../../common/entities/base-banking.entity';
import { UserEntity } from '../../users/entities/user.entity';

/**
 * Who signs off a branch's ledger adjustments, each up to an amount (like
 * loan approvers). An approver's own adjustment within their limit posts
 * straight away; anyone else's goes to the approvers whose limit covers it.
 * Empty for a branch means the branch's staff whose role holds
 * approveAdjustment (the branch manager) approve, with no limit.
 */
@Entity('ledger_adjustment_approvers')
export class LedgerAdjustmentApproverEntity extends BaseBankingEntity {
  @Index()
  @Column({ type: 'uuid' })
  bankId: string;

  @Index()
  @Column({ type: 'uuid' })
  branchId: string;

  @Column({ type: 'uuid' })
  approverId: string;

  @ManyToOne(() => UserEntity)
  @JoinColumn({ name: 'approverId' })
  approver: UserEntity;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  /** Up to this amount (₹). NULL = no limit. */
  @Column({ type: 'decimal', precision: 15, scale: 2, nullable: true })
  maxAmount: string | null;
}
