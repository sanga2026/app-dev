import { Component, OnInit, OnDestroy, inject, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { Subject } from 'rxjs';
import { takeUntil, finalize } from 'rxjs/operators';
import { AuthService } from '../../../auth/auth.service';

// 🚀 Inject Child Tabs as you build them
import { BranchGeneralComponent } from './tabs/branch-general/branch-general.component';
import { ToastModule } from 'primeng/toast';
import { TooltipModule } from 'primeng/tooltip';
import { BranchUsersComponent } from './tabs/branch-users/branch-users.component';
import { BranchCustomersComponent } from './tabs/branch-customers/branch-customers.component';
import { BranchLoanApprovalLimitsComponent } from '../../../branch/branch-loan-approval-limits/branch-loan-approval-limits.component';
import { BranchSubscriptionComponent } from './tabs/branch-subscription/branch-subscription.component';
import { BranchNumberRangesComponent } from '../../../../shared/components/number-ranges/branch-number-ranges/branch-number-ranges.component';
import { GlobalAccountingComponent } from '../../../global-accounting/global-accounting.component';
import { GlobalLoansComponent } from '../../../global-loans/global-loans.component';
import { BranchTransactionsComponent } from '../../../branch/branch-transactions/branch-transactions.component';
import { LedgerComponent } from '../../../ledger/ledger.component';
import { InvestmentsComponent } from '../../../investments/investments.component';
import { BackButtonComponent } from '../../../../shared/components/ui/back-button/back-button.component';
import { CopyButtonComponent } from '../../../../shared/components/ui/copy-button/copy-button.component';
import { ButtonComponent } from '../../../../shared/components/ui/button/button.component';
import { ConfirmModalComponent } from '../../../../shared/components/modals/confirm-modal/confirm-modal.component';
import { DROPDOWN_OPTIONS } from '../../../../shared/constants/dropdown-options.constant';
import { SupportGrantsService } from '../../../../core/services/support-grants.service';
import { BranchDeployChecklist } from '../../../../shared/models/bank.model';
import { ChangeHistoryModalComponent } from '../../../../shared/components/modals/change-history-modal/change-history-modal.component';

import { LifecycleReasonComponent, emptyReason, reasonComplete } from '../../../../shared/components/ui/lifecycle-reason/lifecycle-reason.component';
@Component({
  selector: 'app-branch-detail',
  standalone: true,
  imports: [
    LifecycleReasonComponent,
    CommonModule,
    TranslateModule,
    RouterModule,
    BackButtonComponent, CopyButtonComponent, ButtonComponent, ConfirmModalComponent,
    BranchGeneralComponent, // 👈 The General Tab,
    BranchUsersComponent,
    BranchCustomersComponent,
    BranchLoanApprovalLimitsComponent,
    BranchSubscriptionComponent,
    BranchNumberRangesComponent,
    GlobalAccountingComponent,
    GlobalLoansComponent, BranchTransactionsComponent, LedgerComponent, InvestmentsComponent,
    ToastModule,
    TooltipModule,
    TranslateModule,
    ChangeHistoryModalComponent,
  ],
  templateUrl: './branch-detail.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BranchDetailComponent implements OnInit, OnDestroy {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private http = inject(HttpClient);
  private messageService = inject(MessageService);
  private cdr = inject(ChangeDetectorRef);
  private authService = inject(AuthService);
  private grantsService = inject(SupportGrantsService);
  private translate = inject(TranslateService);
  private destroy$ = new Subject<void>();
  private isPlatformScoped = false;

  public bankId!: string;
  public branchId!: string;
  public branch: any = null;
  public isLoading: boolean = true;

  public showChangeHistory = false;

  /** Already-translated field-key → label map for the shared change-history
   * modal — see that component's own doc comment on why it stays
   * caller-supplied rather than hardcoded there. */
  public get changeHistoryFieldLabels(): Record<string, string> {
    const keys = ['name', 'email', 'phone', 'addressLine1', 'addressLine2', 'city', 'state', 'postalCode', 'managerId', 'cashRetentionLimit', 'gstin', 'isActive'];
    const map: Record<string, string> = {};
    for (const k of keys) {
      const key = 'BRANCH_DETAIL.GENERAL.CHANGE_LOG.FIELDS.' + k;
      const translated = this.translate.instant(key);
      if (translated !== key) map[k] = translated;
    }
    return map;
  }

  /** The branch's own manager is always staff of this same branch. */
  public get managerLink(): any[] | null {
    if (!this.branch?.managerId || !this.bankId || !this.branchId) return null;
    return ['/banks', this.bankId, 'branches', this.branchId, 'staff', this.branch.managerId];
  }
 public activeTab: string = '';
  public currentLayout: string = 'standard';

  private readonly tiers = DROPDOWN_OPTIONS.TIERS;
  public getTierLabel(val: string): string {
    return this.tiers.find(t => t.value === val)?.label || val;
  }

  // --- Activation / readiness checklist — lives here (persistent header),
  // NOT inside the Subscription tab, mirroring exactly where
  // BankDetailComponent puts the bank's own deploy checklist: always
  // visible regardless of which tab is selected, not something you have to
  // click into a specific tab to discover. See BranchesService.
  // getDeployChecklist()/deploy() on the backend. ---
  public deployChecklist: BranchDeployChecklist | null = null;
  public isLoadingChecklist = false;

  /** Single accurate 3-state read of the branch's own isActive/activatedAt
   * pair — replaces what used to be a plain isActive-driven Active/Inactive
   * badge, which showed "Inactive" for a branch that simply hadn't been
   * activated yet, indistinguishable from one deliberately suspended after
   * being live. Sourced straight from `branch` (available as soon as
   * fetchBranchDetails() resolves), not from the separate checklist fetch —
   * mirrors BankDetailComponent's own deploymentStatus getter reading
   * straight off `bank` rather than waiting on its checklist call. */
  public get activationState(): 'PENDING' | 'ACTIVE' | 'SUSPENDED' {
    if (!this.branch?.activatedAt) return 'PENDING';
    return this.branch.isActive ? 'ACTIVE' : 'SUSPENDED';
  }
  public isDeploying = false;
  public isUndeploying = false;
  public isResuming = false;
  public showUndeployConfirm = false;
  public showResumeConfirm = false;

  /** Bank-tier (Bank Admin) or platform — mirrors
   * BranchesController.assertBankTierOrPlatform(). A branch's own staff
   * (L3+) can see the checklist but never act on it. */
  public canManage(): boolean {
    const level = this.authService.getUserProfile()?.hierarchyLevel;
    return level === 'L1' || level === 'L2';
  }

  private readonly checklistLabelKeys: Record<string, string> = {
    STAFF: 'BRANCH_DETAIL.SUBSCRIPTION.CHECKLIST.STAFF_LABEL',
    // This branch's OWN deposit (BANK_AND_BRANCH billing only) — deliberately
    // its own distinct wording, not the shared PRODUCTS/RANGES/DEPOSIT
    // labels below, since under BANK_AND_BRANCH billing this item can sit
    // on the same page as BANK_SUBSCRIPTION_DEPOSIT (the bank's own
    // deposit) — two different things must never render the same sentence.
    SUBSCRIPTION_DEPOSIT: 'BRANCH_DETAIL.SUBSCRIPTION.CHECKLIST.SUBSCRIPTION_DEPOSIT_LABEL',
    // Bank-level baseline items, prefixed BANK_ by BranchesService.
    // getDeployChecklist() — reuse the EXACT same labels the Dashboard's
    // setup checklist and BankDetailComponent use for these, so the same
    // underlying check reads identically everywhere it appears in the app.
    BANK_PRODUCTS: 'BANK_DETAIL.DEPLOY.CHECKLIST.PRODUCTS_LABEL',
    BANK_NUMBER_RANGES: 'BANK_DETAIL.DEPLOY.CHECKLIST.RANGES_LABEL',
    NUMBER_RANGES: 'NUMBER_RANGES.CARDS.CHECK_LABEL',
    BANK_SUBSCRIPTION_DEPOSIT: 'BANK_DETAIL.DEPLOY.CHECKLIST.DEPOSIT_LABEL',
  };

  public checklistLabel(key: string): string {
    return this.translate.instant(this.checklistLabelKeys[key] ?? key);
  }

  private readonly rangeTypeLabelKeys: Record<string, string> = {
    BRANCH: 'BANK_DETAIL.DEPLOY.CHECKLIST.RANGE_TYPE.BRANCH',
    CUSTOMER: 'BANK_DETAIL.DEPLOY.CHECKLIST.RANGE_TYPE.CUSTOMER',
    SAVINGS: 'BANK_DETAIL.DEPLOY.CHECKLIST.RANGE_TYPE.SAVINGS',
    LOAN: 'BANK_DETAIL.DEPLOY.CHECKLIST.RANGE_TYPE.LOAN',
    LOAN_ACCOUNT: 'BANK_DETAIL.DEPLOY.CHECKLIST.RANGE_TYPE.LOAN_ACCOUNT',
  };
  private rangeTypeLabel(type: string): string {
    const key = this.rangeTypeLabelKeys[type];
    return key ? this.translate.instant(key) : type;
  }

  private readonly productCategoryLabelKeys: Record<string, string> = {
    SAVINGS: 'BANK_DETAIL.DEPLOY.CHECKLIST.PRODUCT_CATEGORY.SAVINGS',
    LOAN: 'BANK_DETAIL.DEPLOY.CHECKLIST.PRODUCT_CATEGORY.LOAN',
    SHARE: 'BANK_DETAIL.DEPLOY.CHECKLIST.PRODUCT_CATEGORY.SHARE',
  };
  private productCategoryLabel(category: string): string {
    const key = this.productCategoryLabelKeys[category];
    return key ? this.translate.instant(key) : category;
  }

  /** A Bank Admin can act on the bank-level PRODUCTS/NUMBER_RANGES items
   * from right here (they own that setup); BANK_SUBSCRIPTION_DEPOSIT is
   * platform-only — same reasoning as DashboardComponent.
   * isBankAdminActionable(), reused verbatim for the same item appearing
   * on this page. */
  public isBankAdminActionable(key: string): boolean {
    return key !== 'BANK_SUBSCRIPTION_DEPOSIT';
  }

  private readonly checklistRouteMap: Record<string, string> = {
    BANK_PRODUCTS: '/account-products',
    BANK_NUMBER_RANGES: '/number-ranges',
  };
  public checklistRoute(key: string): string {
    return this.checklistRouteMap[key] ?? '/';
  }

  public goToChecklistItem(key: string): void {
    this.router.navigate([this.checklistRoute(key)]);
  }

  public checklistDetail(item: { key: string; passed: boolean; meta: any }): string {
    const m = item.meta || {};
    switch (item.key) {
      case 'STAFF':
        return item.passed
          ? this.translate.instant('BRANCH_DETAIL.SUBSCRIPTION.CHECKLIST.STAFF_PASS', { count: m.staffCount })
          : this.translate.instant('BRANCH_DETAIL.SUBSCRIPTION.CHECKLIST.STAFF_FAIL');
      case 'SUBSCRIPTION_DEPOSIT':
        return item.passed
          ? this.translate.instant('BRANCH_DETAIL.SUBSCRIPTION.CHECKLIST.SUBSCRIPTION_DEPOSIT_PASS')
          : this.translate.instant('BRANCH_DETAIL.SUBSCRIPTION.CHECKLIST.SUBSCRIPTION_DEPOSIT_FAIL');
      case 'BANK_PRODUCTS':
        return item.passed
          ? this.translate.instant('BANK_DETAIL.DEPLOY.CHECKLIST.PRODUCTS_PASS')
          : this.translate.instant('BANK_DETAIL.DEPLOY.CHECKLIST.PRODUCTS_FAIL', { categories: (m.missingCategories || []).map((c: string) => this.productCategoryLabel(c)).join(', ') });
      case 'BANK_NUMBER_RANGES':
        return item.passed
          ? this.translate.instant('BANK_DETAIL.DEPLOY.CHECKLIST.RANGES_PASS')
          : this.translate.instant('BANK_DETAIL.DEPLOY.CHECKLIST.RANGES_FAIL', { types: (m.missingTypes || []).map((t: string) => this.rangeTypeLabel(t)).join(', ') });
      case 'NUMBER_RANGES':
        return item.passed
          ? this.translate.instant('NUMBER_RANGES.CARDS.CHECK_PASS')
          : this.translate.instant('NUMBER_RANGES.CARDS.CHECK_FAIL', { count: (m.missingTypes || []).length });
      case 'BANK_SUBSCRIPTION_DEPOSIT':
        if (!m.hasSubscription) return this.translate.instant('BANK_DETAIL.DEPLOY.CHECKLIST.DEPOSIT_NO_PLAN');
        return item.passed
          ? this.translate.instant('BANK_DETAIL.DEPLOY.CHECKLIST.DEPOSIT_PASS')
          : this.translate.instant('BANK_DETAIL.DEPLOY.CHECKLIST.DEPOSIT_FAIL');
      default:
        return '';
    }
  }

  public fetchChecklist() {
    if (!this.bankId || !this.branchId) return;
    this.isLoadingChecklist = true;
    this.http.get<any>(`/banks/${this.bankId}/branches/${this.branchId}/deploy-checklist`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingChecklist = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (res) => { this.deployChecklist = res.data ?? res; },
        error: () => { this.deployChecklist = null; },
      });
  }

  public activateBranch() {
    if (this.isDeploying || !this.deployChecklist?.ready) return;
    this.isDeploying = true;
    this.http.post<any>(`/banks/${this.bankId}/branches/${this.branchId}/deploy`, {})
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isDeploying = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (res) => {
          if (res.success === false) {
            this.messageService.add({ severity: 'warn', summary: this.translate.instant('BANK_DETAIL.DEPLOY.NOT_READY'), detail: res.message });
          } else {
            this.messageService.add({ severity: 'success', summary: this.translate.instant('COMMON.SUCCESS'), detail: res.message || this.translate.instant('BRANCH_DETAIL.SUBSCRIPTION.ACTIVATED') });
          }
          this.fetchChecklist();
          this.fetchBranchDetails();
        },
        error: (err) => this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('BRANCH_DETAIL.SUBSCRIPTION.ACTIVATE_FAILED') }),
      });
  }

  public undeployReason = emptyReason();
  public undeployReasonError = false;

  public requestUndeploy() {
    this.undeployReason = emptyReason();
    this.undeployReasonError = false;
    this.showUndeployConfirm = true;
  }

  public cancelUndeployConfirm() {
    this.showUndeployConfirm = false;
  }

  public undeployBranch() {
    if (!reasonComplete(this.undeployReason)) {
      this.undeployReasonError = true;
      this.cdr.markForCheck();
      return;
    }
    this.isUndeploying = true;
    this.http.patch<any>(`/banks/${this.bankId}/branches/${this.branchId}/status`, { isActive: false, ...this.undeployReason })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isUndeploying = false; this.showUndeployConfirm = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (res) => {
          this.messageService.add({ severity: 'success', summary: this.translate.instant('COMMON.SUCCESS'), detail: res.message || this.translate.instant('BRANCH_DETAIL.SUBSCRIPTION.UNDEPLOYED') });
          this.fetchChecklist();
          this.fetchBranchDetails();
        },
        error: (err) => this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('BRANCH_DETAIL.SUBSCRIPTION.UNDEPLOY_FAILED') }),
      });
  }

  public requestResume() {
    this.showResumeConfirm = true;
  }

  public cancelResumeConfirm() {
    this.showResumeConfirm = false;
  }

  public resumeBranch() {
    this.isResuming = true;
    this.http.patch<any>(`/banks/${this.bankId}/branches/${this.branchId}/status`, { isActive: true })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isResuming = false; this.showResumeConfirm = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (res) => {
          this.messageService.add({ severity: 'success', summary: this.translate.instant('COMMON.SUCCESS'), detail: res.message || this.translate.instant('BRANCH_DETAIL.SUBSCRIPTION.RESUMED') });
          this.fetchChecklist();
          this.fetchBranchDetails();
        },
        error: (err) => this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('BRANCH_DETAIL.SUBSCRIPTION.RESUME_FAILED') }),
      });
  }

  // 📚 Dynamic Tab Configuration for Branches
  // 'accounting'/'loans' replace what used to be dead 'transactions'/
  // 'products' placeholder entries — those keyed off resources ('transactions',
  // 'products') that don't exist anywhere in the permission matrix, so they
  // could never actually show for anyone. These key off the real
  // 'accounting'/'loans' resources the matching global nav items already use,
  // so visibility here matches exactly who can already reach that same data
  // via /accounting or /loans.
 private readonly allBranchTabs = [
    { id: 'general', label: 'BRANCH_DETAIL.TABS.GENERAL', icon: 'pi-info-circle', resource: 'branches', action: 'read' },
    { id: 'users', label: 'BRANCH_DETAIL.TABS.USERS', icon: 'pi-users', resource: 'users', action: 'read' },
    { id: 'customers', label: 'BRANCH_DETAIL.TABS.CUSTOMERS', icon: 'pi-id-card', resource: 'customers', action: 'read' },
    { id: 'loan-approvals', label: 'BRANCH_DETAIL.TABS.LOAN_APPROVALS', icon: 'pi-shield', resource: 'loan-approval-limits', action: 'read' },
    { id: 'accounting', label: 'BRANCH_DETAIL.TABS.ACCOUNTING', icon: 'pi-chart-line', resource: 'accounting', action: 'read' },
    { id: 'loans', label: 'BRANCH_DETAIL.TABS.LOANS', icon: 'pi-file', resource: 'loans', action: 'read' },
    // Head office's window on the branch's money, view only — each needs the
    // same read permission as the matching page in the admin's role.
    { id: 'transactions', label: 'BRANCH_DETAIL.TABS.TRANSACTIONS', icon: 'pi-arrow-right-arrow-left', resource: 'accounting', action: 'read' },
    { id: 'ledger', label: 'BRANCH_DETAIL.TABS.LEDGER', icon: 'pi-book', resource: 'general-ledger', action: 'read' },
    { id: 'investments', label: 'BRANCH_DETAIL.TABS.INVESTMENTS', icon: 'pi-briefcase', resource: 'investments', action: 'read' },
    { id: 'number-ranges', label: 'BRANCH_DETAIL.TABS.NUMBER_RANGES', icon: 'pi-sort-numeric-up', resource: 'number-ranges', action: 'read' },
    { id: 'subscription', label: 'BRANCH_DETAIL.TABS.SUBSCRIPTION', icon: 'pi-wallet', resource: 'branches', action: 'read' },
  ];
  

  public visibleTabs: any[] = [];
