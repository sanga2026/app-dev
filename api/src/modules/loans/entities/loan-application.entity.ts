import { Entity, Column, ManyToOne, JoinColumn, Index, Unique } from 'typeorm';
import { BaseBankingEntity } from '../../../common/entities/base-banking.entity';
import { CustomerEntity } from '../../customers/entities/customer.entity';
import { InterestCalculationMethod } from '../../../common/utils/accrual-period.util';

// loanNumber only needs to be unique WITHIN a bank — each bank's NumberRangeService
// sequence starts fresh from its own configured range, so two different banks
// legitimately both produce "LOA001001" as their first loan. A bare column-level
// unique index was global across every tenant (same class of bug as
// CustomerEntity.customerNumber), so a second bank's first loan application hit
// a raw Postgres 23505 and fell through to a generic 500 error.
// Matches MakerCheckerService.getMyTasks()'s exact PENDING-queue query
// (WHERE assignedApproverId = :requesterId AND status = 'PENDING') — every
// approver's dashboard/My Tasks badge hits this on load.
@Index(['assignedApproverId', 'status'])
@Entity('loan_applications')
@Unique(['bankId', 'loanNumber'])
export class LoanApplicationEntity extends BaseBankingEntity {
  // --- 1. TENANT & HIERARCHY (All UUIDs - No Length) ---
  @Index()
  @Column({ type: 'uuid' })
  bankId: string;

  @Index()
  @Column({ type: 'uuid' })
  branchId: string;

  @Index()
  @Column({ type: 'uuid' })
  customerId: string;

  @ManyToOne(() => CustomerEntity, (customer) => customer.loans, {
    nullable: false,
    onDelete: 'RESTRICT',
  })
  @JoinColumn({ name: 'customerId' })
  customer: CustomerEntity;

  // --- 2. AUDIT TRAIL (Users are now UUIDs) ---
  @Column({ type: 'uuid', nullable: false })
  makerId: string; // The staff who created the loan (e.g., Nisarga)

  @Column({ type: 'uuid', nullable: true })
  // Nullable in the type as well as the column: resubmitRequest() CLEARS this
  // when an application goes back for review, so it does not misattribute the
  // new decision to whoever rejected it.
  checkerId: string | null; // The supervisor who approved (e.g., Sagar)

  // The staff member who actually pressed "Disburse" — deliberately separate
  // from checkerId: approval and disbursement are two different maker-checker
  // steps that can legitimately be done by different people (e.g. a manager
  // approves, a branch staff member with disburse rights does the actual payout).
  @Column({ type: 'uuid', nullable: true })
  disburserId: string | null;

  // --- 3. LOAN SPECIFICATIONS ---

  // Human-readable reference — previously this entity had NO readable
  // identifier at all (only the UUID `id`), so a teller or customer had no
  // way to quote a loan reference over the phone or on a physical document.
  // Generated via NumberRangeService (type 'LOAN') the same way CIF/account/
  // transaction numbers already are; nullable only so existing pre-this-
  // change rows aren't broken by a NOT NULL backfill requirement.
  @Column({ type: 'varchar', length: 30, nullable: true })
  loanNumber: string | null;

  // Which BankProductEntity (loan product) governed this application — the
  // entity previously had no traceable link back to product configuration,
  // only the free-text `loanType` string below. No @ManyToOne relation (same
  // reasoning as AccountEntity.productId): avoids a circular module import
  // with bank-products, which doesn't need to import loans. This is also
  // what lets BankProductService's delete guard check "is this product in
  // use by any loan" the same way AccountProductsService already does.
  @Index()
  @Column({ type: 'uuid', nullable: true })
  productId: string | null;

  @Column({ type: 'varchar', length: 50 })
  loanType: string;

  @Column({
    type: 'decimal', // Use 'decimal' for financial precision
    precision: 15,
    scale: 2,
    default: 0,
    transformer: { to: (v: number) => v, from: (v: string) => parseFloat(v) },
  })
  loanAmount: number;

  // Tenure in months — absent before; without it there's no way to compute
  // an EMI schedule or know when the loan is due to mature.
  @Column({ type: 'int', nullable: true })
  tenureMonths: number | null;

