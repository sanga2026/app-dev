import { Entity, Column, Index, Unique, ManyToOne, JoinColumn } from 'typeorm';
import { BaseBankingEntity } from '../../../common/entities/base-banking.entity';
import { BankEntity } from '../../banks/entities/bank.entity';
import {
  AccountType,
  InterestRateType,
  InterestPayoutFreq,
} from '../../accounting/entities/account.entity';

export enum CompoundingFreq {
  DAILY = 'DAILY',
  WEEKLY = 'WEEKLY',
  MONTHLY = 'MONTHLY',
  QUARTERLY = 'QUARTERLY',
  HALF_YEARLY = 'HALF_YEARLY',
  YEARLY = 'YEARLY',
}

export enum PenaltyChargeType {
  FLAT = 'FLAT',
  PERCENTAGE = 'PERCENTAGE',
  NONE = 'NONE',
}

/** Groups products for UI display — drives which config sections are visible */
export enum ProductCategory {
  DEPOSIT = 'DEPOSIT', // Savings, Current, FD, RD, NRE, NRO
  LOAN = 'LOAN', // Home, Personal, Auto, Gold, Education, OD, CC
  SERVICE = 'SERVICE', // Locker, Insurance, etc. (future)
}

/**
 * AccountProduct — Bank-defined account product catalog.
 * productCode is AUTO-GENERATED from accountType + accountSubtype.
 * Bank admins define products; branches reuse them when opening accounts.
 */
@Entity('account_products')
@Unique('UQ_PRODUCT_CODE', ['bankId', 'productCode'])
export class AccountProductEntity extends BaseBankingEntity {
  // ── 1. TENANT ────────────────────────────────────────────────────────
  // NULL = platform-level template (created by a Platform Owner, reusable by
  // every bank's branches). A UUID = that one bank's own product, same
  // "global template vs bank-scoped" split RoleEntity already uses.
  @Index()
  @Column({ type: 'uuid', nullable: true })
  bankId: string | null;

  @ManyToOne(() => BankEntity, { nullable: true, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'bankId' })
  bank: BankEntity | null;

  // ── 2. IDENTITY ───────────────────────────────────────────────────────
  /** Auto-generated: SAVINGS, PERSONAL_LOAN, PERSONAL_LOAN_2 etc. Read-only after creation. */
  @Column({ type: 'varchar', length: 50 })
  productCode: string;

