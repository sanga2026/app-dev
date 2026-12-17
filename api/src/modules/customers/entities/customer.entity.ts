// src/modules/customers/entities/customer.entity.ts

import {
  Entity,
  Column,
  OneToMany,
  Index,
  ManyToOne,
  JoinColumn,
  Unique,
} from 'typeorm';
import { BaseBankingEntity } from '../../../common/entities/base-banking.entity';
import { BankEntity } from '../../banks/entities/bank.entity';
import { BranchEntity } from '../../branches/entities/branch.entity';
import { UserEntity } from '../../users/entities/user.entity';

/**
 * 🛡️ KYC STATUS ENUM
 */
export enum KycStatus {
  PENDING = 'PENDING',
  VERIFIED = 'VERIFIED',
  REJECTED = 'REJECTED',
  EXPIRED = 'EXPIRED',
}

// Was a fixed Postgres enum (legacy PES: Public/Emp/Senior) — now a
// platform-managed reference list (ReferenceListKey.CUSTOMER_CATEGORY, see
// reference-data module). Pure classification: the actual senior-citizen
// interest-rate logic (AccountsService) computes age from dateOfBirth
// directly and never reads this field — confirmed in the 2026-08 dropdown
// audit. These constants are only the values the platform ships with by
// default.
export const DEFAULT_CUSTOMER_CATEGORIES = [
  'PUBLIC',
  'STAFF',
  'SENIOR_CITIZEN',
  'CORPORATE',
] as const;

/**
 * 🌐 FATCA/CRS DECLARATION STATUS
 * Every account-holding customer must have a FATCA (US) / CRS (multilateral)
 * self-certification on file per RBI/Income Tax Rule 114F-114H — this drives
 * whether the bank must report the customer's balances to tax authorities.
 */
export enum FatcaCrsStatus {
  PENDING = 'PENDING', // not yet collected
  NOT_REPORTABLE = 'NOT_REPORTABLE', // declared, resident only in India
  REPORTABLE_US = 'REPORTABLE_US', // US person — FATCA reportable
  REPORTABLE_OTHER = 'REPORTABLE_OTHER', // reportable to another CRS jurisdiction
}

@Entity('customers')
@Unique(['bankId', 'branchId', 'governmentId']) // 🛡️ Core uniqueness constraint per tenant
// customerNumber (CIF) only needs to be unique WITHIN a bank — each bank's
// NumberRangeService sequence starts fresh from its own configured range, so
// two different banks legitimately produce the same CIF (e.g. both banks'
// first customer is "CUS001000"). A bare column-level unique constraint was
// global across every tenant, so the second bank's first customer onboarding
// hit a raw Postgres 23505 and fell through to a generic 500 error.
@Unique(['bankId', 'customerNumber'])
export class CustomerEntity extends BaseBankingEntity {
  // ==========================================
  // 1. HIERARCHY & TENANCY
  // ==========================================

  @Index()
  @Column({ type: 'uuid', nullable: false })
  bankId: string;

  // 🚀 UPDATED: Added explicit inverse relationship
  @ManyToOne(() => BankEntity, (bank) => bank.customers)
  @JoinColumn({ name: 'bankId' })
  bank: BankEntity;

  @Index()
  @Column({ type: 'uuid', nullable: false })
  branchId: string;

  // 🚀 UPDATED: Added explicit inverse relationship
  @ManyToOne(() => BranchEntity, (branch) => branch.customers)
  @JoinColumn({ name: 'branchId' })
  branch: BranchEntity;

  @Column({
    type: 'varchar',
    length: 50,
    nullable: false,
    comment:
      'Internal UCIC (e.g., SBI-CUS-1001) — unique per bank, see @Unique(bankId, customerNumber) above',
  })
  customerNumber: string;

  // ==========================================
  // 2. PERSONAL DETAILS
  // ==========================================

  @Column({ type: 'varchar', length: 10, nullable: true })
  title: string; // Mr, Mrs, Shri, Smt

