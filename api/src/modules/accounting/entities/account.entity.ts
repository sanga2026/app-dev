import { Entity, Column, Index, ManyToOne, JoinColumn, Unique } from 'typeorm';
import { BaseBankingEntity } from '../../../common/entities/base-banking.entity';
import { CustomerEntity } from '../../customers/entities/customer.entity';
import { BranchEntity } from '../../branches/entities/branch.entity';
import { BankEntity } from '../../banks/entities/bank.entity';
import { UserEntity } from '../../users/entities/user.entity';
import { InterestCalculationMethod } from '../../../common/utils/accrual-period.util';

// ─── Enums ────────────────────────────────────────────────────────────────

export enum AccountType {
  SAVINGS = 'SAVINGS',
  SAVINGS_BASIC = 'SAVINGS_BASIC', // PMJDY / zero-balance
  CURRENT = 'CURRENT',
  FIXED_DEPOSIT = 'FIXED_DEPOSIT',
  RECURRING_DEPOSIT = 'RECURRING_DEPOSIT',
  // Agent-collected daily deposit. Separate from RECURRING_DEPOSIT
  // because it carries a cost of collection (agent commission) and its
  // own control head - see migration 1787150000000.
  PIGMY = 'PIGMY',
  NRE_SAVINGS = 'NRE_SAVINGS',
  NRO_SAVINGS = 'NRO_SAVINGS',
  CASH_CREDIT = 'CASH_CREDIT',
  OVERDRAFT = 'OVERDRAFT',
  HOME_LOAN = 'HOME_LOAN',
  PERSONAL_LOAN = 'PERSONAL_LOAN',
  AUTO_LOAN = 'AUTO_LOAN',
  GOLD_LOAN = 'GOLD_LOAN',
  EDUCATION_LOAN = 'EDUCATION_LOAN',
  AGRICULTURE_LOAN = 'AGRICULTURE_LOAN',
  MICROFINANCE = 'MICROFINANCE',
  CONSUMER_DURABLE_LOAN = 'CONSUMER_DURABLE_LOAN',
  TERM_LOAN = 'TERM_LOAN',
  WORKING_CAPITAL = 'WORKING_CAPITAL',
  TRADE_FINANCE = 'TRADE_FINANCE',
  SYNDICATED_LOAN = 'SYNDICATED_LOAN',
  BILL_DISCOUNTING = 'BILL_DISCOUNTING',
  // Secured by a lien on one of the customer's own FD/RD accounts (see
  // LoanApplicationEntity.linkedDepositAccountId) — the deposit keeps
  // earning its own rate untouched while this loan accrues independently.
  LOAN_AGAINST_DEPOSIT = 'LOAN_AGAINST_DEPOSIT',
  // Deposit-only, product-configurable interest (commonly 0%) opened once a
  // customer's KYC is verified. Grows over time via loan processing's
  // share-credit rule (see AccountProductEntity.shareCreditType/Value) and is
  // paid out/closed when the customer exits the bank.
  SHARE = 'SHARE',
}

export enum AccountStatus {
  ACTIVE = 'ACTIVE',
  DORMANT = 'DORMANT', // no txn > 24 months
  INOPERATIVE = 'INOPERATIVE', // no txn > 12 months
  FROZEN = 'FROZEN', // court / regulatory order
  BLOCKED = 'BLOCKED', // internal hold
  CLOSED = 'CLOSED',
  NPA = 'NPA', // Non-Performing Asset
  UNDER_LITIGATION = 'UNDER_LITIGATION',
}

export enum InterestRateType {
  FIXED = 'FIXED',
  FLOATING = 'FLOATING', // MCLR-linked
}

export enum InterestPayoutFreq {
  WEEKLY = 'WEEKLY',
  MONTHLY = 'MONTHLY',
  QUARTERLY = 'QUARTERLY',
  HALF_YEARLY = 'HALF_YEARLY',
  YEARLY = 'YEARLY',
  AT_MATURITY = 'AT_MATURITY',
}

// ─── Entity ───────────────────────────────────────────────────────────────

// accountNumber only needs to be unique WITHIN a bank — same class of bug as
// CustomerEntity.customerNumber/LoanApplicationEntity.loanNumber: each bank's
// NumberRangeService sequence starts fresh, so two banks legitimately produce
// the same first account number. A global unique constraint here would 500 on
// the second bank's matching account number.
@Entity('accounts')
@Unique('UQ_ACCOUNT_NUMBER_PER_BANK', ['bankId', 'accountNumber'])
export class AccountEntity extends BaseBankingEntity {
  // ── 1. TENANT HIERARCHY ──────────────────────────────────────────────
  @Index()
  @Column({ type: 'uuid' })
  bankId: string;

