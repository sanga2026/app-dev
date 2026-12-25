import { Component, OnInit, OnDestroy, inject, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { Subject } from 'rxjs';
import { takeUntil, finalize } from 'rxjs/operators';
import { AuthService } from '../../../auth/auth.service';

// PrimeNG
import { ToastModule } from 'primeng/toast';
import { TooltipModule } from 'primeng/tooltip';

import { BankGeneralComponent } from './tabs/bank-general/bank-general.component';
import { BankSubscriptionComponent } from './tabs/bank-subscription/bank-subscription.component';
import { BankUsersComponent } from './tabs/bank-users/bank-users.component';
import { BankBranchesComponent } from './tabs/bank-branches/bank-branches.component';
import { BankBranchDirectoryComponent } from './tabs/bank-branch-directory/bank-branch-directory.component';
import { BankProductsComponent } from './tabs/bank-products/bank-products.component';
import { BankRolesComponent } from './tabs/bank-roles/bank-roles.component';
import { BankNumberRangesComponent }   from './tabs/bank-number-ranges/bank-number-ranges.component';
import { BankAccountProductsComponent } from './tabs/bank-account-products/bank-account-products.component';
import { BankLifecycleComponent } from './tabs/bank-lifecycle/bank-lifecycle.component';
import { BankLicencesComponent } from './tabs/bank-licences/bank-licences.component';
import { FormsModule } from '@angular/forms';
import { SubscriptionPlansService } from '../../../../shared/services/subscription-plans.service';
import { HasPermissionDirective } from '../../../../shared/directives/has-permission.directive';
import { BackButtonComponent } from '../../../../shared/components/ui/back-button/back-button.component';
import { ConfirmModalComponent } from '../../../../shared/components/modals/confirm-modal/confirm-modal.component';
import { ButtonComponent } from '../../../../shared/components/ui/button/button.component';
import { CopyButtonComponent } from '../../../../shared/components/ui/copy-button/copy-button.component';
import { ReferenceListService, DropdownOption } from '../../../../core/services/reference-list.service';
import { DeploymentService } from '../../../../core/services/deployment.service';
import { ChangeHistoryModalComponent } from '../../../../shared/components/modals/change-history-modal/change-history-modal.component';

import { LifecycleReasonComponent, emptyReason, reasonComplete } from '../../../../shared/components/ui/lifecycle-reason/lifecycle-reason.component';
// Every tab on this page whose data belongs to ONE specific tenant, not the
// platform — mirrors PLATFORM_RESTRICTED_RESOURCES on the backend (minus
// 'general'/'subscription', which stay on the 'banks' resource and are
// standing-visible to Platform Owner). For a platform-scoped viewer, none of
// these show until an active support-access grant for THIS bank names the
// resource — see ngOnInit's two-pass tab-visibility logic below. This is a
// deliberate, security-motivated gap between "the role's permission matrix
// says checked" and "actually visible": Platform Owner can edit its own role
// template at will (roles:grantAny), so the matrix alone can never be the
// final word on standing access to a specific bank's live data — see
// PLATFORM_RESTRICTED_RESOURCES' own doc comment on the backend for the
// self-escalation this closes. The permission-matrix editor surfaces this
// same explanation inline (PermissionMatrixComponent's platform-identity
// banner) so a checked-but-still-gated box doesn't read as broken.
const PLATFORM_GRANT_GATED_TAB_IDS = new Set([
  'users', 'branches', 'loansproducts', 'roles', 'numberranges', 'accountproducts',
]);

@Component({
  selector: 'app-bank-detail',
  standalone: true,
  imports: [
    LifecycleReasonComponent,
    CommonModule, TranslateModule, ToastModule, TooltipModule,
    BankGeneralComponent, BankSubscriptionComponent, BankUsersComponent, BankBranchesComponent, BankBranchDirectoryComponent,
    BankProductsComponent, BankRolesComponent, BankNumberRangesComponent,
    BankAccountProductsComponent, BankLifecycleComponent, BankLicencesComponent, FormsModule, HasPermissionDirective, BackButtonComponent,
    ConfirmModalComponent, ButtonComponent, CopyButtonComponent, ChangeHistoryModalComponent,
  ],
  templateUrl: './bank-detail.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BankDetailComponent implements OnInit, OnDestroy {
  private route = inject(ActivatedRoute);
  public deployment = inject(DeploymentService);
  private http = inject(HttpClient);
  private messageService = inject(MessageService);
  private cdr = inject(ChangeDetectorRef);
  private authService = inject(AuthService);
  private translate = inject(TranslateService);
  private referenceListSvc = inject(ReferenceListService);
  private destroy$ = new Subject<void>();

public bankId!: string;
  public bank: any = null;
  public isLoading: boolean = true;
  public activeTab: string = '';
  public currentLayout: string = 'standard';
private router = inject(Router);

  public showChangeHistory = false;

  /** Already-translated field-key → label map for the shared change-history
   * modal — see that component's own doc comment on why it stays
   * caller-supplied rather than hardcoded there. */
  public get changeHistoryFieldLabels(): Record<string, string> {
    const keys = ['name', 'hqEmail', 'hqPhone', 'website', 'addressLine1', 'addressLine2', 'city', 'state', 'country', 'postalCode', 'establishedDate', 'isActive'];
    const map: Record<string, string> = {};
    for (const k of keys) {
      const key = 'BANK_DETAIL.GENERAL.CHANGE_LOG.FIELDS.' + k;
      const translated = this.translate.instant(key);
      if (translated !== key) map[k] = translated;
    }
    return map;
  }

  public deployChecklist: { key: string; passed: boolean; meta: any }[] | null = null;
  public deployReady = false;
  public isCheckingDeploy = false;
  public isDeploying = false;

  // deploymentStatus is a real typed column now — see Bank model.
  get deploymentStatus(): 'DRAFT' | 'ACTIVE' {
    return this.bank?.deploymentStatus === 'DRAFT' ? 'DRAFT' : 'ACTIVE';
  }

  /** Deploy/undeploy is platform-only — mirrors BranchSubscriptionComponent's
   * canManage() one tier up (L1 only here, not L1-or-L2), and the backend's
   * own TenantScope.isPlatformUser() gate now enforced on
   * BanksController.deploy()/undeploy(). A Bank Admin still sees the
   * checklist and everything they need to fix; they just can't flip the
   * switch themselves. */
  /** Signed in at the platform (no bank and no branch). */
  public isPlatformViewer(): boolean {
    const p = this.authService.getUserProfile();
    return !!p && !p.bankId && !p.branchId;
  }

  public isPlatformLevel(): boolean {
    return this.authService.getUserProfile()?.hierarchyLevel === 'L1';
  }

  /** Condensed replacement for the itemized checklist that used to live here
   * — that itemized breakdown (with per-item fix links) now lives only on
   * the Bank Admin's own Dashboard, the first screen they land on. Platform
   * Owner still needs to know "how close is this" to decide whether to
   * check back later, without duplicating the full list a second place. */
  checklistProgress(): { done: number; total: number; pct: number } {
    const list = this.deployChecklist ?? [];
    const done = list.filter(i => i.passed).length;
    const total = list.length;
    return { done, total, pct: total ? Math.round((done / total) * 100) : 0 };
  }

  checkDeployReadiness() {
    if (!this.bank?.id) return;
    this.isCheckingDeploy = true;
    this.http.get<any>(`/banks/${this.bank.id}/deploy-checklist`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isCheckingDeploy = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (res) => {
          const data = res.data ?? res;
          this.deployChecklist = data.checklist;
          this.deployReady = data.ready;
        },
        error: (err) => this.messageService.add({ severity: 'error', summary: this.translate.instant('BANK_DETAIL.TOASTS.SYNC_FAILED'), detail: err?.error?.message || this.translate.instant('BANK_DETAIL.TOASTS.CHECKLIST_LOAD_FAILED') }),
      });
  }

  public showDeployConfirm = false;
  public showUndeployConfirm = false;
  public isUndeploying = false;
  public undeployReason = emptyReason();
  public undeployReasonError = false;

  requestDeploy() {
    this.showDeployConfirm = true;
  }

  cancelDeployConfirm() {
    this.showDeployConfirm = false;
  }

  deployBank() {
    if (!this.bank?.id) return;
    this.isDeploying = true;
    this.http.post<any>(`/banks/${this.bank.id}/deploy`, {})
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isDeploying = false; this.showDeployConfirm = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (res) => {
          this.deployChecklist = res.data?.checklist ?? this.deployChecklist;
          this.deployReady = res.data?.ready ?? this.deployReady;
          if (res.success) {
            this.messageService.add({ severity: 'success', summary: this.translate.instant('BANK_DETAIL.TOASTS.DEPLOY_SUCCESS') });
            this.fetchBankDetails();
          } else {
            this.messageService.add({ severity: 'warn', summary: this.translate.instant('BANK_DETAIL.TOASTS.DEPLOY_NOT_READY') });
          }
        },
        error: (err) => this.messageService.add({ severity: 'error', summary: this.translate.instant('BANK_DETAIL.TOASTS.SYNC_FAILED'), detail: err?.error?.message || this.translate.instant('BANK_DETAIL.TOASTS.DEPLOY_FAILED') }),
      });
  }

  requestUndeploy() {
    this.undeployReason = emptyReason();
    this.undeployReasonError = false;
    this.showUndeployConfirm = true;
  }

  cancelUndeployConfirm() {
    this.showUndeployConfirm = false;
  }

  undeployBank() {
    if (!this.bank?.id) return;
    if (!reasonComplete(this.undeployReason)) {
      this.undeployReasonError = true;
      this.cdr.markForCheck();
      return;
    }
    this.isUndeploying = true;
    this.http.post<any>(`/banks/${this.bank.id}/undeploy`, this.undeployReason)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isUndeploying = false; this.showUndeployConfirm = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (res) => {
          this.messageService.add({ severity: 'success', summary: this.translate.instant('BANK_DETAIL.TOASTS.UNDEPLOY_SUCCESS') });
          this.fetchBankDetails();
        },
        error: (err) => this.messageService.add({ severity: 'error', summary: this.translate.instant('BANK_DETAIL.TOASTS.SYNC_FAILED'), detail: err?.error?.message || this.translate.instant('BANK_DETAIL.TOASTS.UNDEPLOY_FAILED') }),
      });
  }