  @Column({ type: 'varchar', length: 100 })
  firstName: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  middleName: string;

  @Column({ type: 'varchar', length: 100 })
  lastName: string;

  @Column({
    type: 'varchar',
    length: 150,
    nullable: true,
    comment: 'Father/Husband/Proprietor Name',
  })
  guardianName: string;

  @Column({ type: 'date', nullable: true })
  dateOfBirth: Date;

  @Column({ type: 'varchar', length: 20, default: 'OTHER' })
  gender: string; // MALE, FEMALE, OTHER

  @Column({ type: 'varchar', length: 20, nullable: true })
  maritalStatus: string;

  @Column({
    type: 'date',
    nullable: true,
    comment: 'Marrte Date from legacy form',
  })
  marriageDate: Date;

  // Platform-managed reference list (ReferenceListKey.OCCUPATION) — same
  // shape/reasoning as gender/maritalStatus above, not a bank custom field:
  // it's a universal KYC attribute every bank needs, not something that
  // should vary in meaning per institution.
  @Column({ type: 'varchar', length: 50, nullable: true })
  occupation: string | null;

  @Column({ type: 'varchar', length: 50, default: 'PUBLIC' })
  customerCategory: string;

  // Drives AccountProductEntity.nriOnly eligibility gating (accounts.service.ts's
  // create()) and NRE/NRO product suitability — distinct from FatcaCrsStatus
  // below, which is about foreign TAX residency, not NRI status itself.
  @Column({ type: 'boolean', default: false })
  isNRI: boolean;

  // ==========================================
  // 3. CONTACT & ADDRESS DETAILS
  // ==========================================

  @Index()
  @Column({ type: 'varchar', length: 150, nullable: true })
  email: string;

  @Index()
  @Column({ type: 'varchar', length: 20 })
  phoneNumber: string;

  @Column({
    type: 'varchar',
    length: 20,
    nullable: true,
    comment: 'Secondary/Landline Phone',
  })
  alternatePhoneNumber: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  addressLine1: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  addressLine2: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  city: string;

  // 🚀 ADDED: Synchronized with the UI and DTO changes!
  @Column({ type: 'varchar', length: 100, nullable: true })
  village: string;

  /** Taluk (tehsil / block) between the district (`city`) and the village. */
  @Column({ type: 'varchar', length: 100, nullable: true })
  taluk: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  state: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  country: string;

  @Column({ type: 'varchar', length: 20, nullable: true, comment: 'PIN Code' })
  pinCode: string;

  // ==========================================
  // 4. IDENTITY & KYC (Regulatory Anchors)
  // ==========================================

  @Column({
    type: 'enum',
    enum: KycStatus,
    default: KycStatus.PENDING,
  })
  kycStatus: KycStatus;

  @Column({ type: 'timestamp', nullable: true })
  kycVerifiedAt: Date;

  @Column({ type: 'uuid', nullable: true })
  kycVerifiedBy: string;

  @ManyToOne(() => UserEntity, { nullable: true })
  @JoinColumn({ name: 'kycVerifiedBy' })
  kycVerifier: UserEntity;

  @Column({ type: 'text', nullable: true })
  kycRejectionReason: string;

  @Column({ type: 'varchar', length: 20, nullable: true })
  governmentIdType: string;

  @Index()
  @Column({
    type: 'varchar',
    length: 50,
    nullable: true,
    comment: 'Primary unique ID for constraint',
  })
  governmentId: string;

  @Index()
  @Column({ type: 'varchar', length: 50, nullable: true })
  cKycNumber: string;

  @Index()
  @Column({ type: 'varchar', length: 50, nullable: true })
  eKycNumber: string;

  @Column({ type: 'varchar', length: 50, nullable: true })
  gstin: string;

  // PAN (Permanent Account Number) — distinct from governmentId (which may
  // hold Aadhaar/Voter ID/Passport as the primary KYC document). Mandatory
  // for most banking transactions above regulatory thresholds under the
  // Income Tax Act; kept as its own column since it's checked independently
  // of whatever document was used for primary identity KYC.
  @Index()
  @Column({ type: 'varchar', length: 10, nullable: true })
  panNumber: string | null;

