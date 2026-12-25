// src/modules/users/entities/user.entity.ts

import {
  Entity,
  Column,
  ManyToOne,
  JoinColumn,
  Index,
  BeforeInsert,
  BeforeUpdate,
} from 'typeorm';
import { BaseBankingEntity } from '../../../common/entities/base-banking.entity';
import { BankEntity } from '../../banks/entities/bank.entity';
import { BranchEntity } from '../../branches/entities/branch.entity';
import { RoleEntity } from '../../access-control/entities/role.entity';
import { HierarchyLevel } from '../enums/hierarchy-level.enum';
import * as bcrypt from 'bcrypt';
import { Exclude } from 'class-transformer';

@Entity('users')
export class UserEntity extends BaseBankingEntity {
  // --- 1. CORE IDENTITY (Standardized Lengths) ---

  @Column({ type: 'varchar', length: 100 }) // Standard First Name limit
  firstName: string;

  @Column({ type: 'varchar', length: 100, nullable: true }) // Standard Middle Name limit
  middleName: string;

  @Column({ type: 'varchar', length: 100, nullable: true }) // Standard Last Name limit
  lastName: string;

  /**
   * The user's own first/middle/last name, in a script the onboarding
   * clerk chose to type in — same jsonb pattern as BankEntity/
   * BranchEntity/CustomerEntity.localizedNames. The Latin columns above
   * stay the record of truth; this is purely additive.
   */
  @Column({ type: 'jsonb', nullable: true })
  localizedNames: Record<string, Record<string, string>> | null;

  @Index({ unique: true, where: '"email" IS NOT NULL' })
  @Column({ type: 'varchar', length: 100, nullable: true })
  email?: string; // Add the '?' so TypeScript knows it's optional

  /**
   * BANKING USERNAME (e.g., SBI_123456)
   */
  @Index({ unique: true })
  @Column({ type: 'varchar', length: 10, unique: true, nullable: true })
  username: string;

  /**
   * STAFF_ID (The 10-digit Unique identifier)
   * Standard for HDFC/SBI employee tracking.
   */
  @Index({ unique: true })
  @Column({ type: 'varchar', length: 10, unique: true, nullable: true })
  staffId: string;

  @Column({ type: 'varchar', length: 15, nullable: true })
  phoneNumber: string;

  // --- 2. SECURITY ---

  @Exclude({ toPlainOnly: true })
  @Column({ type: 'varchar', length: 255, select: false }) // Hashes are always ~60 chars
  password: string;

  // --- 3. TENANCY & ROLE HIERARCHY ---

  @Index()
  @Column({ type: 'uuid', nullable: true })
  bankId: string | null;

