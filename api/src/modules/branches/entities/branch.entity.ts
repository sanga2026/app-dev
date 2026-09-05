// src/modules/branches/entities/branch.entity.ts

import {
  Entity,
  Column,
  ManyToOne,
  JoinColumn,
  Index,
  Unique,
  OneToMany,
} from 'typeorm';
import { BaseBankingEntity } from '../../../common/entities/base-banking.entity';
import { BankEntity } from '../../banks/entities/bank.entity';
import { UserEntity } from '../../users/entities/user.entity';
import { CustomerEntity } from '../../customers/entities/customer.entity';

// Was a fixed Postgres enum — now a platform-managed reference list
// (ReferenceListKey.BRANCH_TYPE, see reference-data module). Display/
// reporting classification only — actual access control is driven by the
// separate HierarchyLevel/role system, not this field (confirmed in the
// 2026-08 dropdown audit). These constants are only the values the
// platform ships with by default.
export const DEFAULT_BRANCH_TYPES = [
  'HEAD_OFFICE',
  'ZONAL_OFFICE',
  'REGIONAL_OFFICE',
  'RETAIL_BRANCH',
  'CORPORATE_BRANCH',
  'SERVICE_CENTER',
] as const;

export type DayOfWeek =
  | 'MONDAY'
  | 'TUESDAY'
  | 'WEDNESDAY'
  | 'THURSDAY'
  | 'FRIDAY'
  | 'SATURDAY'
  | 'SUNDAY';

export interface DaySchedule {
  isOpen: boolean;
  openTime?: string; // HH:mm, 24-hour — required when isOpen is true
  closeTime?: string; // HH:mm, 24-hour — required when isOpen is true
}

export type WeeklySchedule = Record<DayOfWeek, DaySchedule>;

export type BranchTier = 'METRO' | 'URBAN' | 'SEMI-URBAN' | 'RURAL';

/**
 * THE BRANCH ENTITY
 * Represents a physical or virtual operational unit of a Bank.
 */
@Entity('branches')
@Unique(['bankId', 'branchCode']) // 🛡️ Internal code must be unique within a single bank
export class BranchEntity extends BaseBankingEntity {
  // ==========================================
  // 1. TENANT HIERARCHY (The Parent Institution)
  // ==========================================

  @Index()
  @Column({ type: 'uuid' })
  bankId: string;

  @ManyToOne(() => BankEntity, (bank) => bank.branches, {
    nullable: false,
    onDelete: 'RESTRICT', // 🛡️ Prevents accidental mass-deletion of branches
  })
  @JoinColumn({ name: 'bankId' })
  bank: BankEntity;

  // 🚀 UPDATED: Self-referential relationship for hierarchical branch structures
  @Index()
  @Column({ type: 'uuid', nullable: true })
  parentBranchId: string;

  @ManyToOne(() => BranchEntity, (branch) => branch.subBranches, {
    nullable: true,
  })
  @JoinColumn({ name: 'parentBranchId' })
  parentBranch: BranchEntity;

  @OneToMany(() => BranchEntity, (branch) => branch.parentBranch)
  subBranches: BranchEntity[];

  // ==========================================
  // 2. CORE IDENTITY & CATEGORIZATION
  // ==========================================

  @Column({ type: 'varchar', length: 255 })
  name: string; // e.g., 'Indiranagar Branch'

  @Column({ type: 'varchar', length: 255, unique: true })
  slug: string; // e.g., 'hdfc-indiranagar-001'

  @Column({ type: 'varchar', length: 50, default: 'RETAIL_BRANCH' })
  branchType: string;

  @Column({
    type: 'date',
    nullable: true,
    comment: 'Date of branch inauguration',
  })
  openingDate: Date;

  // ==========================================
  // 3. BANKING ROUTING & CLEARING CODES
  // ==========================================

  /**
   * IFSC: The 11-character Indian Financial System Code.
   * Format: [BankPrefix(4)][0][BranchCode(6)]
   */
  // Nullable — a branch of a cooperative bank/credit society that isn't a
  // NEFT/RTGS participant has no IFSC at all.
  @Index()
  @Column({ type: 'char', length: 11, unique: true, nullable: true })
  ifsc: string | null;

  /**
   * MICR: Magnetic Ink Character Recognition (9 digits)
   * Essential for cheque clearing in India.
   * Format: [CityCode(3)][BankCode(3)][BranchCode(3)]
   */
  @Index()
  @Column({ type: 'char', length: 9, nullable: true })
  micrCode: string;

  /**
   * SWIFT/BIC: For international/forex enabled branches (8 or 11 chars)
   */
  @Column({ type: 'varchar', length: 11, nullable: true })
  swiftCode: string;

