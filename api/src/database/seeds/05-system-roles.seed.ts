import { AppDataSource } from '../../config/data-source';
import { RoleEntity } from '../../modules/access-control/entities/role.entity';
import { UserRole } from '../../modules/access-control/enums/user-role.enum';
import { IsNull } from 'typeorm';

const FULL_ACCESS = {
  read: true,
  create: true,
  update: true,
  delete: true,
  approve: true,
  disburse: true,
  repay: true,
  reject: true,
  export: true,
  changepassword: true,
};
const READ_ONLY = {
  read: true,
  create: false,
  update: false,
  delete: false,
  changepassword: false,
};
const READ_WRITE = {
  read: true,
  create: true,
  update: true,
  delete: false,
  changepassword: false,
};
const NO_ACCESS = {
  read: false,
  create: false,
  update: false,
  delete: false,
  changepassword: false,
};

// Sidebar visibility per role tier — deliberately curated, not auto-derived
// from the CRUD matrix (a role can have read access to a resource for lookup/
// dropdown purposes without needing a dedicated nav entry cluttering its
// sidebar). Every key here must correspond to an actual nav-item `resource` in
// portal layout.component.ts, or the toggle silently does nothing.
// `billing` gates the branch-scoped "Billing & Usage" nav item
// (/branch/subscription — see BranchSubscriptionComponent) that lets a
// Branch Manager see their own branch's live usage/subscription
// transparency, since they have no "Banks" nav item to reach the bank-wide
// Subscription tab through. Bank Admin/Platform Owner reach the equivalent
// view via banks:true + /banks/:id instead (not branch-scoped, so this
// branchOnly nav item never even applies to them) — the `billing: true`
// on their entries below is just for matrix completeness.
// `bank-management` gates the multi-tenant "Banks" LIST nav item
// specifically (kept distinct from `banks`, which other items like "Manage
// Bank Products" also key off — see feedback_nav_permission_key_collision).
// Only a viewer who oversees more than one bank needs it; a Bank Admin only
// ever sees a single row (their own bank) in that list, so they get
// `bank-profile` (a direct shortcut to their own bank's General Info) and
// reuse `billing` (their own bank's Subscription) instead — see the two new
// nav items in layout.component.ts and BankDetailComponent's `restrictTabs`
// route-data handling.
// `branches` and `number-ranges` are hidden here (but the underlying
// permission stays FULL_ACCESS below) deliberately: a branch and a number
// range both always belong to exactly one bank (see NumberRangeEntity.bankId
// — non-nullable, no platform-level sequence concept exists), so every row
// either global list would ever show is already reachable one click deeper,
// via Banks -> a specific bank -> its own Branches/Number Ranges tab. Kept
// as a genuine top-level item for Bank Admin (NAV_BANK below) though, since
// their equivalent path is bank-scoped Branches/Number Ranges — for THEM
// it's the primary way in, not a duplicate of a second path.
//
// `users`, `account-products` and `roles` look like the same kind of
// duplicate but deliberately are NOT hidden — each one's global page does
// something no single bank's tab can: `users` also lists/edits bank-less
// platform-team accounts (see `/users/:userId` "no bank context" route),
// `account-products` also manages bankId-null reusable templates every
// bank's branches can pick up, and `roles` also lists/edits bankId-null
// SYSTEM role templates (RolesService's SYSTEM/CUSTOM scope filter). Hiding
// these would remove the only way to reach that platform-level data, not
// just declutter a duplicate path.
//
// `customers`, `accounting` and `loans` are hidden here — NOT because they're
// reachable another way (they no longer are, by design), but because the
// platform tier has NO default access to this tenant operational data at
// all (see the matrix above: NO_ACCESS). This is a real access restriction,
// not a UX declutter — `buildMenu()` in main-layout.component.ts checks this
// `navigation` map BEFORE falling back to the permission matrix, so leaving
// any of these `true` would keep the sidebar link visible while the
// underlying API 403s. `loan-approval-limits` hidden for the same reason.
// A platform account that genuinely needs to see one bank's data does so
// through an audited, time-boxed SupportAccessGrant (its own dedicated UI
// on the bank's own detail page), never a standing sidebar entry.
// Every other bank-related item stays visible here (Branches/Number
// Ranges/Manage Loans nav-item-for-approvers-only/etc.) — an earlier round of
// this same seed hid them as "redundant with Banks -> a bank/branch -> its
// own tabs", but the user then asked for the opposite fix: keep them
// reachable, just deprioritized. `LayoutComponent.buildMenu()` reorders
// a platform-tier viewer's sidebar (Admin group first, Banking group last)
// instead of removing entries, so these stay one click away without
// competing with system-health/billing/platform-settings for top position.
const NAV_PLATFORM = {
  banks: true,
  'bank-management': true,
  'bank-profile': false,
  'billing-overview': true,
  'subscription-plans': true,
  promotions: true,
  'feature-access': true,
  // Every specific bank's branches/number-ranges are now walled off
  // (NO_ACCESS in the matrix) — hidden here too so the sidebar/bank-detail
  // tab never shows for a resource that would just 403. 'users'/'roles'
  // stay true: they're dual-use, still needed for the platform-native
  // Support Team / System Roles screens (see PLATFORM_RESTRICTED_RESOURCES'
  // doc comment) — the bank-detail page handles hiding ITS OWN users/roles
  // tabs for Platform Owner separately, since that's a finer, per-bank check
  // this flat true/false map can't express.
  branches: false,
  customers: false,
  accounting: false,
  users: true,
  loans: false,
  'loan-approval-limits': false,
  roles: true,
  geography: true,
  currencies: true,
  'master-data': true,
  'gl-catalogue': true,
  messages: true,
  'custom-fields': true,
  'account-products': true,
  'document-templates': true,
  'message-templates': true,
  'number-ranges': false,
  tickets: true,
  'support-team': true,
  billing: true,
  'system-logs': true,
  // System page (licence, updates, backups) — Bank Admin only sees it on an on-premise installation.
  'system-maintenance': true,
  'platform-customers': true,
  'record-locks': true,
  // Two distinct platform-native nav items key off this same resource —
  // "Request Access" (raise a new grant against a bank/branch) and "My
  // Requests" (this platform account's own request history) — see
  // layout.component.ts's NAV entries for both.
  'support-access': true,
};
// geography/currencies/master-data are READ_ONLY for Bank Admin (below) — pure
// lookup data, no edit capability — so they're hidden here the same way
// Branch Manager's nav already hides them, rather than cluttering the sidebar
// with a tab that does nothing. custom-fields stays visible: Bank Admin has
// full CRUD there (bank-scoped custom fields are actually theirs to manage).
// Bank tier = administration only (2026-12-23): customers, loans, accounts,
// ledger, investments, reports and billing are worked in the branches. The
// Bank Admin still READS branch data (Branches > a branch), and My Tasks
// still lists loans/KYC/vouchers escalated to the bank.
const NAV_BANK = {
  banks: true,
  'general-ledger': false,
  investments: false,
  'bank-management': false,
  'bank-profile': true,
  branches: true,
  customers: false,
  accounting: false,
  users: true,
  loans: false,
  'loan-approval-limits': false,
  roles: true,
  geography: false,
  currencies: false,
  'master-data': false,
  'gl-catalogue': false,
  'custom-fields': true,
  'account-products': true,
  'document-templates': true,
  'message-templates': true,
  tickets: true,
  billing: false,
  reports: false,
  // System Jobs are branch-only (2026-12-23).
  'system-jobs': false,
  'system-logs': true,
  // System page (licence, updates, backups) — Bank Admin only sees it on an on-premise installation.
  'system-maintenance': true,
  'platform-customers': false,
  'record-locks': true,
  // "Access Requests" — this bank's own support-access queue (bank-wide
  // requests decidable here; branch-targeted ones shown read-only, see
  // BankSupportAccessQueueComponent).
  'support-access': true,
};
// loans: true unlocks BOTH "My Tasks" and "Manage Loans" for Branch Staff —
// see NAV.LOANS/NAV.MY_TASKS in layout.component.ts. loan-approval-limits
// stays false deliberately: that's the split-out resource for configuring
// WHO can approve loans, which stays a Branch Manager+ concern even though
// Staff can now act on loan applications themselves (create/read/update,
// plus disburse — see the `loans` permission block on the STAFF role below).
const NAV_BRANCH_MGR = {
  'branch-profile': true,
  banks: false,
  'general-ledger': true,
  investments: true,
  'bank-management': false,
  'bank-profile': false,
  customers: true,
  accounting: true,
  users: true,
  loans: true,
  'loan-approval-limits': true,
  roles: true, // copy and adjust roles for the branch's staff (they hold the counter permissions head office does not)
  geography: false,
  currencies: false,
  'master-data': false,
  'gl-catalogue': false,
  'custom-fields': false,
  'number-ranges': true, // the branch's own number series
  tickets: true,
  billing: true,
  'system-jobs': true,
  'system-logs': true,
  'record-locks': true,
  // "Access Requests" — this branch's own support-access queue (only
  // requests explicitly targeting this branch ever appear here).
  'support-access': true,
};
const NAV_BRANCH_STAFF = {
  'branch-profile': true,
  banks: false,
  'general-ledger': true,
  investments: true,
  'bank-management': false,
  'bank-profile': false,
  customers: true,
  accounting: true,
  users: false,
  loans: true,
  'loan-approval-limits': false,
  roles: false,
  geography: false,
  currencies: false,
  'master-data': false,
  'gl-catalogue': false,
  'custom-fields': false,
  tickets: true,
  billing: false,
};
// Bank-wide read-only oversight — sees the same top-level sections a Bank
// Admin would, minus anything write-capable (users/roles/settings). Keeps
// the multi-bank list (bank-management: true) since Auditor can be assigned
// oversight across more than one tenant, unlike Bank Admin.
const NAV_AUDITOR = {
  'branch-profile': true,
  banks: true,
  'bank-management': true,
  'bank-profile': false,
  branches: true,
  customers: true,
  accounting: true,
  loans: true,
  'loan-approval-limits': false,
  audit: true,
  users: false,
  roles: false,
  geography: false,
  currencies: false,
  'master-data': false,
  'gl-catalogue': false,
  'custom-fields': false,
  tickets: true,
  billing: false,
};
// Single-purpose specialist sidebars — only the section they actually act on.
const NAV_LOAN_OFFICER = {
  'branch-profile': true,
  banks: false,
  'bank-management': false,
  'bank-profile': false,
  branches: false,
  customers: true,
  accounting: true,
  loans: true,
  'loan-approval-limits': false,
  users: false,
  roles: false,
  geography: false,
  currencies: false,
  'master-data': false,
  'gl-catalogue': false,
  'custom-fields': false,
  tickets: true,
  billing: false,
};
const NAV_KYC_OFFICER = {
  'branch-profile': true,
  banks: false,
  'bank-management': false,
  'bank-profile': false,
  branches: false,
  customers: true,
  accounting: false,
  loans: false,
  'loan-approval-limits': false,
  users: false,
  roles: false,
  geography: false,
  currencies: false,
  'master-data': false,
  'gl-catalogue': false,
  'custom-fields': false,
  tickets: true,
  billing: false,
};
// Platform Support: tickets + global reference-data maintenance only — no
// bank/branch/customer/loan/accounting/user/role visibility at all, unlike
// Platform Owner's read-only oversight into those.
const NAV_SUPPORT = {
  dashboard: true,
  // Banks list and each bank's page (profile, status, lifecycle) — never
  // its bills: the Subscription tab and every money route need
  // platform-billing.
  banks: true,
  'bank-management': true,
  'billing-overview': false,
  'subscription-plans': false,
  promotions: false,
  'platform-customers': true,
  'system-logs': true,
  'support-access': true,
  'bank-profile': false,
  branches: false,
  customers: false,
  accounting: false,
  users: false,
  loans: false,
  'loan-approval-limits': false,
  roles: false,
  geography: true,
  currencies: true,
  'master-data': true,
  'gl-catalogue': true,
  messages: true,
  'custom-fields': true,
  'account-products': false,
  'document-templates': false,
  'message-templates': false,
  tickets: true,
  billing: false,
};

