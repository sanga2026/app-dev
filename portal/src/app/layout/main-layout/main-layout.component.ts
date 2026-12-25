import { Component, inject, OnInit, OnDestroy, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule, Router, NavigationEnd } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { TranslateModule } from '@ngx-translate/core';
import { HeaderComponent } from '../../layout/header/header.component';
import { ChatWidgetComponent } from '../../shared/components/chat-widget/chat-widget.component';
import { LoginApprovalModalComponent } from '../../shared/components/login-approval-modal/login-approval-modal.component';
import { WorkingDateBannerComponent } from '../../shared/components/working-date/working-date-banner.component';
import { OfflineBannerComponent } from '../../shared/components/offline-banner/offline-banner.component';
import { OfflineEntriesPanelComponent } from '../../shared/components/offline-entries-panel/offline-entries-panel.component';
import { DeploymentService } from '../../core/services/deployment.service';
import { LicenceBannerComponent } from '../../shared/components/licence-banner/licence-banner.component';
import { BillingBannerComponent } from '../../shared/components/billing-banner/billing-banner.component';
import { WorkingDateService } from '../../core/services/working-date.service';
import { AuthService } from '../../features/auth/auth.service';
import { RealtimeService } from '../../core/services/realtime.service';
import { NAVIGATION_RESOURCES } from '../../shared/models/role.model';
import { Subject, takeUntil, filter, interval, debounceTime } from 'rxjs';
import { SupportViewBarComponent } from '../../shared/components/support-access/support-view-bar/support-view-bar.component';
import { SupportViewService } from '../../core/support-view/support-view.service';
import { KeyboardNavService } from '../../core/services/keyboard-nav.service';
import { KeyboardHelpComponent } from '../../shared/components/ui/keyboard-help/keyboard-help.component';
import { QuickSearchComponent } from '../../shared/components/quick-search/quick-search.component';
import { PdfPreviewComponent } from '../../shared/components/ui/pdf-preview/pdf-preview.component';

export interface ActiveSupportGrant {
  id: string;
  expiresAt: string;
  bank?: { id: string; name: string };
  branch?: { id: string; name: string } | null;
}

interface NavItem {
  label: string; route: string; icon: string;
  resource?: string; action?: string; group?: string;
  branchOnly?: boolean; noBranch?: boolean;
  // Bank Admin's own-bank convenience shortcuts (reuse BankDetailComponent
  // with an implicit bankId from the logged-in user, no :id route param).
  // A platform-tier viewer (Platform Owner/Support) has no "own bank" — landing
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
  // Office server vs cloud (DeploymentService). Billing/subscriptions are a
  // cloud thing — an office server runs on a licence file instead — and the
  // System page (updates, backups, licence) only exists on an office server.
  cloudOnly?: boolean;
  onPremiseOnly?: boolean;
  /** When the menu key (resource) differs from the data behind the page: the
   * item also needs this resource's 'read' permission, and an unconfigured
   * menu falls back to it. E.g. Branch profile = menu key 'branch-profile',
   * data 'branches' — so head office's Branches list and a branch's own
   * profile can be shown or hidden separately. */
  dataResource?: string;
}

@Component({
  selector: 'app-layout', standalone: true,
  imports: [CommonModule, RouterModule, TranslateModule, HeaderComponent, ChatWidgetComponent, LoginApprovalModalComponent, WorkingDateBannerComponent, OfflineBannerComponent, OfflineEntriesPanelComponent, LicenceBannerComponent, BillingBannerComponent, SupportViewBarComponent, KeyboardHelpComponent, PdfPreviewComponent, QuickSearchComponent],
  templateUrl: './main-layout.component.html',
})
export class LayoutComponent implements OnInit, OnDestroy {
  private authService = inject(AuthService);
  private keyboard = inject(KeyboardNavService);
  /** The keyboard-shortcuts list (opened with "?"). */
  showKeyboardHelp = false;
  /** Quick search window (Ctrl+K or the top-bar search icon). */
  showQuickSearch = false;
  public supportView = inject(SupportViewService);
  enteringGrantId: string | null = null;
  private workingDate = inject(WorkingDateService);
  private deployment = inject(DeploymentService);
  private cdr = inject(ChangeDetectorRef);
  private router = inject(Router);
  private http = inject(HttpClient);
  private realtimeService = inject(RealtimeService);
  private destroy$ = new Subject<void>();