  // EMI amount — absent before. Distinct from loanAmount (principal).
  @Column({
    type: 'decimal',
    precision: 15,
    scale: 2,
    nullable: true,
    transformer: {
      to: (v: any) => v,
      from: (v: any) => (v === null ? null : parseFloat(v)),
    },
  })
  emiAmount: number | null;

  // Interest rate actually granted for THIS loan — a snapshot at sanction
  // time, independent of whatever the product's rate is configured as today
  // (which may change later without retroactively altering already-sanctioned loans).
  @Column({
    type: 'decimal',
    precision: 6,
    scale: 4,
    nullable: true,
    transformer: {
      to: (v: any) => v,
      from: (v: any) => (v === null ? null : parseFloat(v)),
    },
  })
  interestRate: number | null;

  // Sanctioned amount can differ from what's actually disbursed (partial
  // disbursement, part-drawdown facilities, etc.) — `loanAmount` above stays
  // the sanctioned/requested amount; this is what actually went out the door.
  @Column({
    type: 'decimal',
    precision: 15,
    scale: 2,
    nullable: true,
    transformer: {
      to: (v: any) => v,
      from: (v: any) => (v === null ? null : parseFloat(v)),
    },
  })
  disbursedAmount: number | null;

  // Distinct from `updatedAt` (which changes on every status transition) —
  // the actual moment funds were released, needed for interest-accrual and
  // regulatory reporting independent of whenever the record was last touched.
  @Column({ type: 'timestamptz', nullable: true })
  disbursedAt: Date | null;

  // The AccountEntity (accountType PERSONAL_LOAN/HOME_LOAN/etc) created at
  // disbursement time — the loan application's workflow record and its
  // actual ledger account are otherwise unlinked, so there was no way to
  // navigate from "this loan was approved" to "here's its running balance
  // and repayment history" without this. No @ManyToOne relation, same
  // reasoning as `productId` above (avoids a circular module import).
  @Index()
  @Column({ type: 'uuid', nullable: true })
  loanAccountId: string | null;

  // The single approver this loan is currently routed to — the LOWEST-limit
  // configured approver at the branch whose maxApprovalAmount still covers
  // loanAmount, picked once at creation time (see MakerCheckerService.
  // createRequest()). Null means either the loan auto-approved (no rules
  // configured for the branch) or it needed escalation to bank-wide staff
  // (loanAmount exceeded every configured approver's limit). Deliberately
  // fixed at creation time rather than recomputed on every read — changing
  // the branch's approval limits later must never silently re-route an
  // already-pending loan out from under whoever's already handling it.
  @Column({ type: 'uuid', nullable: true })
  assignedApproverId: string | null;

  // --- 3B. INTEREST ACCRUAL & FEE/SHARE-CREDIT SNAPSHOTS ---
  // Null on every field below means this loan predates the accrual model
  // (disbursed before this feature existed) and has not been backfilled —
  // it keeps behaving exactly as it did before (single lump account balance,
  // no split). Once set (always together, at disbursement time), these are
  // the source of truth for "what does the customer actually owe right now,
  // split by principal vs interest" — AccountEntity.currentBalance on the
  // loan account is a mirror of principalOutstanding + interestOutstanding,
  // not an independent number.

  // Sanctioned/disbursed principal still owed — starts equal to
  // disbursedAmount, decreases only as repayments allocate a principal
  // portion (see MakerCheckerService.recordRepayment()).
  @Column({
    type: 'decimal',
    precision: 15,
    scale: 2,
    nullable: true,
    transformer: {
      to: (v: any) => v,
      from: (v: any) => (v === null ? null : parseFloat(v)),
    },
  })
  principalOutstanding: number | null;

  // Accrued-but-unpaid interest, computed lazily (no background job — see
  // computeAccrual() in loan-interest.util.ts) from lastInterestAccrualDate
  // to "now" whenever the loan is viewed or a repayment is posted. A
  // repayment clears this before touching principal, so a customer paying
  // an amount <= this value is, mechanically, making an interest-only payment.
  @Column({
    type: 'decimal',
    precision: 15,
    scale: 2,
    nullable: true,
    transformer: {
      to: (v: any) => v,
      from: (v: any) => (v === null ? null : parseFloat(v)),
    },
  })
  interestOutstanding: number | null;

