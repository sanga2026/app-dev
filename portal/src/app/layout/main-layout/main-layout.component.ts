import { Component, inject, OnInit, OnDestroy, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule, Router, NavigationEnd } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { HeaderComponent } from '../../layout/header/header.component';
import { ChatWidgetComponent } from '../../shared/components/chat-widget/chat-widget.component';
import { LoginApprovalModalComponent } from '../../shared/components/login-approval-modal/login-approval-modal.component';
import { AuthService } from '../../features/auth/auth.service';
import { Subject, takeUntil, filter } from 'rxjs';

interface NavItem {
  label: string; route: string; icon: string;
  resource?: string; action?: string; group?: string;
  branchOnly?: boolean; noBranch?: boolean;
  // Bank Admin's own-bank convenience shortcuts (reuse BankDetailComponent
  // with an implicit bankId from the logged-in user, no :id route param).
  // A platform-tier viewer (Super Admin/Support) has no "own bank" — landing
  // here leaves BankDetailComponent's bankId resolution empty and the page
  // renders completely blank. They already have the correct multi-tenant
  // path (Banks list -> a specific bank -> its own tabs), so hide these.
  bankOnly?: boolean;
  // The inverse: a platform-wide rollup page (e.g. Billing Overview across
  // every bank) that only makes sense for a viewer with NO "own bank" —
  // hidden for Bank Admin/Branch Manager/Staff, who already see their own
  // bank's figures via the bankOnly shortcuts above.
  platformOnly?: boolean;
  // My Tasks is an approval inbox — a branch user with no approval authority
  // (e.g. plain Branch Staff who isn't a loan/KYC approver) never has
  // anything routed to them there; it's always empty and just clutters their
  // sidebar. They still track their own submitted loans fully via Manage
  // Loans -> loan detail (which already shows who it's pending with), so
  // nothing is lost by hiding this for non-approvers.
  requiresApprover?: boolean;
}

@Component({
  selector: 'app-layout', standalone: true,
  imports: [CommonModule, RouterModule, TranslateModule, HeaderComponent, ChatWidgetComponent, LoginApprovalModalComponent],
  templateUrl: './main-layout.component.html',
})
export class LayoutComponent implements OnInit, OnDestroy {
  private authService = inject(AuthService);
  private cdr = inject(ChangeDetectorRef);
  private router = inject(Router);
  private destroy$ = new Subject<void>();

  isSidebarCollapsed = false;
  // Off-canvas drawer state below the `md` breakpoint — separate from
  // isSidebarCollapsed (a persisted desktop preference for the narrow/wide
  // rail); on mobile the sidebar is either a full-width overlay or fully
  // hidden, never a collapsed icon rail.
  isMobileMenuOpen = false;
  isDarkMode = false;
  currentLayout = 'compact';
  filteredMenuItems: NavItem[] = [];

  // A page reached BY WAY OF another section (e.g. a customer/loan detail
  // page opened from My Tasks' reading pane, or a customer opened from a
  // loan detail page) carries `?from=<route>` even though its own URL lives
  // under a different section (Banks, Loans, etc.) — this keeps the sidebar
  // highlighting wherever the user actually navigated from instead of
  // jumping to whatever section that URL is normally filed under. `my-tasks`
  // is a legacy shorthand for `/my-tasks` kept for backward compatibility
  // with existing links that already send it.
  private currentUrl = '';
  private fromRoute: string | null = null;

  // Shorthand codes a list page can pass as `?from=` when navigating into a
  // detail route that lives outside its own path (e.g. /loans/:id is shared
  // by both the bank-wide /loans list and the branch-scoped /branch/loans
  // one — see app.routes.ts) — otherwise isItemActive()'s prefix match has
  // no way to know which list nav item the detail page "belongs to".
  private static readonly FROM_SHORTHAND: Record<string, string> = {
    'my-tasks': '/my-tasks',
    'loans': '/loans',
    'branch-loans': '/branch/loans',
  };

