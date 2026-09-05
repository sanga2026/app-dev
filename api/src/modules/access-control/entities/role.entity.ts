import { Entity, Column, Index, Unique, ManyToOne, JoinColumn } from 'typeorm';
import { BaseBankingEntity } from '../../../common/entities/base-banking.entity';
import { BankEntity } from '../../banks/entities/bank.entity';

// grantAny/manageSystem are 'roles'-resource-only flags: grantAny lets the holder
// assign a permission they don't personally have (bypassing validatePrivilegeEscalation);
// manageSystem lets the holder edit/deactivate/delete a SYSTEM role template. Both
// replace what used to be a hardcoded Platform-Owner-identity check — matrix-driven instead.
export type PermissionAction =
  | 'read'
  | 'create'
  | 'update'
  | 'delete'
  | 'changepassword'
  | 'approve'
  | 'disburse'
  | 'repay'
  | 'reject'
  | 'export'
  | 'grantAny'
  | 'manageSystem'
  // 'accounting' resource only — reversing a mistakenly-posted transaction
  // is deliberately its own action, not folded into 'update' (account
  // status changes) or 'create' (posting the ORIGINAL transaction): the
  // whole point is that the person/role who can post a transaction isn't
  // automatically trusted to also undo one — see AccountsService.
  // reverseTransaction()'s own doc comment for the full design rationale.
  | 'reverse'
  // 'banks' resource only — identity-only lookup/resend of a bank's own
  // original admin, see BanksService.getPrimaryAdmin()'s doc comment for
  // why this is a dedicated action rather than folded into 'read'.
  | 'viewAdmin'
  // 'branches' resource only — identity-only lookup + resend-welcome/
  // reset-password for a branch's own original manager, see
  // BranchesService.getPrimaryManager()'s doc comment.
  | 'viewManager'
  // 'loans' resource only — editing a disbursed loan's own copy of
  // interestRate/penalInterestRate/interestAccrualFrequency/
  // accrualTimingMode/dueDate (all snapshotted from the product at
  // disbursement, never re-read live — see LoanApplicationEntity's own
  // field comments). Deliberately its own action, not folded into 'update'
  // (accounting's own account-status action) or 'repay' (settlement) —
  // this changes what future interest/penalty calculations are based on,
  // which is a materially different kind of trust than posting a payment.
  // See AccountsService.updateLoanTerms()'s doc comment for the full design.
  | 'editTerms'
  // 'accounting' resource only — the deposit-side counterpart of
  // 'editTerms' above: editing an OPEN account's own interest rate,
  // minimum balance and withdrawal/ATM/online limits (AccountsService.
  // update()). Deliberately split out of 'update', which also covers the
  // day-to-day account-status changes (freeze/close) branch staff legitimately
  // perform — changing what an account actually earns or is allowed to move
  // is a Bank Admin / Branch Manager decision, exactly as it is for a loan.
  | 'editConfig'
  // 'customers' resource only — putting a REJECTED customer back into the
  // KYC queue after the maker has corrected whatever the approver objected
  // to (CustomersService.resubmitKyc()). Deliberately its own action rather
  // than folded into 'update': editing a customer's details is routine
  // branch work, but re-opening a decision an approver already made against
  // that customer is a workflow act, and a bank may well want the person who
  // can type a corrected Aadhaar number to be a different person from the one
  // who can re-trigger the review. Never granted to the KYC Officer role that
  // does the reviewing — that would let a rejector quietly reset their own
  // rejection.
  | 'resubmitKyc'
  // 'accounting' resource only — moving money between two customer accounts
  // in one operation (AccountsService.transfer()). Deliberately its own
  // action rather than folded into 'create' (which posts a single teller
  // Credit/Debit): a transfer touches an account the operator may have no
  // other reason to be near — a stranger's, at another branch — and a bank
  // may well want counter staff who can take a deposit without also being
  // able to push money out of one customer's account into another's.
  | 'transfer';

export type ResourcePermissions = Partial<Record<PermissionAction, boolean>>;

