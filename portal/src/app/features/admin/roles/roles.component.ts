import {
  Component, OnInit, OnDestroy, inject, ChangeDetectorRef, ChangeDetectionStrategy,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, ActivatedRoute } from '@angular/router';
import { HttpClient, HttpParams } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { Subject } from 'rxjs';
import { takeUntil, finalize, debounceTime, distinctUntilChanged } from 'rxjs/operators';
import { TableModule } from 'primeng/table';
import { readListFilters, writeListFilters } from '../../../core/utils/list-filter-sync.util';
import { HasPermissionDirective } from '../../../shared/directives/has-permission.directive';
import { InfiniteScrollDirective } from '../../../shared/directives/infinite-scroll.directive';
import { RoleOnboardModalComponent } from '../../../shared/components/modals/role-onboard-modal/role-onboard-modal.component';
import { LoadingSkeletonComponent } from '../../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { ConfirmModalComponent } from '../../../shared/components/modals/confirm-modal/confirm-modal.component';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { RealtimeService } from '../../../core/services/realtime.service';
import { GlobalSettingsService } from '../../../core/services/global-settings.service';
import { AuthService } from '../../auth/auth.service';
import { RecordCountComponent } from '../../../shared/components/ui/record-count/record-count.component';
import { SearchSelectComponent, SearchSelectOption } from '../../../shared/components/ui/search-select/search-select.component';
import { ButtonComponent } from '../../../shared/components/ui/button/button.component';
import { RoleCopyModalComponent } from '../../../shared/components/modals/role-copy-modal/role-copy-modal.component';
import { PermissionScope, permissionTally } from '../../../shared/models/role.model';