  /**
   * BRANCH CODE: The internal code provided by the bank.
   */
  @Index()
  @Column({ type: 'varchar', length: 20 })
  branchCode: string;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  // One-way marker distinguishing "this branch has never cleared its own
  // deploy checklist" (null) from "it has, at least once" (timestamped) —
  // isActive alone can't tell those apart, since a branch that WAS activated
  // and later manually suspended also reads isActive: false.
  // BranchesService.updateStatus() uses this to allow a manual isActive:true
  // toggle only for RE-activating an already-gated branch, never to bypass
  // the gate on a still-DRAFT one — see BranchesService.deploy(), the only
  // code path allowed to set this. The checklist itself (see
  // getDeployChecklist()) requires at least one active staff member on
  // every branch, plus a cleared subscription deposit for banks that opted
  // into BranchBillingMode.BANK_AND_BRANCH — BranchesService.create() calls
  // deploy() automatically right after provisioning, so the common case
  // (a manager was provisioned alongside the branch) clears it immediately.
  //
  // Existing branches (pre-dating this column) are grandfathered — backfilled
  // to their own createdAt in a one-time migration script, never left null,
  // so no branch that was already operational before this feature shipped
  // is retroactively blocked. New branches start null and isActive: false
  // until their own deploy-checklist passes.
  @Column({ type: 'timestamptz', nullable: true })
  activatedAt: Date | null;

  // Same "distinguish how a state was reached" marker as
  // BankEntity.suspendedForNonPaymentAt — set by BillingReminderService
  // once this branch's OWN subscription (under BranchBillingMode
  // .BANK_AND_BRANCH) goes overdue past the grace period, cleared by
  // BranchSubscriptionService.recordPayment() once a RECURRING payment
  // resolves it. A manual platform/bank-admin suspension via
  // BranchesService.updateStatus() leaves this null.
  @Column({ type: 'timestamptz', nullable: true })
  suspendedForNonPaymentAt: Date | null;

  // ==========================================
  // 4. CONTACT & LOCATION (Optimized for India)
  // ==========================================

  @Column({ type: 'varchar', length: 255 })
  addressLine1: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  addressLine2: string;

  @Index() // 🚀 Keeps queries fast when filtering branches by city
  @Column({ type: 'varchar', length: 100 })
  city: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  village: string;

  @Column({ type: 'varchar', length: 100 })
  state: string;

  @Column({ type: 'char', length: 6 })
  postalCode: string;

  // 🚀 ADDED: Country column for consistency with BankEntity
  @Column({ type: 'varchar', length: 50, default: 'India' })
  country: string;

  // 🚀 UPDATED: Length 20 to safely hold E.164 formats (+919876543210)
  @Column({ type: 'varchar', length: 20, nullable: true })
  phone: string;

  @Column({ type: 'varchar', length: 150, nullable: true })
  email: string;

  // ==========================================
  // 5. RELATIONS (The Data Anchors)
  // ==========================================

  @OneToMany(() => UserEntity, (user) => user.branch)
  users: UserEntity[]; // The Branch Staff & Managers

  @OneToMany(() => CustomerEntity, (customer) => customer.branch)
  customers: CustomerEntity[]; // Customers onboarded/assigned to this branch

  // 💡 Note: Use strings 'AccountEntity' if you run into circular dependency import issues
  @OneToMany('AccountEntity', 'branch')
  accounts: any[]; // Financial Accounts mapped to this branch

  @OneToMany('LoanApplicationEntity', 'branch')
  loans: any[]; // Loan applications processed by this branch

  // ==========================================
  // 6. OPERATIONAL DETAILS — real columns, not metadata (see the 2026-08
  // metadata-to-real-columns migration: every field here used to live in
  // the generic `metadata` jsonb bag, which is the wrong place for
  // structured, always-relevant business fields — that bag is reserved for
  // genuine future custom-field/extension needs, and this app already has a
  // purpose-built mechanism for genuinely bank-configurable dynamic fields
  // (CustomFieldDefinitionEntity), so metadata was never the right
  // extensibility point for data like this to begin with).
  // ==========================================

  // Denormalized pointer to this branch's manager — set by
  // BranchesService.create()'s atomic manager-provisioning step, or via
  // BranchGeneralComponent's manager-assignment picker. Nullable: a branch
  // can (temporarily) have none. SET NULL on manager deletion rather than
  // RESTRICT — losing a manager account should never block deleting it.
  @Index()
  @Column({ type: 'uuid', nullable: true })
  managerId: string | null;

  @ManyToOne(() => UserEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'managerId' })
  manager: UserEntity | null;

  // Denormalized display cache of the manager's full name — avoids an
  // extra join on every branch list/detail render. Kept in sync wherever
  // managerId changes (BranchesService.create(), BranchGeneralComponent's
  // save flow).
  @Column({ type: 'varchar', length: 255, nullable: true })
  managerName: string | null;

  @Column({ type: 'jsonb', nullable: true })
  weeklySchedule: WeeklySchedule | null;

  @Column({ type: 'boolean', default: false })
  isAtmAvailable: boolean;

  @Column({ type: 'varchar', length: 20, default: 'URBAN' })
  tier: BranchTier;

  // State-wise GSTIN often registered at the regional branch level.
  @Column({ type: 'varchar', length: 50, nullable: true })
  gstin: string | null;

  // Maximum cash allowed in the branch vault.
  @Column({ type: 'numeric', precision: 14, scale: 2, nullable: true })
  cashRetentionLimit: number | null;

  // ==========================================
  // 7. EXTENSIBILITY — genuinely dynamic/bank-custom data only. Every
  // structured business field this used to hold was promoted to a real
  // column above; nothing in this codebase writes to this column anymore
  // as of the 2026-08 migration. Reserved for future ad hoc extension needs.
  // ==========================================

  @Column({ type: 'jsonb', nullable: true })
  metadata: Record<string, any> | null;
}