  private updateActiveContext() {
    this.currentUrl = this.router.url;
    const match = /[?&]from=([^&]+)/.exec(this.currentUrl);
    if (!match) { this.fromRoute = null; return; }
    const raw = decodeURIComponent(match[1]);
    this.fromRoute = LayoutComponent.FROM_SHORTHAND[raw] ?? raw;
  }

  /** Mirrors routerLinkActive's default (non-exact) segment matching, with
   * the `from` context override taking priority over the URL itself. */
  isItemActive(item: NavItem): boolean {
    if (this.fromRoute) return item.route === this.fromRoute;
    const path = this.currentUrl.split('?')[0];
    return path === item.route || path.startsWith(item.route + '/');
  }

  private readonly allMenuItems: NavItem[] = [
    { label: 'NAV.DASHBOARD', route: '/dashboard', icon: 'pi-home', group: '', resource: 'dashboard', noBranch: true },
    // Branch scope — daily-driver screens first (dashboard, then the actual
    // day-to-day work: customers, accounts, transactions); tickets/staff
    // management are occasional, and loan approval limits are a one-time
    // per-branch setup, so those sit at the bottom. `group` is left empty
    // (not 'Branch') — this is the only group a branch-scoped user ever
    // sees, so a section-label divider above it would be redundant.
    { label: 'NAV.BRANCH_HOME', route: '/branch/dashboard', icon: 'pi-th-large',  group: '', resource: 'customers',  branchOnly: true },
    { label: 'NAV.MY_TASKS', route: '/my-tasks',         icon: 'pi-briefcase', group: '', resource: 'loans',      branchOnly: true, requiresApprover: true },
    { label: 'NAV.LOANS',    route: '/branch/loans',     icon: 'pi-file',      group: '', resource: 'loans',      branchOnly: true },
    { label: 'NAV.CUSTOMERS',route: '/branch/customers', icon: 'pi-id-card',   group: '', resource: 'customers',  branchOnly: true },
    { label: 'NAV.ACCOUNTS', route: '/branch/accounts',  icon: 'pi-wallet',    group: '', resource: 'accounting', branchOnly: true },
    { label: 'NAV.TRANSACTIONS', route: '/branch/transactions', icon: 'pi-receipt', group: '', resource: 'accounting', branchOnly: true },
    { label: 'NAV.TICKETS', route: '/tickets',           icon: 'pi-ticket',    group: '', resource: 'tickets',    branchOnly: true },
    { label: 'NAV.MANAGE_USERS', route: '/users',        icon: 'pi-users',     group: '', resource: 'users',      branchOnly: true },
    { label: 'NAV.LOAN_APPROVAL_LIMITS', route: '/branch/loan-approvals', icon: 'pi-shield', group: '', resource: 'loan-approval-limits', branchOnly: true },
    { label: 'NAV.BILLING', route: '/branch/subscription', icon: 'pi-credit-card', group: '', resource: 'billing', branchOnly: true },
    // Bank-wide/branch-wide oversight & compliance documents for a CA/
    // auditor/tax filer — Bank Admin/Branch Manager only (Auditor and Super
    // Admin too), never Branch Staff — driven entirely by the already-seeded
    // `reports` permission key (05_system_roles.seed.ts), no extra gating
    // needed here.
    { label: 'NAV.REPORTS', route: '/reports', icon: 'pi-chart-bar', group: '', resource: 'reports', branchOnly: true },
    // Non-branch scope — same principle: the screens staff live in every day
    // (tasks, customers, accounting, loans) come first; bank/branch/product/
    // number-range setup is one-time-or-occasional configuration, so it's
    // pushed down even though it used to lead the list.
    // Same "always empty, no approval authority" reasoning as the branchOnly
    // My Tasks item above — Super Admin (read-only on loans) and any other
    // noBranch-scoped non-approver never has anything routed here either;
    // they still track loans fully via Manage Loans -> loan detail.
    { label: 'NAV.MY_TASKS',   route: '/my-tasks',   icon: 'pi-briefcase',        group: 'Banking', resource: 'loans',      noBranch: true, requiresApprover: true },
    { label: 'NAV.CUSTOMERS',  route: '/customers',  icon: 'pi-id-card',          group: 'Banking', resource: 'customers',  noBranch: true },
    { label: 'NAV.ACCOUNTING', route: '/accounting', icon: 'pi-chart-line',       group: 'Banking', resource: 'accounting', noBranch: true },
    { label: 'NAV.LOANS',      route: '/loans',      icon: 'pi-file',             group: 'Banking', resource: 'loans',      noBranch: true },
    { label: 'NAV.TICKETS',    route: '/tickets',    icon: 'pi-ticket',           group: 'Banking', resource: 'tickets',    noBranch: true },
    { label: 'NAV.MANAGE_USERS', route: '/users',    icon: 'pi-users',            group: 'Banking', resource: 'users',      noBranch: true },
    { label: 'NAV.BRANCHES',   route: '/branches',   icon: 'pi-map-marker',      group: 'Banking', resource: 'branches',   noBranch: true },
    { label: 'NAV.MANAGE_BANK_PRODUCTS', route: '/account-products', icon: 'pi-th-large', group: 'Banking', resource: 'banks', noBranch: true },
    // The multi-tenant management list — only makes sense for a viewer who
    // oversees more than one bank (Super Admin/Auditor). A Bank Admin only
    // ever sees a single row (their own bank) in it, so it's hidden for
    // them via a dedicated `bank-management` nav key (deliberately NOT
    // `banks`, which "Manage Bank Products" above also keys off — reusing
    // `banks` here would have hidden that item too, see
    // feedback_nav_permission_key_collision). Their equivalent single-bank
    // views are the two items below instead.
    { label: 'NAV.BANKS',      route: '/banks',      icon: 'pi-building-columns', group: 'Banking', resource: 'bank-management', noBranch: true },
    { label: 'NAV.BILLING_OVERVIEW', route: '/billing-overview', icon: 'pi-wallet', group: 'Banking', resource: 'billing-overview', noBranch: true, platformOnly: true },
    // Bank Admin's direct shortcuts into their own bank's General Info /
    // Subscription — the same BankDetailComponent used by banks/:id, just
    // reached without a route id (falls back to the caller's own bankId)
    // and with its tab strip restricted to a single tab (see
    // BankDetailComponent's `restrictTabs` route-data handling) so it reads
    // as a dedicated page, not a tab-strip UI they'd have to pick a tab in.
    { label: 'NAV.BANK_PROFILE', route: '/bank/profile', icon: 'pi-info-circle', group: 'Banking', resource: 'bank-profile', noBranch: true, bankOnly: true },
    { label: 'NAV.BILLING',    route: '/bank/subscription', icon: 'pi-credit-card', group: 'Banking', resource: 'billing', noBranch: true, bankOnly: true },
    { label: 'NAV.SUBSCRIPTION_PLANS', route: '/subscription-plans', icon: 'pi-credit-card', group: 'Banking', resource: 'subscription-plans', noBranch: true },
    { label: 'NAV.PROMOTIONS', route: '/promotions', icon: 'pi-tag', group: 'Banking', resource: 'promotions', noBranch: true },
    { label: 'NAV.FEATURE_ACCESS', route: '/feature-access', icon: 'pi-sliders-v', group: 'Admin', resource: 'feature-access' },
    { label: 'NAV.NUMBER_RANGES', route: '/number-ranges', icon: 'pi-sort-numeric-up', group: 'Banking', resource: 'number-ranges', noBranch: true },
    { label: 'NAV.REPORTS', route: '/reports', icon: 'pi-chart-bar', group: 'Banking', resource: 'reports', noBranch: true },
    // Admin
    { label: 'NAV.GEOGRAPHY',   route: '/geography',   icon: 'pi-map',    group: 'Admin', resource: 'geography'   },
    { label: 'NAV.CURRENCIES',  route: '/currencies',  icon: 'pi-dollar', group: 'Admin', resource: 'currencies'  },
    { label: 'NAV.MASTER_DATA', route: '/master-data', icon: 'pi-server', group: 'Admin', resource: 'master-data' },
    { label: 'NAV.REFERENCE_DATA', route: '/reference-data', icon: 'pi-list', group: 'Admin', resource: 'master-data' },
    { label: 'NAV.CUSTOM_FIELDS', route: '/custom-fields', icon: 'pi-sliders-h', group: 'Admin', resource: 'custom-fields' },
    { label: 'NAV.ROLES',       route: '/roles',       icon: 'pi-shield', group: 'Admin', resource: 'roles'       },
    { label: 'NAV.SUPPORT_TEAM', route: '/support-team', icon: 'pi-headphones', group: 'Admin', resource: 'support-team' },
    { label: 'NAV.PLATFORM_SETTINGS', route: '/platform-settings', icon: 'pi-sliders-v', group: 'Admin', resource: 'global-settings' },
    { label: 'NAV.SYSTEM_JOBS', route: '/system-jobs', icon: 'pi-cog', group: 'Admin', resource: 'system-jobs' },
    { label: 'NAV.SYSTEM_LOGS', route: '/system-logs', icon: 'pi-exclamation-triangle', group: 'Admin', resource: 'system-logs' },
    // My Profile is deliberately absent — every role already has a profile
    // link via the header's top-right avatar pill (see header.component's
    // goToProfile()), so a sidebar entry was a redundant second path.

    // About — company/product info, "how it works", leadership, support.
    // No `resource` key at all (not just a permissive one) — buildMenu()'s
    // `if (!item.resource) return true` means this is the one nav item every
    // role sees unconditionally, regardless of tier/branch/permissions.
    // Kept last in the array (and `group: ''`, no divider) so it reads as a
    // footer-style link below whatever else that role's sidebar shows.
    { label: 'NAV.ABOUT', route: '/about', icon: 'pi-info-circle', group: '' },
  ];