private readonly allBankTabs = [
    { id: 'general',       label: 'BANK_DETAIL.TABS.GENERAL', icon: 'pi-info-circle', resource: 'banks',        action: 'read'   },
    { id: 'subscription',  label: 'BANK_DETAIL.TABS.SUBSCRIPTION', icon: 'pi-credit-card', resource: 'banks',   action: 'read'   },
    { id: 'users',         label: 'BANK_DETAIL.TABS.USERS',   icon: 'pi-users',       resource: 'users',        action: 'read'   },
    { id: 'branches',      label: 'BANK_DETAIL.TABS.BRANCHES',         icon: 'pi-sitemap',     resource: 'branches',     action: 'read'   },
    // Platform only: read-only list of the bank's branches (no customer or money data, no grant needed).
    { id: 'branchdirectory', label: 'BANK_DETAIL.TABS.BRANCHES',       icon: 'pi-sitemap',     resource: 'banks',        action: 'read'   },
    { id: 'loansproducts', label: 'BANK_DETAIL.TABS.PRODUCTS',         icon: 'pi-briefcase',   resource: 'bank-products',action: 'read'   },
    { id: 'roles',           label: 'BANK_DETAIL.TABS.ROLES',            icon: 'pi-key',         resource: 'roles',        action: 'read' },
    { id: 'numberranges',    label: 'BANK_DETAIL.TABS.NUMBER_SEQUENCES', icon: 'pi-hashtag',     resource: 'number-ranges',  action: 'read' },
    { id: 'accountproducts', label: 'BANK_DETAIL.TABS.ACCOUNT_PRODUCTS', icon: 'pi-th-large',    resource: 'account-products', action: 'read' },
    { id: 'licences',        label: 'BANK_DETAIL.TABS.LICENCES',         icon: 'pi-key',         resource: 'platform-customers', action: 'read' },
    { id: 'lifecycle',       label: 'BANK_DETAIL.TABS.LIFECYCLE',        icon: 'pi-history',     resource: 'banks',        action: 'read' },
  ];

  /** Tabs that depend on the bank itself: Licences only for an office-server customer, and only on our cloud. */
  get shownTabs() {
    const record = this.isOfficeServerBank && !this.deployment.isOnPremise();
    // An office-server customer is never billed on the cloud: no Subscription tab; Licences instead.
    const platform = this.isPlatformViewer();
    const fullBranches = this.visibleTabs.some((t) => t.id === 'branches');
    return this.visibleTabs.filter((t) => {
      // The directory stands in for Branches only while the platform has no grant for them.
      if (t.id === 'branchdirectory') return platform && !fullBranches;
      return t.id === 'licences' ? record : !(t.id === 'subscription' && record);
    });
  }

  get isOfficeServerBank(): boolean {
    return this.bank?.hostingModel === 'ON_PREMISE';
  }

  /** Where it runs can only be changed by the platform team on the cloud. */
  get canChangeHosting(): boolean {
    return this.isPlatformLevel() && !this.deployment.isOnPremise() && this.authService.hasPermission('banks', 'update');
  }

  // ── Change where the bank runs (cloud ⇄ office server) ─────────────
  private plansSvc = inject(SubscriptionPlansService);
  public showHostingModal = false;
  public isChangingHosting = false;
  public hostingReason = emptyReason();
  public hostingReasonError = false;
  public hostingPlanId = '';
  public hostingPlans: { id: string; name: string }[] = [];

  get hostingTarget(): 'CLOUD' | 'ON_PREMISE' {
    return this.isOfficeServerBank ? 'CLOUD' : 'ON_PREMISE';
  }

  /** Moving to an office server needs the bank undeployed first (its data moves with it). */
  get hostingBlocked(): boolean {
    return this.hostingTarget === 'ON_PREMISE' && this.deploymentStatus === 'ACTIVE';
  }

  requestHostingChange() {
    this.hostingReason = emptyReason();
    this.hostingReasonError = false;
    this.hostingPlanId = '';
    if (this.hostingTarget === 'CLOUD' && !this.hostingPlans.length) {
      this.plansSvc.getAll(true).pipe(takeUntil(this.destroy$)).subscribe({
        next: (plans) => { this.hostingPlans = plans.map((p: any) => ({ id: p.id, name: p.name })); this.cdr.markForCheck(); },
        error: () => {},
      });
    }
    this.showHostingModal = true;
  }

  changeHosting() {
    if (this.hostingBlocked) { this.showHostingModal = false; return; }
    if (!reasonComplete(this.hostingReason)) {
      this.hostingReasonError = true;
      this.cdr.markForCheck();
      return;
    }
    this.isChangingHosting = true;
    const body: any = { hostingModel: this.hostingTarget, ...this.hostingReason };
    if (this.hostingTarget === 'CLOUD' && this.hostingPlanId) body.planId = this.hostingPlanId;
    this.http.patch<any>(`/banks/${this.bank.id}/hosting`, body)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isChangingHosting = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (res) => {
          this.showHostingModal = false;
          this.messageService.add({ severity: 'success', summary: this.translate.instant('COMMON.SUCCESS'), detail: res?.message });
          const sentTo = res?.data?.welcomeSentTo;
          if (sentTo) this.messageService.add({ severity: 'info', summary: this.translate.instant('BANKS.HOSTING.WELCOME_SENT', { email: sentTo }) });
          this.fetchBankDetails();
        },
        error: (err) => this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message }),
      });
  }

  /** Bills need billing access: platform-billing for platform users,
   * Billing → View bill for the bank's own people. */
  private hidesMoney(tabId: string): boolean {
    if (tabId !== 'subscription') return false;
    return this.isPlatformLevel()
      ? !this.authService.hasPermission('platform-billing', 'read')
      : !this.authService.hasPermission('billing', 'read');
  }

  public visibleTabs: any[] = [];

  // bankCategory is resolved against the live Reference Data list (not a
  // hardcoded map) — same pattern bank-general.component.ts's categoryLabel()
  // already uses for the same field, so a renamed/newly-added category never
  // goes stale on this header badge either.
  public bankCategories: DropdownOption[] = [];
  public categoryLabel(value: string | null | undefined): string {
    if (!value) return '';
    return this.bankCategories.find((c) => c.value === value)?.label ?? value;
  }

  // True only when reached via /banks/:id (the multi-tenant management
  // flow) — false for the paramless /bank/profile and /bank/subscription
  // shortcuts, which have no "back to the list" to go to since a Bank
  // Admin's list only ever has one row (their own bank).
  public hasRouteIdParam = false;

  ngOnInit() {
    this.authService.dashboardLayout$?.pipe(takeUntil(this.destroy$)).subscribe((layout) => {
      this.currentLayout = layout || 'standard';
      this.cdr.markForCheck();
    });

    this.referenceListSvc.options('BANK_CATEGORY').pipe(takeUntil(this.destroy$)).subscribe((opts) => { this.bankCategories = opts; this.cdr.markForCheck(); });

    // Own-bank shortcut routes (bank/profile, bank/subscription) restrict
    // the tab strip to a single tab via route data — see app.routes.ts.
    const restrictTabs = this.route.snapshot.data['restrictTabs'] as string[] | undefined;
    const profileForTabs = this.authService.getUserProfile();
    const isPlatformScopedForTabs = !!profileForTabs && !profileForTabs.bankId && !profileForTabs.branchId;
    // A platform-scoped viewer's tab list can't be resolved from the static
    // permission matrix alone — every genuinely tenant-specific tab here is
    // walled off for them by PLATFORM_RESTRICTED_RESOURCES regardless of
    // what the matrix itself says (see that constant's own comment, and
    // PLATFORM_GRANT_GATED_TAB_IDS' above). Exclude them all here on the
    // first pass — an active support-access grant for THIS bank is the only
    // thing that can re-admit any of them, resolved once /support-access/mine
    // loads below.
    this.visibleTabs = this.allBankTabs.filter(tab =>
      (!isPlatformScopedForTabs || !PLATFORM_GRANT_GATED_TAB_IDS.has(tab.id)) &&
      (tab.id !== 'branchdirectory' || isPlatformScopedForTabs) &&
      this.authService.hasPermission(tab.resource, tab.action as 'read' | 'create' | 'update' | 'delete') &&
      (!restrictTabs || restrictTabs.includes(tab.id)) &&
      // Office servers run on a licence file: no subscription/billing tab.
      !(tab.id === 'subscription' && this.deployment.isOnPremise()) &&
      !this.hidesMoney(tab.id)
    );

    // 🚀 4. SMART DEFAULT: Auto-select the first tab they are allowed to see
    if (this.visibleTabs.length > 0) {
      this.activeTab = this.visibleTabs[0].id;
    }

    this.route.queryParams.pipe(takeUntil(this.destroy$)).subscribe(params => {
      const tabFromUrl = params['tab'];

      // Check if the tab from URL is allowed, otherwise default to first allowed tab
      const isAllowed = this.visibleTabs.find(t => t.id === tabFromUrl);
      this.activeTab = isAllowed ? tabFromUrl : (this.visibleTabs[0]?.id || '');

      this.cdr.markForCheck();
    });

    this.hasRouteIdParam = !!this.route.snapshot.paramMap.get('id');
    this.bankId = this.route.snapshot.paramMap.get('id') || this.authService.getUserProfile()?.bankId || '';

    // Re-admit whichever PLATFORM_GRANT_GATED_TAB_IDS tabs an active
    // support-access grant for THIS bank actually covers — recomputed from
    // allBankTabs (not the already-narrowed visibleTabs above) so a grant
    // can genuinely ADD a tab back, not just narrow an already-visible one.
    // Every gated tab's grant check now reads tab.resource directly —
    // 'accountproducts' used to need special-casing here because its tab
    // was declared with resource:'banks' for an unrelated reason; it's
    // declared with resource:'account-products' now, so the general path
    // covers it too.
    if (isPlatformScopedForTabs && this.bankId) {
      this.http.get<any>('/support-access/mine').subscribe({
        next: (res) => {
          const grants: { bankId: string; resources: string[] }[] = res?.data ?? res ?? [];
          const covers = (resource: string) =>
            grants.some((g) => g.bankId === this.bankId && g.resources?.includes(resource));
          this.visibleTabs = this.allBankTabs.filter((tab) => {
            if (restrictTabs && !restrictTabs.includes(tab.id)) return false;
            if (tab.id === 'subscription' && this.deployment.isOnPremise()) return false;
            if (this.hidesMoney(tab.id)) return false;
            if (!PLATFORM_GRANT_GATED_TAB_IDS.has(tab.id)) {
              return this.authService.hasPermission(tab.resource, tab.action as 'read' | 'create' | 'update' | 'delete');
            }
            return covers(tab.resource);
          });
          if (!this.visibleTabs.find((t) => t.id === this.activeTab)) {
            this.activeTab = this.visibleTabs[0]?.id || '';
          }
          this.cdr.markForCheck();
        },
        error: () => {},
      });
    }

    if (this.bankId) {
      this.fetchBankDetails();
    } else {
      // No :id in the URL and no "own bank" on the logged-in user (a
      // platform-tier viewer landing on the Bank Admin "/bank/profile" or
      // "/bank/subscription" shortcuts) — there's no bank to show. Send
      // them to the bank list instead of rendering a blank page.
      this.isLoading = false;
      this.router.navigate(['/banks']);
    }

  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }

  // 🚀 The Parent is in charge of fetching the top-level bank data
  public fetchBankDetails() {
    this.isLoading = true;
    this.http.get<any>(`/banks/${this.bankId}`)
      .pipe(takeUntil(this.destroy$), finalize(() => {
        this.isLoading = false;
        this.cdr.detectChanges();
      }))
      .subscribe({
        next: (res) => {
          this.bank = res.data ? res.data : res;
          if (this.deploymentStatus === 'DRAFT') {
            this.checkDeployReadiness();
          }
        },
        error: (err) => this.messageService.add({ severity: 'error', summary: this.translate.instant('BANK_DETAIL.TOASTS.SYNC_FAILED'), detail: err?.error?.message || this.translate.instant('BANK_DETAIL.TOASTS.LOAD_FAILED') }),
      });
  }

public setTab(tabId: string) {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { tab: tabId },
      queryParamsHandling: 'merge', // Keeps other query params (like bankId)
      replaceUrl: true // Optional: Prevents filling browser history with tab clicks
    });
  }
}