// src/modules/bank-products/entities/bank-product.entity.ts

import { Entity, Column, Index, ManyToOne, JoinColumn, Unique } from 'typeorm';
import { BaseBankingEntity } from '../../../common/entities/base-banking.entity';
import { BankEntity } from '../../banks/entities/bank.entity'; // Verify path matches your setup

// Table name intentionally left as the pre-existing `loan_products` — this app
// runs with `synchronize: false` and no migration tooling, so renaming the
// physical table here would orphan existing data. Only the application-level
// naming (class, module, routes, permission key) changed to `bank-products`.
@Entity('loan_products')
@Unique(['bankId', 'productCode']) // 🛡️ Restricts to exactly one configuration per loan category per bank
export class BankProductEntity extends BaseBankingEntity {
  // --- 1. TENANT HIERARCHY (Stored at Bank Level) ---

  @Index()
  @Column({ type: 'uuid', nullable: false })
  bankId: string;

  // 🚀 Explicitly linked to the one-to-many property inside BankEntity
  @ManyToOne(() => BankEntity, (bank) => bank.bankProducts, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'bankId' })
  bank: BankEntity;

  // --- 2. CORE IDENTITY ---

  @Column({ type: 'varchar', length: 150, nullable: false })
  productName: string; // e.g., "SBI MaxGain Home Loan"

  @Index()
  @Column({ type: 'varchar', length: 50, nullable: false })
  productCode: string; // Captured from dropdown value (e.g., 'PERSONAL_LOAN')

  @Column({ type: 'text', nullable: true })
  description: string;

  // --- 3. FINANCIAL SPECIFICATIONS (Banking Precision) ---

  @Column({
    type: 'decimal',
    precision: 5,
    scale: 2,
    default: 0,
    transformer: { to: (v: number) => v, from: (v: string) => parseFloat(v) },
  })
  interestRate: number;

  // Physical column name kept as `minBalance` (pre-existing, synchronize:false-style
  // history) even though the TS property was renamed to its correct meaning —
  // this table only ever holds loan products, so "minimum balance" never made
  // sense here; it's actually the floor of the requested-amount range.
  @Column({
    name: 'minBalance',
    type: 'decimal',
    precision: 18,
    scale: 2,
    default: 0,
    transformer: { to: (v: number) => v, from: (v: string) => parseFloat(v) },
  })
  minLoanAmount: number;

  // Ceiling of the requested-amount range — previously absent, so the loan
  // application form had no per-product upper bound to enforce against.
  @Column({
    type: 'decimal',
    precision: 18,
    scale: 2,
    nullable: true,
    transformer: {
      to: (v: number | null) => v,
      from: (v: string | null) => (v === null ? null : parseFloat(v)),
    },
  })
  maxLoanAmount: number | null;

  @Column({ type: 'int', nullable: true })
  maxTenureMonths: number;

  // Floor of the tenure range — pairs with maxTenureMonths above; previously
  // absent, so every product implicitly allowed any tenure down to whatever
  // floor the application form itself hardcoded.
  @Column({ type: 'int', default: 6 })
  minTenureMonths: number;

  @Column({ type: 'char', length: 3, default: 'INR' })
  currency: string;

  // --- 4. OPERATIONAL STATUS ---

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  // --- 4B. INTEREST ACCRUAL / FEE / SHARE-CREDIT CONFIG ---

  // How often interest accrues on outstanding principal — not cosmetic:
  // DAILY/WEEKLY count every elapsed day/week, while MONTHLY/QUARTERLY only
  // count once a WHOLE period has elapsed (no proration for partial
  // periods), mirroring how most Indian retail loans actually bill
  // interest. Defaults to MONTHLY for products created before this existed
  // (interest was never actually computed before, so this is a safe,
  // conservative default going forward, not a behavior change for past loans).
  @Column({ type: 'varchar', length: 20, default: 'MONTHLY' })
  interestAccrualFrequency:
    | 'DAILY'
    | 'WEEKLY'
    | 'MONTHLY'
    | 'QUARTERLY'
    | 'HALF_YEARLY'
    | 'YEARLY';

  // Null type = no processing fee configured for this product (existing
  // products created before this feature keep their current fee-free
  // behavior). FLAT = processingFeeValue is a flat rupee amount; PERCENTAGE
  // = processingFeeValue is a percent of the disbursed amount (e.g. 3.5 = 3.5%).
  @Column({ type: 'varchar', length: 20, nullable: true })
  processingFeeType: 'FLAT' | 'PERCENTAGE' | null;

  @Column({
    type: 'decimal',
    precision: 15,
    scale: 4,
    nullable: true,
    transformer: {
      to: (v: any) => v,
      from: (v: any) => (v === null ? null : parseFloat(v)),
    },
  })
  processingFeeValue: number | null;

  // Same FLAT/PERCENTAGE semantics as processingFee* above, but for the
  // amount credited to the customer's Share Account at disbursement — null
  // type = no share-credit rule for this product.
  @Column({ type: 'varchar', length: 20, nullable: true })
  shareCreditType: 'FLAT' | 'PERCENTAGE' | null;

  @Column({
    type: 'decimal',
    precision: 15,
    scale: 4,
    nullable: true,
    transformer: {
      to: (v: any) => v,
      from: (v: any) => (v === null ? null : parseFloat(v)),
    },
  })
  shareCreditValue: number | null;

  // Extra % p.a. added ON TOP OF interestRate once a loan is overdue
  // (past LoanApplicationEntity.dueDate with principal still outstanding) —
  // null means no penalty rule for this product, so an overdue loan under it
  // just keeps accruing at the normal base rate forever.
  @Column({
    type: 'decimal',
    precision: 15,
    scale: 4,
    nullable: true,
    transformer: {
      to: (v: any) => v,
      from: (v: any) => (v === null ? null : parseFloat(v)),
    },
  })
  penalInterestRate: number | null;

  // --- 5. EXTENSIBILITY ---

  @Column({ type: 'jsonb', nullable: true })
  metadata: {
    features?: string[];
    eligibility?: string;
    termsAndConditionsUrl?: string;
    processingFeePercentage?: number;
  };
}