  // Cumulative penalty-interest portion actually POSTED so far — the slice
  // of interestOutstanding above that's specifically the penalInterestRate
  // surcharge (see computeAccrual()'s own doc comment on the base/penalty
  // period split), tracked separately because that split is otherwise lost
  // the moment it's summed into interestOutstanding. Accumulated by
  // realizeLoanAccrual() every time a real posting happens (never by the
  // live, not-yet-posted preview in attachDisplayExtras() — that adds its
  // own computeAccrual().penaltyInterestAccrued on top for display only,
  // same "persisted + live delta" pattern interestOutstanding itself uses).
  // Capped at remainingInterest (never negative, never more than what's
  // actually still owed) by settleLoan()/recordRepayment() whenever a
  // payment reduces interestOutstanding — an interest payment isn't
  // attributed penalty-first or base-first, it just can never leave more
  // "penalty owed" on record than there is interest owed at all. Starts at
  // 0 for every loan, including ones disbursed before this column existed
  // (no way to reconstruct their history, and 0 is the correct "nothing
  // tracked yet" state going forward).
  @Column({
    type: 'decimal',
    precision: 15,
    scale: 2,
    nullable: false,
    default: 0,
    transformer: {
      to: (v: any) => v,
      from: (v: any) => parseFloat(v),
    },
  })
  penaltyInterestAccrued: number;

  // Anchor point for the lazy-accrual calculation — advances only by whole
  // elapsed accrual periods (per interestAccrualFrequency below), never all
  // the way to "now", so partial-period days are never lost between calls.
  @Column({ type: 'timestamptz', nullable: true })
  lastInterestAccrualDate: Date | null;

  // Locked at disbursement time from the product's compoundingFreq/
  // accrualTimingMode/penalInterestRate — independent of the product's
  // config changing later, exactly like interestRate above. Before this
  // existed, computeAccrual() re-resolved these three live from
  // AccountProductEntity on every single accrual/repayment/settlement, so
  // editing a loan product's frequency or penalty rate silently changed the
  // terms of every already-disbursed loan under it on its very next accrual
  // — a real correctness bug, not just a display issue, since the result
  // was persisted onto interestOutstanding. Null on every field below means
  // this loan predates the fix and hasn't been backfilled; computeAccrual()
  // falls back to sane defaults for those.
  @Column({ type: 'varchar', length: 20, nullable: true })
  interestAccrualFrequency: string | null;

  @Column({ type: 'varchar', length: 20, nullable: true })
  accrualTimingMode: string | null;

  @Column({
    type: 'decimal',
    precision: 6,
    scale: 4,
    nullable: true,
    transformer: {
      to: (v: any) => v,
      from: (v: any) => (v === null ? null : parseFloat(v)),
    },
  })
  penalInterestRate: number | null;

  // Locked at disbursement from the product's interestCalculationMethod —
  // same snapshot rationale as interestAccrualFrequency/penalInterestRate
  // above. COMPOUND widens computeAccrual()'s interest-bearing base to
  // (principalOutstanding + interestOutstanding); SIMPLE (also the fallback
  // for a null/pre-existing loan) keeps today's actual behavior — interest
  // accrues on principalOutstanding alone, since it's never capitalized
  // anywhere in this codebase. See InterestCalculationMethod's own doc
  // comment (accrual-period.util.ts).
  @Column({
    type: 'enum',
    enum: InterestCalculationMethod,
    nullable: true,
  })
  interestCalculationMethod: InterestCalculationMethod | null;

  // Processing fee actually charged at disbursement (0 if the product had
  // none configured) — snapshot, independent of the product's config
  // changing later.
  @Column({
    type: 'decimal',
    precision: 15,
    scale: 2,
    nullable: true,
    transformer: {
      to: (v: any) => v,
      from: (v: any) => (v === null ? null : parseFloat(v)),
    },
  })
  processingFeeCharged: number | null;

  // Amount credited to the customer's Share Account at disbursement (0 if
  // the product had no share-credit rule, or the customer had no eligible
  // Share Account and disbursement proceeded without one).
  @Column({
    type: 'decimal',
    precision: 15,
    scale: 2,
    nullable: true,
    transformer: {
      to: (v: any) => v,
      from: (v: any) => (v === null ? null : parseFloat(v)),
    },
  })
  shareCreditAmount: number | null;

