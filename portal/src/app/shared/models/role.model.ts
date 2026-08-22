// Canonical, single-source-of-truth definition of every permission resource,
// its real backend-enforced actions, and a human explanation of what checking
// each one actually does. Used by BOTH the Create Role modal
// (role-onboard-modal.component.ts) and the Role Detail page's edit form
// (role-general.component.ts) — previously two hand-maintained, diverging
// copies (the create modal had per-resource action lists and 15 resources;
// the detail page hardcoded a fixed ['read','create','update','delete'] for
// every resource regardless of what that resource actually supports, and was
// missing several resources — 'custom-fields', 'tickets', 'system-jobs',
// 'account-products' data-access — entirely). This file is now the only
// place either component reads its option list from, so they can't drift
// apart again.
//
// Every action listed here is verified against a real @RequirePermissions()
// decorator (or, where noted, an in-handler equivalent) in the API — nothing
// here is decorative. Special authority flags (grantAny, manageSystem,
// bankWideApprover, agent, managerTier, platformIdentity) are modeled as
// ordinary extra "actions" on their resource because that's literally how
// they're stored in the JSON matrix, and because RolesService.
// validatePrivilegeEscalation() already gates them the exact same generic
// way as every other action (an editor can only grant what they themselves
// hold, unless they carry roles.grantAny) — no special-cased logic needed
// on either the frontend or backend for them.

export interface PermissionActionDef {
  key: string;
  label: string;
  icon: string;
  /** Shown as a tooltip/help text — the real-world consequence of checking this box. */
  description: string;
  /** Marks an escalation-tier action (grants authority beyond the resource's
   * ordinary CRUD shape — e.g. grantAny, manageSystem, bankWideApprover,
   * platformIdentity) so the permission matrix UI can flag it distinctly
   * instead of rendering it identically to an ordinary View/Create/Edit
   * toggle. Purely a display hint; the real escalation guard is still
   * RolesService.validatePrivilegeEscalation() on the backend. */
  sensitive?: boolean;
}

export interface PermissionResourceDef {
  key: string;
  label: string;
  group: string;
  actions: PermissionActionDef[];
}

export interface NavResourceDef {
  key: string;
  label: string;
}