  @ManyToOne(() => BankEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'bankId' })
  bank: BankEntity;

  @Index()
  @Column({ type: 'uuid' })
  branchId: string;

  @ManyToOne(() => BranchEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'branchId' })
  branch: BranchEntity;

  @Index()
  @Column({ type: 'uuid' })
  customerId: string;

  @ManyToOne(() => CustomerEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'customerId' })
  customer: CustomerEntity;

  // ── 2. IDENTITY & ROUTING ─────────────────────────────────────────────
  @Column({ type: 'varchar', length: 20 })
  accountNumber: string; // 10-18 digit numeric — unique per bank, see @Unique above

  @Column({ type: 'char', length: 11, nullable: true })
  ifscCode: string; // Inherited from branch; stored for fast lookup

  @Column({ type: 'char', length: 9, nullable: true })
  micrCode: string; // Cheque clearing code

  @Column({ type: 'char', length: 3, default: 'INR' })
  currency: string; // ISO 4217

  // ── 3. CLASSIFICATION ────────────────────────────────────────────────
  @Column({ type: 'enum', enum: AccountType, default: AccountType.SAVINGS })
  accountType: AccountType;

  @Column({ type: 'varchar', length: 30, nullable: true })
  accountSubtype: string; // SALARY, SENIOR_CITIZEN, BSBD, etc.

  // Which account-products catalog entry this account was opened against — no
  // @ManyToOne relation here (would create a circular module import with
  // account-products, which already imports from this module for AccountType).
  // Kept as a plain FK-shaped column; AccountProductsService uses it to block
  // deleting a product that's still in use by at least one open account.
  @Index()
  @Column({ type: 'uuid', nullable: true })
  productId: string | null;

  /**
   * PIGMY only — the agent who calls on this depositor.
   *
   * Nullable on purpose: a member may pay in at the counter instead, and a
   * pigmy account with no agent is an ordinary daily-deposit account that
   * simply costs the society nothing to collect.
   */
  @Column({ type: 'uuid', nullable: true })
  agentUserId: string | null;

  // ── 4. OPERATIONAL BALANCES ──────────────────────────────────────────
  @Column({
    type: 'numeric',
    precision: 18,
    scale: 2,
    default: 0,
    transformer: { to: (v: any) => v, from: (v: any) => parseFloat(v) },
  })
  currentBalance: number;

  @Column({
    type: 'numeric',
    precision: 18,
    scale: 2,
    default: 0,
    transformer: { to: (v: any) => v, from: (v: any) => parseFloat(v) },
  })
  availableBalance: number; // current - lien

  @Column({
    type: 'numeric',
    precision: 18,
    scale: 2,
    default: 0,
    transformer: { to: (v: any) => v, from: (v: any) => parseFloat(v) },
  })
  lienAmount: number; // amount under hold / court order

  @Column({
    type: 'numeric',
    precision: 18,
    scale: 2,
    default: 0,
    transformer: { to: (v: any) => v, from: (v: any) => parseFloat(v) },
  })
  minimumBalance: number; // MAB requirement

  // Snapshotted from AccountProductEntity.maximumBalance at open time (see
  // AccountsService.create()) — a hard deposit cap for PMJDY/basic-savings
  // type products. Null = no cap.
  @Column({
    type: 'numeric',
    precision: 18,
    scale: 2,
    nullable: true,
    transformer: {
      to: (v: any) => v,
      from: (v: any) => (v ? parseFloat(v) : null),
    },
  })
  maximumBalance: number | null;

  // Snapshotted from AccountProductEntity.minimumOpeningAmount — only ever
  // checked against the account's FIRST-EVER credit (see
  // AccountsService.postTransaction()), since accounts always open at a ₹0
  // balance and get funded via a separate deposit transaction.
  @Column({
    type: 'numeric',
    precision: 18,
    scale: 2,
    nullable: true,
    transformer: {
      to: (v: any) => v,
      from: (v: any) => (v ? parseFloat(v) : null),
    },
  })
  minimumOpeningAmount: number | null;

  // ── 5. INTEREST ───────────────────────────────────────────────────────
  @Column({
    type: 'numeric',
    precision: 6,
    scale: 4,
    nullable: true,
    transformer: {
      to: (v: any) => v,
      from: (v: any) => (v ? parseFloat(v) : null),
    },
  })
  interestRate: number | null; // Annual % (e.g. 3.5000)

  @Column({
    type: 'enum',
    enum: InterestRateType,
    default: InterestRateType.FIXED,
  })
  interestRateType: InterestRateType;

  @Column({
    type: 'enum',
    enum: InterestPayoutFreq,
    default: InterestPayoutFreq.QUARTERLY,
    nullable: true,
  })
  interestPayoutFreq: InterestPayoutFreq | null;

  // Snapshotted from AccountProductEntity.compoundingFreq — how often
  // interest actually compounds into principal, distinct from
  // interestPayoutFreq (when it's paid out). Plain string (not the product
  // module's CompoundingFreq enum) to avoid a circular import between the
  // accounting and account-products modules; values are the same set
  // (DAILY/WEEKLY/MONTHLY/QUARTERLY/HALF_YEARLY/YEARLY).
  @Column({ type: 'varchar', length: 20, nullable: true })
  compoundingFreq: string | null;

  // Snapshotted from AccountProductEntity.accrualTimingMode at open time —
  // 'ROLLING_24H' (default) or 'CALENDAR_BOUNDARY'. See
  // common/utils/accrual-period.util.ts for the full rationale; read by
  // computeDepositAccrual() to decide how a period boundary is detected.
  @Column({ type: 'varchar', length: 20, default: 'ROLLING_24H' })
  accrualTimingMode: string;

  @Column({ type: 'date', nullable: true })
  lastInterestAppliedDate: Date | null;

  // Snapshotted from AccountProductEntity.interestCalculationMethod at open
  // time — SIMPLE or COMPOUND, see that enum's own doc comment
  // (accrual-period.util.ts). Only ever read by computeDepositAccrual() for
  // FIXED_DEPOSIT/RECURRING_DEPOSIT rows (RENEWABLE_DEPOSIT_TYPES); null/
  // ignored for every other accountType, which always behaves as COMPOUND
  // exactly as before this field existed. Every account already open when
  // this column was introduced was explicitly backfilled to COMPOUND by its
  // migration — never left to silently pick up the SIMPLE default new rows
  // get.
  @Column({
    type: 'enum',
    enum: InterestCalculationMethod,
    nullable: true,
  })
  interestCalculationMethod: InterestCalculationMethod | null;

  // SIMPLE-method deposits only: the fixed principal interest is computed
  // against for the account's whole life — captured once at open time
  // (the opening deposit) and never updated afterwards, even as
  // currentBalance grows from credited interest. A COMPOUND-method account
  // (or any non-deposit accountType) leaves this null and computeDepositAccrual()
  // uses the ordinary growing currentBalance instead.
  @Column({
    type: 'numeric',
    precision: 18,
    scale: 2,
    nullable: true,
    transformer: {
      to: (v: any) => v,
      from: (v: any) => (v != null ? parseFloat(v) : null),
    },
  })
  interestPrincipalBase: number | null;

  @Column({ type: 'date', nullable: true })
  maturityDate: Date | null; // FD / RD / Loan

  // The CURRENT term's length in months — set at account creation (derived
  // from openingDate→maturityDate) for FD/RD, then overwritten to the new
  // term's length on every renewal. Exists purely so DepositRenewalService
  // knows how long to auto-renew a matured deposit for without guessing;
  // never used for anything else.
  @Column({ type: 'int', nullable: true })
  tenureMonths: number | null;

  // ── 6. LIMITS ─────────────────────────────────────────────────────────
  @Column({
    type: 'numeric',
    precision: 14,
    scale: 2,
    default: 25000,
    transformer: { to: (v: any) => v, from: (v: any) => parseFloat(v) },
  })
  dailyWithdrawalLimit: number;

  @Column({
    type: 'numeric',
    precision: 14,
    scale: 2,
    default: 10000,
    transformer: { to: (v: any) => v, from: (v: any) => parseFloat(v) },
  })
  atmDailyLimit: number;

  @Column({
    type: 'numeric',
    precision: 14,
    scale: 2,
    default: 200000,
    transformer: { to: (v: any) => v, from: (v: any) => parseFloat(v) },
  })
  onlineTxnDailyLimit: number;

  // Drawing power beyond ₹0 — enforced in accounts.service.ts's
  // postTransaction() DEBIT check (availableBalance may go negative down to
  // -overdraftLimit). Auto-filled from the product's overdraftLimit when the
  // account is opened (customer-accounts.component.ts).
  @Column({
    type: 'numeric',
    precision: 14,
    scale: 2,
    nullable: true,
    transformer: {
      to: (v: any) => v,
      from: (v: any) => (v ? parseFloat(v) : null),
    },
  })
  overdraftLimit: number | null;

  // ── 7. STATUS & LIFECYCLE ─────────────────────────────────────────────
  // Filtered directly by every account list view (findAllGlobal's `status`
  // query param, branch-accounts pages) — confirmed via EXPLAIN ANALYZE on
  // 39k rows: a Seq Scan removing ~13k non-matching rows every call (17ms)
  // with no index to narrow it.
  @Index()
  @Column({ type: 'enum', enum: AccountStatus, default: AccountStatus.ACTIVE })
  status: AccountStatus;

  @Column({ type: 'date', nullable: true })
  openedAt: Date | null;

  // timestamptz, not date — a plain `date` column silently truncates the
  // time Postgres actually stored, which is exactly why "Closed On" showed
  // no time in the UI even though updateStatus() always sets a full
  // `new Date()`. See the migration that widened this column for the
  // one-time cast of any pre-existing rows.
  @Column({ type: 'timestamptz', nullable: true })
  closedAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  closedBy: string | null;

  // `closer` (not `updater`) so AuditIdentityInterceptor's ACTOR_KEYS masks
  // it independently of the account's own updatedBy/updater — a later
  // unrelated edit to an already-closed account must never overwrite who
  // actually closed it.
  @ManyToOne(() => UserEntity, { nullable: true })
  @JoinColumn({ name: 'closedBy' })
  closer: UserEntity | null;

  // The exact total handed to the customer when an FD/RD closes (set once,
  // in AccountsService.closeDeposit(), to that same call's own
  // PrematureClosureResult.payoutAmount) — the durable "total maturity
  // amount" figure for a CLOSED deposit, since closeDeposit() always zeroes
  // currentBalance/availableBalance to 0 the moment it pays out (see its own
  // comment: "never with money still sitting in it"), which would otherwise
  // make a closed FD/RD's final value unrecoverable from the account row
  // itself. Null for every account that was never closed via that path
  // (still-active deposits show a LIVE projected maturity amount instead —
  // see attachDisplayExtras()/interest-simulation.util.ts's
  // compoundToMaturity() — and non-renewable types never set this at all).
  @Column({
    type: 'numeric',
    precision: 18,
    scale: 2,
    nullable: true,
    transformer: {
      to: (v: any) => v,
      from: (v: any) => (v != null ? parseFloat(v) : null),
    },
  })
  finalPayoutAmount: number | null;

  @Column({ type: 'date', nullable: true })
  lastTransactionDate: Date | null; // Used for dormancy detection

  @Column({ type: 'varchar', length: 30, nullable: true })
  statusReasonCode: string | null; // COURT_ORDER, AML_FLAG, etc.

  // The human-readable half of the status reason. statusReasonCode above holds
  // the coded value (COURT_ORDER, AML_FLAG…) which is what reporting and
  // filtering key on; this holds the detail a teller typed — mandatory when
  // the code is OTHER, optional embellishment otherwise. Kept separate rather
  // than widening statusReasonCode so the code stays a small, enumerable set.
  @Column({ type: 'text', nullable: true })
  statusReasonNote: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  freezeReference: string | null; // Court order / ED reference

  // ── 8. KYC & RISK ────────────────────────────────────────────────────

  @Column({ type: 'varchar', length: 10, nullable: true })
  riskCategory: string | null; // LOW / MEDIUM / HIGH

  @Column({ type: 'smallint', nullable: true })
  cibilScore: number | null; // 300-900; mainly for loan accounts

  // ── 9. NOMINATION ─────────────────────────────────────────────────────
  // Promoted to real columns (not left in `metadata`) because nomination is
  // a statutory requirement (Banking Companies (Nomination) Rules, 1985) for
  // every deposit account, not a bank-specific preference — every tenant
  // needs it, so it belongs in the schema rather than the custom-fields system.
  @Column({ type: 'varchar', length: 100, nullable: true })
  nomineeName: string | null;

  @Column({ type: 'varchar', length: 30, nullable: true })
  nomineeRelationship: string | null; // SPOUSE, SON, DAUGHTER, PARENT, etc.

  @Column({ type: 'boolean', default: false })
  nomineeRegistered: boolean; // true once nominee details are captured

  // ── 10. EXTENSIBILITY (type-specific fields) ──────────────────────────
  @Column({ type: 'jsonb', nullable: true })
  metadata: Record<string, any> | null;
  /*
   * SAVINGS/CURRENT: { nominee, joint_holders, scheme_code, demat_linked }
   * FD/RD:           { principal_amount, tenure_months, auto_renewal, tds_applicable, form_15g_submitted }
   * LOAN:            { sanctioned_amount, emi_amount, emi_due_date, tenure_months, collateral_type, npa_stage, days_past_due }
   * NRE/NRO:         { country_of_residence, passport_number, repatriation_allowed }
   */

  /** Values for the bank's own custom fields (see CustomFieldsService). */
  @Column({ type: 'jsonb', nullable: true })
  customFields: Record<string, any> | null;
}