// Platform Billing: bills, payments, collections and follow-ups only.
const NAV_BILLING = {
  dashboard: true,
  banks: true,
  'bank-management': true,
  'billing-overview': true,
  'subscription-plans': true,
  promotions: true,
  'platform-customers': true,
  tickets: true,
  branches: false,
  customers: false,
  accounting: false,
  users: false,
  loans: false,
  'loan-approval-limits': false,
  roles: false,
  geography: false,
  currencies: false,
  'master-data': false,
  'gl-catalogue': false,
  messages: false,
  'custom-fields': false,
  'account-products': false,
  'document-templates': false,
  'message-templates': false,
  'system-logs': false,
  billing: false,
};

export async function seedSystemRoles() {
  const repo = AppDataSource.getRepository(RoleEntity);

  const roles: Partial<RoleEntity>[] = [
    {
      role: UserRole.PLATFORM_OWNER,
      name: 'Platform Owner',
      description:
        "Platform owner. Onboards a bank (which atomically provisions its first Bank Admin) and manages billing, subscription plans, and platform-wide configuration — NOT a standing operator of any bank's live data or structural setup. Has no default access to customers/loans/accounting/reports/branches/number-ranges/a specific bank's own staff or custom roles (mirrors SUPPORT's already-proven wall); genuine troubleshooting goes through an audited, time-boxed SupportAccessGrant instead of always-on visibility. Everything after onboarding — first branch, further staff, roles, number ranges, deploy checklist, KYC/loan-approval configuration — belongs to that bank's own admin.",
      bankId: null,
      isSystemRole: true,
      isActive: true,
      permissions: {
        navigation: NAV_PLATFORM,
        // Platform identity — hidden from bank-scoped role pickers (see
        // RolesService.findAll()). Matrix-driven, not a hardcoded
        // [PLATFORM_OWNER, SUPPORT] slug list.
        hierarchy: { platformIdentity: true },
        platform: FULL_ACCESS,
        // viewAdmin: see and help each bank's primary admin (resend welcome, reset password) — Users → Bank admins.
        banks: { ...FULL_ACCESS, viewAdmin: true },
        // Platform billing config (the plan catalog banks subscribe
        // against) — deliberately Platform-Owner-only, never even read-only
        // for any tenant role, unlike `banks` itself which Bank Admin/
        // Auditor/Branch roles get some visibility into.
        'subscription-plans': FULL_ACCESS,
        // Bills, payments, refunds, revenue, reminders (PlatformMoney routes).
        'platform-billing': FULL_ACCESS,
        promotions: FULL_ACCESS,
        'feature-access': FULL_ACCESS,
        'system-jobs': FULL_ACCESS,
        'system-logs': { read: true, update: true },
        // Licence, updates, backups, support file (docs/on-premise.md). Bank Admin: on-premise only, enforced in DeploymentController.
        'system-maintenance': { read: true, update: true },
        'platform-customers': READ_WRITE,
        'record-locks': { read: true, update: true },
        'working-date': NO_ACCESS,
        // Every branch belongs to exactly one bank — no platform-wide
        // template concept — so this is walled off the same way
        // customers/loans/accounting are. Onboarding a bank atomically
        // provisions its first admin (BanksService.onboardTenant()); its
        // first branch is that admin's own job from there on. See
        // PLATFORM_RESTRICTED_RESOURCES.
        branches: NO_ACCESS,
        // 🔒 Platform team has NO standing access to customers/loans/accounting
        // — these are tenant operational data, owned end-to-end by the bank
        // (all branches) and branch (own branch) tiers. Previously READ_ONLY
        // for cross-bank oversight; deliberately restricted to NO_ACCESS so a
        // platform account can never browse live customer PII, balances, or
        // loan books by default. Genuine support access is granted via a
        // time-boxed, audited SupportAccessGrant (see support-access module),
        // never as a standing permission. Mirrors SUPPORT's already-proven
        // walled-off pattern below.
        customers: NO_ACCESS,
        loans: NO_ACCESS,
        // Configuring WHO can approve loans (and up to what amount) is a
        // tenant segregation-of-duties control, not platform configuration —
        // moved out of platform hands alongside `loans` itself. See
        // LoanApprovalLimitsController.
        'loan-approval-limits': NO_ACCESS,
        'bank-products': NO_ACCESS,
        // DUAL-USE like 'users'/'roles' above — account products can be
        // defined at the PLATFORM level (bankId null — reusable templates
        // every bank's branches can pick up), so this stays FULL_ACCESS for
        // that case. A SPECIFIC bank's own products (its own rates/limits)
        // are tenant configuration, walled off via
        // TenantScope.assertPlatformResourceGrant() in
        // AccountProductsService.
        'account-products': FULL_ACCESS,
        'document-templates': FULL_ACCESS,
        'message-templates': FULL_ACCESS,
        // Help portal: everyone reads; the platform writes standard articles, a bank its own.
        'help-articles': FULL_ACCESS,
        // Balances, transaction history, statements — same NO_ACCESS
        // reasoning as customers/loans above.
        accounting: NO_ACCESS,
        // DUAL-USE, stays FULL_ACCESS at this coarse level: also covers
        // genuinely platform-native identities (Support staff accounts,
        // bankId-null) Platform Owner still manages standing. The tenant-
        // scoped case — a SPECIFIC bank's own staff — is walled off
        // instead at each service call site via
        // TenantScope.assertPlatformResourceGrant() (see
        // PLATFORM_RESTRICTED_RESOURCES' own doc comment on 'users'/'roles').
        users: FULL_ACCESS,
        // grantAny/manageSystem: Platform Owner is the platform's role administrator —
        // can grant a permission it doesn't personally hold, and can edit/deactivate/
        // delete SYSTEM role templates. Matrix-driven (not a hardcoded PLATFORM_OWNER
        // check) so this authority could be reassigned to another template later
        // without a code change; see RolesService.canGrantAnyPermission/canManageSystemRoles.
        // DUAL-USE like 'users' above — stays FULL_ACCESS for genuinely
        // platform-native system role templates (bankId null); a SPECIFIC
        // bank's own custom roles are walled off via
        // TenantScope.assertPlatformResourceGrant() in RolesService.
        roles: { ...FULL_ACCESS, grantAny: true, manageSystem: true },
        geography: FULL_ACCESS,
        currencies: FULL_ACCESS,
        'master-data': FULL_ACCESS,
        // The shared chart of accounts every society inherits. Curated here
        // and nowhere else: a head added to it reaches every bank that
        // adopts from it, so it is the Platform Owner's alone to shape.
        'gl-catalogue': FULL_ACCESS,
        // The platform-managed, multi-language message catalog (see
        // SystemMessageEntity) — same platform-infra tier as master-data/
        // currencies/geography above.
        messages: FULL_ACCESS,
        // Every number range belongs to exactly one bank — no platform-wide
        // template concept — walled off the same as branches above.
        'number-ranges': NO_ACCESS,
        'custom-fields': FULL_ACCESS,
        // Only route is GET /audit/logs/:userId — create/update/delete grant
        // nothing today, so READ_ONLY is the real ceiling, not a restriction.
        audit: READ_ONLY,
        'global-settings': FULL_ACCESS,
        // ReportsService.resolveScope() has no bank filter at all for a
        // platform caller with no bankId query param — leaving this at
        // FULL_ACCESS would re-expose everything customers/accounting/loans
        // just closed, via CSV export across every bank. NO_ACCESS by default;
        // reachable only under an active SupportAccessGrant.
        reports: NO_ACCESS,
        dashboard: { ...READ_ONLY, finance: true, followUps: false },
        // Personal notification inbox — every role gets it regardless of
        // other access levels, same as 'dashboard'; PermissionsGuard 403s any
        // resource key that's entirely absent, so this must be explicit here
        // rather than assumed. See NotificationsService for why 'read' is the
        // only action that exists (a self-scoped inbox has no meaningful
        // create/update/delete split from the matrix's point of view).
        notifications: { read: true },
        // The platform team responds to tickets, it doesn't raise them against
        // itself — TicketsService.create() refuses a platform caller outright
        // regardless of this flag, so `create:true` here only ever reaches the
        // add-comment endpoint (a reply is modeled as a create too). Full
        // delete so a mistaken/spam ticket can be purged.
        tickets: { read: true, create: true, update: true, delete: true },
        // Chat with the platform team and with bank staff who reach out to
        // support (ChatService only shows conversations this user is in).
        chat: { read: true, create: true, update: true, delete: true, helpDesk: false, platformContact: false },
        // Onboarding/managing Support staff accounts — the actual API calls
        // the Support Team screen makes (GET/POST /users) are gated by the
        // 'users' permission above; this key only gates the frontend route.
        'support-team': FULL_ACCESS,
        // Break-glass access: the platform may REQUEST a time-boxed grant
        // (create) and read its own history. `update` covers revoking a
        // grant early — SupportAccessService.revoke() restricts this to the
        // original requester or the target bank's own staff, never an
        // arbitrary platform account revoking someone else's grant; the
        // matrix here only says "may call this endpoint at all", not "may
        // revoke any grant" (that finer check is the service's job). See
        // support-access module + PLATFORM_RESTRICTED_RESOURCES.
        'support-access': { read: true, create: true, update: true, delete: false, changepassword: false },
      },
    },
    {
      role: UserRole.SUPPORT,
      name: 'Platform Support',
      description:
        "Handles the platform's support queue (tickets across every bank) and maintains global reference data (master data, currencies, geography, custom fields) — deliberately no access to banks, users, roles, loans, accounting, or platform settings. Support accounts can only be created by a Platform Owner via the dedicated Support Staff screen, never through a bank/branch user-onboarding flow, and this role never appears in a bank-scoped role picker.",
      bankId: null,
      isSystemRole: true,
      isActive: true,
      permissions: {
        navigation: NAV_SUPPORT,
        hierarchy: { platformIdentity: true },
        platform: NO_ACCESS,
        // View banks and their status to help them; no changes, no bills.
        banks: READ_ONLY,
        'platform-billing': NO_ACCESS,
        'subscription-plans': NO_ACCESS,
        promotions: NO_ACCESS,
        'feature-access': NO_ACCESS,
        'system-jobs': NO_ACCESS,
        // Support works the error list like tickets: read, assign, resolve.
        'system-logs': { read: true, update: true },
        'system-maintenance': NO_ACCESS,
        'platform-customers': READ_ONLY,
        'record-locks': NO_ACCESS,
        'working-date': NO_ACCESS,
        branches: NO_ACCESS,
        customers: NO_ACCESS,
        loans: NO_ACCESS,
        'loan-approval-limits': NO_ACCESS,
        'bank-products': NO_ACCESS,
        'account-products': NO_ACCESS,
        'document-templates': READ_ONLY,
        'message-templates': READ_ONLY,
        // Help portal: everyone reads; the platform writes standard articles, a bank its own.
        'help-articles': READ_ONLY,
        accounting: NO_ACCESS,
        users: NO_ACCESS,
        roles: NO_ACCESS,
        geography: FULL_ACCESS,
        currencies: FULL_ACCESS,
        'master-data': FULL_ACCESS,
        // Read-only deliberately, unlike master-data beside it: Support
        // curates classification lists, but the shared chart decides what
        // every society's balance sheet says, and that stays with the
        // Platform Owner.
        'gl-catalogue': READ_ONLY,
        messages: FULL_ACCESS,
        'number-ranges': NO_ACCESS,
        'custom-fields': FULL_ACCESS,
        audit: READ_ONLY,
        'global-settings': NO_ACCESS,
        reports: NO_ACCESS,
        dashboard: { ...READ_ONLY, finance: true, followUps: false },
        notifications: { read: true },
        // The one resource Support genuinely operates on end-to-end: view every
        // bank's tickets, reply, assign/reassign, and purge spam/duplicates.
        // agent: true — eligible for auto-assign/workload (see TicketsService.
        // getActiveTicketAgents()); matrix-driven, not a hardcoded role check.
        tickets: {
          read: true,
          create: true,
          update: true,
          delete: true,
          agent: true,
        },
        // Platform support answers bank staff in chat (see docs/chat.md).
        chat: { read: true, create: true, update: true, delete: true, helpDesk: true, platformContact: false },
        // May ask a bank for a time-boxed look at its screens (the bank approves).
        'support-access': { read: true, create: true, update: true, delete: false, changepassword: false },
      },
    },
    {
      role: UserRole.PLATFORM_BILLING,
      name: 'Platform Billing',
      description:
        "Runs billing and collections: every bank's and branch's bills, payments, refunds, reminders and revenue, and follows up with banks in chat or tickets. Sees plans (read-only) and runs promotions. No platform set-up, no users or roles, and never any customer, account, loan or ledger data. Only a Platform Owner can create this account.",
      bankId: null,
      isSystemRole: true,
      isActive: true,
      permissions: {
        navigation: NAV_BILLING,
        hierarchy: { platformIdentity: true },
        platform: NO_ACCESS,
        'platform-billing': FULL_ACCESS,
        // Banks list and pages, read-only; bills come through platform-billing.
        banks: READ_ONLY,
        'subscription-plans': READ_ONLY,
        promotions: READ_WRITE,
        'feature-access': NO_ACCESS,
        'system-jobs': NO_ACCESS,
        'system-logs': NO_ACCESS,
        'system-maintenance': NO_ACCESS,
        'platform-customers': READ_ONLY,
        'record-locks': NO_ACCESS,
        'working-date': NO_ACCESS,
        branches: NO_ACCESS,
        customers: NO_ACCESS,
        loans: NO_ACCESS,
        'loan-approval-limits': NO_ACCESS,
        'bank-products': NO_ACCESS,
        'account-products': NO_ACCESS,
        'document-templates': NO_ACCESS,
        'message-templates': NO_ACCESS,
        'help-articles': READ_ONLY,
        accounting: NO_ACCESS,
        users: NO_ACCESS,
        roles: NO_ACCESS,
        geography: NO_ACCESS,
        currencies: READ_ONLY,
        'master-data': NO_ACCESS,
        'gl-catalogue': NO_ACCESS,
        messages: NO_ACCESS,
        'number-ranges': NO_ACCESS,
        'custom-fields': NO_ACCESS,
        audit: NO_ACCESS,
        'global-settings': NO_ACCESS,
        reports: NO_ACCESS,
        dashboard: { ...READ_ONLY, finance: true, followUps: false },
        notifications: { read: true },
        // Billing questions come in as tickets: read and reply, not assigned work.
        tickets: { read: true, create: true, update: true, delete: false },
        // Payment follow-ups with bank admins and branch managers.
        chat: { read: true, create: true, update: true, delete: true, helpDesk: true, platformContact: false },
      },
    },
    {
      role: UserRole.BANK_ADMIN,
      name: 'Bank Administrator',
      description:
        'Manages all operations within their assigned bank and all its branches.',
      bankId: null,
      isSystemRole: true,
      isActive: true,
      permissions: {
        navigation: NAV_BANK,
        banks: { read: true, create: false, update: true, delete: false },
        'subscription-plans': NO_ACCESS,
        promotions: NO_ACCESS,
        'feature-access': NO_ACCESS,
        // Their OWN bank's interest-crediting schedule (covers every branch
        // under it) — backend TenantScope.assertBankAccess is the real
        // tenant boundary; this just says the role may touch the resource
        // at all. Gated additionally by the 'system-jobs' Feature Access
        // flag (a Platform Owner can exclude a specific bank from scheduling
        // their own job) — see InterestCreditingService.assertBankFeatureAvailable.
        // Jobs run per branch, scheduled by the branch manager only.
        'system-jobs': NO_ACCESS,
        // Sees their own bank's system logs (plus branch-level rows below
        // it and any platform-wide/global event) — read + mark-resolved
        // only, logs are system-generated, never manually created/deleted.
        'system-logs': { read: true, update: true },
        // Licence, updates, backups, support file (docs/on-premise.md). Bank Admin: on-premise only, enforced in DeploymentController.
        'system-maintenance': { read: true, update: true },
        'platform-customers': NO_ACCESS,
        'record-locks': { read: true, update: true },
        'working-date': NO_ACCESS,
        branches: { read: true, create: true, update: true, delete: false },
        customers: {
          read: true,
          // View only on branch data. approve/reject stay: KYC that no
          // branch approver can take is escalated to the bank.
          create: false,
          update: false,
          delete: false,
          export: true,
          approve: true,
          reject: true,
          resubmitKyc: false,
        },
        // bankWideApprover: true — blanket loan-approval authority across the
        // whole bank regardless of branch-level LoanApprovalLimitEntity config
        // (see TenantScope.isBankWideLoanApprover()); matrix-driven, not a
        // hardcoded BANK_ADMIN check.
        // editTerms: true — Bank Admin is one of the two roles trusted to
        // correct a disbursed loan's own interestRate/penalInterestRate/
        // accrual settings/dueDate (see AccountsService.updateLoanTerms()'s
        // doc comment).
        // View only on branch loans. approve/reject + bankWideApprover
        // stay: a loan above every branch approver's limit goes to the bank.
        loans: {
          read: true,
          create: false,
          update: false,
          approve: true,
          disburse: false,
          repay: false,
          reject: true,
          delete: false,
          bankWideApprover: true,
          editTerms: false,
          withdraw: false,
          resubmit: false,
        },
        // Each branch manager keeps their own approver list.
        'loan-approval-limits': READ_ONLY,
        'bank-products': {
          read: true,
          create: true,
          update: true,
          delete: false,
        },
        'account-products': {
          read: true,
          create: true,
          update: true,
          delete: false,
        },
        // Forms & Reports: the bank's own forms (standard forms stay read-only).
        'document-templates': FULL_ACCESS,
        'message-templates': FULL_ACCESS,
        // Help portal: everyone reads; the platform writes standard articles, a bank its own.
        'help-articles': FULL_ACCESS,
        users: { read: true, create: true, update: true, delete: false },
        roles: { read: true, create: true, update: true, delete: true }, // own Custom roles only, never one given to users (RolesService.remove)
        geography: READ_ONLY,
        currencies: READ_ONLY,
        'master-data': READ_ONLY,
        'gl-catalogue': READ_ONLY,
        // Bank-specific numbering sequences (customer/account/transaction IDs)
        // are the bank's own configuration to set up — previously incorrectly
        // gated on the platform-only 'master-data' permission, which silently
        // locked every tenant (including Bank Admin) out of ever configuring
        // their own bank's number ranges.
        'number-ranges': {
          read: true,
          create: true,
          update: true,
          delete: false,
        },
        'custom-fields': {
          read: true,
          create: true,
          update: true,
          delete: true,
        },
        // Bank Admin can also close/freeze accounts (status changes) and hard-delete
        // an erroneous CLOSED zero-balance account — the highest bank-level authority.
        // reverse: true — Bank Admin is one of the two roles trusted to undo a
        // mistakenly-posted transaction (see reverseTransaction()'s doc comment).
        // View only: deposits, withdrawals, reversals are branch work.
        accounting: { read: true, create: false, update: false, delete: false, reverse: false, editConfig: false, transfer: false },
        // The society's own books. Bank Admin holds the lot, including the two
        // that decide what every future statement says (manageChart) and when
        // the books stop being editable (closePeriod) — both squarely a bank
        // officer's call, not a branch one.
        'general-ledger': {
          // Chart of accounts and year closing stay bank decisions; posting,
          // reversing, reconciling and opening books are branch work.
          read: true, manageChart: true, postVoucher: false,
          reverseEntry: false, reconcile: false, closePeriod: true,
          approveVoucher: true, openBooks: false,
          // Year-end adjustments: the branch manager raises them, a bank
          // officer passes them (unless the bank names other approvers).
          adjustEntries: false, approveAdjustment: true,
          // Banking the cash is a branch job, but a bank officer needs it
          // to correct or stand in for one.
          bankTransfer: false,
          // Little use to someone who can simply create the head, but it
          // costs nothing and lets a bank officer raise one on a branch's
          // behalf while they are on the telephone with them.
          requestHead: false,
        },
        investments: READ_ONLY,
        audit: { read: true, create: false, update: false, delete: false },
        'global-settings': NO_ACCESS,
        reports: { read: true, export: true },
        dashboard: { ...READ_ONLY, finance: true, followUps: false },
        billing: { read: true, pay: true, changePlan: true },
        // Personal notification inbox — every role gets it regardless of
        // other access levels, same as 'dashboard'; PermissionsGuard 403s any
        // resource key that's entirely absent, so this must be explicit here
        // rather than assumed. See NotificationsService for why 'read' is the
        // only action that exists (a self-scoped inbox has no meaningful
        // create/update/delete split from the matrix's point of view).
        notifications: { read: true },
        // Raises + tracks their own bank's tickets to the platform team; can't
        // delete one (audit trail stays intact — only the platform can purge).
        tickets: { read: true, create: true, update: true, delete: false },
        chat: { read: true, create: true, update: true, delete: true, helpDesk: false, platformContact: true },
        // Sees + can revoke a support-access grant opened against their own
        // bank (update covers revoke, not create — Bank Admin never opens
        // one on the platform's behalf). See support-access module.
        'support-access': { read: true, create: false, update: true, delete: false, changepassword: false },
      },
    },
    {
      role: UserRole.AUDITOR,
      // Read-only lookups (branch, product catalogue, reference lists,
      // geography, currencies) — every screen this role opens loads them;
      // without them each page logged 403s and threw in the browser.
      name: 'Auditor',
      description:
        'Bank-wide read-only oversight for compliance/audit review — no create, update, delete, or approval authority anywhere.',
      bankId: null,
      isSystemRole: true,
      isActive: true,
      permissions: {
        navigation: NAV_AUDITOR,
        hierarchy: { branchLevel: true },
        banks: READ_ONLY,
        'subscription-plans': NO_ACCESS,
        promotions: NO_ACCESS,
        'feature-access': NO_ACCESS,
        'system-jobs': NO_ACCESS,
        'system-logs': NO_ACCESS,
        'system-maintenance': NO_ACCESS,
        'platform-customers': NO_ACCESS,
        'record-locks': NO_ACCESS,
        'working-date': NO_ACCESS,
        branches: READ_ONLY,
        customers: READ_ONLY,
        loans: READ_ONLY,
        'loan-approval-limits': READ_ONLY,
        'bank-products': READ_ONLY,
        'account-products': READ_ONLY,
        'document-templates': READ_ONLY,
        'message-templates': READ_ONLY,
        // Help portal: everyone reads; the platform writes standard articles, a bank its own.
        'help-articles': READ_ONLY,
        users: NO_ACCESS,
        roles: NO_ACCESS,
        geography: READ_ONLY,
        currencies: READ_ONLY,
        'master-data': READ_ONLY,
        'gl-catalogue': NO_ACCESS,
        'number-ranges': NO_ACCESS,
        'custom-fields': READ_ONLY, // definitions only — their customer screens read them
        accounting: READ_ONLY,
        audit: READ_ONLY,
        'global-settings': NO_ACCESS,
        reports: { read: true, export: true },
        dashboard: { ...READ_ONLY, finance: false, followUps: false },
        billing: { read: false, pay: false, changePlan: false },
        // Personal notification inbox — every role gets it regardless of
        // other access levels, same as 'dashboard'; PermissionsGuard 403s any
        // resource key that's entirely absent, so this must be explicit here
        // rather than assumed. See NotificationsService for why 'read' is the
        // only action that exists (a self-scoped inbox has no meaningful
        // create/update/delete split from the matrix's point of view).
        notifications: { read: true },
        // Read-only everywhere, tickets included — can see their bank's
        // support history for compliance review, but never file or comment.
        tickets: READ_ONLY,
        // Deliberately no 'chat' key — staff-to-staff DMs are private working
        // communication, not an operational record Auditor's read-only
        // oversight mandate is meant to cover. Denied outright.
      },
    },
    {
      role: UserRole.BRANCH_MANAGER,
      name: 'Branch Manager',
      description:
        'Manages operations within their assigned branch including approvals.',
      bankId: null,
      isSystemRole: true,
      isActive: true,
      permissions: {
        navigation: NAV_BRANCH_MGR,
        // managerTier: true — reaches L3 (manager tier) within branch scope
        // instead of L4 (see RoleHierarchy.computeLevel()); matrix-driven,
        // not a hardcoded `role === 'BRANCH_MANAGER'` check.
        hierarchy: { managerTier: true },
        banks: READ_ONLY,
        'subscription-plans': NO_ACCESS,
        promotions: NO_ACCESS,
        'feature-access': NO_ACCESS,
        'system-jobs': { read: true, create: true, update: true, delete: true },
        // L3 leader — sees their own branch's system logs (plus any
        // bank-level or platform-wide/global event above it). Read +
        // mark-resolved only, same as Bank Admin.
        'system-logs': { read: true, update: true },
        'system-maintenance': NO_ACCESS,
        'platform-customers': NO_ACCESS,
        'record-locks': { read: true, update: true },
        // Work on a past date (back-dated entries, e.g. a missed year-end closure). Branch-tier only — see working-date.policy.ts.
        'working-date': { read: true, update: true },
        branches: { read: true, create: false, update: true, delete: false },
        customers: {
          read: true,
          create: true,
          update: true,
          delete: false,
          export: true,
          approve: true,
          reject: true,
          // resubmitKyc: true — may correct a rejected customer's details and
          // send them back for another review (CustomersService.resubmitKyc()).
          resubmitKyc: true,
        },
        // editTerms: true — the other role trusted to correct a disbursed
        // loan's own interestRate/penalInterestRate/accrual settings/
        // dueDate (see AccountsService.updateLoanTerms()'s doc comment);
        // deliberately NOT granted below to Branch Staff/Loan Officer, who
        // are often the ones who'd ask for the exception in the first place.
        loans: {
          read: true,
          create: true,
          update: true,
          approve: true,
          disburse: true,
          repay: true,
          reject: true,
          delete: false,
          editTerms: true,
          // withdraw — a maker may take their own PENDING application
          // back before anyone has acted on it.
          withdraw: true,
          // resubmit — send a rejected/withdrawn application back for
          // another look once it has been corrected. Granted wherever
          // 'create' is, exactly as customers.resubmitKyc is: correcting and
          // re-raising is maker work. It stays its OWN action so a bank that
          // wants the corrector and the re-raiser to be different people can
          // revoke it without touching anything else.
          resubmit: true,
        },
        // Branch Manager actively configures this for their own branch
        // (TenantScope.assertBranchAccess in LoanApprovalLimitsService still
        // confines them to their own branch's rows regardless of this flag).
        'loan-approval-limits': FULL_ACCESS,
        'bank-products': READ_ONLY,
        'account-products': READ_ONLY,
        'document-templates': READ_ONLY,
        'message-templates': READ_ONLY,
        // Help portal: everyone reads; the platform writes standard articles, a bank its own.
        'help-articles': READ_ONLY,
        users: { read: true, create: true, update: true, delete: false },
        // Branch Manager may define their own bank-scoped custom roles (e.g. a
        // branch-specific variant of Staff) — system role templates remain
        // untouchable regardless (RolesService blocks editing/deleting those
        // for anyone but a Platform Owner, independent of this flag).
        roles: { read: true, create: true, update: true, delete: false },
        geography: READ_ONLY,
        currencies: READ_ONLY,
        'master-data': READ_ONLY,
        'gl-catalogue': READ_ONLY,
        'number-ranges': { read: true, create: true, update: true, delete: false }, // own branch's series only (checked in NumberRangeService)
        'custom-fields': READ_ONLY,
        // Branch Manager can close/freeze accounts (status changes) — the
        // approval-level authority for their branch — but not hard-delete records.
        // reverse: true — the other role trusted to undo a mistakenly-posted
        // transaction (see reverseTransaction()'s doc comment); deliberately
        // NOT granted to Branch Staff/Teller, since they're often the one who
        // posts the mistake in the first place.
        accounting: { read: true, create: true, update: true, delete: false, reverse: true, editConfig: true, transfer: true },
        // Branch Manager runs the branch's books day to day: enters the
        // vouchers software cannot know, corrects them, and proves the branch
        // ties. Restructuring the chart of accounts and closing a period are
        // withheld — both are bank-wide decisions whose blast radius extends
        // well past one branch.
        // manageChart stays with the BANK, not the branch. The chart is the
        // society's: gl_accounts has a bankId and no branchId, so a head
        // added at one branch silently appears in every other branch's
        // chart and on the consolidated statement. A change with
        // bank-wide effect is a bank-level decision, and a branch that
        // needs a new head asks for one. Branches reuse the chart; they do
        // not shape it.
        'general-ledger': {
          read: true, manageChart: false, postVoucher: true,
          reverseEntry: true, reconcile: true, closePeriod: false,
          approveVoucher: true, openBooks: true,
          // The branch manager adjusts the year's books and approves the
          // branch's adjustments: their own post straight away unless the bank
          // names approvers with limits on the Loan Approval Limits page
          // (see LedgerAdjustmentService.approvalPlan).
          adjustEntries: true, approveAdjustment: true,
          bankTransfer: true,
          // The other half of not having manageChart. A branch that finds a
          // head missing describes what it needs and why; the bank decides
          // and assigns the number. Without this the rule above just means
          // "telephone head office".
          requestHead: true,
        },
        // Investments are made AT the branch, not only at head office: a
        // society's branch places its own surplus with the district central
        // bank and collects the interest itself. Scoped server-side to this
        // branch's own instruments.
        //
        // delete is Withdraw — it REVERSES the placing entry, for a record
        // that should never have existed. Granted here for the same reason
        // this role has reverseEntry on the books: correcting a posted entry
        // is a manager's act. The server still refuses it once interest has
        // been received or the money has come back.
        investments: { read: true, create: true, update: true, delete: true },
        audit: READ_ONLY,
        'global-settings': NO_ACCESS,
        reports: { read: true, export: false },
        dashboard: { ...READ_ONLY, finance: true, followUps: true },
        billing: { read: true, pay: true, changePlan: true },
        // Personal notification inbox — every role gets it regardless of
        // other access levels, same as 'dashboard'; PermissionsGuard 403s any
        // resource key that's entirely absent, so this must be explicit here
        // rather than assumed. See NotificationsService for why 'read' is the
        // only action that exists (a self-scoped inbox has no meaningful
        // create/update/delete split from the matrix's point of view).
        notifications: { read: true },
        tickets: { read: true, create: true, update: true, delete: false },
        chat: { read: true, create: true, update: true, delete: true, helpDesk: false, platformContact: true },
        // Decides platform support-access requests targeting THEIR OWN
        // branch specifically (see SupportAccessService.assertDecider() —
        // requires this permission AND the managerTier flag above AND
        // being that exact branch's own staff; this matrix entry alone
        // doesn't let them decide a bank-wide or another branch's
        // request). create:false — only the platform tier requests a
        // grant, never a branch.
        'support-access': { read: true, create: false, update: true, delete: false, changepassword: false },
      },
    },
    {
      role: UserRole.LOAN_OFFICER,
      // Read-only lookups (branch, product catalogue, reference lists,
      // geography, currencies) — every screen this role opens loads them;
      // without them each page logged 403s and threw in the browser.
      name: 'Loan Officer',
      description:
        "Reviews and acts on loan applications for their branch. Approval/disbursal authority is still gated by the branch's configured loan approval limits, same as Branch Manager/Staff — this role only grants the ability to reach those actions in the first place.",
      bankId: null,
      isSystemRole: true,
      isActive: true,
      permissions: {
        navigation: NAV_LOAN_OFFICER,
        banks: NO_ACCESS,
        'subscription-plans': NO_ACCESS,
        promotions: NO_ACCESS,
        'feature-access': NO_ACCESS,
        'system-jobs': NO_ACCESS,
        'system-logs': NO_ACCESS,
        'system-maintenance': NO_ACCESS,
        'platform-customers': NO_ACCESS,
        'record-locks': NO_ACCESS,
        'working-date': NO_ACCESS,
        branches: READ_ONLY,
        customers: READ_ONLY,
        loans: {
          read: true,
          create: true,
          update: true,
          approve: true,
          disburse: true,
          repay: true,
          reject: true,
          delete: false,
          // withdraw — a maker may take their own PENDING application
          // back before anyone has acted on it.
          withdraw: true,
          // resubmit — send a rejected/withdrawn application back for
          // another look once it has been corrected. Granted wherever
          // 'create' is, exactly as customers.resubmitKyc is: correcting and
          // re-raising is maker work. It stays its OWN action so a bank that
          // wants the corrector and the re-raiser to be different people can
          // revoke it without touching anything else.
          resubmit: true,
        },
        // A specialist processor of loan applications, not a configurer of
        // the branch's approval structure — that stays Branch Manager's job.
        'loan-approval-limits': NO_ACCESS,
        'bank-products': READ_ONLY,
        'account-products': READ_ONLY,
        'document-templates': READ_ONLY,
        'message-templates': READ_ONLY,
        // Help portal: everyone reads; the platform writes standard articles, a bank its own.
        'help-articles': READ_ONLY,
        users: NO_ACCESS,
        roles: NO_ACCESS,
        geography: READ_ONLY,
        currencies: READ_ONLY,
        'master-data': READ_ONLY,
        'gl-catalogue': NO_ACCESS,
        'number-ranges': NO_ACCESS,
        'custom-fields': READ_ONLY, // definitions only — their customer screens read them
        accounting: READ_ONLY,
        audit: NO_ACCESS,
        'global-settings': NO_ACCESS,
        reports: NO_ACCESS,
        dashboard: { ...READ_ONLY, finance: true, followUps: true },
        billing: { read: false, pay: false, changePlan: false },
        // Personal notification inbox — every role gets it regardless of
        // other access levels, same as 'dashboard'; PermissionsGuard 403s any
        // resource key that's entirely absent, so this must be explicit here
        // rather than assumed. See NotificationsService for why 'read' is the
        // only action that exists (a self-scoped inbox has no meaningful
        // create/update/delete split from the matrix's point of view).
        notifications: { read: true },
        tickets: { read: true, create: true, update: true, delete: false },
        chat: { read: true, create: true, update: true, delete: true, helpDesk: false, platformContact: false },
      },
    },
    {
      role: UserRole.KYC_OFFICER,
      // Read-only lookups (branch, product catalogue, reference lists,
      // geography, currencies) — every screen this role opens loads them;
      // without them each page logged 403s and threw in the browser.
      name: 'KYC Officer',
      description:
        "Reviews and approves/rejects customer KYC for their branch. Only actually routed KYC tasks (customers at a branch with no other approver, or where this user is flagged isKycApprover) reach them, same gating every other role's KYC approval authority already uses.",
      bankId: null,
      isSystemRole: true,
      isActive: true,
      permissions: {
        navigation: NAV_KYC_OFFICER,
        banks: NO_ACCESS,
        'subscription-plans': NO_ACCESS,
        promotions: NO_ACCESS,
        'feature-access': NO_ACCESS,
        'system-jobs': NO_ACCESS,
        'system-logs': NO_ACCESS,
        'system-maintenance': NO_ACCESS,
        'platform-customers': NO_ACCESS,
        'record-locks': NO_ACCESS,
        'working-date': NO_ACCESS,
        branches: READ_ONLY,
        customers: {
          read: true,
          create: false,
          update: false,
          delete: false,
          approve: true,
          reject: true,
        },
        loans: NO_ACCESS,
        'loan-approval-limits': NO_ACCESS,
        'bank-products': NO_ACCESS,
        'account-products': READ_ONLY,
        'document-templates': READ_ONLY,
        'message-templates': READ_ONLY,
        // Help portal: everyone reads; the platform writes standard articles, a bank its own.
        'help-articles': READ_ONLY,
        users: NO_ACCESS,
        roles: NO_ACCESS,
        geography: READ_ONLY,
        currencies: READ_ONLY,
        'master-data': READ_ONLY,
        'gl-catalogue': NO_ACCESS,
        'number-ranges': NO_ACCESS,
        'custom-fields': READ_ONLY, // definitions only — their customer screens read them
        accounting: NO_ACCESS,
        audit: NO_ACCESS,
        'global-settings': NO_ACCESS,
        reports: NO_ACCESS,
        dashboard: { ...READ_ONLY, finance: true, followUps: true },
        billing: { read: false, pay: false, changePlan: false },
        // Personal notification inbox — every role gets it regardless of
        // other access levels, same as 'dashboard'; PermissionsGuard 403s any
        // resource key that's entirely absent, so this must be explicit here
        // rather than assumed. See NotificationsService for why 'read' is the
        // only action that exists (a self-scoped inbox has no meaningful
        // create/update/delete split from the matrix's point of view).
        notifications: { read: true },
        tickets: { read: true, create: true, update: true, delete: false },
        chat: { read: true, create: true, update: true, delete: true, helpDesk: false, platformContact: false },
      },
    },
    {
      role: UserRole.STAFF,
      name: 'Branch Staff',
      description:
        'Handles day-to-day branch operations (data entry, customer service).',
      bankId: null,
      isSystemRole: true,
      isActive: true,
      permissions: {
        navigation: NAV_BRANCH_STAFF,
        banks: READ_ONLY,
        'subscription-plans': NO_ACCESS,
        promotions: NO_ACCESS,
        'feature-access': NO_ACCESS,
        'system-jobs': NO_ACCESS,
        'system-logs': NO_ACCESS,
        'system-maintenance': NO_ACCESS,
        'platform-customers': NO_ACCESS,
        'record-locks': NO_ACCESS,
        // Work on a past date (back-dated entries, e.g. a missed year-end closure). Branch-tier only — see working-date.policy.ts.
        'working-date': { read: true, update: true },
        branches: READ_ONLY,
        // Spelled out rather than READ_WRITE purely to add resubmitKyc: Branch
        // Staff are the makers who correct a rejected customer's details, so
        // they're the role that most needs to be able to send it back for
        // review — the CRUD half is byte-identical to READ_WRITE.
        customers: {
          read: true,
          create: true,
          update: true,
          delete: false,
          changepassword: false,
          resubmitKyc: true,
        },
        // disburse: true — once a branch manager approves a loan a Branch
        // Staff member originated, either of them may execute the actual
        // disbursement; approval already provides the independent maker-
        // checker control, so a second segregation point isn't needed for
        // the disbursement step itself (see TenantScope.assertBranchAccess
        // in MakerCheckerService.disburseRequest() for the branch-isolation
        // backstop either way). approve/reject stay false — that decision
        // is deliberately Branch Manager's alone.
        loans: {
          read: true,
          create: true,
          update: true,
          approve: false,
          disburse: true,
          repay: true,
          reject: false,
          delete: false,
          // withdraw — a maker may take their own PENDING application
          // back before anyone has acted on it.
          withdraw: true,
          // resubmit — send a rejected/withdrawn application back for
          // another look once it has been corrected. Granted wherever
          // 'create' is, exactly as customers.resubmitKyc is: correcting and
          // re-raising is maker work. It stays its OWN action so a bank that
          // wants the corrector and the re-raiser to be different people can
          // revoke it without touching anything else.
          resubmit: true,
        },
        // NO_ACCESS is the actual fix here: previously this page was gated
        // by `loans:update` (Staff needs that to edit their OWN loan
        // applications), which meant Staff could ALSO create/edit/delete
        // approver rows for their branch — a real segregation-of-duties
        // gap, not just a nav-visibility one. Now a genuinely separate
        // resource, so Staff keeps loan-application edit rights without
        // touching the approval structure itself.
        'loan-approval-limits': NO_ACCESS,
        'bank-products': READ_ONLY,
        'account-products': READ_ONLY,
        'document-templates': READ_ONLY,
        'message-templates': READ_ONLY,
        // Help portal: everyone reads; the platform writes standard articles, a bank its own.
        'help-articles': READ_ONLY,
        // The "Manage Users" screen (branch staff directory) is withheld from
        // Branch Staff — it's a Branch Manager+ administrative screen, not a
        // day-to-day teller task. See layout.component.ts's NAV.MANAGE_USERS
        // item, which is wired to this exact permission (Branch Manager keeps
        // READ_ONLY, unaffected).
        users: NO_ACCESS,
        roles: READ_ONLY,
        geography: READ_ONLY,
        currencies: READ_ONLY,
        'master-data': READ_ONLY,
        'gl-catalogue': READ_ONLY,
        'number-ranges': READ_ONLY,
        'custom-fields': READ_ONLY,
        // Staff run the counter end-to-end: open accounts, post transactions,
        // apply interest, manage account status and close an account.
        //
        // `update` gates Manage Status / Close Account — day-to-day counter
        // work, granted here (it was previously withheld, needing Branch
        // Manager+ sign-off; opened up so a branch can run without a manager
        // present). `editConfig` is deliberately NOT granted: changing an
        // account's interest rate, minimum balance or transaction limits is a
        // Bank Admin / Branch Manager decision, exactly as `editTerms` is on
        // the loan side. `delete` likewise stays off — permanently deleting an
        // account record remains manager-and-above.
        accounting: { read: true, create: true, update: true, delete: false, editConfig: false, transfer: true },
        // Branch Staff can read the books — "where did this money go" is a
        // question a teller legitimately has to answer at the counter — and
        // may RAISE a voucher for the things software cannot know: a rent
        // payment, a stationery bill, an apex-bank movement. Raising is not
        // posting. Without approveVoucher every voucher they raise waits for
        // somebody else, which is precisely the point of the split, and their
        // manager approves it or sends it back with a reason.
        //
        // reverseEntry stays off: correcting a posted entry is a different act
        // from recording a new one, and it stays with the manager, exactly as
        // transaction reversal does. reconcile is granted because it only
        // compares control heads against member accounts and writes nothing —
        // it is how someone checks their own work before asking for a review.
        'general-ledger': {
          read: true, manageChart: false, postVoucher: true,
          reverseEntry: false, reconcile: true, closePeriod: false,
          approveVoucher: false, openBooks: false,
          adjustEntries: false, approveAdjustment: false,
          // The person who counts the drawer at close of day is the one
          // who walks the surplus to the bank, so this is theirs. It moves
          // money between two of the society's OWN heads and can reach no
          // other head in the chart, which is why it is not the same grant
          // as postVoucher and why neither side may be driven negative.
          bankTransfer: true,
          // The teller is usually the one who meets the missing head, and
          // asking for one changes nothing by itself -- it is a structured
          // message, and two people above them still have to agree.
          requestHead: true,
        },
        // The full set, by product decision: the person at the counter is the
        // one doing the work, the same reason Staff can open an account or
        // raise a voucher.
        //
        // delete is Withdraw, which REVERSES the placing entry. It is the one
        // action here that undoes something already in the books, so it sits
        // apart from this role's reverseEntry: false on the general ledger —
        // granted deliberately rather than by oversight. The server still
        // refuses it once interest has been received or the money has come
        // back, so the blast radius is a record raised in error and nothing
        // else. A society that wants the stricter split unticks Withdraw on
        // this role and the menu item disappears on its own.
        investments: { read: true, create: true, update: true, delete: true },
        audit: NO_ACCESS,
        'global-settings': NO_ACCESS,
        reports: NO_ACCESS,
        // Branch Staff land on their own Branch Home (/branch/dashboard) after
        // login and via the sidebar's "Home" item (that nav entry is gated on
        // 'customers', not 'dashboard' — see layout.component.ts's
        // NAV.BRANCH_HOME) — the platform-wide Dashboard PAGE (bank-wide
        // aggregate stats) is redundant for them and stays unreachable
        // regardless of this flag (branchDashboardRedirectGuard redirects any
        // branchId-holding user away from /dashboard unconditionally). But
        // Branch Home's own header stat widgets call the same role-scoped
        // GET /dashboard/stats endpoint (DashboardController — it auto-scopes
        // to the caller's own branch, not a bank-wide aggregate), which IS
        // gated on this permission — NO_ACCESS here previously left Staff's
        // own landing page with a permanently-403'd stats header. READ_ONLY,
        // same as every other role, fixes that without exposing anything new.
        dashboard: { ...READ_ONLY, finance: false, followUps: false },
        billing: { read: false, pay: false, changePlan: false },
        // Personal notification inbox — every role gets it regardless of
        // other access levels, same as 'dashboard'; PermissionsGuard 403s any
        // resource key that's entirely absent, so this must be explicit here
        // rather than assumed. See NotificationsService for why 'read' is the
        // only action that exists (a self-scoped inbox has no meaningful
        // create/update/delete split from the matrix's point of view).
        notifications: { read: true },
        tickets: { read: true, create: true, update: true, delete: false },
        chat: { read: true, create: true, update: true, delete: true, helpDesk: false, platformContact: false },
      },
    },
    {
      role: UserRole.CUSTOMER,
      name: 'Customer',
      description:
        'End user with access to their own accounts and loan applications.',
      bankId: null,
      isSystemRole: true,
      isActive: true,
      permissions: {
        banks: NO_ACCESS,
        'subscription-plans': NO_ACCESS,
        promotions: NO_ACCESS,
        'feature-access': NO_ACCESS,
        'system-jobs': NO_ACCESS,
        'system-logs': NO_ACCESS,
        'system-maintenance': NO_ACCESS,
        'platform-customers': NO_ACCESS,
        'record-locks': NO_ACCESS,
        'working-date': NO_ACCESS,
        branches: READ_ONLY,
        customers: { read: true, create: false, update: true, delete: false },
        loans: {
          read: true,
          create: true,
          update: false,
          approve: false,
          disburse: false,
          repay: false,
          reject: false,
          delete: false,
          // withdraw — a maker may take their own PENDING application
          // back before anyone has acted on it.
          withdraw: true,
          // resubmit — send a rejected/withdrawn application back for
          // another look once it has been corrected. Granted wherever
          // 'create' is, exactly as customers.resubmitKyc is: correcting and
          // re-raising is maker work. It stays its OWN action so a bank that
          // wants the corrector and the re-raiser to be different people can
          // revoke it without touching anything else.
          resubmit: true,
        },
        'loan-approval-limits': NO_ACCESS,
        'bank-products': READ_ONLY,
        'account-products': READ_ONLY,
        'document-templates': NO_ACCESS,
        'message-templates': NO_ACCESS,
        // Help portal: everyone reads; the platform writes standard articles, a bank its own.
        'help-articles': NO_ACCESS,
        users: NO_ACCESS,
        roles: NO_ACCESS,
        geography: READ_ONLY,
        currencies: READ_ONLY,
        'master-data': READ_ONLY,
        // A member never sees a chart of accounts, theirs or ours.
        'gl-catalogue': NO_ACCESS,
        'number-ranges': NO_ACCESS,
        'custom-fields': NO_ACCESS,
        accounting: { read: true, create: false, update: false, delete: false },
        audit: NO_ACCESS,
        'global-settings': NO_ACCESS,
        reports: NO_ACCESS,
        dashboard: { ...READ_ONLY, finance: false, followUps: false },
        // Personal notification inbox — every role gets it regardless of
        // other access levels, same as 'dashboard'; PermissionsGuard 403s any
        // resource key that's entirely absent, so this must be explicit here
        // rather than assumed. See NotificationsService for why 'read' is the
        // only action that exists (a self-scoped inbox has no meaningful
        // create/update/delete split from the matrix's point of view).
        notifications: { read: true },
        // Tickets are the B2B channel between a bank/branch operator and the
        // platform team — a retail end customer never files one.
        tickets: NO_ACCESS,
        // No 'chat' key at all — internal staff DMs are for bank/branch
        // employees only, denied outright for the retail customer role.
      },
    },
  ];

  // System role templates (isSystemRole: true, bankId: null) are code-defined —
  // always sync their name/description/permissions to what's in this file, rather
  // than only inserting when missing. Banks that want different permissions use
  // the clone-on-write path in RolesService (editing a system template creates
  // their own bank-scoped custom role instead of mutating the shared template),
  // so keeping these rows perpetually in sync with the seed is always correct.
  for (const roleData of roles) {
    const existing = await repo.findOne({
      where: { role: roleData.role!, bankId: IsNull() as any },
    });
    if (!existing) {
      await repo.save(repo.create(roleData));
    } else {
      existing.name = roleData.name!;
      existing.description = roleData.description!;
      existing.permissions = roleData.permissions!;
      // A code-defined template is always Standard. An old row that lost the
      // flag (Loan Officer did) is hidden from every bank's role list.
      existing.isSystemRole = true;
      await repo.save(existing);
    }
  }

  console.log(`✅ System roles seeded/synced (${roles.length} entries)`);
}