// Sidebar visibility map — keyed by resource name (not action), unlike every
// other entry in PermissionMatrix. Absent/undefined = not configured (falls
// back to that resource's own 'read' CRUD permission); explicit true/false
// always wins. See portal AuthService.hasPermission()'s 'navigation' branch
// and layout.component.ts's buildMenu() for the two consumers of this shape.
export type NavigationVisibility = Partial<Record<string, boolean>>;

// Hierarchy traits that aren't resource CRUD — same idea as `navigation`
// above. Lets a bank-custom role opt into tier-specific business behavior
// without needing to match a hardcoded system-role slug:
//  - managerTier: this role reaches L3 (manager tier) within branch scope
//    instead of L4 (see RoleHierarchy.computeLevel()) — previously hardcoded
//    to `role === 'BRANCH_MANAGER'`.
//  - platformIdentity: this role represents a platform identity (hidden from
//    bank-scoped role pickers) — previously a hardcoded [PLATFORM_OWNER, SUPPORT]
//    list in RolesService.
export interface HierarchyTraits {
  managerTier?: boolean;
  platformIdentity?: boolean;
}

export interface PermissionMatrix {
  navigation?: NavigationVisibility;
  hierarchy?: HierarchyTraits;
  platform?: ResourcePermissions; // Platform-owner-only actions (e.g. onboarding another Platform Owner)
  banks?: ResourcePermissions;
  branches?: ResourcePermissions;
  customers?: ResourcePermissions;
  // bankWideApprover (loans-resource-only flag): blanket loan-approval authority
  // across the whole bank regardless of branch-level LoanApprovalLimitEntity
  // config — see TenantScope.isBankWideLoanApprover(). Previously hardcoded to
  // `roleType === 'BANK_ADMIN'`.
  loans?: ResourcePermissions & { bankWideApprover?: boolean };
  'bank-products'?: ResourcePermissions;
  'account-products'?: ResourcePermissions;
  users?: ResourcePermissions;
  roles?: ResourcePermissions;
  geography?: ResourcePermissions;
  currencies?: ResourcePermissions;
  'master-data'?: ResourcePermissions;
  'custom-fields'?: ResourcePermissions;
  reports?: ResourcePermissions;
  'global-settings'?: ResourcePermissions;
  accounting?: ResourcePermissions;
  audit?: ResourcePermissions;
  // Onboarding/managing Support-role staff accounts specifically — separate
  // from the general 'users' resource (which a Bank Admin also has, but only
  // ever reaches their own bank's users; this gates the Platform-Owner-only
  // platform-wide Support Team screen).
  'support-team'?: ResourcePermissions;
  // agent (tickets-resource-only flag): eligible to be assigned/auto-assigned
  // support tickets — see TenantScope.isSupportStaff()/canManageTickets() and
  // TicketsService's agent lookups. Previously hardcoded to `roleType === 'SUPPORT'`.
  tickets?: ResourcePermissions & { agent?: boolean };
  [resource: string]:
    | ResourcePermissions
    | NavigationVisibility
    | HierarchyTraits
    | undefined;
}

@Entity('roles')
@Unique('UQ_TENANT_ROLE_SLUG', ['bankId', 'role'])
export class RoleEntity extends BaseBankingEntity {
  @Index()
  @Column({ type: 'varchar', length: 50 })
  role: string; // e.g. 'TELLER', 'BRANCH_MANAGER'

  @Index()
  @Column({ type: 'varchar', length: 100 })
  name: string; // display name e.g. 'Senior Teller'

  @Column({ type: 'text', nullable: true })
  description: string;

  // NULL = Global Template (Platform Owner). UUID = Bank Custom Role.
  @Index()
  @Column({ type: 'uuid', nullable: true })
  bankId: string | null;

  @ManyToOne(() => BankEntity, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'bankId' })
  bank: BankEntity;

  // TRUE = Hardcoded platform role (cannot be deleted)
  @Column({ type: 'boolean', default: false })
  isSystemRole: boolean;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  /**
   * GRANULAR PERMISSION MATRIX
   * Structure: { resource: { read, create, update, delete, approve, disburse, reject, export } }
   * GIN index on JSONB for fast querying.
   */
  @Column({ type: 'jsonb', default: {} })
  permissions: PermissionMatrix;
}