  ngOnInit() {
    this.syncUIState();
    this.buildMenu();
    this.updateActiveContext();
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      takeUntil(this.destroy$),
    ).subscribe(() => { this.updateActiveContext(); this.isMobileMenuOpen = false; this.cdr.markForCheck(); });
    // The permission matrix a session is running on is a snapshot taken at
    // login and cached in localStorage — it does NOT pick up a role's
    // permissions being edited (or, for system roles, a seed re-sync) on the
    // server afterwards. Refreshing it once per app load means a long-lived
    // session self-heals on the next page load/navigation instead of silently
    // running on stale access until the user thinks to log out and back in.
    this.authService.refreshPermissions()
      .pipe(takeUntil(this.destroy$))
      .subscribe({ next: () => { this.buildMenu(); this.cdr.markForCheck(); }, error: () => {} });
  }
  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  private syncUIState() {
    this.authService.sidebarState$.pipe(takeUntil(this.destroy$)).subscribe(s => { this.isSidebarCollapsed = s; this.cdr.markForCheck(); });
    this.authService.isDarkMode$.pipe(takeUntil(this.destroy$)).subscribe(d => { this.isDarkMode = d; this.cdr.markForCheck(); });
    this.authService.dashboardLayout$.pipe(takeUntil(this.destroy$)).subscribe(l => { this.currentLayout = l; this.cdr.markForCheck(); });
  }

  private buildMenu() {
    const user = this.authService.getUserProfile();
    const perms = user?.permissions ?? {};
    const hasBranchId = !!user?.branchId;

    this.filteredMenuItems = this.allMenuItems.filter(item => {
      if (item.branchOnly && !hasBranchId) return false;
      if (item.noBranch   &&  hasBranchId) return false;
      if (item.bankOnly   && !user?.bankId) return false;
      if (item.platformOnly && user?.bankId) return false;
      if (item.requiresApprover && !(user?.isLoanApprover || user?.isKycApprover)) return false;
      if (!item.resource) return true;
      // Platform-level per-bank exclusion (Platform Settings > Feature
      // Access) — checked before the permission-matrix nav override below,
      // same precedence the backend/route-guard both use.
      if (this.authService.isFeatureExcluded(item.resource)) return false;
      const navPerms = (perms as any)['navigation'];
      if (navPerms && item.resource in navPerms) return navPerms[item.resource] === true;
      return this.authService.hasPermission(item.resource, item.action || 'read');
    });

    // Platform-tier viewer (Super Admin/Support — no bankId, no branchId):
    // what's actually important to them day-to-day is platform oversight
    // (system health, billing config, platform settings), not routine
    // banking operations, which they only ever touch via Banks -> a
    // specific bank/branch anyway. Every other tier keeps the natural
    // Banking-first, declaration order, since for them banking operations
    // ARE the day-to-day priority.
    if (!user?.bankId && !hasBranchId) {
      // Billing Overview/Subscription Plans/Promotions stay tagged
      // group:'Banking' on the shared item (Bank Admin sees them as part of
      // running their OWN bank, correctly under "Banking" for that role) —
      // but for a platform owner they're platform revenue/catalog
      // administration, not banking operations, so re-tag a local clone to
      // 'Admin' just for this tier's grouping/ordering. Never mutate
      // `allMenuItems`' shared objects — other roles' buildMenu() calls
      // reuse the same object references.
      const reclassifyAsAdmin = new Set(['/billing-overview', '/subscription-plans', '/promotions']);
      const withEffectiveGroup = this.filteredMenuItems.map(i =>
        reclassifyAsAdmin.has(i.route) ? { ...i, group: 'Admin' } : i);

      const rank = (order: string[], route: string) => {
        const idx = order.indexOf(route);
        return idx === -1 ? order.length : idx;
      };
      // Most-used-first within each section, reflecting realistic platform-
      // owner habits: system health and revenue checked daily/weekly, admin
      // config occasional, static reference data rarest. Unlisted routes
      // (shouldn't normally happen) sort after everything ranked, keeping
      // their relative order via Array.sort's stability.
      const admin = withEffectiveGroup
        .filter(i => i.group === 'Admin')
        .sort((a, b) => rank(LayoutComponent.PLATFORM_ADMIN_PRIORITY, a.route) - rank(LayoutComponent.PLATFORM_ADMIN_PRIORITY, b.route));
      const banking = withEffectiveGroup
        .filter(i => i.group === 'Banking')
        .sort((a, b) => rank(LayoutComponent.PLATFORM_BANKING_PRIORITY, a.route) - rank(LayoutComponent.PLATFORM_BANKING_PRIORITY, b.route));
      const rest = withEffectiveGroup.filter(i => i.group !== 'Admin' && i.group !== 'Banking' && i.route !== '/about');
      const about = withEffectiveGroup.filter(i => i.route === '/about');
      this.filteredMenuItems = [...rest, ...admin, ...banking, ...about];
    }
  }

  // System health/revenue first, then admin configuration, then rarely-
  // touched static reference data.
  private static readonly PLATFORM_ADMIN_PRIORITY = [
    '/system-jobs', '/system-logs', '/billing-overview', '/platform-settings',
    '/feature-access', '/subscription-plans', '/promotions', '/roles',
    '/support-team', '/custom-fields', '/geography', '/currencies',
    '/master-data', '/reference-data',
  ];
  // Banks (the drill-in entry point) and Support Tickets (daily platform<->
  // bank correspondence) first, then occasional admin-of-banking tasks,
  // then the now-mostly-superseded-by-Branch-Detail cross-bank list pages.
  private static readonly PLATFORM_BANKING_PRIORITY = [
    '/banks', '/tickets', '/users', '/account-products', '/reports',
    '/branches', '/number-ranges', '/customers', '/accounting', '/loans',
    '/my-tasks',
  ];

  toggleSidebar() { this.authService.setSidebarState(!this.isSidebarCollapsed); }
  toggleMobileMenu() { this.isMobileMenuOpen = !this.isMobileMenuOpen; }
  closeMobileMenu()  { this.isMobileMenuOpen = false; }

  /** Drives every "show icon only / hide label" toggle in the template.
   * Reduces to the persisted desktop preference normally, but while the
   * mobile drawer is open it's always full-width, so the collapsed-icon-rail
   * styling (driven by isSidebarCollapsed, a desktop-only preference that
   * could be true from a prior session on this same device) must never
   * apply there regardless of what that preference is set to. */
  get effectiveCollapsed(): boolean {
    return this.isMobileMenuOpen ? false : this.isSidebarCollapsed;
  }
  toggleTheme()   { this.authService.setThemeState(!this.isDarkMode); }
}
