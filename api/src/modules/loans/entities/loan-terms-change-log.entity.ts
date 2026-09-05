import { Entity, Column, ManyToOne, JoinColumn, Index } from 'typeorm';
import { BaseBankingEntity } from '../../../common/entities/base-banking.entity';
import { LoanApplicationEntity } from './loan-application.entity';

/**
 * One row per "Edit Terms" submission on a disbursed loan — see
 * AccountsService.updateLoanTerms()'s own doc comment for the full feature.
 * A loan's interestRate/penalInterestRate/interestAccrualFrequency/
 * accrualTimingMode/dueDate are all snapshotted from the product ONCE at
 * disbursement (see LoanApplicationEntity's own field comments) specifically
 * so a later product-config edit never silently reaches back into an
 * already-disbursed loan. This table is the audited exception to that: a
 * Branch Manager/Bank Admin correcting one specific account's own copy of
 * those values (a mistyped rate, a due-date extension, a waived penalty)
 * without touching the product template or any other loan under it.
 *
 * `changes` holds only the fields that actually changed in this submission,
 * `{ fieldName: { old, new } }` — never a full snapshot of every editable
 * field, so a reader only ever sees what this specific edit actually did.
 */
@Entity('loan_terms_change_logs')
export class LoanTermsChangeLogEntity extends BaseBankingEntity {
  // Denormalized from loan.bankId — Tier A RLS needs bankId directly on the
  // row (see rls-table-tiers.const.ts's own doc comment on derived tables).
  @Index()
  @Column({ type: 'uuid', nullable: false })
  bankId: string;

  @Index()
  @Column({ type: 'uuid', nullable: false })
  branchId: string;

  @Index()
  @Column({ type: 'uuid', nullable: false })
  accountId: string;

  @Index()
  @Column({ type: 'uuid', nullable: false })
  loanApplicationId: string;

  @ManyToOne(() => LoanApplicationEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'loanApplicationId' })
  loan: LoanApplicationEntity;

  @Column({ type: 'jsonb' })
  changes: Record<string, { old: unknown; new: unknown }>;

  @Column({ type: 'text' })
  reason: string;
}
