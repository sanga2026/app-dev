import { Component, OnInit, OnDestroy, inject, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { Subject } from 'rxjs';
import { takeUntil, finalize } from 'rxjs/operators';
import { AuthService } from '../../../auth/auth.service';

// 🚀 Inject Child Tabs as you build them
import { BranchGeneralComponent } from './tabs/branch-general/branch-general.component';
import { ToastModule } from 'primeng/toast';
import { BranchUsersComponent } from './tabs/branch-users/branch-users.component';
import { BranchCustomersComponent } from './tabs/branch-customers/branch-customers.component';
import { BranchLoanApprovalsComponent } from './tabs/branch-loan-approvals/branch-loan-approvals.component';
import { GlobalAccountingComponent } from '../../../global-accounting/global-accounting.component';
import { GlobalLoansComponent } from '../../../global-loans/global-loans.component';
import { HasPermissionDirective } from '../../../../shared/directives/has-permission.directive';
import { BackButtonComponent } from '../../../../shared/components/ui/back-button/back-button.component';
import { CopyButtonComponent } from '../../../../shared/components/ui/copy-button/copy-button.component';
import { DROPDOWN_OPTIONS } from '../../../../shared/constants/dropdown-options.constant';

@Component({
  selector: 'app-branch-detail',
  standalone: true,
  imports: [
    CommonModule,
    TranslateModule,
    BackButtonComponent, CopyButtonComponent,
    BranchGeneralComponent, // 👈 The General Tab,
    BranchUsersComponent,
    BranchCustomersComponent,
    BranchLoanApprovalsComponent,
    GlobalAccountingComponent,
    GlobalLoansComponent,
    ToastModule,
    TranslateModule,
    HasPermissionDirective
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
  private translate = inject(TranslateService);
  private destroy$ = new Subject<void>();

  public bankId!: string;
  public branchId!: string;
  public branch: any = null;
  public isLoading: boolean = true;
 public activeTab: string = '';
  public currentLayout: string = 'standard';

  private readonly tiers = DROPDOWN_OPTIONS.TIERS;
  public getTierLabel(val: string): string {
    return this.tiers.find(t => t.value === val)?.label || val;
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
    { id: 'general', label: 'General Info', icon: 'pi-info-circle', resource: 'branches', action: 'read' },
    { id: 'users', label: 'Branch Staff', icon: 'pi-users', resource: 'users', action: 'read' },
    { id: 'customers', label: 'Customers', icon: 'pi-id-card', resource: 'customers', action: 'read' },
    { id: 'loan-approvals', label: 'Loan Approvers', icon: 'pi-shield', resource: 'loans', action: 'read' },
    { id: 'accounting', label: 'Accounting', icon: 'pi-chart-line', resource: 'accounting', action: 'read' },
    { id: 'loans', label: 'Loans', icon: 'pi-file', resource: 'loans', action: 'read' },
  ];
  

  public visibleTabs: any[] = [];
// Add the inject(ActivatedRoute) and inject(Router) as you have, 
// and ensure these methods are updated:

ngOnInit() {
  this.authService.dashboardLayout$?.pipe(takeUntil(this.destroy$)).subscribe((layout) => {
    this.currentLayout = layout || 'standard';
    this.cdr.markForCheck();
  });

  // 1. FILTER TABS
  this.visibleTabs = this.allBranchTabs.filter(tab => 
    this.authService.hasPermission(tab.resource, tab.action as 'read' | 'create' | 'update' | 'delete')
  );

  // 2. 🚀 SMART DEFAULT: Read from URL, fallback to first visible tab
  this.route.queryParams.pipe(takeUntil(this.destroy$)).subscribe(params => {
    const tabFromUrl = params['tab'];
    const isAllowed = this.visibleTabs.find(t => t.id === tabFromUrl);
    this.activeTab = isAllowed ? tabFromUrl : (this.visibleTabs[0]?.id || '');
    this.cdr.markForCheck();
  });

  this.bankId = this.route.snapshot.paramMap.get('bankId') || '';
  this.branchId = this.route.snapshot.paramMap.get('branchId') || ''; 

  if (this.bankId && this.branchId) {
    this.fetchBranchDetails();
  } else {
    this.isLoading = false;
  }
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