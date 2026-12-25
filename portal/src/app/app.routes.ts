import { Routes, Router } from '@angular/router';
import { inject } from '@angular/core';
import { AuthService } from './features/auth/auth.service';
import { LayoutComponent } from './layout/main-layout/main-layout.component';
import { authGuard } from './core/guards/auth.guard';
import { guestGuard } from './core/guards/guest.guard';
import { forcePasswordChangeGuard } from './core/guards/force-password-change.guard';
import { permissionGuard } from './core/guards/permission.guard';
import { branchGuard } from './core/guards/branch.guard';
import { notBranchScopedGuard } from './core/guards/not-branch-scoped.guard';
import { platformOnlyGuard } from './core/guards/platform-only.guard';
import { branchDashboardRedirectGuard } from './core/guards/branch-dashboard-redirect.guard';
import { confirmDashboardLeaveGuard } from './core/guards/confirm-dashboard-leave.guard';

export const routes: Routes = [
  // ─── Public (guest-only) ──────────────────────────────────────────────────
  {
    path: 'login',
    loadComponent: () => import('./features/auth/login/login.component').then(m => m.LoginComponent),
    canActivate: [guestGuard],
  },

  // Reached via the one-time link a brand-new account is emailed/texted
  // (see UsersService.deliverNewAccountCredentials()) — no session exists
  // yet, same guest-only shape as /login above.
  {
    path: 'set-password',
    loadComponent: () => import('./features/auth/set-password/set-password.component').then(m => m.SetPasswordComponent),
    canActivate: [guestGuard],
  },

  // Standalone (no app shell) — reachable any time the user is logged in,
  // whether they were forced here (mustChangePassword) or navigated here
  // voluntarily. Deliberately NOT nested under LayoutComponent below: a
  // user who still must set their own password shouldn't see the full
  // sidebar/nav for pages forcePasswordChangeGuard is about to bounce them
  // right back out of.
  {
    path: 'change-password',
    loadComponent: () => import('./features/auth/change-password/change-password.component').then(m => m.ChangePasswordComponent),
    canActivate: [authGuard],
  },

  // ─── Protected (auth required) ───────────────────────────────────────────
  {
    path: '',
    component: LayoutComponent,
    canActivate: [authGuard, forcePasswordChangeGuard],
    children: [
      { path: '', redirectTo: 'dashboard', pathMatch: 'full' },

      // Dashboard — bank/platform-tier overview. Branch-scoped users are
      // redirected to their own Home (/branch/dashboard) before the
      // permission check even runs, so this route/component only ever
      // needs to handle the Bank Admin / Platform Owner view.
      {
        path: 'dashboard',
        loadComponent: () => import('./features/dashboard/dashboard.component').then(m => m.DashboardComponent),
        canActivate: [branchDashboardRedirectGuard, permissionGuard],
        canDeactivate: [confirmDashboardLeaveGuard],
        data: { resource: 'dashboard' },
      },

      // Profile
      {
        path: 'profile',
        loadComponent: () => import('./features/profile/profile.component').then(m => m.ProfileComponent),
      },

      // About — company/product info, "how it works", leadership, support
      // contact. Deliberately no `resource`/permission gate: every
      // authenticated role sees this, same as Profile above.
      {
        path: 'about',
        loadComponent: () => import('./features/about/about.component').then(m => m.AboutComponent),
      },

      // Help — articles for every role (each sees only its audience); editing
      // is checked by the API's help-articles permission.
      {
        path: 'help',
        loadComponent: () => import('./features/help/help.component').then(m => m.HelpComponent),
      },

      // Notifications — a personal inbox every authenticated user has,
      // same "no extra route guard" treatment as /profile above.
      {
        path: 'notifications',
        loadComponent: () => import('./features/notifications/notifications.component').then(m => m.NotificationsComponent),
      },

      // My Tasks — an approver's loan queue (visible to any user with loans:read,
      // both branch- and bank-scoped; the backend further restricts approve/reject
      // to whoever's actually a configured approver for that loan's branch).
      {
        path: 'my-tasks',
        loadComponent: () => import('./features/my-tasks/my-tasks.component').then(m => m.MyTasksComponent),
        canActivate: [permissionGuard],
        data: { resource: 'loans', anyOf: ['loans', 'customers', 'general-ledger'] },
      },

      // ─── SUPPORT TICKETS ──────────────────────────────────────────────────
      // Bank/branch-level tenants raise tickets to the platform team here;
      // Platform Owner sees every bank's queue on the exact same route (the
      // component branches its own view by isPlatformViewer, same pattern as
      // the other global-* list pages).
      {
        path: 'tickets',
        loadComponent: () => import('./features/tickets/tickets-list.component').then(m => m.TicketsListComponent),
        canActivate: [permissionGuard],
        data: { resource: 'tickets' },
      },
      // ─── REPORTS (Tax/CA/compliance) ────────────────────────────────────
      // Bank Admin (own bank) and Branch Manager (own branch) only, per the
      // `reports` permission key — reachable at both scopes on this one
      // route (no notBranchScopedGuard), the actual scoping happens
      // server-side via ReportsService.resolveScope().
      {
        path: 'reports',
        loadComponent: () => import('./features/reports/reports.component').then(m => m.ReportsComponent),
        canActivate: [permissionGuard],
        data: { resource: 'reports' },
      },
      {
        path: 'tickets/:id',
        loadComponent: () => import('./features/tickets/ticket-detail.component').then(m => m.TicketDetailComponent),
        canActivate: [permissionGuard],
        data: { resource: 'tickets' },
      },

      // Access denied — shown when permissionGuard blocks a route
      {
        path: 'unauthorized',
        loadComponent: () => import('./features/unauthorized/unauthorized.component').then(m => m.UnauthorizedComponent),
      },

      // ─── BRANCH STAFF / MANAGER PANEL (PBAC-gated, no hardcoded roles) ────
      // "How was this figure made?" - every dashboard tile opens here, for
      // branch and bank users alike (the API scopes it to what they may see).
      {
        path: 'figures/:key',
        loadComponent: () => import('./features/dashboard/figure-breakdown/figure-breakdown.component').then(m => m.FigureBreakdownComponent),
        canActivate: [authGuard, permissionGuard],
        data: { resource: 'dashboard' },
      },
      {
        path: 'branch/dashboard',
        loadComponent: () => import('./features/branch/branch-dashboard/branch-dashboard.component').then(m => m.BranchDashboardComponent),
        canActivate: [authGuard, branchGuard],
        canDeactivate: [confirmDashboardLeaveGuard],
      },
      {
        path: 'branch/customers',
        loadComponent: () => import('./features/branch/branch-customers/branch-customers.component').then(m => m.BranchCustomersComponent),
        canActivate: [authGuard, permissionGuard],
        data: { resource: 'customers' },
      },
      {
        path: 'branch/customers/:customerId',
        loadComponent: () => import('./features/admin/banks/branch-detail/customer-detail/customer-detail.component').then(m => m.CustomerDetailComponent),
        canActivate: [authGuard, permissionGuard],
        data: { resource: 'customers' },
      },
      {
        path: 'branch/accounts',
        loadComponent: () => import('./features/branch/branch-accounts/branch-accounts.component').then(m => m.BranchAccountsComponent),
        canActivate: [authGuard, permissionGuard],
        data: { resource: 'accounting' },
      },
      {
        path: 'branch/accounts/:accountId',
        loadComponent: () => import('./features/branch/account-detail/account-detail.component').then(m => m.AccountDetailComponent),
        canActivate: [authGuard, permissionGuard],
        data: { resource: 'accounting' },
      },
      // The society's own books. One route with tabs rather than six, because
      // in the legacy system every one of these statements lives under a
      // single Accounts > Reports menu and staff move between them constantly.
      {
        path: 'ledger',
        loadComponent: () => import('./features/ledger/ledger.component').then(m => m.LedgerComponent),
        canActivate: [authGuard, permissionGuard],
        data: { resource: 'general-ledger' },
      },
      {
        path: 'investments',
        loadComponent: () => import('./features/investments/investments.component').then(m => m.InvestmentsComponent),
        canActivate: [authGuard, permissionGuard],
        data: { resource: 'investments' },
      },
      {
        path: 'branch/transactions',
        loadComponent: () => import('./features/branch/branch-transactions/branch-transactions.component').then(m => m.BranchTransactionsComponent),
        canActivate: [authGuard, permissionGuard],
        data: { resource: 'accounting' },
      },
      {
        path: 'branch/staff',
        loadComponent: () => import('./features/admin/banks/branch-detail/tabs/branch-users/branch-users.component').then(m => m.BranchUsersComponent),
        canActivate: [authGuard, permissionGuard],
        data: { resource: 'users' },
      },
      {
        path: 'branch/loan-approvals',
        loadComponent: () => import('./features/branch/branch-loan-approval-limits/branch-loan-approval-limits.component').then(m => m.BranchLoanApprovalLimitsComponent),
        canActivate: [authGuard, permissionGuard],
        data: { resource: 'loan-approval-limits' },
      },
      // Billing transparency for branch-scoped staff — the bank-wide
      // Subscription tab lives on /banks/:id (blocked for them by
      // notBranchScopedGuard, and they have no "Banks" nav item at all), so
      // this reuses that exact same component fed their own bankId instead.
      {
        path: 'branch/subscription',
        loadComponent: () => import('./features/branch/branch-subscription/branch-subscription.component').then(m => m.BranchSubscriptionComponent),
        canActivate: [authGuard, permissionGuard],
        data: { resource: 'billing' },
      },
      // "Who do I work for" — combined bank (always read-only) + branch
      // (Branch Manager can edit, Staff read-only) profile in one page, same
      // "reuse the existing tab component" pattern as branch/subscription
      // above. Gated on 'branches' since both branch-scoped roles hold at
      // least read on it (Staff READ_ONLY, Branch Manager read+update).
      {
        path: 'branch/profile',
        loadComponent: () => import('./features/branch/branch-profile/branch-profile.component').then(m => m.BranchProfileComponent),
        canActivate: [authGuard, permissionGuard],
        data: { resource: 'branches' },
      },

      // ─── BANKS ────────────────────────────────────────────────────────────
      {
        path: 'banks',
        loadComponent: () => import('./features/admin/banks/banks.component').then(m => m.BanksComponent),
        canActivate: [permissionGuard, notBranchScopedGuard],
        data: { resource: 'banks' },
      },
      {
        path: 'banks/:id',
        loadComponent: () => import('./features/admin/banks/bank-detail/bank-detail.component').then(m => m.BankDetailComponent),
        canActivate: [permissionGuard, notBranchScopedGuard],
        data: { resource: 'banks' },
      },
      // Bank Admin's own-bank shortcuts — same BankDetailComponent as
      // banks/:id, reached with no route id (it falls back to the caller's
      // own bankId) and its tab strip restricted to a single tab via
      // `restrictTabs`, so it reads as a dedicated page rather than the
      // multi-tab tenant-management view. Lets a Bank Admin reach their own
      // General Info / Subscription without going through the "Banks" list,
      // which for them only ever contains one row anyway.
      {
        path: 'bank/profile',
        loadComponent: () => import('./features/admin/banks/bank-detail/bank-detail.component').then(m => m.BankDetailComponent),
        canActivate: [permissionGuard, notBranchScopedGuard],
        data: { resource: 'banks', restrictTabs: ['general'] },
      },
      {
        path: 'bank/subscription',
        loadComponent: () => import('./features/admin/banks/bank-detail/bank-detail.component').then(m => m.BankDetailComponent),
        canActivate: [permissionGuard, notBranchScopedGuard],
        data: { resource: 'billing', restrictTabs: ['subscription'] },
      },
      // Platform-wide billing rollup across every bank — Platform Owner/Support
      // only (platformOnlyGuard), distinct from the Bank Admin "own bank"
      // shortcut above.
      {
        path: 'platform-payments',
        loadComponent: () => import('./features/admin/payments/platform-payments.component').then(m => m.PlatformPaymentsComponent),
        canActivate: [permissionGuard, platformOnlyGuard],
        data: { resource: 'platform-billing' },
      },
      {
        path: 'billing-overview',
        loadComponent: () => import('./features/admin/billing-overview/billing-overview.component').then(m => m.BillingOverviewComponent),
        canActivate: [permissionGuard, platformOnlyGuard],
        data: { resource: 'platform-billing' },
      },

      // ─── BRANCHES ─────────────────────────────────────────────────────────
      {
        path: 'banks/:bankId/branches/:branchId',
        loadComponent: () => import('./features/admin/banks/branch-detail/branch-detail.component').then(m => m.BranchDetailComponent),
        canActivate: [permissionGuard, notBranchScopedGuard],
        data: { resource: 'branches' },
      },

      // ─── USERS / STAFF ────────────────────────────────────────────────────
      {
        path: 'banks/:bankId/users/:userId',
        loadComponent: () => import('./features/admin/banks/user-detail/user-detail.component').then(m => m.UserDetailComponent),
        canActivate: [permissionGuard, notBranchScopedGuard],
        data: { resource: 'users' },
      },
      {
        path: 'banks/:bankId/branches/:branchId/staff/:userId',
        loadComponent: () => import('./features/admin/banks/user-detail/user-detail.component').then(m => m.UserDetailComponent),
        canActivate: [permissionGuard],
        data: { resource: 'users' },
      },

      // ─── LOAN PRODUCTS ────────────────────────────────────────────────────
      {
        path: 'banks/:bankId/loans/:loanId',
        loadComponent: () => import('./features/admin/banks/loan-detail/loan-detail.component').then(m => m.LoanDetailComponent),
        canActivate: [permissionGuard, notBranchScopedGuard],
        data: { resource: 'bank-products' },
      },

      // ─── CUSTOMERS ────────────────────────────────────────────────────────
      // Branch-scoped users reach a customer via /branch/customers/:customerId instead.
      {
        path: 'banks/:bankId/branches/:branchId/customers/:customerId',
        loadComponent: () => import('./features/admin/banks/branch-detail/customer-detail/customer-detail.component').then(m => m.CustomerDetailComponent),
        canActivate: [permissionGuard, notBranchScopedGuard],
        data: { resource: 'customers' },
      },
      // Admin-path twin of /branch/accounts/:accountId — same AccountDetailComponent,
      // reached by a Bank Admin/Platform Owner drilling into a specific branch rather
      // than a branch-scoped viewer's own self-service accounts list.
      {
        path: 'banks/:bankId/branches/:branchId/accounts/:accountId',
        loadComponent: () => import('./features/branch/account-detail/account-detail.component').then(m => m.AccountDetailComponent),
        canActivate: [permissionGuard, notBranchScopedGuard],
        data: { resource: 'accounting' },
      },

      // ─── MANAGE USERS (global — scoped by JWT automatically) ─────────────
      {
        path: 'users',
        loadComponent: () => import('./features/manage-users/manage-users.component').then(m => m.ManageUsersComponent),
        canActivate: [permissionGuard],
        data: { resource: 'users' },
      },
      // System user detail (platform owner / no bank context)
      {
        path: 'users/:userId',
        loadComponent: () => import('./features/admin/banks/user-detail/user-detail.component').then(m => m.UserDetailComponent),
        canActivate: [permissionGuard],
        data: { resource: 'users' },
      },

      // ─── CROSS-BANK CUSTOMERS / ACCOUNTING (platform: every bank, read-only;
      // bank admin: their own bank across every branch) — a branch-scoped
      // viewer never reaches these (blocked by notBranchScopedGuard here and
      // refused server-side too), they use /branch/customers and
      // /branch/accounts + /branch/transactions instead. ──────────────────
      {
        path: 'branches',
        loadComponent: () => import('./features/global-branches/global-branches.component').then(m => m.GlobalBranchesComponent),
        canActivate: [permissionGuard, notBranchScopedGuard],
        data: { resource: 'branches' },
      },
      {
        path: 'customers',
        loadComponent: () => import('./features/global-customers/global-customers.component').then(m => m.GlobalCustomersComponent),
        canActivate: [permissionGuard, notBranchScopedGuard],
        data: { resource: 'customers' },
      },
      {
        path: 'accounting',
        loadComponent: () => import('./features/global-accounting/global-accounting.component').then(m => m.GlobalAccountingComponent),
        canActivate: [permissionGuard, notBranchScopedGuard],
        data: { resource: 'accounting' },
      },
      {
        path: 'loans',
        loadComponent: () => import('./features/global-loans/global-loans.component').then(m => m.GlobalLoansComponent),
        canActivate: [permissionGuard, notBranchScopedGuard],
        data: { resource: 'loans' },
      },
      // Detail page is deliberately NOT notBranchScopedGuard-gated — the
      // backend (MakerCheckerService.getLoanDetail(), via GET
      // /maker-checker/:id) already enforces real row-level isolation for a
      // branch-scoped caller (403s on any loan outside their own branch),
      // so this is safe to share between the bank-wide list (/loans) and
      // the branch-scoped list (/branch/loans) below — both just navigate
      // here with a loanId.
      {
        path: 'loans/:loanId',
        loadComponent: () => import('./features/loan-application-detail/loan-application-detail.component').then(m => m.LoanApplicationDetailComponent),
        canActivate: [permissionGuard],
        data: { resource: 'loans' },
      },
      // Branch-scoped "Manage Loans" — same GlobalLoansComponent, which
      // detects the caller's own branchId and swaps to the branch-nested
      // GET /banks/:bankId/branches/:branchId/loans endpoint instead of the
      // bank-wide /loans one (see BranchLoansController on the backend).
      {
        path: 'branch/loans',
        loadComponent: () => import('./features/global-loans/global-loans.component').then(m => m.GlobalLoansComponent),
        canActivate: [authGuard, permissionGuard],
        data: { resource: 'loans' },
      },

      // ─── ROLES ────────────────────────────────────────────────────────────
      {
        path: 'banks/:bankId/roles/:roleId',
        loadComponent: () => import('./features/admin/banks/role-detail/role-detail.component').then(m => m.RoleDetailComponent),
        canActivate: [permissionGuard],
        data: { resource: 'roles' },
      },
      // Roles list: anyone with Roles → View (platform, head office or branch;
      // the API shows each only what they may see).
      {
        path: 'roles',
        loadComponent: () => import('./features/admin/roles/roles.component').then(m => m.RolesComponent),
        canActivate: [permissionGuard],
        data: { resource: 'roles' },
      },
      // Global role detail (for system roles without bankId)
      {
        path: 'roles/:roleId',
        loadComponent: () => import('./features/admin/banks/role-detail/role-detail.component').then(m => m.RoleDetailComponent),
        canActivate: [permissionGuard],
        data: { resource: 'roles' },
      },

      // ─── NUMBER RANGES ────────────────────────────────────────────────────
      // Self-service page for a bank-scoped user — same component the Bank
      // Detail "Number Ranges" tab uses, pre-scoped to their own bank.
      {
        path: 'number-ranges',
        loadComponent: () => import('./features/manage-number-ranges/manage-number-ranges.component').then(m => m.ManageNumberRangesComponent),
        canActivate: [permissionGuard],
        data: { resource: 'number-ranges' },
      },

      // ─── ACCOUNT PRODUCTS ─────────────────────────────────────────────────
      // Global "Manage Bank Products" (platform templates + every bank's own products)
      {
        path: 'account-products',
        loadComponent: () => import('./features/manage-bank-products/manage-bank-products.component').then(m => m.ManageBankProductsComponent),
        canActivate: [permissionGuard, notBranchScopedGuard],
        data: { resource: 'account-products' },
      },
      {
        path: 'banks/:bankId/account-products/:productId',
        loadComponent: () => import('./features/admin/banks/account-product-detail/account-product-detail.component').then(m => m.AccountProductDetailComponent),
        canActivate: [permissionGuard, notBranchScopedGuard],
        data: { resource: 'account-products' },
      },
      {
        path: 'account-products/:productId',
        loadComponent: () => import('./features/admin/banks/account-product-detail/account-product-detail.component').then(m => m.AccountProductDetailComponent),
        canActivate: [permissionGuard, notBranchScopedGuard],
        data: { resource: 'account-products' },
      },

      // ─── MASTER DATA ──────────────────────────────────────────────────────
      {
        path: 'master-data',
        loadComponent: () => import('./features/admin/master-data/master-data.component').then(m => m.MasterDataComponent),
        canActivate: [permissionGuard],
        data: { resource: 'master-data' },
      },
      {
        path: 'reference-data',
        loadComponent: () => import('./features/admin/reference-data/reference-data.component').then(m => m.ReferenceDataComponent),
        canActivate: [permissionGuard],
        data: { resource: 'master-data' },
      },
      {
        // The shared chart of accounts every society inherits. Its own
        // resource, not 'general-ledger' -- that one is platform-restricted
        // because a bank's books must be unreachable from the platform tier.
        path: 'gl-catalogue',
        loadComponent: () => import('./features/admin/gl-catalogue/gl-catalogue.component').then(m => m.GlCatalogueComponent),
        canActivate: [permissionGuard],
        data: { resource: 'gl-catalogue' },
      },
      {
        path: 'system-messages',
        loadComponent: () => import('./features/admin/system-messages/system-messages.component').then(m => m.SystemMessagesComponent),
        canActivate: [permissionGuard],
        data: { resource: 'messages' },
      },
      // ─── FORMS & REPORTS ──────────────────────────────────────────────────
      // Standard forms (platform) and each bank's own forms; the designer.
      {
        path: 'document-templates',
        loadComponent: () => import('./features/document-templates/document-templates.component').then(m => m.DocumentTemplatesComponent),
        canActivate: [permissionGuard],
        data: { resource: 'document-templates' },
      },
      {
        path: 'document-templates/:id',
        loadComponent: () => import('./features/document-templates/designer/document-designer.component').then(m => m.DocumentDesignerComponent),
        canActivate: [permissionGuard],
        data: { resource: 'document-templates' },
      },
      // ─── MESSAGES (email / SMS / WhatsApp) ───────────────────────────────
      {
        path: 'message-templates',
        loadComponent: () => import('./features/message-templates/message-templates.component').then(m => m.MessageTemplatesComponent),
        canActivate: [permissionGuard],
        data: { resource: 'message-templates' },
      },
      {
        path: 'message-templates/:id',
        loadComponent: () => import('./features/message-templates/editor/message-template-editor.component').then(m => m.MessageTemplateEditorComponent),
        canActivate: [permissionGuard],
        data: { resource: 'message-templates' },
      },
      {
        path: 'geography',
        loadComponent: () => import('./features/admin/geography/geography.component').then(m => m.GeographyComponent),
        canActivate: [permissionGuard],
        data: { resource: 'geography' },
      },

      // ─── CURRENCIES ───────────────────────────────────────────────────────
      {
        path: 'currencies',
        loadComponent: () => import('./features/admin/currencies/currencies.component').then(m => m.CurrenciesComponent),
        canActivate: [permissionGuard],
        data: { resource: 'currencies' },
      },

      // ─── SUBSCRIPTION PLANS (platform billing catalog) ───────────────────
      {
        path: 'subscription-plans',
        loadComponent: () => import('./features/admin/subscription-plans/subscription-plans.component').then(m => m.SubscriptionPlansComponent),
        canActivate: [permissionGuard],
        data: { resource: 'subscription-plans' },
      },
      // ─── PROMOTIONS (platform discount/offer catalog) ────────────────────
      {
        path: 'promotions',
        loadComponent: () => import('./features/admin/promotions/promotions.component').then(m => m.PromotionsComponent),
        canActivate: [permissionGuard],
        data: { resource: 'promotions' },
      },
      // ─── FEATURE ACCESS (per-bank feature exclusion) ─────────────────────
      {
        path: 'feature-access',
        loadComponent: () => import('./features/admin/feature-access/feature-access.component').then(m => m.FeatureAccessComponent),
        canActivate: [permissionGuard],
        data: { resource: 'feature-access' },
      },
      // ─── SYSTEM JOBS (background automation — L1/Platform Owner only) ──────
      {
        path: 'system-jobs',
        loadComponent: () => import('./features/admin/system-jobs/system-jobs.component').then(m => m.SystemJobsComponent),
        canActivate: [permissionGuard],
        data: { resource: 'system-jobs' },
      },
      {
        path: 'system-jobs/interest-crediting',
        loadComponent: () => import('./features/admin/system-jobs/interest-crediting-runs/interest-crediting-runs.component').then(m => m.InterestCreditingRunsComponent),
        canActivate: [permissionGuard],
        data: { resource: 'system-jobs' },
      },
      {
        path: 'system-jobs/deposit-renewal',
        loadComponent: () => import('./features/admin/system-jobs/deposit-renewal-runs/deposit-renewal-runs.component').then(m => m.DepositRenewalRunsComponent),
        canActivate: [permissionGuard],
        data: { resource: 'system-jobs' },
      },
      {
        path: 'system-jobs/billing-reminders',
        loadComponent: () => import('./features/admin/system-jobs/billing-reminder-runs/billing-reminder-runs.component').then(m => m.BillingReminderRunsComponent),
        canActivate: [permissionGuard],
        data: { resource: 'system-jobs' },
      },
      {
        path: 'system-jobs/loan-reminders',
        loadComponent: () => import('./features/admin/system-jobs/loan-reminder-runs/loan-reminder-runs.component').then(m => m.LoanReminderRunsComponent),
        canActivate: [permissionGuard],
        data: { resource: 'system-jobs' },
      },
      // ─── SYSTEM LOGS (error/incident visibility — L1/L2/L3) ─────────────
      {
        path: 'system-logs',
        loadComponent: () => import('./features/admin/system-logs/system-logs.component').then(m => m.SystemLogsComponent),
        canActivate: [permissionGuard],
        data: { resource: 'system-logs' },
      },

      // ─── SYSTEM (office servers: licence, updates, backups, support file) ──
      {
        path: 'system',
        loadComponent: () => import('./features/admin/system/system.component').then(m => m.SystemComponent),
        canActivate: [permissionGuard],
        data: { resource: 'system-maintenance' },
      },

      // ─── RECORD LOCKS (self-service stuck-lock recovery — L1/L2/L3) ────
      {
        path: 'record-locks',
        loadComponent: () => import('./features/admin/record-locks/record-locks.component').then(m => m.RecordLocksComponent),
        canActivate: [permissionGuard],
        data: { resource: 'record-locks' },
      },

      // ─── CUSTOM FIELDS ────────────────────────────────────────────────────
      {
        path: 'custom-fields',
        loadComponent: () => import('./features/admin/custom-fields/custom-fields.component').then(m => m.CustomFieldsComponent),
        canActivate: [permissionGuard],
        data: { resource: 'custom-fields' },
      },

      // ─── PLATFORM SETTINGS ────────────────────────────────────────────────
      // Platform-Owner-only feature toggles (currently: staff chat). Gated on
      // 'global-settings', a permission only the PLATFORM_OWNER system role has.
      {
        path: 'platform-settings',
        loadComponent: () => import('./features/admin/platform-settings/platform-settings.component').then(m => m.PlatformSettingsComponent),
        canActivate: [permissionGuard],
        data: { resource: 'global-settings' },
      },

      {
        path: 'office-servers',
        loadComponent: () => import('./features/admin/office-servers/office-servers.component').then(m => m.OfficeServersComponent),
        canActivate: [permissionGuard],
        data: { resource: 'platform-customers' },
      },
      // The former Support Team page: support staff are platform users, so
      // they live in Manage Users. Old links open it filtered to them.
      { path: 'support-team', redirectTo: '/users?role=SUPPORT', pathMatch: 'full' },

      // ─── SUPPORT ACCESS (break-glass request/approve, replaces the old
      // bank-detail "Support Access" tab) ─────────────────────────────────
      // Platform-only: the requester's own history across every bank/branch.
      // Opening a NEW request is a modal launched from this page
      // (RequestSupportAccessComponent), not a separate route.
      {
        path: 'support-access/mine',
        loadComponent: () => import('./features/support-access/my-support-access-requests/my-support-access-requests.component').then(m => m.MySupportAccessRequestsComponent),
        // Bank and branch users never raise these; a typed address lands
        // them on their own approval list instead of the platform page.
        canActivate: [permissionGuard, () => inject(AuthService).getUserProfile()?.bankId ? inject(Router).createUrlTree(['/support-access/queue']) : true],
        data: { resource: 'support-access' },
      },
      // Bank Admin's / Branch Manager's own approval queue — one shared
      // route, scope resolved from the logged-in viewer (see
      // SupportAccessQueueComponent's doc comment), matching the bank/
      // branch billing shortcuts' no-route-param convention.
      {
        path: 'support-access/queue',
        loadComponent: () => import('./features/support-access/support-access-queue/support-access-queue.component').then(m => m.SupportAccessQueueComponent),
        canActivate: [permissionGuard],
        data: { resource: 'support-access' },
      },
    ],
  },

  // Catch-all
  { path: '**', redirectTo: '' },
];