  // Support-access break-glass banner — only ever non-empty for a
  // platform-tier viewer (no bankId/branchId) with a currently active
  // SupportAccessGrant. Polled (not just fetched once) so the banner
  // disappears within a minute of the grant expiring/being revoked, without
  // requiring a page reload — a stale "you're being audited" banner is
  // confusing, but a stale ABSENCE of one during an active grant would be
  // worse (the whole point is that this is loud, not quiet).
  activeSupportGrants: ActiveSupportGrant[] = [];
  private readonly SUPPORT_GRANT_POLL_MS = 60_000;

  isSidebarCollapsed = false;
  // Off-canvas drawer state below the `md` breakpoint — separate from
  // isSidebarCollapsed (a persisted desktop preference for the narrow/wide
  // rail); on mobile the sidebar is either a full-width overlay or fully
  // hidden, never a collapsed icon rail.
  isMobileMenuOpen = false;
  isDarkMode = false;
  currentLayout = 'compact';
  navLayoutMode = 'sidebar';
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
    // "Who do I work for" — combined bank + branch profile, one page (see
    // BranchProfileComponent). Gated on 'branches' since both Branch
    // Manager and Staff hold at least read on it.
    { label: 'NAV.BRANCH_PROFILE', route: '/branch/profile', icon: 'pi-building', group: '', resource: 'branch-profile', dataResource: 'branches', branchOnly: true },
    { label: 'NAV.MY_TASKS', route: '/my-tasks',         icon: 'pi-briefcase', group: '', resource: 'loans',      branchOnly: true, requiresApprover: true },
    { label: 'NAV.LOANS',    route: '/branch/loans',     icon: 'pi-file',      group: '', resource: 'loans',      branchOnly: true },
    { label: 'NAV.CUSTOMERS',route: '/branch/customers', icon: 'pi-id-card',   group: '', resource: 'customers',  branchOnly: true },
    { label: 'NAV.ACCOUNTS', route: '/branch/accounts',  icon: 'pi-wallet',    group: '', resource: 'accounting', branchOnly: true },
    { label: 'NAV.TRANSACTIONS', route: '/branch/transactions', icon: 'pi-receipt', group: '', resource: 'accounting', branchOnly: true },
    { label: 'NAV.LEDGER', route: '/ledger', icon: 'pi-book', group: '', resource: 'general-ledger', branchOnly: true },
    { label: 'NAV.INVESTMENTS', route: '/investments', icon: 'pi-briefcase', group: '', resource: 'investments', branchOnly: true },
    { label: 'NAV.TICKETS', route: '/tickets',           icon: 'pi-ticket',    group: '', resource: 'tickets',    branchOnly: true },
    { label: 'NAV.MANAGE_USERS', route: '/users',        icon: 'pi-users',     group: '', resource: 'users',      branchOnly: true },
    { label: 'NAV.LOAN_APPROVAL_LIMITS', route: '/branch/loan-approvals', icon: 'pi-shield', group: '', resource: 'loan-approval-limits', branchOnly: true },
    { label: 'NAV.BILLING', route: '/branch/subscription', icon: 'pi-credit-card', group: '', resource: 'billing', dataResource: 'billing', branchOnly: true, cloudOnly: true },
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
    // My Tasks item above — Platform Owner (read-only on loans) and any other
    // noBranch-scoped non-approver never has anything routed here either;
    // they still track loans fully via Manage Loans -> loan detail.
    // Keyed on 'dashboard', not 'loans': the bank tier hides Manage Loans
    // (loans nav off) but its approvers still need the escalation queue.
    // requiresApprover is the real gate.
    { label: 'NAV.MY_TASKS',   route: '/my-tasks',   icon: 'pi-briefcase',        group: 'Banking', resource: 'dashboard',  noBranch: true, requiresApprover: true },
    { label: 'NAV.CUSTOMERS',  route: '/customers',  icon: 'pi-id-card',          group: 'Banking', resource: 'customers',  noBranch: true },
    { label: 'NAV.ACCOUNTING', route: '/accounting', icon: 'pi-chart-line',       group: 'Banking', resource: 'accounting', noBranch: true },
    { label: 'NAV.LEDGER',     route: '/ledger',     icon: 'pi-book',             group: 'Banking', resource: 'general-ledger', noBranch: true },
    { label: 'NAV.INVESTMENTS', route: '/investments', icon: 'pi-briefcase',      group: 'Banking', resource: 'investments', noBranch: true },
    { label: 'NAV.LOANS',      route: '/loans',      icon: 'pi-file',             group: 'Banking', resource: 'loans',      noBranch: true },
    { label: 'NAV.TICKETS',    route: '/tickets',    icon: 'pi-ticket',           group: 'Banking', resource: 'tickets',    noBranch: true },
    { label: 'NAV.MANAGE_USERS', route: '/users',    icon: 'pi-users',            group: 'Banking', resource: 'users',      noBranch: true },
    { label: 'NAV.BRANCHES',   route: '/branches',   icon: 'pi-map-marker',      group: 'Banking', resource: 'branches',   noBranch: true },
    { label: 'NAV.MANAGE_BANK_PRODUCTS', route: '/account-products', icon: 'pi-th-large', group: 'Banking', resource: 'banks', noBranch: true },
    // The multi-tenant management list — only makes sense for a viewer who
    // oversees more than one bank (Platform Owner/Auditor). A Bank Admin only
    // ever sees a single row (their own bank) in it, so it's hidden for
    // them via a dedicated `bank-management` nav key (deliberately NOT
    // `banks`, which "Manage Bank Products" above also keys off — reusing
    // `banks` here would have hidden that item too, see
    // feedback_nav_permission_key_collision). Their equivalent single-bank
    // views are the two items below instead.
    { label: 'NAV.BANKS',      route: '/banks',      icon: 'pi-building-columns', group: 'Banking', resource: 'bank-management', noBranch: true },
    { label: 'NAV.BILLING_OVERVIEW', route: '/billing-overview', icon: 'pi-wallet', group: 'Banking', resource: 'billing-overview', noBranch: true, platformOnly: true, cloudOnly: true },
    { label: 'NAV.PLATFORM_PAYMENTS', route: '/platform-payments', icon: 'pi-money-bill', group: 'Banking', resource: 'billing-overview', noBranch: true, platformOnly: true, cloudOnly: true },
    // Bank Admin's direct shortcuts into their own bank's General Info /
    // Subscription — the same BankDetailComponent used by banks/:id, just
    // reached without a route id (falls back to the caller's own bankId)
    // and with its tab strip restricted to a single tab (see
    // BankDetailComponent's `restrictTabs` route-data handling) so it reads
    // as a dedicated page, not a tab-strip UI they'd have to pick a tab in.
    { label: 'NAV.BANK_PROFILE', route: '/bank/profile', icon: 'pi-info-circle', group: 'Banking', resource: 'bank-profile', noBranch: true, bankOnly: true },
    { label: 'NAV.BILLING',    route: '/bank/subscription', icon: 'pi-credit-card', group: 'Banking', resource: 'billing', dataResource: 'billing', noBranch: true, bankOnly: true, cloudOnly: true },
    { label: 'NAV.SUBSCRIPTION_PLANS', route: '/subscription-plans', icon: 'pi-credit-card', group: 'Banking', resource: 'subscription-plans', noBranch: true, cloudOnly: true },
    { label: 'NAV.PROMOTIONS', route: '/promotions', icon: 'pi-tag', group: 'Banking', resource: 'promotions', noBranch: true, cloudOnly: true },
    { label: 'NAV.FEATURE_ACCESS', route: '/feature-access', icon: 'pi-sliders-v', group: 'Admin', resource: 'feature-access' },
    { label: 'NAV.NUMBER_RANGES', route: '/number-ranges', icon: 'pi-sort-numeric-up', group: 'Admin', resource: 'number-ranges' },
    { label: 'NAV.REPORTS', route: '/reports', icon: 'pi-chart-bar', group: 'Banking', resource: 'reports', noBranch: true },
    { label: 'NAV.DOCUMENT_TEMPLATES', route: '/document-templates', icon: 'pi-file-edit', group: 'Banking', resource: 'document-templates', noBranch: true },
    { label: 'NAV.MESSAGE_TEMPLATES', route: '/message-templates', icon: 'pi-envelope', group: 'Banking', resource: 'message-templates', noBranch: true },
    // Admin
    { label: 'NAV.GEOGRAPHY',   route: '/geography',   icon: 'pi-map',    group: 'Admin', resource: 'geography'   },
    { label: 'NAV.CURRENCIES',  route: '/currencies',  icon: 'pi-dollar', group: 'Admin', resource: 'currencies'  },
    { label: 'NAV.MASTER_DATA', route: '/master-data', icon: 'pi-server', group: 'Admin', resource: 'master-data' },
    { label: 'NAV.REFERENCE_DATA', route: '/reference-data', icon: 'pi-list', group: 'Admin', resource: 'master-data' },
    { label: 'NAV.GL_CATALOGUE', route: '/gl-catalogue', icon: 'pi-sitemap', group: 'Admin', resource: 'gl-catalogue' },
    { label: 'NAV.SYSTEM_MESSAGES', route: '/system-messages', icon: 'pi-comments', group: 'Admin', resource: 'messages' },
    { label: 'NAV.CUSTOM_FIELDS', route: '/custom-fields', icon: 'pi-sliders-h', group: 'Admin', resource: 'custom-fields' },
    { label: 'NAV.ROLES',       route: '/roles',       icon: 'pi-shield', group: 'Admin', resource: 'roles'       },
    { label: 'NAV.OFFICE_SERVERS', route: '/office-servers', icon: 'pi-server', group: 'Admin', resource: 'platform-customers', cloudOnly: true },
    { label: 'NAV.PLATFORM_SETTINGS', route: '/platform-settings', icon: 'pi-sliders-v', group: 'Admin', resource: 'global-settings' },
    { label: 'NAV.SYSTEM_JOBS', route: '/system-jobs', icon: 'pi-cog', group: 'Admin', resource: 'system-jobs' },
    { label: 'NAV.SYSTEM_LOGS', route: '/system-logs', icon: 'pi-exclamation-triangle', group: 'Admin', resource: 'system-logs' },
    // Self-service stuck-lock recovery — Platform Owner/Bank Admin/Branch
    // Manager only (same 3-role visibility as System Logs above; see
    // 05-system-roles.seed.ts's 'record-locks' matrix entries, mirrored
    // 1:1 off 'system-logs'). No branchOnly/noBranch flag, same reasoning
    // as System Logs: one entry, shown to whichever tiers the permission
    // matrix actually grants it to.
    { label: 'NAV.SYSTEM', route: '/system', icon: 'pi-server', group: 'Admin', resource: 'system-maintenance', onPremiseOnly: true },
    { label: 'NAV.RECORD_LOCKS', route: '/record-locks', icon: 'pi-lock-open', group: 'Admin', resource: 'record-locks' },
    // Support-access break-glass requests — replaces the old bank-detail
    // "Support Access" tab with dedicated pages on both sides. Requester
    // side (platform-only, no bankId): "New Request" is a modal launched
    // from this page, not a separate nav item/route.
    { label: 'NAV.MY_REQUESTS', route: '/support-access/mine', icon: 'pi-shield', group: 'Admin', resource: 'support-access', platformOnly: true },
    // Approver side — Bank Admin's own bank-wide queue, Branch Manager's own
    // branch-only queue. Same shared route both times (see
    // SupportAccessQueueComponent); the permission matrix (05-system-roles
    // seed) already gates 'support-access' to bank-/branch-level deciders
    // only, so no separate resource key is needed the way NAV.BANK_PROFILE/
    // NAV.BILLING needed one to avoid colliding with a platform-tier nav
    // entry (there isn't one here to collide with).
    { label: 'NAV.ACCESS_REQUESTS', route: '/support-access/queue', icon: 'pi-shield', group: 'Banking', resource: 'support-access', noBranch: true, bankOnly: true },
    { label: 'NAV.ACCESS_REQUESTS', route: '/support-access/queue', icon: 'pi-shield', group: '', resource: 'support-access', branchOnly: true },
    // My Profile is deliberately absent — every role already has a profile
    // link via the header's top-right avatar pill (see header.component's
    // goToProfile()), so a sidebar entry was a redundant second path.