export const PERMISSION_RESOURCES: PermissionResourceDef[] = [
  // ── Banking Operations ───────────────────────────────────────────────────
  {
    key: 'banks', label: 'Banks', group: 'Banking Operations',
    actions: [
      { key: 'read',   label: 'View',   icon: 'pi-eye',         description: 'View bank profiles and their configuration.' },
      { key: 'create', label: 'Create', icon: 'pi-plus-circle', description: 'Onboard a new bank onto the platform.' },
      { key: 'update', label: 'Edit',   icon: 'pi-pencil',      description: "Edit a bank's profile, settings and subscription." },
      { key: 'delete', label: 'Delete', icon: 'pi-trash',       description: 'Deactivate a bank.' },
    ],
  },
  {
    key: 'branches', label: 'Branches', group: 'Banking Operations',
    actions: [
      { key: 'read',   label: 'View',   icon: 'pi-eye',         description: "View a bank's branch network." },
      { key: 'create', label: 'Create', icon: 'pi-plus-circle', description: 'Open a new branch.' },
      { key: 'update', label: 'Edit',   icon: 'pi-pencil',      description: "Edit a branch's details." },
      { key: 'delete', label: 'Delete', icon: 'pi-trash',       description: 'Deactivate a branch.' },
    ],
  },
  {
    key: 'accounting', label: 'Accounting', group: 'Banking Operations',
    actions: [
      { key: 'read',   label: 'View',   icon: 'pi-eye',         description: 'View accounts, balances and transaction history.' },
      { key: 'create', label: 'Create', icon: 'pi-plus-circle', description: 'Open new accounts and post Credit/Debit transactions.' },
      { key: 'update', label: 'Edit',   icon: 'pi-pencil',      description: "Change an account's status (freeze, suspend, close, reactivate)." },
      { key: 'delete', label: 'Delete', icon: 'pi-trash',       description: 'Permanently remove an account record.' },
    ],
  },
  {
    key: 'account-products', label: 'Account Products', group: 'Banking Operations',
    actions: [
      { key: 'read',   label: 'View',   icon: 'pi-eye',         description: "View the bank's deposit/savings account product catalog." },
      { key: 'create', label: 'Create', icon: 'pi-plus-circle', description: 'Define a new deposit/savings account product.' },
      { key: 'update', label: 'Edit',   icon: 'pi-pencil',      description: 'Edit an existing account product.' },
      { key: 'delete', label: 'Delete', icon: 'pi-trash',       description: 'Remove an account product from the catalog.' },
    ],
  },
  // ── Loan Operations ──────────────────────────────────────────────────────
  {
    key: 'loans', label: 'Loan Applications', group: 'Loan Operations',
    actions: [
      { key: 'read',     label: 'View',     icon: 'pi-eye',          description: "View loan applications and their status." },
      { key: 'create',   label: 'Initiate', icon: 'pi-plus-circle',  description: 'Submit a new loan application.' },
      { key: 'approve',  label: 'Approve',  icon: 'pi-check-circle', description: 'Approve a pending loan application.' },
      { key: 'reject',   label: 'Reject',   icon: 'pi-times-circle', description: 'Reject a pending loan application.' },
      { key: 'disburse', label: 'Disburse', icon: 'pi-send',         description: "Release approved loan funds to the customer's account." },
      { key: 'repay',    label: 'Repay',    icon: 'pi-replay',       description: 'Record a loan repayment or process a full/partial settlement.' },
      {
        key: 'bankWideApprover', label: 'Bank-Wide Approver', icon: 'pi-verified', sensitive: true,
        description: 'Grants blanket loan-approval authority across the WHOLE bank, overriding the normal per-branch approval-limit configuration — e.g. Bank Admin. Powerful; use sparingly.',
      },
    ],
  },
  {
    key: 'bank-products', label: 'Loan Products', group: 'Loan Operations',
    actions: [
      { key: 'read',   label: 'View',   icon: 'pi-eye',         description: "View the bank's loan product catalog (rates, tenure/amount bounds)." },
      { key: 'create', label: 'Create', icon: 'pi-plus-circle', description: 'Define a new loan product.' },
      { key: 'update', label: 'Edit',   icon: 'pi-pencil',      description: 'Edit an existing loan product.' },
      { key: 'delete', label: 'Delete', icon: 'pi-trash',       description: 'Remove a loan product from the catalog.' },
    ],
  },
  {
    key: 'loan-approval-limits', label: 'Loan Approval Limits', group: 'Loan Operations',
    actions: [
      { key: 'read',   label: 'View',   icon: 'pi-eye',         description: 'View the per-branch loan-amount thresholds that route approvals.' },
      { key: 'create', label: 'Create', icon: 'pi-plus-circle', description: 'Add a new approval-limit rule for a branch.' },
      { key: 'update', label: 'Edit',   icon: 'pi-pencil',      description: 'Edit an existing approval-limit rule.' },
      { key: 'delete', label: 'Delete', icon: 'pi-trash',       description: 'Remove an approval-limit rule.' },
    ],
  },
  // ── Customer Management ──────────────────────────────────────────────────
  {
    key: 'customers', label: 'Customers', group: 'Customer Management',
    actions: [
      { key: 'read',    label: 'View',    icon: 'pi-eye',          description: 'View customer profiles and KYC documents.' },
      { key: 'create',  label: 'Onboard', icon: 'pi-user-plus',    description: 'Onboard a new customer.' },
      { key: 'update',  label: 'Edit',    icon: 'pi-pencil',       description: "Edit a customer's profile/KYC details." },
      { key: 'approve', label: 'Approve', icon: 'pi-check-circle', description: "Approve a customer's KYC verification." },
      { key: 'reject',  label: 'Reject',  icon: 'pi-times-circle', description: "Reject a customer's KYC verification." },
    ],
  },
  // ── Access Management ─────────────────────────────────────────────────────
  {
    key: 'users', label: 'Users & Staff', group: 'Access Management',
    actions: [
      { key: 'read',           label: 'View',           icon: 'pi-eye',         description: 'View staff/admin profiles.' },
      { key: 'create',         label: 'Create',         icon: 'pi-plus-circle', description: 'Onboard a new staff or admin user.' },
      { key: 'update',         label: 'Edit',           icon: 'pi-pencil',      description: "Edit a staff member's profile or reassign their role." },
      { key: 'delete',         label: 'Delete',         icon: 'pi-trash',       description: "Revoke a staff member's access permanently." },
      { key: 'changepassword', label: 'Reset Password', icon: 'pi-key',        description: 'Reset another user\'s password.' },
    ],
  },
  {
    key: 'roles', label: 'Roles & Permissions', group: 'Access Management',
    actions: [
      { key: 'read',   label: 'View',   icon: 'pi-eye',         description: "View custom roles and their permission matrix." },
      { key: 'create', label: 'Create', icon: 'pi-plus-circle', description: 'Create a new custom role.' },
      { key: 'update', label: 'Edit',   icon: 'pi-pencil',      description: "Edit an existing role's name/description/permissions." },
      { key: 'delete', label: 'Delete', icon: 'pi-trash',       description: 'Delete a custom role.' },
      {
        key: 'grantAny', label: 'Grant Any Permission', icon: 'pi-shield', sensitive: true,
        description: "Lets this role's holder assign ANY permission to ANY other role — even ones they don't personally hold themselves. This is how the platform's role administrator configures roles without needing every permission personally. Extremely powerful; normally held only by one system role.",
      },
      {
        key: 'manageSystem', label: 'Manage System Templates', icon: 'pi-lock-open', sensitive: true,
        description: "Lets this role's holder edit, disable, or delete the platform's built-in SYSTEM role templates (Bank Admin, Branch Manager, Staff, etc.), not just bank-custom roles.",
      },
    ],
  },
  {
    key: 'hierarchy', label: 'Hierarchy & Scope', group: 'Access Management',
    actions: [
      {
        key: 'managerTier', label: 'Manager Tier', icon: 'pi-sitemap',
        description: 'Within branch scope, this role reaches L3 (manager tier) instead of L4 (staff tier) — e.g. unlocking branch-level configuration screens like Loan Approval Limits. Only matters for a role assigned WITH a branch; no effect at platform or bank scope.',
      },
      {
        key: 'platformIdentity', label: 'Platform Identity', icon: 'pi-globe', sensitive: true,
        description: 'Marks this role as a platform-level identity (like Platform Owner/Support) rather than an ordinary bank org-chart role — hides it from bank-scoped role pickers. Should almost never be set on a bank-custom role.',
      },
    ],
  },
  // ── Support Operations ───────────────────────────────────────────────────
  {
    key: 'tickets', label: 'Support Tickets', group: 'Support Operations',
    actions: [
      { key: 'read',   label: 'View',   icon: 'pi-eye',         description: 'View support tickets.' },
      { key: 'create', label: 'Create', icon: 'pi-plus-circle', description: 'Raise a new support ticket.' },
      { key: 'update', label: 'Edit',   icon: 'pi-pencil',      description: 'Reply to, or change the status of, a ticket.' },
      { key: 'delete', label: 'Delete', icon: 'pi-trash',       description: 'Permanently remove a ticket.' },
      {
        key: 'agent', label: 'Eligible Agent', icon: 'pi-headphones',
        description: 'Marks this role\'s holders as eligible to be assigned (or auto-assigned) support tickets. Without this, they can still raise/view tickets per the permissions above, but never appear in the assignment queue.',
      },
    ],
  },
  // ── Administration ────────────────────────────────────────────────────────
  {
    key: 'custom-fields', label: 'Custom Fields', group: 'Administration',
    actions: [
      { key: 'read',   label: 'View',   icon: 'pi-eye',         description: 'View bank-defined custom data fields (e.g. extra KYC attributes).' },
      { key: 'create', label: 'Create', icon: 'pi-plus-circle', description: 'Define a new custom field.' },
      { key: 'update', label: 'Edit',   icon: 'pi-pencil',      description: 'Edit an existing custom field.' },
      { key: 'delete', label: 'Delete', icon: 'pi-trash',       description: 'Remove a custom field.' },
    ],
  },
  {
    key: 'geography', label: 'Geography Master', group: 'Administration',
    actions: [
      { key: 'read',   label: 'View',   icon: 'pi-eye',         description: 'View the country/state/city master list.' },
      { key: 'create', label: 'Create', icon: 'pi-plus-circle', description: 'Add a new geography entry.' },
      { key: 'update', label: 'Edit',   icon: 'pi-pencil',      description: 'Edit a geography entry.' },
      { key: 'delete', label: 'Delete', icon: 'pi-trash',       description: 'Remove a geography entry.' },
    ],
  },
  {
    key: 'currencies', label: 'Currencies', group: 'Administration',
    actions: [
      { key: 'read',   label: 'View',   icon: 'pi-eye',         description: 'View the supported currency list.' },
      { key: 'create', label: 'Create', icon: 'pi-plus-circle', description: 'Add a new currency.' },
      { key: 'update', label: 'Edit',   icon: 'pi-pencil',      description: 'Edit an existing currency.' },
    ],
  },
  {
    key: 'master-data', label: 'Master Data', group: 'Administration',
    actions: [
      { key: 'read',   label: 'View',   icon: 'pi-eye',         description: 'View shared reference lists (e.g. document types) used across forms.' },
      { key: 'create', label: 'Create', icon: 'pi-plus-circle', description: 'Add a new master-data entry.' },
      { key: 'update', label: 'Edit',   icon: 'pi-pencil',      description: 'Edit a master-data entry.' },
      { key: 'delete', label: 'Delete', icon: 'pi-trash',       description: 'Remove a master-data entry.' },
    ],
  },
  {
    key: 'number-ranges', label: 'Number Ranges', group: 'Administration',
    actions: [
      { key: 'read',   label: 'View',   icon: 'pi-eye',         description: 'View the numbering sequences used to auto-generate account/loan/staff IDs.' },
      { key: 'create', label: 'Create', icon: 'pi-plus-circle', description: 'Add a new numbering sequence.' },
      { key: 'update', label: 'Edit',   icon: 'pi-pencil',      description: 'Edit an existing numbering sequence.' },
    ],
  },
  {
    key: 'global-settings', label: 'Global Settings', group: 'Administration',
    actions: [
      { key: 'create', label: 'Create', icon: 'pi-plus-circle', description: 'Add a new platform-wide configuration value.' },
      { key: 'update', label: 'Edit',   icon: 'pi-pencil',      description: 'Edit a platform-wide configuration value (page size limits, upload size, etc.). Viewing settings is already open to every authenticated user, so there is no separate View toggle.' },
    ],
  },
  {
    key: 'feature-access', label: 'Feature Access', group: 'Administration',
    actions: [
      { key: 'read',   label: 'View',   icon: 'pi-eye',    description: "View which optional features (Chat, Custom Fields, etc.) are excluded per bank. Enforced regardless of this flag on any but a Platform Owner's own account — checking it has no effect for any other role." },
      { key: 'update', label: 'Edit',   icon: 'pi-pencil', description: "Change which optional features are excluded per bank. Enforced regardless of this flag on any but a Platform Owner's own account — checking it has no effect for any other role." },
    ],
  },
  // ── Platform Billing ─────────────────────────────────────────────────────
  {
    key: 'promotions', label: 'Promotions', group: 'Platform Billing',
    actions: [
      { key: 'read',   label: 'View',   icon: 'pi-eye',         description: 'View discount/promotional-pricing campaigns for bank subscriptions.' },
      { key: 'create', label: 'Create', icon: 'pi-plus-circle', description: 'Create a new promotion.' },
      { key: 'update', label: 'Edit',   icon: 'pi-pencil',      description: 'Edit an existing promotion.' },
    ],
  },
  {
    key: 'subscription-plans', label: 'Subscription Plans', group: 'Platform Billing',
    actions: [
      { key: 'read',   label: 'View',   icon: 'pi-eye',         description: "View the platform's subscription plan catalog. Enforced regardless of this flag on any but a Platform Owner's own account — checking it has no effect for any other role." },
      { key: 'create', label: 'Create', icon: 'pi-plus-circle', description: "Create a new subscription plan. Enforced regardless of this flag on any but a Platform Owner's own account — checking it has no effect for any other role." },
      { key: 'update', label: 'Edit',   icon: 'pi-pencil',      description: "Edit an existing subscription plan. Enforced regardless of this flag on any but a Platform Owner's own account — checking it has no effect for any other role." },
    ],
  },
  // ── Analytics & Audit ────────────────────────────────────────────────────
  {
    key: 'audit', label: 'Audit Logs', group: 'Analytics & Audit',
    actions: [
      { key: 'read', label: 'View Others\' Logs', icon: 'pi-eye', description: "View OTHER users' access/audit logs. Everyone can already view their own regardless of this." },
    ],
  },
  {
    key: 'notifications', label: 'Notifications', group: 'Analytics & Audit',
    actions: [
      { key: 'read', label: 'View', icon: 'pi-eye', description: 'View the in-app notification inbox.' },
    ],
  },
];

