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
import { ButtonComponent } from '../../../shared/components/modals/button/button.component';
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

@Component({
  selector: 'app-roles',
  standalone: true,
  imports: [
    CommonModule, FormsModule, TranslateModule, TableModule,
    ButtonComponent, HasPermissionDirective, InfiniteScrollDirective,
    RoleOnboardModalComponent, LoadingSkeletonComponent, ConfirmModalComponent, RecordCountComponent,
  ],
  providers: [MessageService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
<div class="max-w-[1400px] mx-auto space-y-5 animate-fade-in-up">

  <!-- Page header -->
  <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
    <div>
      <h1 class="text-xl font-bold text-slate-900 dark:text-white">Roles & Permissions</h1>
      <p class="text-sm text-slate-400 mt-0.5">
        Manage system roles and custom bank roles. Click a role to view and edit its permission matrix.
      </p>
    </div>
    <ng-container *appHasPermission="['roles', 'create']">
      <button type="button" (click)="showRoleModal = true"
              class="btn-primary px-4 py-2 text-sm gap-2 shrink-0">
        <i class="pi pi-plus text-xs"></i> New Role
      </button>
    </ng-container>
  </div>

  <!-- Search -->
  <div class="card p-4 flex flex-col sm:flex-row gap-3 items-center">
    <div class="relative flex-1">
      <i class="pi pi-search absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-sm pointer-events-none z-10"></i>
      <input type="text" (input)="onSearch($event)" [value]="state.searchQuery"
             placeholder="Search roles by name or slug..."
             style="padding-left: 2.5rem !important"
             class="w-full pr-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700
                    bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm
                    outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 transition-all" />
    </div>
  </div>

  <!-- Scope + status pills — filters at left, own row below the search row. -->
  <div class="flex flex-wrap items-center gap-3">
    <div class="flex gap-1 flex-wrap">
      <span class="text-[10px] font-black text-slate-400 uppercase tracking-widest mr-1 self-center">Scope</span>
      <button *ngFor="let f of scopeFilters" type="button"
              (click)="setScopeFilter(f.value)"
              class="px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all duration-200"
              [class.bg-primary-600]="activeScope === f.value"
              [class.text-white]="activeScope === f.value"
              [class.bg-slate-100]="activeScope !== f.value"
              [class.dark:bg-slate-800]="activeScope !== f.value"
              [class.text-slate-500]="activeScope !== f.value">
        {{ f.label }}
      </button>
    </div>
    <div class="flex items-center gap-1.5 flex-wrap">
      <span class="text-[10px] font-black text-slate-400 uppercase tracking-widest mr-1">Status</span>
      <button *ngFor="let f of statusFilters" type="button"
              (click)="setStatusFilter(f.value)"
              class="px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all duration-200"
              [class.bg-primary-600]="statusFilter === f.value"
              [class.text-white]="statusFilter === f.value"
              [class.bg-slate-100]="statusFilter !== f.value"
              [class.dark:bg-slate-800]="statusFilter !== f.value"
              [class.text-slate-500]="statusFilter !== f.value">
        {{ f.label }}
      </button>
    </div>
    <button *ngIf="hasActiveFilters()" type="button" (click)="clearFilters()"
            class="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold text-slate-500 dark:text-slate-400
                   hover:text-primary-600 dark:hover:text-primary-400 hover:bg-primary-50 dark:hover:bg-primary-900/20 transition-all ml-auto">
      <i class="pi pi-filter-slash text-[10px]"></i> Clear Filters
    </button>
  </div>

  <!-- Loading -->
  <app-loading-skeleton *ngIf="state.isLoading && state.data.length === 0" [lines]="6"></app-loading-skeleton>

  <!-- Table -->
  <div *ngIf="state.data.length > 0 || (!state.isLoading && state.data.length === 0)" class="card overflow-hidden">
    <div *ngIf="state.data.length > 0" class="flex items-center justify-end px-5 py-2 border-b border-slate-100 dark:border-slate-800">
      <app-record-count [loaded]="filteredRoles().length" [total]="state.total"></app-record-count>
    </div>
    <table class="w-full [&_th]:text-[10px] [&_th]:font-bold [&_th]:uppercase [&_th]:tracking-widest [&_th]:text-slate-400 [&_th]:py-3 [&_th]:px-5 [&_th]:bg-slate-50/80 [&_th]:dark:bg-slate-800/60 [&_th]:border-b [&_th]:border-slate-100 [&_th]:dark:border-slate-800 [&_td]:py-3.5 [&_td]:px-5 [&_td]:border-b [&_td]:border-slate-100/70 [&_td]:dark:border-slate-800/70">
      <thead>
        <tr>
          <th>Role</th>
          <th>Scope / Bank</th>
          <th>Type</th>
          <th>Status</th>
          <th></th>
        </tr>
      </thead>
      <tbody>
        <tr *ngFor="let role of filteredRoles()"
            (click)="navigate(role)"
            class="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer group">

          <!-- Role identity -->
          <td>
            <div class="flex items-center gap-3">
              <div class="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                   [class.bg-purple-100]="role.bankId === null"
                   [class.dark:bg-purple-900\/30]="role.bankId === null"
                   [class.bg-blue-100]="role.bankId !== null"
                   [class.dark:bg-blue-900\/30]="role.bankId !== null">
                <i class="pi text-sm"
                   [class.pi-globe]="role.bankId === null"
                   [class.text-purple-600]="role.bankId === null"
                   [class.dark:text-purple-400]="role.bankId === null"
                   [class.pi-key]="role.bankId !== null"
                   [class.text-blue-600]="role.bankId !== null"
                   [class.dark:text-blue-400]="role.bankId !== null"></i>
              </div>
              <div>
                <p class="text-sm font-bold text-slate-900 dark:text-white">{{ role.name }}</p>
              </div>
            </div>
          </td>

          <!-- Scope: bank name or System -->
          <td>
            <div *ngIf="role.bankId === null"
                 class="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-1 rounded-md bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-400 uppercase tracking-wider">
              <i class="pi pi-globe text-[9px]"></i> System
            </div>
            <div *ngIf="role.bankId !== null"
                 class="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-1 rounded-md bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400 uppercase tracking-wider">
              <i class="pi pi-building-columns text-[9px]"></i>
              {{ role.bank?.name || (role.bankId | slice:0:8) }}
            </div>
          </td>

          <!-- Type badge -->
          <td>
            <span class="badge"
                  [class.badge-purple]="role.isSystemRole"
                  [class.badge-blue]="!role.isSystemRole">
              <i *ngIf="role.isSystemRole" class="pi pi-lock text-[9px]"></i>
              {{ role.isSystemRole ? 'System' : 'Custom' }}
            </span>
          </td>

          <!-- Status toggle -->
          <td (click)="$event.stopPropagation()">
            <div class="flex items-center gap-2.5">
              <ng-container *appHasPermission="['roles', 'update']">
              <ng-container *ngIf="!role.isSystemRole || authService.hasPermission('roles', 'manageSystem')">
                <button type="button" (click)="toggleStatus(role)" [disabled]="role.isUpdating"
                        class="relative inline-flex h-5 w-9 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none disabled:opacity-60"
                        [class.bg-green-500]="role.isActive" [class.dark:bg-green-600]="role.isActive"
                        [class.bg-slate-300]="!role.isActive" [class.dark:bg-slate-700]="!role.isActive">
                  <span class="pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow flex items-center justify-center transition-transform duration-200"
                        [class.translate-x-4]="role.isActive" [class.translate-x-0]="!role.isActive">
                    <i *ngIf="role.isUpdating" class="pi pi-spinner pi-spin text-[8px] text-primary-600"></i>
                  </span>
                </button>
              </ng-container>
              </ng-container>
              <span class="text-[10px] font-bold uppercase tracking-widest w-16"
                    [class.text-green-600]="role.isActive" [class.dark:text-green-400]="role.isActive"
                    [class.text-slate-400]="!role.isActive">
                {{ role.isActive ? 'Active' : 'Inactive' }}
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

        <!-- Empty state inside tbody -->
        <tr *ngIf="!state.isLoading && state.data.length === 0">
          <td colspan="5" class="py-16 text-center">
            <div class="w-14 h-14 rounded-full bg-slate-50 dark:bg-slate-800/50 flex items-center justify-center mx-auto mb-3">
              <i class="pi pi-shield text-xl text-slate-400"></i>
            </div>
            <p class="text-sm font-bold text-slate-700 dark:text-slate-300">No roles found</p>
            <p class="text-xs text-slate-400 mt-1">{{ state.searchQuery ? 'Try a different search term' : 'Create the first role using the button above' }}</p>
          </td>
        </tr>
      </tbody>
    </table>

    <!-- Auto-loads the next page as this sentinel scrolls into view. -->
    <div *ngIf="state.hasMore" appInfiniteScroll [scrollDisabled]="state.isLoading" (scrolled)="fetch(true)"
         class="flex justify-center items-center gap-2 px-5 py-4 border-t border-slate-100 dark:border-slate-800 min-h-[52px]">
      <ng-container *ngIf="state.isLoading">
        <i class="pi pi-spin pi-spinner text-slate-400 text-sm"></i>
        <span class="text-xs text-slate-400">{{ 'COMMON.MISC.LOADING' | translate }}</span>
      </ng-container>
    </div>
  </div>

</div>

<!-- Create Role modal — bankId is empty for super admin (creates system role) -->
<ng-container *appHasPermission="['roles', 'create']">
  <app-role-onboard-modal
    [(visible)]="showRoleModal"
    [bankId]="createBankId"
    (onRoleCreated)="handleCreated($event)">
  </app-role-onboard-modal>
</ng-container>

<app-confirm-modal
  [visible]="showStatusConfirm"
  [isProcessing]="isTogglingStatus"
  [title]="pendingStatusToggle?.isActive ? 'Disable Role?' : 'Enable Role?'"
  [confirmText]="pendingStatusToggle?.isActive ? 'Yes, Disable' : 'Yes, Enable'"
  processingText="Updating..."
  (confirm)="confirmStatusToggle()"
  (visibleChange)="cancelStatusToggle()">
  Are you sure you want to {{ pendingStatusToggle?.isActive ? 'disable' : 'enable' }} role <strong>{{ pendingStatusToggle?.name }}</strong>?
</app-confirm-modal>
  `,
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

  activeScope  = 'ALL';
  showRoleModal = false;
  createBankId  = '';  // empty string = super admin creates a system-level role

  readonly scopeFilters = [
    { label: 'All', value: 'ALL' },
    { label: 'System', value: 'SYSTEM' },
    { label: 'Custom', value: 'CUSTOM' },
  ];

  statusFilter = '';
  readonly statusFilters = [
    { label: 'Any Status', value: '' },
    { label: 'Active', value: 'true' },
    { label: 'Inactive', value: 'false' },
  ];

  ngOnInit() {
    // Restore filters from the URL — survives a detail-page-and-back trip
    // (BackButtonComponent's Location.back() lands on this exact URL) and a
    // hard refresh (they're literally part of the current URL already).
    const qp = readListFilters(this.route);
    if (qp['search']) this.state.searchQuery = qp['search'];
    if (qp['scope']) this.activeScope = qp['scope'];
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
    this.cdr.detectChanges();
  }

  hasActiveFilters(): boolean {
    return !!this.state.searchQuery || this.activeScope !== 'ALL' || !!this.statusFilter;
  }

  clearFilters() {
    this.state.searchQuery = '';
    this.activeScope = 'ALL';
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

  filteredRoles(): any[] {
    let list = this.state.data;
    // Scope is filtered client-side over the pages loaded so far — the
    // backend paginates by recency/name, not by system-vs-custom, so this
    // narrows what's currently on screen, not the full server-side result.
    if (this.activeScope === 'SYSTEM') list = list.filter(r => r.bankId === null);
    else if (this.activeScope === 'CUSTOM') list = list.filter(r => r.bankId !== null);
    return list;
  }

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