// Add the inject(ActivatedRoute) and inject(Router) as you have, 
// and ensure these methods are updated:

ngOnInit() {
  this.authService.dashboardLayout$?.pipe(takeUntil(this.destroy$)).subscribe((layout) => {
    this.currentLayout = layout || 'standard';
    this.cdr.markForCheck();
  });

  this.bankId = this.route.snapshot.paramMap.get('bankId') || '';
  this.branchId = this.route.snapshot.paramMap.get('branchId') || '';
  const profile = this.authService.getUserProfile();
  this.isPlatformScoped = !!profile && !profile.bankId && !profile.branchId;

  // 1. FILTER TABS — static-permission pass; see recomputeVisibleTabs()'s
  // own comment for why a platform-scoped viewer needs a second, grant-
  // aware pass below instead of trusting this one alone.
  this.visibleTabs = this.recomputeVisibleTabs();

  // 2. 🚀 SMART DEFAULT: Read from URL, fallback to first visible tab
  this.route.queryParams.pipe(takeUntil(this.destroy$)).subscribe(params => {
    const tabFromUrl = params['tab'];
    const isAllowed = this.visibleTabs.find(t => t.id === tabFromUrl);
    this.activeTab = isAllowed ? tabFromUrl : (this.visibleTabs[0]?.id || '');
    this.cdr.markForCheck();
  });

  if (this.bankId && this.branchId) {
    this.fetchBranchDetails();
    this.fetchChecklist();
  } else {
    this.isLoading = false;
  }

  // Every tab on this page needs one of PLATFORM_RESTRICTED_RESOURCES's
  // resources (branches/users/customers/loan-approval-limits/accounting/
  // loans) — none of that is standing-visible to a platform-scoped viewer
  // regardless of what the static role matrix says for it (e.g. 'users'
  // reads FULL_ACCESS there for unrelated platform-native reasons — see
  // that constant's own doc comment). Only an active support-access grant
  // for THIS bank can re-admit any of them, resolved once here and applied
  // uniformly — unlike BankDetailComponent, no per-tab dual-use/guard-
  // blocked distinction is needed since every tab here falls in the same
  // bucket.
  if (this.isPlatformScoped && this.bankId) {
    this.grantsService.refresh().pipe(takeUntil(this.destroy$)).subscribe({
      next: () => {
        this.visibleTabs = this.recomputeVisibleTabs();
        if (!this.visibleTabs.find((t) => t.id === this.activeTab)) {
          this.activeTab = this.visibleTabs[0]?.id || '';
        }
        this.cdr.markForCheck();
      },
      error: () => {},
    });
  }
}

