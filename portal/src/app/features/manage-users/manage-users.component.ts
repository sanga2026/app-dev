import {
  Component, OnInit, OnDestroy, inject, ChangeDetectorRef, ChangeDetectionStrategy,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, ActivatedRoute } from '@angular/router';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Subject } from 'rxjs';
import { takeUntil, finalize, debounceTime } from 'rxjs/operators';
import { TranslateModule } from '@ngx-translate/core';
import { AuthService } from '../auth/auth.service';
import { RealtimeService } from '../../core/services/realtime.service';
import { GlobalSettingsService } from '../../core/services/global-settings.service';
import { readListFilters, writeListFilters } from '../../core/utils/list-filter-sync.util';
import { HasPermissionDirective } from '../../shared/directives/has-permission.directive';
import { InfiniteScrollDirective } from '../../shared/directives/infinite-scroll.directive';
import { LoadingSkeletonComponent } from '../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { UserOnboardModalComponent } from '../../shared/components/modals/user-onboard-modal/user-onboard-modal.component';
import { ConfirmModalComponent } from '../../shared/components/modals/confirm-modal/confirm-modal.component';
import { BankFilterComponent } from '../../shared/components/ui/bank-filter/bank-filter.component';
import { BranchFilterComponent } from '../../shared/components/ui/branch-filter/branch-filter.component';
import { roleTypeLabel } from '../../shared/utils/role-type-label.util';
import { RecordCountComponent } from '../../shared/components/ui/record-count/record-count.component';