  // Foreclosure charge actually applied when this loan was closed via
  // MakerCheckerService.settleLoan() in FULL mode (null until then) — a
  // snapshot, same philosophy as processingFeeCharged/shareCreditAmount above.
  @Column({
    type: 'decimal',
    precision: 15,
    scale: 2,
    nullable: true,
    transformer: {
      to: (v: any) => v,
      from: (v: any) => (v === null ? null : parseFloat(v)),
    },
  })
  foreclosureChargeApplied: number | null;

  // Which Share Account (AccountEntity.id) received shareCreditAmount, if
  // any — no @ManyToOne relation, same reasoning as loanAccountId below
  // (avoids a circular module import with accounting).
  @Column({ type: 'uuid', nullable: true })
  shareAccountId: string | null;

  // The date this loan is expected to be fully repaid by — set ONCE at
  // disbursement (disbursedAt + tenureMonths) and never recomputed, same
  // snapshot philosophy as everything else here. There's no fixed EMI
  // schedule in this app (interest accrues flexibly — see
  // loan-interest.util.ts), so this is the only "due date" concept: once
  // it passes with principalOutstanding still > 0, the loan is overdue and
  // computeAccrual() starts applying the product's penalInterestRate on
  // top of the base rate.
  @Column({ type: 'timestamptz', nullable: true })
  dueDate: Date | null;

  // The linked FD/RD account securing this loan (Loan Against Deposit
  // products only) — bare uuid, no @ManyToOne relation, same reasoning as
  // loanAccountId/shareAccountId above (avoids a circular module import
  // with accounting). Null for every ordinary (unsecured) loan.
  @Column({ type: 'uuid', nullable: true })
  linkedDepositAccountId: string | null;

  // The SAVINGS account the disbursement's net proceeds (disbursedAmount
  // minus processingFee minus shareCredit) were actually credited into —
  // set once, at disbursement time, from whichever account
  // recordDisbursement() resolved as "the customer's active SAVINGS
  // wallet" (see maker-checker.service.ts). Before this field existed,
  // that account could only be found again via a live "customer's
  // currently-active SAVINGS account" lookup, which silently stops
  // pointing at the original account if the customer later opens a new
  // one or the original one is closed. Null for a loan disbursed before
  // this field was added, or one with no positive net-to-wallet amount
  // (fee + share-credit consumed the entire disbursed amount).
  @Column({ type: 'uuid', nullable: true })
  disbursementAccountId: string | null;

  // --- 4. WORKFLOW STATUS ---
  // CLOSED is set by MakerCheckerService.settleLoan() (FULL mode only) once
  // principal + interest are both fully paid off and the linked account is
  // closed — a closed loan can never be repaid/settled/disbursed against
  // again (findAndValidateLoan()'s required-status checks naturally reject
  // it, since none of them accept 'CLOSED').
  @Index()
  @Column({ type: 'varchar', length: 20, default: 'PENDING' })
  status: string; // PENDING, APPROVED, REJECTED, WITHDRAWN, DISBURSED, CLOSED

  @Column({ type: 'text', nullable: true })
  // Also carries the reason a WITHDRAWN application was taken back, and is
  // cleared again on resubmission — the loan is PENDING once more, so a live
  // "Rejected: ..." banner would be a lie.
  rejectionReason: string | null;

  @Column({ type: 'text', nullable: true })
  notes: string;

  // Supporting documents (income proof, collateral papers, etc.) — optional
  // at application time, reviewable by whoever approves/rejects/disburses.
  // Same UploadedAttachment shape as tickets/customers/chat (see common/uploads).
  // Amounts held back from the disbursement and credited to ledger heads the
  // society chose — a building fund, a welfare fund, an admission fee. Set at
  // application time and adjustable at disbursement, exactly like the
  // processing fee and share credit it sits alongside.
  //
  // The head's name is NOT stored, only its id: names are read back live so a
  // renamed head does not leave old loans quoting a name that no longer
  // exists. `amount` is the snapshot, and that is the part that must not move.
  @Column({ type: 'jsonb', default: [] })
  deductions: Array<{
    glAccountId: string;
    amount: number;
  }>;

  @Column({ type: 'jsonb', default: [] })
  documents: Array<{
    url: string;
    filename: string;
    mimeType: string;
    size: number;
    uploadedAt: string;
    uploadedBy: string;
  }>;

  /** Values for the bank's own custom fields (see CustomFieldsService). */
  @Column({ type: 'jsonb', nullable: true })
  customFields: Record<string, any> | null;
}