private recomputeVisibleTabs(): any[] {
  return this.allBranchTabs.filter((tab) => {
    if (!this.isPlatformScoped) {
      // The plan & bills tab also needs Billing → View bill.
      if (tab.id === 'subscription' && !this.authService.hasPermission('billing', 'read')) return false;
      return this.authService.hasPermission(tab.resource, tab.action as 'read' | 'create' | 'update' | 'delete');
    }
    return this.bankId ? this.grantsService.covers(this.bankId, tab.resource) : false;
  });
}

// 3. 🚀 Update URL instead of local state
public setTab(tabId: string) {
  this.router.navigate([], {
    relativeTo: this.route,
    queryParams: { tab: tabId },
    queryParamsHandling: 'merge', 
    replaceUrl: true 
  });
}

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }

  public fetchBranchDetails() {
    this.isLoading = true;
    this.http.get<any>(`/banks/${this.bankId}/branches/${this.branchId}`)
      .pipe(takeUntil(this.destroy$), finalize(() => {
        this.isLoading = false;
        this.cdr.detectChanges();
      }))
      .subscribe({
        next: (res) => { this.branch = res.data ? res.data : res; },
        error: (err) => {
          this.messageService.add({ severity: 'error', summary: this.translate.instant('BRANCH_DETAIL.TOASTS.SYNC_FAILED'), detail: err?.error?.message || this.translate.instant('BRANCH_DETAIL.TOASTS.LOAD_FAILED') });
          this.router.navigate(['/banks', this.bankId]);
        },
      });
  }
}