  @Column({ type: 'varchar', length: 100 })
  productName: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ type: 'enum', enum: AccountType })
  accountType: AccountType;

  /** Dynamic sub-type: SALARY / REGULAR / SENIOR_CITIZEN for Savings; CAR_NEW / TWO_WHEELER for Auto Loan, etc. */
  @Column({ type: 'varchar', length: 50, nullable: true })
  accountSubtype: string | null;

  /** UI grouping: DEPOSIT | LOAN | SERVICE — derived from accountType on save */
  @Column({
    type: 'enum',
    enum: ProductCategory,
    default: ProductCategory.DEPOSIT,
  })
  productCategory: ProductCategory;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  // ── 3. CURRENCY ───────────────────────────────────────────────────────
  @Column({ type: 'char', length: 3, default: 'INR' })
  currency: string;

  // ── 4. BALANCE RULES ─────────────────────────────────────────────────
  @Column({
    type: 'numeric',
    precision: 18,
    scale: 2,
    default: 0,
    transformer: { to: (v: any) => v, from: (v: any) => parseFloat(v) },
  })
  minimumOpeningAmount: number; // min deposit to open account

  @Column({
    type: 'numeric',
    precision: 18,
    scale: 2,
    default: 0,
    transformer: { to: (v: any) => v, from: (v: any) => parseFloat(v) },
  })
  minimumBalance: number; // MAB / minimum maintained balance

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
  maximumBalance: number | null; // cap for PMJDY / SB basic accounts

  // ── 5. INTEREST / RETURN CONFIGURATION ───────────────────────────────
  @Column({
    type: 'numeric',
    precision: 7,
    scale: 4,
    nullable: true,
    transformer: {
      to: (v: any) => v,
      from: (v: any) => (v ? parseFloat(v) : null),
    },
  })
  interestRate: number | null; // Annual rate % (e.g. 3.5000 = 3.5%)

  @Column({
    type: 'enum',
    enum: InterestRateType,
    default: InterestRateType.FIXED,
  })
  interestRateType: InterestRateType;

  @Column({
    type: 'enum',
    enum: InterestPayoutFreq,
    nullable: true,
    default: InterestPayoutFreq.QUARTERLY,
  })
  interestPayoutFreq: InterestPayoutFreq | null;

  @Column({
    type: 'enum',
    enum: CompoundingFreq,
    nullable: true,
    default: CompoundingFreq.QUARTERLY,
  })
  compoundingFreq: CompoundingFreq | null;
  // Interest earned = P × (1 + r/n)^(n×t) − P
  // where n = compoundingFreq per year, r = annual rate, t = years

  // Whether a period (the compoundingFreq/interestAccrualFrequency above)
  // completes on a fixed rolling window from the account's own anchor time
  // ('ROLLING_24H', the original and default behavior) or at the next
  // calendar boundary ('CALENDAR_BOUNDARY', e.g. midnight for Daily) — see
  // common/utils/accrual-period.util.ts for the full rationale. Deposits
  // snapshot this onto AccountEntity.accrualTimingMode at open time (same
  // pattern as interestRate/compoundingFreq); loans read it live via
  // resolveLoanProduct(), same as interestAccrualFrequency/penalInterestRate.
  @Column({ type: 'varchar', length: 20, default: 'ROLLING_24H' })
  accrualTimingMode: string;

  // ── 6. TENURE ─────────────────────────────────────────────────────────
  @Column({ type: 'int', nullable: true })
  minTenureMonths: number | null; // null = no minimum

  @Column({ type: 'int', nullable: true })
  maxTenureMonths: number | null; // null = perpetual

  @Column({ type: 'int', nullable: true })
  defaultTenureMonths: number | null; // pre-filled when opening

  // ── 6b. RENEWAL (FD/RD only) ──────────────────────────────────────────
  // Whether a matured deposit opened under this product gets renewed
  // automatically by DepositRenewalService's scheduled job, or sits MATURED
  // awaiting a branch staff member to renew it manually via account-detail.
  // Manual renewal is always available on any matured deposit regardless of
  // this flag — this only controls the automatic job's behavior.
  @Column({ type: 'boolean', default: false })
  autoRenewalEnabled: boolean;

  // Added on top of the account's existing rate when the automatic job
  // renews a matured deposit — 0 (default) keeps the same rate; a positive
  // value is the branch/bank's chosen rate bump for auto-renewals. Not used
  // for manual renewal, where staff enter the new rate directly.
  @Column({
    type: 'numeric',
    precision: 6,
    scale: 4,
    default: 0,
    transformer: { to: (v: any) => v, from: (v: any) => parseFloat(v) },
  })
  autoRenewalRateAdjustmentPercent: number;

  // ── 7. LOAN-SPECIFIC FIELDS ───────────────────────────────────────────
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
  minLoanAmount: number | null;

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
  maxLoanAmount: number | null;

  // Superseded by processingFeeType/processingFeeValue below (which support a
  // FLAT rupee amount, not just a percentage) — kept for any pre-existing
  // rows, no longer written by the product form.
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
  processingFeePercent: number | null; // e.g. 0.5000 = 0.5%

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
  foreclosureChargePercent: number | null;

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
  penalInterestRate: number | null; // extra % on overdue instalments

  // Null type = no processing fee configured. FLAT = processingFeeValue is a
  // flat rupee amount; PERCENTAGE = processingFeeValue is a percent of the
  // disbursed amount (e.g. 3.5 = 3.5%). LOAN products only.
  @Column({ type: 'varchar', length: 20, nullable: true })
  processingFeeType: 'FLAT' | 'PERCENTAGE' | null;

  @Column({
    type: 'numeric',
    precision: 15,
    scale: 4,
    nullable: true,
    transformer: {
      to: (v: any) => v,
      from: (v: any) => (v ? parseFloat(v) : null),
    },
  })
  processingFeeValue: number | null;

  // Same FLAT/PERCENTAGE semantics as processingFee* above, but for the
  // amount credited to the customer's Share Account at disbursement — null
  // type = no share-credit rule for this product. LOAN products only.
  @Column({ type: 'varchar', length: 20, nullable: true })
  shareCreditType: 'FLAT' | 'PERCENTAGE' | null;

  @Column({
    type: 'numeric',
    precision: 15,
    scale: 4,
    nullable: true,
    transformer: {
      to: (v: any) => v,
      from: (v: any) => (v ? parseFloat(v) : null),
    },
  })
  shareCreditValue: number | null;

  // ── 8. PENALTY / NON-MAINTENANCE ─────────────────────────────────────
  @Column({
    type: 'enum',
    enum: PenaltyChargeType,
    default: PenaltyChargeType.NONE,
  })
  penaltyChargeType: PenaltyChargeType;

  @Column({
    type: 'numeric',
    precision: 14,
    scale: 2,
    default: 0,
    transformer: { to: (v: any) => v, from: (v: any) => parseFloat(v) },
  })
  penaltyChargeValue: number; // ₹ or % depending on penaltyChargeType

  // ── 9. TRANSACTION LIMITS ─────────────────────────────────────────────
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

  // Current-account overdraft facility ceiling — was accepted by
  // CreateAccountProductDto/UpdateAccountProductDto and had a whole portal
  // form field (account-product-detail, bank-account-products tabs) but no
  // matching column here, so every save silently discarded it: a bank admin
  // configuring "Overdraft Limit" on a product got a success toast and the
  // value vanished, and customer-accounts.component.ts's "auto-fill from
  // product" step always pre-filled null. Mirrors AccountEntity's own
  // overdraftLimit column (same precision/nullability) — that per-account
  // field is still the one actually enforced; this is only the product-level
  // default new accounts of this type get pre-filled with.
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

  // ── 10. ELIGIBILITY ───────────────────────────────────────────────────
  @Column({ type: 'boolean', default: false })
  seniorCitizenOnly: boolean;

  @Column({ type: 'boolean', default: false })
  nriOnly: boolean;

  @Column({
    type: 'numeric',
    precision: 5,
    scale: 2,
    nullable: true,
    transformer: {
      to: (v: any) => v,
      from: (v: any) => (v ? parseFloat(v) : null),
    },
  })
  seniorCitizenExtraRate: number | null; // Extra % rate for senior citizens (e.g. 0.50)

  // ── 11. EXTENSIBILITY ────────────────────────────────────────────────
  @Column({ type: 'jsonb', nullable: true })
  features: Record<string, any> | null;
  /*
   * Examples:
   * { "sweepFacility": true, "debitCard": "VISA_CLASSIC", "chequebook": true }
   * { "taxBenefit": "80C", "fdInsured": true, "autoRenewal": true }
   */
}
