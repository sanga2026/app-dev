import { Entity, Column, Index, Unique, ManyToOne, JoinColumn } from 'typeorm';
import { BaseBankingEntity } from '../../../common/entities/base-banking.entity';
import { BankEntity } from '../../banks/entities/bank.entity';

// grantAny/manageSystem are 'roles'-resource-only flags: grantAny lets the holder
// assign a permission they don't personally have (bypassing validatePrivilegeEscalation);
// manageSystem lets the holder edit/deactivate/delete a SYSTEM role template. Both
// replace what used to be a hardcoded Super-Admin-identity check — matrix-driven instead.
export type PermissionAction = 'read' | 'create' | 'update' | 'delete' | 'changepassword' | 'approve' | 'disburse' | 'repay' | 'reject' | 'export' | 'grantAny' | 'manageSystem';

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
//    bank-scoped role pickers) — previously a hardcoded [SUPER_ADMIN, SUPPORT]
//    list in RolesService.
export interface HierarchyTraits {
  managerTier?: boolean;
  platformIdentity?: boolean;
}

export interface PermissionMatrix {
  navigation?:       NavigationVisibility;
  hierarchy?:        HierarchyTraits;
  platform?:         ResourcePermissions; // Platform-owner-only actions (e.g. onboarding another Super Admin)
  banks?:            ResourcePermissions;
  branches?:         ResourcePermissions;
  customers?:        ResourcePermissions;
  // bankWideApprover (loans-resource-only flag): blanket loan-approval authority
  // across the whole bank regardless of branch-level LoanApprovalLimitEntity
  // config — see TenantScope.isBankWideLoanApprover(). Previously hardcoded to
  // `roleType === 'BANK_ADMIN'`.
  loans?:            ResourcePermissions & { bankWideApprover?: boolean };
  'bank-products'?:  ResourcePermissions;
  'account-products'?: ResourcePermissions;
  users?:            ResourcePermissions;
  roles?:            ResourcePermissions;
  geography?:        ResourcePermissions;
  currencies?:       ResourcePermissions;
  'master-data'?:    ResourcePermissions;
  'custom-fields'?:  ResourcePermissions;
  reports?:          ResourcePermissions;
  'global-settings'?: ResourcePermissions;
  accounting?:       ResourcePermissions;
  audit?:            ResourcePermissions;
  // Onboarding/managing Support-role staff accounts specifically — separate
  // from the general 'users' resource (which a Bank Admin also has, but only
  // ever reaches their own bank's users; this gates the Super-Admin-only
  // platform-wide Support Team screen).
  'support-team'?:   ResourcePermissions;
  // agent (tickets-resource-only flag): eligible to be assigned/auto-assigned
  // support tickets — see TenantScope.isSupportStaff()/canManageTickets() and
  // TicketsService's agent lookups. Previously hardcoded to `roleType === 'SUPPORT'`.
  tickets?:          ResourcePermissions & { agent?: boolean };
  [resource: string]: ResourcePermissions | NavigationVisibility | HierarchyTraits | undefined;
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

  // NULL = Global Template (Super Admin). UUID = Bank Custom Role.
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
