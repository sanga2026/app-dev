import {
  Component, OnInit, OnDestroy, inject, ChangeDetectorRef, ChangeDetectionStrategy,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, ActivatedRoute, RouterModule } from '@angular/router';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Subject } from 'rxjs';
import { takeUntil, finalize, debounceTime } from 'rxjs/operators';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { AuthService } from '../auth/auth.service';
import { RealtimeService } from '../../core/services/realtime.service';
import { GlobalSettingsService } from '../../core/services/global-settings.service';
import { readListFilters, writeListFilters } from '../../core/utils/list-filter-sync.util';
import { HasPermissionDirective } from '../../shared/directives/has-permission.directive';
import { InfiniteScrollDirective } from '../../shared/directives/infinite-scroll.directive';
import { LoadingSkeletonComponent } from '../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { UserOnboardModalComponent } from '../../shared/components/modals/user-onboard-modal/user-onboard-modal.component';
import { ConfirmModalComponent } from '../../shared/components/modals/confirm-modal/confirm-modal.component';
import { BranchFilterComponent } from '../../shared/components/ui/branch-filter/branch-filter.component';
import { roleTypeLabel } from '../../shared/utils/role-type-label.util';
import { canManageUser } from '../../shared/utils/can-manage-user.util';
import { RecordCountComponent } from '../../shared/components/ui/record-count/record-count.component';
import { SearchSelectComponent, SearchSelectOption } from '../../shared/components/ui/search-select/search-select.component';
import { ButtonComponent } from '../../shared/components/ui/button/button.component';
import { BankAdminsComponent } from './bank-admins/bank-admins.component';
import { USER_DUTIES } from '../../shared/utils/user-duties.util';