  @ManyToOne(() => BankEntity, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'bankId' })
  bank: BankEntity;

  @Index()
  @Column({ type: 'uuid', nullable: true })
  branchId: string | null;

  @ManyToOne(() => BranchEntity, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'branchId' })
  branch: BranchEntity;

  // Dynamic Role logic (Slug/Permissions)
  @ManyToOne(() => RoleEntity, { eager: true, nullable: true })
  @JoinColumn({ name: 'roleId' })
  role?: RoleEntity;

  @Index()
  @Column({ type: 'uuid', nullable: true })
  roleId?: string | null;

  // Structural Role Type (Master Level)
  @Column({ type: 'varchar', length: 100 })
  roleType: string;

  // --- 3b. ORGANIZATIONAL HIERARCHY ---

  /**
   * L1 Platform Owner / L2 Bank Owner / L3 Branch Owner-Manager / L4 Branch Staff.
   * Defaults from roleType for the built-in system roles (see users.service.ts
   * deriveHierarchyLevel); null for Customers, who aren't part of the org chart.
   */
  @Index()
  @Column({ type: 'enum', enum: HierarchyLevel, nullable: true })
  hierarchyLevel: HierarchyLevel | null;

  /**
   * Explicit "who this person reports to" — an admin-curated override of the
   * inferred hierarchy (which otherwise guesses a manager from hierarchyLevel +
   * branch/bank and can return several candidates or none). Self-referencing;
   * null means "no explicit pick — fall back to the inferred computation."
   */
  @Index()
  @Column({ type: 'uuid', nullable: true })
  reportsToUserId: string | null;

  @ManyToOne(() => UserEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'reportsToUserId' })
  reportsToUser: UserEntity;

  /**
   * Whether this user can be designated a loan approver. This only makes them
   * *eligible* to be added to a branch's LoanApprovalLimitEntity table — it does
   * not by itself grant approval authority (the branch-level table + the
   * loans:approve permission both still gate the actual action).
   */
  @Column({ type: 'boolean', default: false })
  isLoanApprover: boolean;

  /**
   * Whether this user is eligible to verify/reject a new customer's KYC at their
   * branch — a separate flag from isLoanApprover since real banks often keep
   * credit approval and compliance/KYC sign-off as distinct duties. Gated the
   * same way: eligibility here + the customers:approve/reject permission both
   * still have to hold for the action to succeed.
   */
  @Column({ type: 'boolean', default: false })
  isKycApprover: boolean;

  /**
   * Whether this user can be named a voucher approver at their branch. As
   * with the two flags above, the role must also allow approving vouchers.
   * Null until the seed fills it from the role (existing users keep what
   * their role gave them); the admin then sets it on the user.
   */
  @Column({ type: 'boolean', nullable: true, default: null })
  isVoucherApprover: boolean | null;

  /** Same, for ledger (year-end) adjustment approvers. */
  @Column({ type: 'boolean', nullable: true, default: null })
  isAdjustmentApprover: boolean | null;

  /**
   * Pigmy collector: can be the collecting agent on a pigmy account and can
   * use the Pigmy Collect app. Set on the user page; the role must also allow
   * taking collections (accounting: create). Null until the seed fills it.
   */
  @Column({ type: 'boolean', nullable: true, default: null })
  isPigmyCollector: boolean | null;

  /**
   * Whether this user is eligible to be picked as someone's manager via the
   * "Reports To" picker. Separate from hierarchyLevel/reportsToUserId — this is
   * just an eligibility flag so the picker's search doesn't offer every user in
   * the bank as a candidate, only the ones an admin has marked as managers.
   */
  @Column({ type: 'boolean', default: false })
  isManager: boolean;

  // --- 4. STATUS & AUDIT ---

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  @Column({ type: 'timestamp with time zone', nullable: true })
  lastLoginAt: Date;

  /**
   * Consecutive failed login attempts since the last successful login (or
   * the last admin-issued password reset, which also clears this — see
   * UsersService.resetPasswordForUser()). Reset to 0 on any successful
   * AuthService.login(). Never decremented one-by-one; only ever reset to 0.
   */
  @Column({ type: 'int', default: 0 })
  failedLoginAttempts: number;

  /**
   * Set once failedLoginAttempts reaches the platform's MAX_LOGIN_ATTEMPTS
   * setting (see AuthService.login()) — blocks login outright regardless of
   * password correctness until an L1/L2/L3 admin issues this user a new
   * password via resetPasswordForUser(), which clears this flag as part of
   * the same action (a fresh admin-issued password is treated as the
   * unlock mechanism, not a separate step).
   */
  @Column({ type: 'boolean', default: false })
  isLocked: boolean;

  /**
   * True whenever the current password was set BY SOMEONE ELSE (initial
   * onboarding in UsersService.createUser(), or an admin-issued reset in
   * resetPasswordForUser()) rather than chosen by the user themselves.
   * PermissionsGuard blocks every route except the self-service password
   * change endpoint while this is true, forcing the user to set their own
   * password before doing anything else. Cleared by
   * UsersService.updatePassword() on a successful self-service change.
   */
  @Column({ type: 'boolean', default: false })
  mustChangePassword: boolean;

  /**
   * False only for a brand-new account created via the passwordless
   * "email a set-your-password link" flow (UsersService.createUser()'s
   * no-password branch) — the real password column holds a random,
   * nobody-ever-sees-it value until AuthService.setInitialPassword()
   * replaces it. AuthService.doLogin() rejects any login attempt while this
   * is false, BEFORE the isLocked/bcrypt-compare path, so a pending invite
   * can never accrue failed-login lockout against a password nobody knows.
   * Defaults true — every existing account and every account created via
   * the still-supported admin-supplied-password branch already has a real,
   * known password from day one. Set back to true by
   * UsersService.resetPasswordForUser() too, so an admin-issued reset
   * doubles as the recovery path for a lost/expired invite link.
   */
  @Column({ type: 'boolean', default: true })
  initialPasswordSet: boolean;

  /** SHA-256 hex digest of the one-time raw token emailed/texted to a
   * pending-invite account — same hashing convention SessionEntity uses for
   * refresh tokens (bcrypt is reserved for the actual login password).
   * Null once consumed (single-use) or for any account that never went
   * through the passwordless flow. */
  @Column({ type: 'varchar', length: 64, nullable: true, select: false })
  passwordSetupTokenHash: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  passwordSetupTokenExpiresAt: Date | null;

  // --- 5. AUTOMATION HOOKS ---

  @BeforeInsert()
  @BeforeUpdate()
  async hashPassword() {
    if (this.password && !this.password.startsWith('$2b$')) {
      this.password = await bcrypt.hash(this.password, 12); // Round 12 for higher banking security
    }
  }

  @Column({
    type: 'jsonb', // Use 'json' if you are on MySQL
    default: {},
    nullable: false,
  })
  preferences: Record<string, any>;

  /** Values for the bank's own custom fields (see CustomFieldsService). */
  @Column({ type: 'jsonb', nullable: true })
  customFields: Record<string, any> | null;
}