/** Labels of every currently-checked `sensitive` (escalation-tier) action in
 * a `permissions` FormGroup/DTO's raw value — used by the Create Role modal
 * and the Role Detail editor to name exactly what a pending save would grant
 * before asking for confirmation, without either duplicating this walk or
 * depending on each other. Takes a plain value object (not a FormGroup)
 * so it works equally against `roleForm.get('permissions')?.value` and a
 * plain API payload. */
export function getSensitiveGrantLabels(
  permissionsValue: Record<string, Record<string, boolean>> | null | undefined,
  resources: PermissionResourceDef[] = PERMISSION_RESOURCES,
): string[] {
  if (!permissionsValue) return [];
  const labels: string[] = [];
  resources.forEach(res => {
    res.actions.forEach(act => {
      if (act.sensitive && permissionsValue[res.key]?.[act.key]) labels.push(act.label);
    });
  });
  return labels;
}

// Sidebar nav-visibility toggles — one per resource that actually has a
// dedicated sidebar entry (see layout.component.ts's allMenuItems). Two
// resources are deliberately EXCLUDED even though they have data-access
// permissions above:
//  - 'dashboard' — always visible to everyone, no toggle needed.
//  - 'subscription-plans' / 'feature-access' — platform-locked (the backend
//    asserts TenantScope.isPlatformUser() regardless of the matrix), so no
//    custom role editor should be offered a toggle that could never work for
//    anyone but the fixed Platform Owner template.
export const NAVIGATION_RESOURCES: NavResourceDef[] = [
  { key: 'customers',            label: 'Customers' },
  { key: 'loans',                label: 'Loans / My Tasks' },
  { key: 'accounting',           label: 'Accounting' },
  { key: 'tickets',               label: 'Support Tickets' },
  { key: 'users',                label: 'Manage Users' },
  { key: 'loan-approval-limits', label: 'Loan Approval Limits' },
  { key: 'billing',               label: 'Billing / Subscription' },
  { key: 'branches',              label: 'Branches (cross-bank list)' },
  { key: 'banks',                 label: 'Manage Bank Products' },
  { key: 'bank-management',       label: 'Banks (multi-tenant list)' },
  { key: 'bank-profile',          label: 'Bank Profile (own bank)' },
  { key: 'promotions',            label: 'Promotions' },
  { key: 'number-ranges',         label: 'Number Ranges' },
  { key: 'geography',             label: 'Geography' },
  { key: 'currencies',            label: 'Currencies' },
  { key: 'master-data',           label: 'Master Data' },
  { key: 'custom-fields',         label: 'Custom Fields' },
  { key: 'roles',                 label: 'Roles' },
  { key: 'support-team',          label: 'Support Team' },
  { key: 'global-settings',       label: 'Platform Settings' },
  { key: 'system-jobs',           label: 'System Jobs' },
];