@Component({
  selector: 'app-roles',
  standalone: true,
  imports: [
    CommonModule, FormsModule, TranslateModule, TableModule,
    HasPermissionDirective, InfiniteScrollDirective,
    RoleOnboardModalComponent, LoadingSkeletonComponent, ConfirmModalComponent, RecordCountComponent, SearchSelectComponent,
    ButtonComponent, RoleCopyModalComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './roles.component.html',
})
export class RolesComponent implements OnInit, OnDestroy {
  private http    = inject(HttpClient);
  private router  = inject(Router);
  private route   = inject(ActivatedRoute);
  private msg     = inject(MessageService);
  private translate = inject(TranslateService);
  readonly cdr    = inject(ChangeDetectorRef);
  private realtimeService = inject(RealtimeService);
  private globalSettings = inject(GlobalSettingsService);
  readonly authService = inject(AuthService); // public so template can call hasPermission()
  private destroy$ = new Subject<void>();
  private searchSubject = new Subject<string>();

  state = { data: [] as any[], limit: this.globalSettings.getDefaultPageSize(), offset: 0, hasMore: true, isLoading: false, searchQuery: '', total: 0 };

  /** '' = All, STANDARD = delivered by the platform, CUSTOM = made by a bank. Filtered by the API. */
  activeScope  = '';
  showRoleModal = false;
  createBankId  = '';  // empty string = platform owner creates a system-level role

  readonly scopeFilters = [
    { label: 'COMMON.FILTERS.ALL', value: '' },
    { label: 'ROLES_MODULE.FILTERS.SCOPE_SYSTEM', value: 'STANDARD' },
    { label: 'ROLES_MODULE.FILTERS.SCOPE_CUSTOM', value: 'CUSTOM' },
  ];

  statusFilter = '';
  readonly statusFilters = [
    { label: 'COMMON.FILTERS.ALL', value: '' },
    { label: 'COMMON.ACTIVE', value: 'true' },
    { label: 'COMMON.INACTIVE', value: 'false' },
  ];

  // app-search-select renders opt.label verbatim (no translate pipe inside
  // the component), so these pre-resolve the i18n keys above.
  get scopeSelectOptions(): SearchSelectOption[] {
    return this.scopeFilters.map((f) => ({ value: f.value, label: this.translate.instant(f.label) }));
  }
  get statusSelectOptions(): SearchSelectOption[] {
    return this.statusFilters.map((f) => ({ value: f.value, label: this.translate.instant(f.label) }));
  }

  ngOnInit() {
    // Restore filters from the URL — survives a detail-page-and-back trip
    // (BackButtonComponent's Location.back() lands on this exact URL) and a
    // hard refresh (they're literally part of the current URL already).
    const qp = readListFilters(this.route);
    if (qp['search']) this.state.searchQuery = qp['search'];
    if (qp['scope'] === 'STANDARD' || qp['scope'] === 'CUSTOM') this.activeScope = qp['scope'];
    if (qp['status']) this.statusFilter = qp['status'];

    this.searchSubject.pipe(takeUntil(this.destroy$), debounceTime(500), distinctUntilChanged()).subscribe((query) => {
      this.state.searchQuery = query;
      this.persistFilters();
      this.fetch(false);
    });

    this.fetch(false);

    this.realtimeService.onResource('roles')
      .pipe(debounceTime(500), takeUntil(this.destroy$))
      .subscribe(() => this.fetch(false));
  }

  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  private persistFilters() {
    writeListFilters(this.router, this.route, {
      search: this.state.searchQuery,
      scope: this.activeScope,
      status: this.statusFilter,
    });
  }

  setScopeFilter(scope: string) {
    this.activeScope = scope;
    this.persistFilters();
    this.fetch(false);
  }

  hasActiveFilters(): boolean {
    return !!this.state.searchQuery || !!this.activeScope || !!this.statusFilter;
  }

  clearFilters() {
    this.state.searchQuery = '';
    this.activeScope = '';
    this.statusFilter = '';
    this.persistFilters();
    this.fetch(false);
  }

  setStatusFilter(v: string) {
    this.statusFilter = v;
    this.persistFilters();
    this.fetch(false);
  }

  fetch(isLoadMore: boolean) {
    if (this.state.isLoading || (isLoadMore && !this.state.hasMore)) return;

    if (!isLoadMore) {
      this.state.offset = 0;
      this.state.data = [];
      this.state.hasMore = true;
    }

    this.state.isLoading = true;
    this.cdr.detectChanges();

    let params = new HttpParams().set('limit', this.state.limit.toString()).set('offset', this.state.offset.toString());
    if (this.state.searchQuery) params = params.set('search', this.state.searchQuery);
    if (this.statusFilter) params = params.set('isActive', this.statusFilter);
    if (this.activeScope) params = params.set('type', this.activeScope);

    this.http.get<any>('/roles', { params })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.state.isLoading = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => {
          const newData = r.data ?? r ?? [];
          this.state.data = [...this.state.data, ...newData];
          this.state.offset += newData.length;
          this.state.hasMore = r.meta ? r.meta.hasMore : newData.length === this.state.limit;
          this.state.total = r.meta ? r.meta.total : this.state.data.length;
          this.cdr.detectChanges();
        },
        error: () => this.cdr.detectChanges(),
      });
  }

  filteredRoles(): any[] { return this.state.data; }

  /** Same scope as the role editor: bank roles, and every role a bank user sees, leave out platform switches. */
  private scopeOf(role: any): PermissionScope {
    return !role?.bankId && this.authService.getUserProfile()?.hierarchyLevel === 'L1' ? 'platform' : 'bank';
  }

  /** Switched on / available, counted exactly like the role editor counts them. */
  tally(role: any): { granted: number; total: number } {
    return permissionTally(role?.permissions, this.scopeOf(role));
  }

  permissionShare(role: any): number {
    const t = this.tally(role);
    return t.total ? Math.min(100, Math.round(t.granted * 100 / t.total)) : 0;
  }

  /** Level traits shown as chips on each card. */
  traits(role: any): string[] {
    const h = role?.permissions?.hierarchy ?? {};
    const out: string[] = [];
    if (h.platformIdentity) out.push('PLATFORM');
    if (h.managerTier) out.push('MANAGER');
    if (h.branchLevel) out.push('BRANCH');
    return out;
  }

  canToggle(role: any): boolean {
    return this.authService.hasPermission('roles', 'update')
      && (!role.isSystemRole || this.authService.hasPermission('roles', 'manageSystem'));
  }

  copyTarget: any = null;
  showCopy = false;
  startCopy(role: any, ev: Event) {
    ev.stopPropagation();
    this.copyTarget = role;
    this.showCopy = true;
  }

  trackById = (_: number, r: any) => r.id;

  onSearch(event: Event) { this.searchSubject.next((event.target as HTMLInputElement).value); }

  navigate(role: any) {
    // Navigate to role detail — pass bankId so back-navigation works correctly
    const bankId = role.bankId || '';
    if (bankId) {
      // Keeps the sidebar on "Roles" instead of jumping to "Banks" — the
      // target route only lives under /banks/... for routing reasons.
      this.router.navigate(['/banks', bankId, 'roles', role.id], { queryParams: { from: '/roles' } });
    } else {
      // System role — use a generic detail path (we'll add a /roles/:id route)
      this.router.navigate(['/roles', role.id]);
    }
  }

  pendingStatusToggle: any = null;
  showStatusConfirm = false;
  isTogglingStatus = false;

  toggleStatus(role: any) {
    this.pendingStatusToggle = role;
    this.showStatusConfirm = true;
  }

  cancelStatusToggle() {
    this.showStatusConfirm = false;
    this.pendingStatusToggle = null;
  }

  confirmStatusToggle() {
    const role = this.pendingStatusToggle;
    if (!role) return;
    role.isUpdating = true;
    this.isTogglingStatus = true;
    this.cdr.detectChanges();
    this.http.patch(`/roles/${role.id}/status`, { isActive: !role.isActive })
      .pipe(takeUntil(this.destroy$), finalize(() => {
        role.isUpdating = false;
        this.isTogglingStatus = false;
        this.showStatusConfirm = false;
        this.pendingStatusToggle = null;
        this.cdr.detectChanges();
      }))
      .subscribe({
        next: () => {
          role.isActive = !role.isActive;
          this.msg.add({ severity: 'success', summary: this.translate.instant('ROLES_MODULE.TOASTS.UPDATED_TITLE'), detail: `${role.name} ${this.translate.instant(role.isActive ? 'ROLES_MODULE.TOASTS.ACTIVATED' : 'ROLES_MODULE.TOASTS.DEACTIVATED')}.` });
        },
        error: (err) => this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('ROLES_MODULE.TOASTS.OPERATION_FAILED') }),
      });
  }

  handleCreated(role: any) {
    this.state.data.unshift(role);
    this.cdr.detectChanges();
  }
}
