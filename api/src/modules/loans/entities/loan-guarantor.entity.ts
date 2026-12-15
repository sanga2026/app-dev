import { Entity, Column, ManyToOne, JoinColumn, Index } from 'typeorm';
import { BaseBankingEntity } from '../../../common/entities/base-banking.entity';
import { LoanApplicationEntity } from './loan-application.entity';

/**
 * A person standing surety for one loan application — real-world
 * cooperative-bank practice for any UNSECURED loan (see
 * LoanOnboardingController.initiateLoan()'s own doc comment on why
 * LOAN_AGAINST_DEPOSIT products are the one exception: the linked deposit's
 * own lien already covers the exposure, so a personal guarantor adds
 * nothing there). `guaranteedAmount` is this ONE guarantor's own share of
 * the total loan amount, not the whole loan — every guarantor's
 * guaranteedAmount on a loan must sum to exactly that loan's own
 * loanAmount (enforced at both creation and every later edit — see
 * validateGuarantors() — so the full amount is always demonstrably covered
 * across however many people are standing surety for it).
 *
 * Editable up to and including DISBURSED (see the PATCH endpoint's own
 * permission tiering: loans:update while PENDING/APPROVED, the stricter
 * loans:editTerms once DISBURSED) — never on a CLOSED/REJECTED loan, which
 * can't be edited at all. A full-replace on every edit (delete existing
 * rows, insert the new set) rather than a diff/patch — the list is always
 * small and always resubmitted whole from the UI, so there's no benefit to
 * more complex partial-update semantics here.
 */
@Entity('loan_guarantors')
export class LoanGuarantorEntity extends BaseBankingEntity {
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
  loanApplicationId: string;

  @ManyToOne(() => LoanApplicationEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'loanApplicationId' })
  loan: LoanApplicationEntity;

  @Column({ type: 'varchar', length: 100 })
  firstName: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  middleName: string | null;

  @Column({ type: 'varchar', length: 100 })
  lastName: string;

  /**
   * This person's name in the society's own script, keyed by language.
   *
   * The Latin columns above are NOT replaced — they are what search matches
   * and what a claim form or a legal notice carries. See the member's own
   * CustomerEntity.localizedNames for the full reasoning; the shape is
   * identical so one sanitizer serves both.
   */
  @Column({ type: 'jsonb', nullable: true })
  localizedNames: Record<string, Record<string, string>> | null;


  // Optional — a name alone isn't enough to actually reach a guarantor
  // later if the borrower defaults, but this app has no independent KYC
  // step for a guarantor (they're not a customer), so it's collected
  // best-effort rather than gated on it.
  @Column({ type: 'varchar', length: 20, nullable: true })
  phoneNumber: string | null;

  @Column({
    type: 'numeric',
    precision: 15,
    scale: 2,
    transformer: { to: (v: any) => v, from: (v: any) => parseFloat(v) },
  })
  guaranteedAmount: number;
}
