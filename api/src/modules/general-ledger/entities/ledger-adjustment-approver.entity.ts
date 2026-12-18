import { Entity, Column, Index, ManyToOne, JoinColumn } from 'typeorm';
import { BaseBankingEntity } from '../../../common/entities/base-banking.entity';
import { UserEntity } from '../../users/entities/user.entity';

/**
 * Who signs off a branch's ledger adjustments. Empty for a branch means the
 * bank's own officers holding approveAdjustment decide. Nobody ever
 * approves their own adjustment.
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
}