    // About — company/product info, "how it works", leadership, support.
    // No `resource` key at all (not just a permissive one) — buildMenu()'s
    // `if (!item.resource) return true` means this is the one nav item every
    // role sees unconditionally, regardless of tier/branch/permissions.
    // Kept last in the array (and `group: ''`, no divider) so it reads as a
    // footer-style link below whatever else that role's sidebar shows.
    { label: 'NAV.HELP', route: '/help', icon: 'pi-question-circle', group: '' },
    { label: 'NAV.ABOUT', route: '/about', icon: 'pi-info-circle', group: '' },
  ];

  ngOnInit() {
    // Keyboard control (arrows, Alt+S/M/B, /, ?) for every page.
    this.keyboard.start();
    this.keyboard.toggleSidebar$.pipe(takeUntil(this.destroy$)).subscribe(() => { this.toggleSidebar(); this.cdr.markForCheck(); });
    this.keyboard.showHelp$.pipe(takeUntil(this.destroy$)).subscribe(() => { this.showKeyboardHelp = true; this.cdr.markForCheck(); });
    this.keyboard.openSearch$.pipe(takeUntil(this.destroy$)).subscribe(() => this.openQuickSearch());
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

    // Any OTHER refreshPermissions() call anywhere in the app (e.g. a role
    // editor saving changes to the role the current user is themselves
    // logged in as) lands in localStorage but was previously invisible here
    // — filteredMenuItems was only ever computed once, above. Skip the
    // initial replay (BehaviorSubject's startup value) since that case is
    // already covered by the direct call above.
    this.authService.permissionsChanged$
      .pipe(filter(n => n > 0), takeUntil(this.destroy$))
      .subscribe(() => { this.buildMenu(); this.cdr.markForCheck(); });

    const user = this.authService.getUserProfile();
    // Office server or cloud, licence warnings, waiting updates.
    this.deployment.start(() => { this.buildMenu(); this.cdr.markForCheck(); });
    // Which day this sign-in posts to — drives the header chip and banner.
    // Only tenant users can ever work on a past date.
    if (user?.bankId) {
      this.workingDate.load().pipe(takeUntil(this.destroy$)).subscribe({ next: () => this.cdr.markForCheck(), error: () => {} });
    } else {
      this.workingDate.clear();
    }
    // In support view the platform user's own push channel still hears
    // about the request — the bank ending it shows up straight away.
    if (this.supportView.active) {
      this.realtimeService.onResource('support-access')
        .pipe(debounceTime(300), takeUntil(this.destroy$))
        .subscribe(() => void this.supportView.verify());
      interval(this.SUPPORT_GRANT_POLL_MS)
        .pipe(takeUntil(this.destroy$))
        .subscribe(() => void this.supportView.verify());
    }
    if (!user?.bankId && !user?.branchId) {
      this.fetchActiveSupportGrants();
      // The 60s poll stays as a fallback (covers e.g. a grant simply
      // expiring, which nothing ever "broadcasts"), but a decider
      // approving/denying/revoking is now pushed live too — see
      // SupportAccessService.broadcastGrantChange()'s direct emitToUser()
      // to the requester, which reaches this platform-scoped viewer even
      // though they're in no bank/branch room to receive the bank-side
      // broadcast half of that same event.
      this.realtimeService.onResource('support-access')
        .pipe(debounceTime(300), takeUntil(this.destroy$))
        .subscribe(() => this.fetchActiveSupportGrants());
      interval(this.SUPPORT_GRANT_POLL_MS)
        .pipe(takeUntil(this.destroy$))
        .subscribe(() => this.fetchActiveSupportGrants());
    }
  }
  /** Opens quick search, but only for a user it can find something for. */
  openQuickSearch(): void {
    if (!QuickSearchComponent.canUse(this.authService)) return;
    this.showQuickSearch = true;
    this.cdr.markForCheck();
  }

  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  /** Open the bank's own screens under one of the approved requests. */
  async openBank(grantId: string, ev?: Event) {
    ev?.preventDefault();
    ev?.stopPropagation();
    if (this.enteringGrantId) return;
    this.enteringGrantId = grantId;
    this.cdr.markForCheck();
    try {
      await this.supportView.enter(grantId);
    } catch {
      this.enteringGrantId = null;
      this.cdr.markForCheck();
    }
  }

  private fetchActiveSupportGrants() {
    // Platform roles without Support Access (e.g. Platform Support) would only
    // get a 403 here, and each one landed in System Logs as a warning.
    if (!this.authService.hasPermission('support-access', 'read')) return;
    this.http.get<any>('/support-access/mine').subscribe({
      next: (res) => {
        this.activeSupportGrants = res.data ?? res ?? [];
        this.cdr.markForCheck();
      },
      error: () => {},
    });
  }

  private syncUIState() {
    this.authService.sidebarState$.pipe(takeUntil(this.destroy$)).subscribe(s => { this.isSidebarCollapsed = s; this.cdr.markForCheck(); });
    this.authService.isDarkMode$.pipe(takeUntil(this.destroy$)).subscribe(d => { this.isDarkMode = d; this.cdr.markForCheck(); });
    this.authService.dashboardLayout$.pipe(takeUntil(this.destroy$)).subscribe(l => { this.currentLayout = l; this.cdr.markForCheck(); });
    this.authService.navLayout$.pipe(takeUntil(this.destroy$)).subscribe(m => { this.navLayoutMode = m; this.cdr.markForCheck(); });
  }

  /** This role's own saved sequence for a nav item (Roles editor's
   * "Sidebar Navigation Visibility" section — see NavResourceDef.order's
   * own doc comment), or `null` when this role has never customized that
   * specific item — every call site below falls through to defaultNavOrder()
   * in that case, never silently coerced here. */
  private customNavOrder(perms: Record<string, unknown>, resource: string | undefined): number | null {
    if (!resource) return null;
    const orderMap = (perms as any)?.['navigationOrder'];
    const val = orderMap?.[resource];
    return typeof val === 'number' ? val : null;
  }

  // The number the Roles editor actually displays as an item's sequence
  // (view mode's "#N" badge, edit mode's number input) when a role has never
  // customized it — see PermissionMatrixComponent's navOrderControl(). Every
  // tier's DEFAULT ordering must come from this exact same source, or the
  // number on screen lies about what's actually driving the sidebar. Kept as
  // a static lookup (not per-instance) since NAVIGATION_RESOURCES itself is
  // a static, app-wide constant.
  private static readonly NAV_ORDER_DEFAULTS: Map<string, number> = new Map(
    NAVIGATION_RESOURCES.map(n => [n.key, n.order]),
  );

  // Final fallback for the one nav item with no customizable sequence at
  // all: '/about' (no `resource` key whatsoever, a permanent utility link,
  // not a real feature). Sequence numbers are now ONE flat scale across the
  // entire sidebar (no more per-section partitioning — see buildMenu()'s
  // sort below), so this needs an explicit sentinel position — always last,
  // regardless of what any role's own NAVIGATION_RESOURCES-covered items
  // (dashboard included, now that it's a real customizable entry) are set
  // to.
  private defaultNavOrder(item: NavItem, declarationIndex: Map<NavItem, number>): number {
    if (!item.resource) return Number.MAX_SAFE_INTEGER;
    const fromResources = LayoutComponent.NAV_ORDER_DEFAULTS.get(item.resource);
    if (fromResources != null) return fromResources;
    // Defensive fallback only — every resource actually used in
    // allMenuItems today has a NAVIGATION_RESOURCES entry (see that
    // constant's own doc comment); this exists so a future item added
    // without one degrades to declaration order instead of silently
    // colliding with a real sequence number.
    return 1000 + (declarationIndex.get(item) ?? 0);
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
      if (item.cloudOnly && this.deployment.isOnPremise()) return false;
      if (item.onPremiseOnly && !this.deployment.isOnPremise()) return false;
      // Approver of anything that routes work here. The two profile flags
      // cover loans and KYC; vouchers route on a role permission instead
      // (there is no isVoucherApprover flag, deliberately — see
      // VoucherApproverEntity), so it is checked the same way the ledger
      // checks it. Without this the person every pending voucher waits on
      // has no nav entry to the queue holding it.
      if (item.requiresApprover
        && !(user?.isLoanApprover || user?.isKycApprover
          || this.authService.hasPermission('general-ledger', 'approveVoucher'))) return false;
      if (!item.resource) return true;
      // Platform-level per-bank exclusion (Platform Settings > Feature
      // Access) — checked before the permission-matrix nav override below,
      // same precedence the backend/route-guard both use.
      if (this.authService.isFeatureExcluded(item.dataResource ?? item.resource)) return false;
      if (item.dataResource && !this.authService.hasPermission(item.dataResource, 'read')) return false;
      const navPerms = (perms as any)['navigation'];
      // Two-tier fallback, must exactly match role-general.component.ts's own
      // initForm() default (its doc comment: "once ANY key has been
      // explicitly set, an absent key on that same object defaults to false
      // — deliberately restrictive from that point on"). Previously this
      // fell through to the item's own data-access 'read' permission
      // whenever the specific nav key was merely absent — not just when the
      // whole navigation object was never configured — so a role with SOME
      // customization already saved (the common case for any real role)
      // would show a nav item as sidebar-visible in practice while the
      // Roles editor displayed its checkbox unchecked, with no way for an
      // admin to actually hide it (unchecking a key that reads as "already
      // absent" changes nothing). This never affected real DATA access —
      // that's the resource's own 'read' action, checked independently —
      // only which sidebar links up to now didn't fully obey their own
      // checkbox. See feedback_nav_toggle_vs_data_permission_fallback.
      if (navPerms == null) {
        // Never configured AT ALL — same bootstrap fallback as always, for
        // a role that predates the nav-restriction feature entirely.
        return this.authService.hasPermission(item.dataResource ?? item.resource, item.action || 'read');
      }
      if (item.resource in navPerms) return navPerms[item.resource] === true;
      // 'dashboard' is the one exception to "absent key = hidden": it was
      // only added to NAVIGATION_RESOURCES on 2026-08-23, so it can never
      // actually be present in a role saved before that date — treating its
      // absence the same as every other key would silently strip the
      // landing page from every already-configured role's sidebar the
      // instant this shipped, not just newly-created ones. An admin who
      // explicitly unchecks it (the `in navPerms` branch above) is still
      // fully respected.
      return item.resource === 'dashboard';
    });

    // Per-role sidebar sequence (Roles editor) — ONE flat number line across
    // the ENTIRE sidebar, every section included. A role that never
    // customized a given item's position keeps today's default ordering
    // exactly (NAVIGATION_RESOURCES' own declared order, which is itself
    // already one continuous 10-290 scale spanning every section — see that
    // constant); an item this role's own `navigationOrder` DOES cover jumps
    // straight to that absolute position, no longer constrained to reorder
    // only within its original section. This used to sort by
    // group-of-first-appearance first (so a custom sequence could only ever
    // reorder items WITHIN a section) specifically to keep each group's
    // header printing exactly once — main-layout.component.html prints a
    // header whenever `item.group` changes from the previous item, so
    // interleaving groups can now print the same header more than once.
    // That's an accepted, honest consequence of true global reordering
    // (positions must not be fixed to a section) rather than a bug — a role
    // that deliberately interleaves Admin/Banking items sees exactly the
    // section breaks that ordering implies.
    const declarationIndex = new Map(this.allMenuItems.map((i, idx) => [i, idx]));
    const rank = (item: NavItem) =>
      this.customNavOrder(perms, item.resource) ?? this.defaultNavOrder(item, declarationIndex);
    this.filteredMenuItems = [...this.filteredMenuItems].sort((a, b) => rank(a) - rank(b));

    // Platform-tier viewer (Platform Owner / Support — no bankId, no
    // branchId): the sidebar follows PLATFORM_LAYOUT — fixed sections in a
    // fixed sequence, each section's header printed exactly once. Inside a
    // section, a role's own saved sequence (Roles editor) still wins;
    // otherwise the layout's own order. Items are cloned, never the shared
    // `allMenuItems` objects (other tiers reuse them).
    if (!user?.bankId && !hasBranchId) {
      const L = LayoutComponent.PLATFORM_LAYOUT;
      // Before the shared sort above ran, every item already passed the
      // permission / navigation-matrix filter — this only re-orders.
      const sectionIdx = (g: string) => Math.max(0, LayoutComponent.PLATFORM_SECTIONS.indexOf(g));
      const placed = this.filteredMenuItems.map(i => {
        const spot = L[i.route] ?? (i.resource ? ['SYSTEM', 900] as const : ['', 9999] as const);
        const within = this.customNavOrder(perms, i.resource) ?? spot[1];
        const key = i.resource ? sectionIdx(spot[0]) * 100000 + within : Number.MAX_SAFE_INTEGER;
        return { item: { ...i, group: spot[0] }, key };
      });
      placed.sort((a, b) => a.key - b.key);
      this.filteredMenuItems = placed.map(p => p.item);
    } else if (!hasBranchId) {
      // Bank tier: fixed sections like the platform's (BANK_LAYOUT). The
      // Bank Admin's menu is administration only; branch records (customers,
      // loans, ledger…) sit under "Bank records" for roles that are given
      // them, such as the Auditor. Header-less links (Help, About) last.
      const L = LayoutComponent.BANK_LAYOUT;
      const S = LayoutComponent.BANK_SECTIONS;
      const placed = this.filteredMenuItems.map(i => {
        const spot = L[i.route] ?? (i.resource ? ['SYSTEM', 900] as const : ['', 9999] as const);
        const within = this.customNavOrder(perms, i.resource) ?? spot[1];
        const key = i.resource ? Math.max(0, S.indexOf(spot[0])) * 100000 + within : Number.MAX_SAFE_INTEGER;
        return { item: { ...i, group: spot[0] }, key };
      });
      placed.sort((a, b) => a.key - b.key);
      this.filteredMenuItems = placed.map(p => p.item);
    }
  }

  /** Bank sections, in sidebar order. '' = no header (Dashboard, My Tasks). */
  private static readonly BANK_SECTIONS = ['', 'YOUR_BANK', 'CONTENT', 'SUPPORT', 'ACCESS', 'BANK_DATA', 'SYSTEM'];

  /** Bank tier: route -> [section, order within section]. */
  private static readonly BANK_LAYOUT: Record<string, readonly [string, number]> = {
    '/dashboard':            ['', 10],
    '/my-tasks':             ['', 20],
    '/bank/profile':         ['YOUR_BANK', 10],
    '/branches':             ['YOUR_BANK', 20],
    '/account-products':     ['YOUR_BANK', 30],
    '/number-ranges':        ['YOUR_BANK', 40],
    '/document-templates':   ['CONTENT', 10],
    '/message-templates':    ['CONTENT', 20],
    '/tickets':              ['SUPPORT', 10],
    '/support-access/queue': ['SUPPORT', 20],
    '/users':                ['ACCESS', 10],
    '/roles':                ['ACCESS', 20],
    '/customers':            ['BANK_DATA', 10],
    '/accounting':           ['BANK_DATA', 20],
    '/loans':                ['BANK_DATA', 30],
    '/ledger':               ['BANK_DATA', 40],
    '/investments':          ['BANK_DATA', 50],
    '/reports':              ['BANK_DATA', 60],
    '/bank/subscription':    ['BANK_DATA', 70],
    '/custom-fields':        ['SYSTEM', 10],
    '/system-logs':          ['SYSTEM', 30],
    '/record-locks':         ['SYSTEM', 40],
    '/system':               ['SYSTEM', 50],
  };

  /** Platform sections, in sidebar order. '' = no header (Dashboard). */
  private static readonly PLATFORM_SECTIONS = ['', 'CUSTOMERS', 'SUPPORT', 'CONTENT', 'SETUP', 'ACCESS', 'BANK_DATA', 'SYSTEM'];

  /** Platform tier: route -> [section, order within section]. */
  private static readonly PLATFORM_LAYOUT: Record<string, readonly [string, number]> = {
    '/dashboard':           ['', 10],
    // Our customers and what they pay
    '/banks':               ['CUSTOMERS', 10],
    '/office-servers':      ['CUSTOMERS', 20],
    '/billing-overview':    ['CUSTOMERS', 30],
    '/platform-payments':   ['CUSTOMERS', 35],
    '/subscription-plans':  ['CUSTOMERS', 40],
    '/promotions':          ['CUSTOMERS', 50],
    '/feature-access':      ['CUSTOMERS', 60],
    // Helping banks
    '/tickets':             ['SUPPORT', 10],
    '/support-access/mine': ['SUPPORT', 20],
    // What banks print and send
    '/document-templates':  ['CONTENT', 10],
    '/message-templates':   ['CONTENT', 20],
    '/reports':             ['CONTENT', 30],
    '/system-messages':     ['CONTENT', 40],
    // Shared set-up every bank uses
    '/geography':           ['SETUP', 10],
    '/currencies':          ['SETUP', 20],
    '/master-data':         ['SETUP', 30],
    '/reference-data':      ['SETUP', 40],
    '/gl-catalogue':        ['SETUP', 50],
    '/number-ranges':       ['SETUP', 60],
    '/custom-fields':       ['SETUP', 70],
    '/account-products':    ['SETUP', 80],
    // Who can do what
    '/users':               ['ACCESS', 10],
    '/roles':               ['ACCESS', 20],
    // Bank records (only for platform roles explicitly given them)
    '/my-tasks':            ['BANK_DATA', 10],
    '/customers':           ['BANK_DATA', 20],
    '/accounting':          ['BANK_DATA', 30],
    '/ledger':              ['BANK_DATA', 40],
    '/loans':               ['BANK_DATA', 50],
    '/investments':         ['BANK_DATA', 60],
    '/branches':            ['BANK_DATA', 70],
    // Running the platform
    '/platform-settings':   ['SYSTEM', 10],
    '/system-jobs':         ['SYSTEM', 20],
    '/system-logs':         ['SYSTEM', 30],
    '/record-locks':        ['SYSTEM', 40],
    '/system':              ['SYSTEM', 50],
  };

  /** i18n key for a section header ('Banking' -> NAV.GROUP.BANKING). */
  groupLabel(group: string): string {
    return 'NAV.GROUP.' + group.toUpperCase().replace(/[^A-Z_]/g, '_');
  }

  /** Collapse / expand, and remember it on the user's profile so every
   *  page and the next sign-in open the same way. */
  toggleSidebar() {
    const next = !this.isSidebarCollapsed;
    this.authService.setSidebarState(next);
    this.authService.saveSidebarPreference(next);
  }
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
