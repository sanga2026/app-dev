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
  /** Default sidebar position when a role hasn't customized this item's own
   * sequence (see the `navigationOrder` sibling to `navigation` in a role's
   * permissions JSON) — spaced by 10 so a later insertion can slot between
   * two existing items without renumbering every one after it. Matches this
   * array's own declaration order, which is what every role saw before
   * per-role sequencing existed, so an un-customized role's sidebar is
   * unchanged. */
  order: number;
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
      { key: 'viewAdmin', label: 'View/Resend Admin Welcome', icon: 'pi-user-plus', sensitive: true,
        description: "Identity-only lookup (name/email/username) of a bank's own original admin, plus resending their welcome email — bypasses the usual Support Access grant requirement, since it exists specifically to recover from that admin's welcome email never arriving (they'd otherwise be unable to log in AND unable to approve the grant that would find them)." },
    ],
  },
  {
    key: 'branches', label: 'Branches', group: 'Banking Operations',
    actions: [
      { key: 'read',   label: 'View',   icon: 'pi-eye',         description: "View a bank's branch network." },
      { key: 'create', label: 'Create', icon: 'pi-plus-circle', description: 'Open a new branch.' },
      { key: 'update', label: 'Edit',   icon: 'pi-pencil',      description: "Edit a branch's details." },
      { key: 'delete', label: 'Delete', icon: 'pi-trash',       description: 'Deactivate a branch.' },
      { key: 'viewManager', label: 'View/Resend Manager Welcome', icon: 'pi-user-plus', sensitive: true,
        description: "Identity-only lookup (name/email/username) of a branch's own original manager, plus resending their welcome email or resetting their password — bypasses the usual Support Access grant requirement for a platform-tier caller, since a branch-targeted support-access grant can only be approved by that same branch's manager-tier staff. A bank's own users already see their own branch managers through ordinary branch access; this action exists for reaching a branch manager who's unreachable through the normal channel." },
    ],
  },
  {
    key: 'accounting', label: 'Accounting', group: 'Banking Operations',
    actions: [
      { key: 'read',   label: 'View',   icon: 'pi-eye',         description: 'View accounts, balances and transaction history.' },
      { key: 'create', label: 'Create', icon: 'pi-plus-circle', description: 'Open new accounts and post Credit/Debit transactions.' },
      { key: 'update', label: 'Edit',   icon: 'pi-pencil',      description: "Change an account's status (freeze, suspend, close, reactivate)." },
      { key: 'delete', label: 'Delete', icon: 'pi-trash',       description: 'Permanently remove an account record.' },
      { key: 'reverse', label: 'Reverse Transaction', icon: 'pi-history', description: "Undo an account's most recent Credit/Debit transaction if it was posted by mistake." },
      {
        key: 'transfer', label: 'Transfer Funds', icon: 'pi-arrow-right-arrow-left', sensitive: true,
        description: "Move money from one customer's account into another's in a single operation. Separate from Create (which posts one counter Credit/Debit) because a transfer reaches an account the operator may otherwise have no business touching — a different customer's, at a different branch.",
      },
      {
        key: 'editConfig', label: 'Edit Account Configuration', icon: 'pi-sliders-h', sensitive: true,
        description: "Change an open account's own terms — interest rate, minimum balance, and withdrawal/ATM/online limits. The deposit-side counterpart of Edit Loan Terms, and held to the same level: Bank Admin / Branch Manager, not branch staff.",
      },
    ],
  },
  {
    key: 'general-ledger', label: 'General Ledger', group: 'Banking Operations',
    actions: [
      { key: 'read', label: 'View', icon: 'pi-eye',
        description: "View the chart of accounts, the day book, and the society's own statements — trial balance, profit & loss and balance sheet." },
      { key: 'manageChart', label: 'Manage Chart of Accounts', icon: 'pi-sitemap', sensitive: true,
        description: 'Create, rename and retire ledger groups and heads, and decide which customer account types roll up to which head. Changing this changes what every future statement says, so it sits well above ordinary posting rights.' },
      { key: 'requestHead', label: 'Request a Ledger Head', icon: 'pi-inbox',
        description: "Ask the bank for a ledger head this branch needs — a name, which heading it belongs under, and why. It creates nothing by itself: someone holding Manage Chart of Accounts decides, and the BANK assigns the number, because numbering is bank policy. This is the counterpart of a branch not holding Manage Chart of Accounts, so the person who finds a head missing at the counter has something to do about it." },
      { key: 'postVoucher', label: 'Post Voucher', icon: 'pi-file-edit',
        description: 'Enter receipt, payment, journal and contra vouchers by hand — the things software cannot know, such as rent, salaries and apex-bank movements.' },
      { key: 'approveVoucher', label: 'Approve Voucher', icon: 'pi-verified', sensitive: true,
        description: "Pass somebody else's hand-entered voucher into the books, or send it back with a reason. Separate from Post Voucher because raising a voucher and passing one are different levels of trust. This grants eligibility only: a branch routes its vouchers to the people named in its Voucher Approval Table, so someone holding this still receives nothing until a branch designates them. Nobody can approve their own voucher, whatever this grants." },
      { key: 'bankTransfer', label: 'Bank / Draw Cash', icon: 'pi-arrow-right-arrow-left',
        description: "Bank the day's surplus cash, or draw cash from the society's bank account for the counter. Posts a contra voucher between Cash in Hand and a bank head — no member is involved and nothing is earned, which is why the day book counts it separately from money taken over the counter. Deliberately separate from Post Voucher: this touches only the society's own two cash heads, whereas a free-form voucher can touch any head in the chart." },
      { key: 'reverseEntry', label: 'Reverse Journal Entry', icon: 'pi-replay', sensitive: true,
        description: 'Correct a posted entry by writing its reversal. The journal is append-only, so this never edits or deletes the original — it records a second entry that cites it.' },
      { key: 'reconcile', label: 'Run Reconciliation', icon: 'pi-check-square',
        description: 'Compare each control head against the member accounts beneath it and see where the two disagree.' },
      { key: 'openBooks', label: 'Open the Books', icon: 'pi-book',
        description: "State what a set of books started with — the balances the ledger begins from. A branch user opening the books can only ever open their OWN branch. Separate from Manage Chart of Accounts because stating an opening position is not the same as being allowed to restructure the chart itself." },
      { key: 'adjustEntries', label: 'Adjust Year-end Books', icon: 'pi-sliders-h', sensitive: true,
        description: "Raise an adjustment for a financial year that is not yet closed: add a voucher, or change or remove an existing hand-entered one. Nothing is ever edited or deleted: a change reverses the original and posts the corrected voucher, and every adjustment is kept in the year's adjustment register with its reason. Follows the bank's voucher approval rules." },
      { key: 'approveAdjustment', label: 'Approve Year-end Adjustments', icon: 'pi-verified', sensitive: true,
        description: "Approve year-end adjustments at the branch, up to the limit set on the Loan Approval Limits page (no limit while the bank has named nobody). Their own adjustment within that limit posts straight away and is recorded as approved by them; above it, or someone else's, it goes to an approver whose limit covers it. The list and limits are kept on Approvers & limits (Loan Approval Limits rights); nobody at a branch can add themselves or change their own limit." },
      { key: 'closePeriod', label: 'Close Accounting Period', icon: 'pi-lock', sensitive: true,
        description: 'Lock a day, month or financial year so nothing can be posted into it afterwards. Irreversible without a fresh opening entry, and the point at which the books become the audited record.' },
    ],
  },
  {
    // Platform-native template data, NOT a bank's books -- which is why it is
    // its own resource rather than an action on 'general-ledger'. That
    // resource is platform-restricted precisely because a society's books
    // must be unreachable from the platform tier; the shared chart everybody
    // inherits is the opposite kind of thing and has to be reachable.
    key: 'gl-catalogue', label: 'GL Catalogue (shared chart)', group: 'Platform Administration',
    actions: [
      { key: 'read', label: 'View', icon: 'pi-eye',
        description: 'Browse the standard chart of accounts the platform ships — the groups and ledger heads every society inherits, in every language they are maintained in. A bank needs this to see what it is adopting.' },
      { key: 'create', label: 'Add Head or Group', icon: 'pi-plus-circle', sensitive: true,
        description: 'Add a ledger head or balance-sheet heading to the shared chart. Anything added here reaches every society that adopts from the catalogue, so it is a decision about all of them at once, not one of them.' },
      { key: 'update', label: 'Edit and Translate', icon: 'pi-pencil', sensitive: true,
        description: 'Rename a shared head in any language, move it between headings, retire it, and set where the platform-reserved number band stops. Renaming never overwrites wording a society has chosen for itself — a bank that renamed a head keeps its own name and only receives languages it has no name for yet.' },
      { key: 'delete', label: 'Remove from Catalogue', icon: 'pi-trash', sensitive: true,
        description: 'Delete a shared head outright. Only possible while no society has adopted it; after that the honest operation is to retire it, which stops it being offered without disturbing books already using it.' },
    ],
  },
  {
    key: 'investments', label: 'Investments', group: 'Banking Operations',
    actions: [
      { key: 'read', label: 'View', icon: 'pi-eye',
        description: "See where the society's own funds are placed — with which institution, on what terms, maturing when, and what they have earned." },
      { key: 'create', label: 'Place Investment', icon: 'pi-plus-circle', sensitive: true,
        description: "Commit the society's own money to another institution. Posts to the books immediately (Dr Investments, Cr Bank or Cash), so this is a treasury decision rather than a bookkeeping one." },
      { key: 'update', label: 'Record Interest & Maturity', icon: 'pi-check-circle',
        description: 'Record interest received on an investment, and the money coming back at maturity or on early encashment.' },
      { key: 'delete', label: 'Remove', icon: 'pi-trash', sensitive: true,
        description: 'Withdraw an investment record. Anything already posted to the ledger stays there — corrections are reversing entries.' },
    ],
  },
  {
    key: 'working-date', label: 'Back-dated Working Date', group: 'Banking Operations',
    actions: [
      { key: 'read',   label: 'View',   icon: 'pi-eye', description: 'See which date the current sign-in is working on.' },
      { key: 'update', label: 'Switch to a past date', icon: 'pi-calendar', sensitive: true,
        description: "Work on an earlier date — e.g. to close an account or post a repayment that was missed before the year ended. Everything done is dated that day, interest after it is recalculated, and every switch is logged. Branch staff only; never a future date, never inside closed books." },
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
  {
    key: 'document-templates', label: 'Forms & Reports', group: 'Banking Operations',
    actions: [
      { key: 'read',   label: 'View',   icon: 'pi-eye',         description: 'See the standard and the bank’s own forms (passbook, statements, certificates) and preview them.' },
      { key: 'create', label: 'Create', icon: 'pi-plus-circle', description: 'Design a new form or copy a standard one.' },
      { key: 'update', label: 'Edit',   icon: 'pi-pencil',      description: 'Change the bank’s own forms and choose which form each page prints.' },
      { key: 'delete', label: 'Delete', icon: 'pi-trash',       description: 'Delete a form the bank made (not one that is in use).' },
    ],
  },
  {
    key: 'help-articles', label: 'Help articles', group: 'Banking Operations',
    actions: [
      { key: 'read',   label: 'View',   icon: 'pi-eye',         description: 'Read and search the Help articles (everyone can, even without this).' },
      { key: 'create', label: 'Create', icon: 'pi-plus-circle', description: 'Write a new Help article (the platform: for every bank; a bank: for its own staff).' },
      { key: 'update', label: 'Edit',   icon: 'pi-pencil',      description: 'Change an article you wrote, or hide it as a draft.' },
      { key: 'delete', label: 'Delete', icon: 'pi-trash',       description: 'Delete an article you wrote (never a standard one).' },
    ],
  },
  {
    key: 'message-templates', label: 'Communication (email, SMS & WhatsApp)', group: 'Banking Operations',
    actions: [
      { key: 'read',   label: 'View',   icon: 'pi-eye',         description: 'See the messages sent to customers, staff and banks, their wording and what went out.' },
      { key: 'create', label: 'Create', icon: 'pi-plus-circle', description: 'Write a new message or copy a standard one.' },
      { key: 'update', label: 'Edit',   icon: 'pi-pencil',      description: 'Change the bank’s own messages, choose which one is sent and switch messages on or off.' },
      { key: 'delete', label: 'Delete', icon: 'pi-trash',       description: 'Delete a message the bank wrote (not one that is in use).' },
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
      { key: 'withdraw', label: 'Withdraw', icon: 'pi-undo',         description: 'Take a pending application back before anyone acts on it — for a member who changed their mind, or a mistake caught at the branch. Records a withdrawal, not a rejection against the member.' },
      { key: 'resubmit', label: 'Resubmit', icon: 'pi-refresh',      description: 'Send a rejected or withdrawn application back for another review once it has been corrected — without this, a rejection is permanent and the only way forward is to raise the whole loan again under a new number.' },
      {
        key: 'bankWideApprover', label: 'Bank-Wide Approver', icon: 'pi-verified', sensitive: true,
        description: 'Grants blanket loan-approval authority across the WHOLE bank, overriding the normal per-branch approval-limit configuration — e.g. Bank Admin. Powerful; use sparingly.',
      },
      {
        key: 'editTerms', label: 'Edit Loan Terms', icon: 'pi-pencil', sensitive: true,
        description: "Correct a disbursed loan's own interest rate, penalty rate, accrual settings, or due date — changes what future interest calculations are based on. Bank Admin / Branch Manager level, not branch staff.",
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
      { key: 'read',   label: 'View',   icon: 'pi-eye',         description: 'View the branch\'s approver lists: loan limits, KYC, voucher and ledger adjustment approvers.' },
      { key: 'create', label: 'Create', icon: 'pi-plus-circle', description: 'Add an approver to one of the branch\'s lists (branch users: their own branch only, never themselves for ledger adjustments).' },
      { key: 'update', label: 'Edit',   icon: 'pi-pencil',      description: 'Change an approver\'s limit, or pause and resume them.' },
      { key: 'delete', label: 'Delete', icon: 'pi-trash',       description: 'Remove an approver from a list.' },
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
      {
        key: 'resubmitKyc', label: 'Resubmit KYC', icon: 'pi-replay',
        description: "Send a rejected customer back for another KYC review once their details have been corrected. This is the maker's side of the workflow — it belongs with the staff who fix the data, not with the approver who rejected it.",
      },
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
  {
    key: 'chat', label: 'Staff Chat', group: 'Support Operations',
    actions: [
      { key: 'read',   label: 'View',   icon: 'pi-eye',         description: 'Open the staff chat panel — see colleagues, unread counts, and message history.' },
      { key: 'create', label: 'Send',   icon: 'pi-plus-circle', description: 'Send a direct message (text/attachments) to a same-bank colleague.' },
      { key: 'update', label: 'Edit',   icon: 'pi-pencil',      description: 'Edit the text of one of your own messages.' },
      { key: 'delete', label: 'Delete', icon: 'pi-trash',       description: 'Delete one of your own messages.' },
    ],
  },
  {
    key: 'support-access', label: 'Support Access Grants', group: 'Support Operations',
    actions: [
      { key: 'read',   label: 'View',   icon: 'pi-eye',         description: "View support-access grant requests/history — your own (platform tier) or your bank/branch's incoming queue." },
      { key: 'create', label: 'Create', icon: 'pi-plus-circle', description: 'Open a new time-boxed support-access grant request (platform tier only — enforced regardless of this flag for anyone else).' },
      { key: 'update', label: 'Decide', icon: 'pi-pencil',      description: "Approve, deny, or revoke a grant request (a bank/branch decider's queue, or revoking your own active platform-tier grant early). The backend has no separate approve/deny/revoke action — all three share this one permission." },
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
      { key: 'delete', label: 'Delete', icon: 'pi-trash',       description: 'Remove a currency.' },
    ],
  },
  {
    key: 'master-data', label: 'Document Types', group: 'Administration',
    actions: [
      { key: 'read',   label: 'View',   icon: 'pi-eye',         description: 'View document types used for KYC verification across forms.' },
      { key: 'create', label: 'Create', icon: 'pi-plus-circle', description: 'Add a new document type.' },
      { key: 'update', label: 'Edit',   icon: 'pi-pencil',      description: 'Edit a document type.' },
      { key: 'delete', label: 'Delete', icon: 'pi-trash',       description: 'Remove a document type.' },
    ],
  },
  {
    key: 'number-ranges', label: 'Number Ranges', group: 'Banking Operations',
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
      { key: 'delete', label: 'Delete', icon: 'pi-trash',       description: 'Remove a supported platform language.' },
    ],
  },
  {
    key: 'messages', label: 'System Messages', group: 'Administration',
    actions: [
      { key: 'read',   label: 'View',   icon: 'pi-eye',         description: 'View the catalog of coded system/error messages shown across the app.' },
      { key: 'create', label: 'Create', icon: 'pi-plus-circle', description: 'Add a new coded message.' },
      { key: 'update', label: 'Edit',   icon: 'pi-pencil',      description: "Edit a message's text/category, activate/deactivate it, or remove one language's translation." },
      { key: 'delete', label: 'Delete', icon: 'pi-trash',       description: 'Permanently remove a non-system message.' },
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
    key: 'promotions', label: 'Offers', group: 'Platform Billing',
    actions: [
      { key: 'read',   label: 'View',   icon: 'pi-eye',         description: 'View discount/promotional-pricing campaigns for bank subscriptions.' },
      { key: 'create', label: 'Create', icon: 'pi-plus-circle', description: 'Create a new promotion.' },
      { key: 'update', label: 'Edit',   icon: 'pi-pencil',      description: 'Edit an existing promotion.' },
    ],
  },
  {
    key: 'platform-billing', label: 'Bills, payments & revenue', group: 'Platform Billing',
    actions: [
      { key: 'read',   label: 'View',   icon: 'pi-eye',    description: "See every bank's and branch's bills, payments, refunds and the platform's revenue. Platform roles only; bank users always see their own bills." },
      { key: 'create', label: 'Run reminders', icon: 'pi-send', description: 'Run the billing reminder job now.' },
      { key: 'update', label: 'Record & change', icon: 'pi-pencil', description: 'Record cash payments, refund, change payment terms, plans and pay-by dates, and set the reminder schedule.' },
      { key: 'delete', label: 'Remove schedule', icon: 'pi-trash', description: 'Remove the billing reminder schedule.' },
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
  {
    key: 'dashboard', label: 'Dashboard Stats', group: 'Analytics & Audit',
    actions: [
      { key: 'read', label: 'View', icon: 'pi-eye', description: 'View the role-scoped dashboard analytics (stats/charts) — both the bank-wide Dashboard page and a branch role\'s own Branch Home header widgets depend on this.' },
    ],
  },
  {
    key: 'reports', label: 'Reports', group: 'Analytics & Audit',
    actions: [
      { key: 'read',   label: 'View',   icon: 'pi-eye',        description: 'View bank/branch reports (interest summary, loan-interest summary, NPA/overdue register).' },
      { key: 'export', label: 'Export', icon: 'pi-download',   description: 'Download a report as PDF (interest summary, loan certificate, NPA register, balance confirmation).' },
    ],
  },
  {
    key: 'system-jobs', label: 'System Jobs', group: 'Analytics & Audit',
    actions: [
      { key: 'read',   label: 'View',   icon: 'pi-eye',         description: "View a bank's interest-crediting / deposit-renewal job schedules and run history." },
      { key: 'create', label: 'Run Now', icon: 'pi-play',       description: "Manually trigger a bank's interest-crediting or deposit-renewal job right now, outside its schedule." },
      { key: 'update', label: 'Schedule', icon: 'pi-pencil',    description: 'Set, reschedule, pause, or resume a job schedule.' },
      { key: 'delete', label: 'Cancel',  icon: 'pi-trash',      description: "Cancel a bank's job schedule entirely." },
    ],
  },
  {
    key: 'system-logs', label: 'System Logs', group: 'Analytics & Audit',
    actions: [
      { key: 'read',   label: 'View',   icon: 'pi-eye',    description: 'View system logs in scope: a branch sees only its own, a bank its own and its branches, the platform everything.' },
      { key: 'update', label: 'Work on', icon: 'pi-check', description: 'Platform team only: assign entries, change their status, add notes, close repeats, and choose what is recorded.' },
    ],
  },
  {
    key: 'system-maintenance', label: 'System (office server)', group: 'Analytics & Audit',
    actions: [
      { key: 'read',   label: 'View',   icon: 'pi-eye',      description: 'View the licence, updates, backups and download the support file (office-server installations).' },
      { key: 'update', label: 'Manage', icon: 'pi-cog',      description: 'Install a licence file, upload and install updates, start a backup, resend waiting messages.' },
    ],
  },
  {
    key: 'platform-customers', label: 'Customers & Office Servers', group: 'Analytics & Audit',
    actions: [
      { key: 'read',   label: 'View',   icon: 'pi-eye', description: 'Platform only: customer analytics (cloud vs office server), bank admins, office servers, licences and releases.' },
      { key: 'update', label: 'Manage', icon: 'pi-cog', description: 'Platform only: issue office-server licences and publish or withdraw releases.' },
    ],
  },
  {
    key: 'record-locks', label: 'Record Locks', group: 'Analytics & Audit',
    actions: [
      { key: 'read',   label: 'View',   icon: 'pi-eye',          description: 'View every record currently locked for editing in scope, and whether each is stale.' },
      { key: 'update', label: 'Force-Release', icon: 'pi-lock-open', description: 'Force-release a stale lock so someone else can resume editing.' },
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
// dedicated sidebar entry (see layout.component.ts's allMenuItems). Every
// nav item is controlled from here now, 'dashboard' included — a role CAN
// uncheck its own landing page if that's genuinely what's wanted. The one
// remaining special case is purely a data-migration safety net, not a
// permission exception: 'dashboard' didn't exist as a key until this was
// added, so it can never appear in a role saved before today — buildMenu()
// and both editors' initForm() treat an ABSENT 'dashboard' key as checked
// (unlike every other key here, which defaults to unchecked once a role has
// any nav customization at all — see feedback_nav_toggle_vs_data_permission_
// fallback), so no already-configured role loses its landing page just
// because this key is new to its saved JSON. Checking
// 'subscription-plans'/'feature-access' below only affects a role's own
// sidebar convenience — the backend still asserts TenantScope.isPlatformUser()
// regardless of this flag for anyone but the fixed Platform Owner template,
// same as 'billing-overview' (nav-toggle only; no distinct backend
// permission exists for it — real enforcement rides on 'banks':'read' plus
// an in-handler platform-only check on that endpoint).
export const NAVIGATION_RESOURCES: NavResourceDef[] = [
  { key: 'dashboard',             label: 'Dashboard',                     order: 5 },
  { key: 'customers',            label: 'Customers',                     order: 10 },
  { key: 'loans',                label: 'Loans / My Tasks',               order: 20 },
  { key: 'accounting',           label: 'Accounting',                    order: 30 },
  { key: 'general-ledger',       label: 'General Ledger',                order: 35 },
  { key: 'gl-catalogue',         label: 'GL Catalogue (shared chart)',   order: 37 },
  { key: 'investments',          label: 'Investments',                   order: 36 },
  { key: 'tickets',               label: 'Support Tickets',              order: 40 },
  { key: 'users',                label: 'Manage Users',                  order: 50 },
  { key: 'loan-approval-limits', label: 'Loan Approval Limits',          order: 60 },
  { key: 'billing',               label: 'Billing / Subscription',       order: 70 },
  { key: 'branches',              label: 'Branches (cross-bank list)',   order: 80 },
  { key: 'banks',                 label: 'Manage Bank Products',         order: 90 },
  { key: 'bank-management',       label: 'Banks (multi-tenant list)',    order: 100 },
  { key: 'bank-profile',          label: 'Bank Profile (own bank)',      order: 110 },
  { key: 'promotions',            label: 'Offers',                      order: 120 },
  { key: 'number-ranges',         label: 'Number Ranges',                order: 130 },
  { key: 'geography',             label: 'Geography',                   order: 140 },
  { key: 'document-templates',    label: 'Forms & Reports',             order: 145 },
  { key: 'message-templates',     label: 'Communication (email, SMS & WhatsApp)',       order: 146 },
  { key: 'currencies',            label: 'Currencies',                  order: 150 },
  { key: 'master-data',           label: 'Document Types',              order: 160 },
  { key: 'custom-fields',         label: 'Custom Fields',                order: 170 },
  { key: 'roles',                 label: 'Roles',                       order: 180 },
  { key: 'global-settings',       label: 'Platform Settings',           order: 200 },
  { key: 'system-jobs',           label: 'System Jobs',                 order: 210 },
  { key: 'system-logs',           label: 'System Logs',                 order: 220 },
  { key: 'record-locks',          label: 'Record Locks',                order: 230 },
  { key: 'system-maintenance',    label: 'System (office server)',      order: 235 },
  { key: 'platform-customers',    label: 'Customers & Office Servers',  order: 236 },
  { key: 'reports',               label: 'Reports',                     order: 240 },
  { key: 'messages',              label: 'System Messages',             order: 250 },
  { key: 'support-access',        label: 'Support Access / My Requests', order: 260 },
  { key: 'billing-overview',      label: 'Billing Overview',            order: 270 },
  { key: 'subscription-plans',    label: 'Subscription Plans',          order: 280 },
  { key: 'feature-access',        label: 'Feature Access',              order: 290 },
];

// Mirrors the API's PLATFORM_RESTRICTED_RESOURCES
// (api/src/common/constants/platform-restricted-resources.const.ts) exactly —
// resources a platform-identity role (Platform Owner/Support — see
// 'hierarchy'/'platformIdentity' above) can NEVER reach on a specific bank via
// standing permission, no matter what this matrix says, because that role can
// edit its own template at will (roles:grantAny). The only way through is an
// active SupportAccessGrant naming the resource for that bank. Purely a
// display concern here — PermissionMatrixComponent uses this to explain a
// checked-but-still-gated box instead of leaving it looking like a bug; the
// real enforcement lives entirely on the backend (PermissionsGuard +
// TenantScope.assertPlatformResourceGrant()) and doesn't read this constant.
export const PLATFORM_RESTRICTED_RESOURCE_KEYS = new Set([
  'customers', 'accounting', 'loans', 'reports', 'bank-products',
  'loan-approval-limits', 'chat', 'branches', 'number-ranges',
  'users', 'roles', 'account-products',
]);