@Component({
  selector: 'app-manage-users',
  standalone: true,
  imports: [
    CommonModule, FormsModule, TranslateModule,
    HasPermissionDirective, InfiniteScrollDirective, LoadingSkeletonComponent, UserOnboardModalComponent,
    ConfirmModalComponent, BankFilterComponent, BranchFilterComponent, RecordCountComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
<div class="max-w-[1400px] mx-auto space-y-5 animate-fade-in-up">

  <!-- Page header -->
  <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
    <div>
      <h1 class="text-xl font-bold text-slate-900 dark:text-white">Manage Users</h1>
      <p class="text-sm text-slate-400 mt-0.5">
        <ng-container *ngIf="scopeLabel">{{ scopeLabel }} ·&nbsp;</ng-container>
        All users you have permission to manage
      </p>
    </div>
    <ng-container *appHasPermission="['users', 'create']">
      <button type="button" (click)="showCreateModal = true"
              class="btn-primary px-4 py-2 text-sm gap-2 shrink-0">
        <i class="pi pi-user-plus text-xs"></i> New User
      </button>
    </ng-container>
  </div>

  <!-- Search + entity-scoping dropdowns -->
  <div class="card p-4 flex flex-col sm:flex-row gap-3 items-center">
    <div class="relative flex-1">
      <i class="pi pi-search absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-sm pointer-events-none z-10"></i>
      <input type="text" [(ngModel)]="searchQuery" (ngModelChange)="onSearch()"
             placeholder="Search by name, email or username..."
             style="padding-left: 2.5rem !important"
             class="w-full pr-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700
                    bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm
                    outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 transition-all" />
    </div>
    <!-- Bank filter — platform viewer only (myBankId empty means Super Admin,
         who otherwise sees every bank's users mixed together). -->
    <app-bank-filter *ngIf="!myBankId" [selectedBankId]="selectedBankId"
                      (selectedBankIdChange)="onBankFilterChange($event)"></app-bank-filter>
    <!-- Branch filter — hidden for an already-branch-scoped viewer (they only
         have the one branch, nothing to filter). -->
    <app-branch-filter *ngIf="!myBranchId" [bankId]="branchFilterBankId()" [selectedBranchId]="selectedBranchId"
                        (selectedBranchIdChange)="onBranchFilterChange($event)"
                        placeholder="All Branches"></app-branch-filter>
    <button *ngIf="hasActiveFilters()" type="button" (click)="clearFilters()"
            class="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-slate-500 dark:text-slate-400
                   hover:text-primary-600 dark:hover:text-primary-400 hover:bg-primary-50 dark:hover:bg-primary-900/20 transition-all shrink-0">
      <i class="pi pi-filter-slash text-xs"></i> Clear Filters
    </button>
  </div>

  <!-- Status filter — its own row below the search/dropdown row. -->
  <div class="flex items-center gap-1.5 flex-wrap">
    <span class="text-[10px] font-black text-slate-400 uppercase tracking-widest mr-1">Status</span>
    <button *ngFor="let f of statusFilters" type="button"
            (click)="setStatusFilter(f.value)"
            class="px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all duration-200"
            [class.bg-primary-600]="activeStatus === f.value" [class.text-white]="activeStatus === f.value"
            [class.bg-slate-100]="activeStatus !== f.value" [class.dark:bg-slate-800]="activeStatus !== f.value"
            [class.text-slate-500]="activeStatus !== f.value">
      {{ f.label }}
    </button>
  </div>

  <!-- Loading -->
  <app-loading-skeleton *ngIf="isLoading && users.length === 0" [lines]="6"></app-loading-skeleton>

  <!-- Table -->
  <div *ngIf="users.length > 0 || (!isLoading)" class="card overflow-hidden">
    <div *ngIf="users.length > 0" class="flex items-center justify-end px-5 py-2 border-b border-slate-100 dark:border-slate-800">
      <app-record-count [loaded]="users.length" [total]="total"></app-record-count>
    </div>
    <table class="w-full data-table">
      <thead>
        <tr>
          <th>User</th>
          <th>Username</th>
          <th>Contact</th>
          <th>Bank / Branch</th>
          <th>Status</th>
          <th></th>
        </tr>
      </thead>
      <tbody>
        <!-- Empty state -->
        <tr *ngIf="!isLoading && users.length === 0">
          <td colspan="6" class="py-16 text-center">
            <div class="w-14 h-14 rounded-full bg-slate-50 dark:bg-slate-800/50 flex items-center justify-center mx-auto mb-3">
              <i class="pi pi-users text-xl text-slate-400"></i>
            </div>
            <p class="text-sm font-bold text-slate-700 dark:text-slate-300">No users found</p>
            <p class="text-xs text-slate-400 mt-1">{{ searchQuery ? 'Try a different search' : 'No users have been created yet' }}</p>
          </td>
        </tr>

        <tr *ngFor="let u of users"
            (click)="navigate(u)"
            class="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer group">

          <!-- Name + role -->
          <td>
            <div class="flex items-center gap-3">
              <div class="w-9 h-9 rounded-xl bg-gradient-to-br from-blue-500 to-cyan-500 flex items-center justify-center text-white font-bold text-sm shrink-0 uppercase">
                {{ u.firstName?.charAt(0) }}{{ u.lastName?.charAt(0) }}
              </div>
              <div>
                <p class="text-sm font-bold text-slate-900 dark:text-white">{{ u.firstName }} {{ u.lastName }}</p>
                <span class="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400">
                  {{ u.role?.name || (u.roleType ? (roleTypeLabel(u.roleType) | translate) : '—') }}
                </span>
              </div>
            </div>
          </td>

          <!-- Username -->
          <td>
            <span class="font-mono text-xs font-bold text-slate-700 dark:text-slate-300
                         bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded select-all">
              {{ u.username || '—' }}
            </span>
          </td>

          <!-- Contact -->
          <td>
            <div class="flex items-center gap-1.5 text-sm text-slate-600 dark:text-slate-400">
              <i class="pi pi-envelope text-[10px] opacity-50"></i>
              <span class="truncate max-w-[180px]">{{ u.email || '—' }}</span>
            </div>
            <div class="flex items-center gap-1.5 text-xs text-slate-400 mt-0.5">
              <i class="pi pi-phone text-[10px] opacity-50"></i>
              <span class="font-mono">{{ u.phoneNumber || '—' }}</span>
            </div>
          </td>

          <!-- Bank / Branch scope -->
          <td>
            <div *ngIf="u.bank?.name" class="text-xs font-semibold text-slate-700 dark:text-slate-300">
              <i class="pi pi-building-columns text-[10px] text-slate-400 mr-1"></i>{{ u.bank.name }}
            </div>
            <div *ngIf="u.branch?.name" class="text-[10px] text-slate-400 mt-0.5">
              <i class="pi pi-sitemap text-[9px] mr-1"></i>{{ u.branch.name }}
            </div>
            <span *ngIf="!u.bank?.name && !u.branch?.name" class="badge badge-purple text-[10px]">System</span>
          </td>

          <!-- Status toggle -->
          <td (click)="$event.stopPropagation()">
            <div class="flex items-center gap-2.5">
              <ng-container *appHasPermission="['users', 'update']">
                <button type="button" (click)="toggleStatus(u)" [disabled]="u.isUpdating"
                        class="relative inline-flex h-5 w-9 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent
                               transition-colors duration-200 ease-in-out focus:outline-none disabled:opacity-60"
                        [class.bg-green-500]="u.isActive" [class.dark:bg-green-600]="u.isActive"
                        [class.bg-slate-300]="!u.isActive" [class.dark:bg-slate-700]="!u.isActive">
                  <span class="pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow
                               flex items-center justify-center transition-transform duration-200"
                        [class.translate-x-4]="u.isActive" [class.translate-x-0]="!u.isActive">
                    <i *ngIf="u.isUpdating" class="pi pi-spinner pi-spin text-[8px] text-primary-600"></i>
                  </span>
                </button>
              </ng-container>
              <span class="text-[10px] font-bold uppercase tracking-widest w-16"
                    [class.text-green-600]="u.isActive" [class.dark:text-green-400]="u.isActive"
                    [class.text-slate-400]="!u.isActive">
                {{ u.isActive ? 'Active' : 'Inactive' }}
              </span>
              <span *ngIf="u.isLocked" class="badge badge-red text-[9px] flex items-center gap-1">
                <i class="pi pi-lock text-[9px]"></i>Locked
              </span>
            </div>
          </td>

          <!-- Chevron -->
          <td class="text-right">
            <button class="h-8 w-8 text-slate-400 group-hover:text-primary-600 hover:bg-primary-50 dark:hover:bg-primary-900/30 rounded transition-colors">
              <i class="pi pi-chevron-right text-xs"></i>
            </button>
          </td>
        </tr>
      </tbody>
    </table>

    <!-- Auto-loads the next page as this sentinel scrolls into view. -->
    <div *ngIf="hasMore" appInfiniteScroll [scrollDisabled]="isLoading" (scrolled)="fetch(true)"
         class="flex justify-center items-center gap-2 px-5 py-4 border-t border-slate-100 dark:border-slate-800 min-h-[52px]">
      <ng-container *ngIf="isLoading">
        <i class="pi pi-spin pi-spinner text-slate-400 text-sm"></i>
        <span class="text-xs text-slate-400">{{ 'COMMON.MISC.LOADING' | translate }}</span>
      </ng-container>
    </div>
  </div>

</div>

<!-- New User modal — bank/branch pre-filled from JWT, editable for super admin -->
<ng-container *appHasPermission="['users', 'create']">
  <app-user-onboard-modal
    [(visible)]="showCreateModal"
    [bankId]="myBankId"
    [branchId]="myBranchId"
    (onUserCreated)="handleCreated($event)">
  </app-user-onboard-modal>
</ng-container>

<app-confirm-modal
  [visible]="showStatusConfirm"
  [isProcessing]="isTogglingStatus"
  [title]="pendingStatusToggle?.isActive ? 'Deactivate User?' : 'Activate User?'"
  [confirmText]="pendingStatusToggle?.isActive ? 'Yes, Deactivate' : 'Yes, Activate'"
  processingText="Updating..."
  (confirm)="confirmStatusToggle()"
  (visibleChange)="cancelStatusToggle()">
  Are you sure you want to {{ pendingStatusToggle?.isActive ? 'deactivate' : 'activate' }} <strong>{{ pendingStatusToggle?.firstName }} {{ pendingStatusToggle?.lastName }}</strong>?
</app-confirm-modal>
  `,
})
export class ManageUsersComponent implements OnInit, OnDestroy {
  private authService = inject(AuthService);
  private realtimeService = inject(RealtimeService);
  private http        = inject(HttpClient);
  private globalSettings = inject(GlobalSettingsService);
  readonly cdr        = inject(ChangeDetectorRef);
  readonly router     = inject(Router);
  private route       = inject(ActivatedRoute);
  private destroy$    = new Subject<void>();
  private searchTimer: any;
  readonly roleTypeLabel = roleTypeLabel;

  // Scope from JWT — pre-fills the modal; SUPER_ADMIN has no bankId → modal is fully editable
  myBankId   = '';
  myBranchId = '';
  scopeLabel = '';

  users: any[]  = [];
  isLoading     = false;
  hasMore       = false;
  offset        = 0;
  total         = 0;
  readonly limit = this.globalSettings.getDefaultPageSize();

  searchQuery   = '';
  activeStatus  = 'ALL';
  selectedBankId: string | null = null;
  selectedBranchId: string | null = null;
  showCreateModal = false;

  branchFilterBankId(): string | null {
    return this.myBankId || this.selectedBankId;
  }

  readonly statusFilters = [
    { label: 'All',      value: 'ALL'    },
    { label: 'Active',   value: 'active' },
    { label: 'Inactive', value: 'inactive' },
  ];

  ngOnInit() {
    const profile = this.authService.getUserProfile();
    this.myBankId   = profile?.bankId   || '';
    this.myBranchId = profile?.branchId || '';

    // Build scope label for the subtitle
    if (this.myBranchId) this.scopeLabel = 'Branch scope';
    else if (this.myBankId) this.scopeLabel = 'Bank scope';
    else this.scopeLabel = '';  // super admin — no scope restriction shown

    // Restore filters from the URL — survives a detail-page-and-back trip
    // (BackButtonComponent's Location.back() lands on this exact URL) and a
    // hard refresh (they're literally part of the current URL already).
    const qp = readListFilters(this.route);
    if (qp['search']) this.searchQuery = qp['search'];
    if (qp['status']) this.activeStatus = qp['status'];
    if (qp['bankId']) this.selectedBankId = qp['bankId'];
    if (qp['branchId']) this.selectedBranchId = qp['branchId'];

    this.fetch();

    // Live: a user created/edited/removed anywhere in scope refreshes the list.
    this.realtimeService.onResource('users')
      .pipe(debounceTime(500), takeUntil(this.destroy$))
      .subscribe(() => this.fetch());
  }

  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); clearTimeout(this.searchTimer); }

  private persistFilters() {
    writeListFilters(this.router, this.route, {
      search: this.searchQuery,
      status: this.activeStatus,
      bankId: this.selectedBankId,
      branchId: this.selectedBranchId,
    });
  }

  fetch(more = false) {
    if (!more) { this.offset = 0; this.users = []; }
    this.isLoading = true;
    this.cdr.detectChanges();

    let params = new HttpParams()
      .set('search', this.searchQuery)
      .set('limit', this.limit)
      .set('offset', this.offset);

    if (this.activeStatus === 'active')   params = params.set('isActive', 'true');
    if (this.activeStatus === 'inactive') params = params.set('isActive', 'false');
    if (this.selectedBankId) params = params.set('bankId', this.selectedBankId);
    if (this.selectedBranchId) params = params.set('branchId', this.selectedBranchId);

    // The API automatically scopes by the requester's bankId — super admin sees all
    this.http.get<any>('/users', { params })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoading = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => {
          const data = r.data ?? r ?? [];
          this.users   = more ? [...this.users, ...data] : data;
          this.offset += data.length;
          this.hasMore  = r.meta ? r.meta.hasMore : data.length === this.limit;
          this.total    = r.meta ? r.meta.total : this.users.length;
          this.cdr.detectChanges();
        },
        error: () => this.cdr.detectChanges(),
      });
  }

  onSearch() {
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => { this.persistFilters(); this.fetch(); }, 350);
  }

  setStatusFilter(status: string) { this.activeStatus = status; this.persistFilters(); this.fetch(); }
  onBankFilterChange(bankId: string | null) {
    this.selectedBankId = bankId;
    this.selectedBranchId = null;
    this.persistFilters();
    this.fetch();
  }
  onBranchFilterChange(branchId: string | null) { this.selectedBranchId = branchId; this.persistFilters(); this.fetch(); }

  hasActiveFilters(): boolean {
    return !!this.searchQuery || this.activeStatus !== 'ALL' || !!this.selectedBankId || !!this.selectedBranchId;
  }

  clearFilters() {
    this.searchQuery = '';
    this.activeStatus = 'ALL';
    this.selectedBankId = null;
    this.selectedBranchId = null;
    this.persistFilters();
    this.fetch();
  }

  pendingStatusToggle: any = null;
  showStatusConfirm = false;
  isTogglingStatus = false;

  toggleStatus(u: any) {
    this.pendingStatusToggle = u;
    this.showStatusConfirm = true;
  }

  cancelStatusToggle() {
    this.showStatusConfirm = false;
    this.pendingStatusToggle = null;
  }

  confirmStatusToggle() {
    const u = this.pendingStatusToggle;
    if (!u) return;
    u.isUpdating = true;
    this.isTogglingStatus = true;
    this.cdr.detectChanges();
    this.http.patch(`/users/${u.id}/status`, { isActive: !u.isActive })
      .pipe(takeUntil(this.destroy$), finalize(() => {
        u.isUpdating = false;
        this.isTogglingStatus = false;
        this.showStatusConfirm = false;
        this.pendingStatusToggle = null;
        this.cdr.detectChanges();
      }))
      .subscribe({
        next: () => { u.isActive = !u.isActive; this.cdr.detectChanges(); },
        error: () => this.cdr.detectChanges(),
      });
  }

  navigate(u: any) {
    // Navigate to the shared user-detail page with the correct bank/branch context
    const bankId   = u.bankId   || this.myBankId   || '';
    const branchId = u.branchId || this.myBranchId || '';
    if (branchId && bankId) {
      // Keeps the sidebar on "Manage Users" instead of jumping to "Banks" —
      // the target route only lives under /banks/... for routing reasons.
      this.router.navigate(['/banks', bankId, 'branches', branchId, 'staff', u.id], { queryParams: { from: '/users' } });
    } else if (bankId) {
      this.router.navigate(['/banks', bankId, 'users', u.id], { queryParams: { from: '/users' } });
    } else {
      // System-level user (super admin) — no bank context
      this.router.navigate(['/users', u.id]);
    }
  }

  handleCreated(u: any) {
    this.users.unshift(u);
    this.cdr.detectChanges();
  }
}