  @Column({
    type: 'enum',
    enum: FatcaCrsStatus,
    default: FatcaCrsStatus.PENDING,
  })
  fatcaCrsStatus: FatcaCrsStatus;

  @Column({ type: 'timestamp', nullable: true })
  fatcaCrsDeclaredAt: Date | null;

  // ==========================================
  // 5. OPERATIONAL STATUS (Security Matrix)
  // ==========================================

  @Column({ type: 'boolean', default: true, name: 'is_active' })
  isActive: boolean;

  @Column({ type: 'boolean', default: false, name: 'is_blacklisted' })
  isBlacklisted: boolean;

  @Column({ type: 'boolean', default: false, name: 'is_locked' })
  isLocked: boolean;

  // ==========================================
  // 5a. ACCOUNT AUTO-CREATION PREFERENCES
  // ==========================================

  // Set at onboarding (customer-onboard-modal, both checked by default) —
  // once this customer's KYC becomes VERIFIED (immediately via the
  // autoVerify branch in CustomersService.create(), or later via
  // verifyKyc()), AccountsService.autoOpenDefaultAccounts() reads these to
  // decide whether to open a default Savings/Share account automatically
  // against the bank's own active product for that type, saving branch
  // staff the manual step. Editable while KYC is still PENDING; inert
  // afterward since the one-time trigger has already fired either way.
  @Column({ type: 'boolean', default: true })
  autoCreateSavingsAccount: boolean;

  @Column({ type: 'boolean', default: true })
  autoCreateShareAccount: boolean;

  /**
   * The member's name and address in the society's own script.
   *
   * Shaped `{ "kn": { "firstName": "ವೆಂಕಟೇಶ್", ... } }` — one jsonb rather than
   * a firstNameKn/firstNameHi column per language per field, which would need
   * a migration for every new language and leave most rows null. Mirrors the
   * `labels` jsonb on reference lists and `names` on the GL catalogue.
   *
   * The Latin columns above stay the record of truth and are NOT replaced:
   * they are what customer search matches, what a cheque and an NEFT
   * beneficiary line carry, and what regulatory returns are filed in.
   * Transliteration is lossy in both directions — ಗಿಡ್ಡಣ್ಣವರ್ could be read
   * back as Giddannavar or Giddanavar, and a clerk may have hand-corrected the
   * script form — so neither side can be reconstructed from the other and both
   * are kept. A name is ~30 bytes; the duplication costs nothing next to the
   * row, and buys a Kannada passbook and an English search at the same time.
   *
   * Absent (null) whenever the member was captured in one script only, which
   * is the normal case for a society working in English.
   */
  @Column({ type: 'jsonb', nullable: true })
  localizedNames: Record<string, Record<string, string>> | null;

  // Bank-defined custom fields (e.g. occupation, caste, risk category) — the set of
  // keys is not hardcoded here; it's whatever the bank has registered via the
  // custom-fields module (CustomFieldDefinitionEntity), enforced server-side by
  // CustomFieldsService.validateSubmittedValues() in CustomersService.
  @Column({ type: 'jsonb', nullable: true })
  metadata: Record<string, any>;

  // KYC proof documents (ID/address proof scans, photos) — optional at
  // onboarding, reviewable by whoever verifies/rejects this customer's KYC.
  // Same UploadedAttachment shape as tickets/loans/chat (see common/uploads).
  @Column({ type: 'jsonb', default: [] })
  documents: Array<{
    url: string;
    filename: string;
    mimeType: string;
    size: number;
    uploadedAt: string;
    uploadedBy: string;
  }>;

  // ==========================================
  // 6. RELATIONS
  // ==========================================

  @OneToMany('LoanApplicationEntity', 'customer')
  loans: any[];

  @OneToMany('AccountEntity', 'customer')
  accounts: any[];
}
