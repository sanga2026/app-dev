import { Entity, Column, ManyToOne, JoinColumn, Index } from 'typeorm';
import { BaseBankingEntity } from '../../../common/entities/base-banking.entity';
import { LoanApplicationEntity } from './loan-application.entity';

export enum LoanSettlementMode {
  FULL = 'FULL',
  INTEREST_ONLY = 'INTEREST_ONLY',
  PRINCIPAL_ONLY = 'PRINCIPAL_ONLY',
}

/**
 * One row per Settle Loan submission where the teller-entered amount didn't
 * match the server-computed figure for that mode — never written for a
 * plain, exact settlement. This is the "proof" record for when a branch/bank
 * later questions a settlement figure: what the system calculated, what was
 * actually entered/collected, the signed difference, who did it, when, and
 * why (mandatory whenever the two amounts differ — see
 * MakerCheckerService.settleLoan()'s doc comment).
 *
 * The excess/shortfall itself is NEVER posted as its own ledger transaction
 * (see the settlement-modal's own doc comment) — the loan/account/
 * transaction math all still runs off the CALCULATED figures exactly as
 * before this feature existed. This table is a pure, additive audit trail
 * layered on top, not a second source of truth for the money itself.
 */
@Entity('loan_settlement_adjustments')
export class LoanSettlementAdjustmentEntity extends BaseBankingEntity {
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
  /** Null for a DEPOSIT closure adjustment — those have no loan application,
   *  but need the same calculated-vs-transacted audit record. */
  @Column({ type: 'uuid', nullable: true })
  loanApplicationId: string | null;

  @ManyToOne(() => LoanApplicationEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'loanApplicationId' })
  loan: LoanApplicationEntity;

  // Plain varchar, not a real Postgres enum — mirrors LoanAuditLogEntity
  // .action's exact convention for this kind of "kind of event" column
  // (avoids the enum-column/migration schema-drift class of bug entirely).
  @Column({ type: 'varchar', length: 20 })
  mode: LoanSettlementMode;

  @Column({ type: 'numeric', precision: 18, scale: 2 })
  calculatedAmount: number;

  @Column({ type: 'numeric', precision: 18, scale: 2 })
  enteredAmount: number;

  // enteredAmount - calculatedAmount. Positive = rounded up/overpaid
  // (waived); negative = a partial payment, with the remainder left
  // genuinely outstanding on the loan (not waived).
  @Column({ type: 'numeric', precision: 18, scale: 2 })
  difference: number;

  @Column({ type: 'text' })
  reason: string;
}