@Component({
  selector: 'app-manage-users',
  standalone: true,
  imports: [
    CommonModule, FormsModule, TranslateModule, RouterModule,
    HasPermissionDirective, InfiniteScrollDirective, LoadingSkeletonComponent, UserOnboardModalComponent,
    ConfirmModalComponent, BranchFilterComponent, RecordCountComponent, SearchSelectComponent,
    ButtonComponent, BankAdminsComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './manage-users.component.html',
})
export class ManageUsersComponent implements OnInit, OnDestroy {
  private authService = inject(AuthService);
  private realtimeService = inject(RealtimeService);
  private http        = inject(HttpClient);
  private globalSettings = inject(GlobalSettingsService);
  private translate   = inject(TranslateService);
  readonly cdr        = inject(ChangeDetectorRef);
  readonly router     = inject(Router);
  private route       = inject(ActivatedRoute);
  private destroy$    = new Subject<void>();
  private searchTimer: any;
  readonly roleTypeLabel = roleTypeLabel;

  // Scope from JWT — pre-fills the modal; PLATFORM_OWNER has no bankId → modal is fully editable
  myBankId   = '';
  myBranchId = '';
  private me: any = null;

  /** Duty icons on each row (no tooltip text needed beyond the label). */
  readonly duties = USER_DUTIES.filter(d => d.flag !== 'isManager');
  hasDuties(u: any): boolean { return this.duties.some(d => !!u?.[d.flag]); }
  /** Avatar colour by level: platform violet, head office indigo, manager level sky, staff teal. */
  avatarClass(u: any): string {
    return ({ L1: 'bg-violet-500', L2: 'bg-indigo-500', L3: 'bg-sky-500', L4: 'bg-teal-500' } as Record<string, string>)[u?.hierarchyLevel] ?? 'bg-slate-400';
  }

  /** May the signed-in person change this user? Others are view-only. */
  canManage(u: any): boolean { return canManageUser(this.me, u); }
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
  /** Role filter: a role id, or a role type such as SUPPORT from an old link. */
  selectedRole: string | null = null;
  roles: { id: string; name: string; role: string }[] = [];
  showCreateModal = false;

  get roleSelectOptions(): SearchSelectOption[] {
    return this.roles.map((r) => ({ value: r.id, label: r.name }));
  }

  branchFilterBankId(): string | null {
    return this.myBankId || this.selectedBankId;
  }

  readonly statusFilters = [
    { label: 'COMMON.FILTERS.ALL', value: 'ALL'    },
    { label: 'COMMON.ACTIVE',      value: 'active' },
    { label: 'COMMON.INACTIVE',    value: 'inactive' },
  ];

  get statusSelectOptions(): SearchSelectOption[] {
    return this.statusFilters.map((f) => ({ value: f.value, label: this.translate.instant(f.label) }));
  }

  /** Platform viewers get a second tab: the admin of every bank we onboarded. */
  view: 'team' | 'bank-admins' = 'team';
  get showBankAdminsTab(): boolean {
    return !this.myBankId && !this.myBranchId && this.authService.hasPermission('platform-customers', 'read');
  }

  setView(v: 'team' | 'bank-admins') {
    this.view = v;
    this.router.navigate([], { relativeTo: this.route, queryParams: { view: v === 'team' ? null : v }, queryParamsHandling: 'merge', replaceUrl: true });
    this.cdr.markForCheck();
  }

  ngOnInit() {
    const profile = this.authService.getUserProfile();
    this.myBankId   = profile?.bankId   || '';
    this.myBranchId = profile?.branchId || '';
    this.me = profile;

    // What the list holds, said plainly in the subtitle.
    if (this.myBranchId) {
      this.scopeLabel = this.authService.hasPermission('users', 'update')
        ? 'MANAGE_USERS_PAGE.SCOPE_BRANCH_MANAGER' : 'MANAGE_USERS_PAGE.SCOPE_BRANCH_STAFF';
    } else if (this.myBankId) this.scopeLabel = 'MANAGE_USERS_PAGE.SCOPE_BANK_ALL';
    else this.scopeLabel = 'MANAGE_USERS_PAGE.SCOPE_PLATFORM';

    // Restore filters from the URL — survives a detail-page-and-back trip
    // (BackButtonComponent's Location.back() lands on this exact URL) and a
    // hard refresh (they're literally part of the current URL already).
    const qp = readListFilters(this.route);
    if (qp['search']) this.searchQuery = qp['search'];
    if (qp['status']) this.activeStatus = qp['status'];
    // Platform: platform users only, so no bank/branch filter applies.
    // A branch user starts on their own branch; "All" is remembered in the
    // URL as branchId=ALL so a detail-page-and-back trip keeps it.
    if (this.myBankId) {
      if (qp['branchId'] === 'ALL') this.selectedBranchId = null;
      else this.selectedBranchId = qp['branchId'] || this.myBranchId || null;
    }
    if (qp['role']) this.selectedRole = qp['role'];
    this.loadRoles();
    if (this.route.snapshot.queryParamMap.get('view') === 'bank-admins' && !profile?.bankId && !profile?.branchId) this.view = 'bank-admins';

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
      branchId: this.selectedBranchId ?? (this.myBranchId ? 'ALL' : null),
      role: this.selectedRole,
    });
  }

  /** The roles of this level (platform roles for the platform, the bank's
   *  roles for a bank), for the Role filter. */
  private loadRoles() {
    const url = this.myBankId ? `/roles?bankId=${this.myBankId}&limit=100` : '/roles?limit=100';
    this.http.get<any>(url).pipe(takeUntil(this.destroy$)).subscribe({
      next: (res) => {
        const raw: any[] = res?.data || res || [];
        this.roles = raw
          // Staff roles only: customers aren't listed on this page.
          .filter((r) => r.isActive !== false && r.role !== 'CUSTOMER')
          .map((r) => ({ id: r.id, name: r.name, role: r.role }))
          .sort((a, b) => a.name.localeCompare(b.name));
        // An old link (e.g. the former Support Team page) passes a role type;
        // show it as the matching role in the dropdown.
        if (this.selectedRole && !this.roles.some((r) => r.id === this.selectedRole)) {
          const match = this.roles.find((r) => r.role === this.selectedRole);
          if (match) { this.selectedRole = match.id; this.persistFilters(); }
        }
        this.cdr.markForCheck();
      },
      error: () => { this.roles = []; this.cdr.markForCheck(); },
    });
  }

  onRoleFilterChange(role: string | null) { this.selectedRole = role; this.persistFilters(); this.fetch(); }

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
    if (this.myBankId && this.selectedBranchId) params = params.set('branchId', this.selectedBranchId);
    if (this.selectedRole) params = params.set('role', this.selectedRole);
    // Branch staff see the whole bank here (head office + every branch,
    // view-only); other screens that list users stay on their own branch.
    if (this.myBranchId) params = params.set('allBranches', 'true');

    // The API automatically scopes by the requester's bankId — a platform
    // owner with no bankId filter sees only platform-native accounts
    // (Support staff, etc.), not every bank's staff.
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
    return !!this.searchQuery || this.activeStatus !== 'ALL' || !!this.selectedBankId || (this.selectedBranchId ?? '') !== (this.myBranchId || '') || !!this.selectedRole;
  }

  clearFilters() {
    this.searchQuery = '';
    this.activeStatus = 'ALL';
    this.selectedBankId = null;
    this.selectedBranchId = this.myBranchId || null;
    this.selectedRole = null;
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
      // System-level user (platform owner) — no bank context
      this.router.navigate(['/users', u.id]);
    }
  }

  handleCreated(u: any) {
    this.users.unshift(u);
    this.cdr.detectChanges();
  }

  bankLink(u: any): any[] | null {
    return u.bankId ? ['/banks', u.bankId] : null;
  }

  branchLink(u: any): any[] | null {
    return u.bankId && u.branchId ? ['/banks', u.bankId, 'branches', u.branchId] : null;
  }
}
