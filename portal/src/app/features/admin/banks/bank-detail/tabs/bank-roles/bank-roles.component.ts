import { Component, OnInit, OnDestroy, Input, inject, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Router, ActivatedRoute } from '@angular/router'; // 🚀 Added Router
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { Subject } from 'rxjs';
import { takeUntil, finalize, debounceTime, distinctUntilChanged } from 'rxjs/operators';
import { readListFilters, writeListFilters } from '../../../../../../core/utils/list-filter-sync.util';

import { TableModule } from 'primeng/table';
import { ButtonComponent } from '../../../../../../shared/components/ui/button/button.component';
import { HasPermissionDirective } from '../../../../..//../shared/directives/has-permission.directive';
import { InfiniteScrollDirective } from '../../../../../../shared/directives/infinite-scroll.directive';
import { RoleOnboardModalComponent } from '../../../../../../shared/components/modals/role-onboard-modal/role-onboard-modal.component';
import { ConfirmModalComponent } from '../../../../../../shared/components/modals/confirm-modal/confirm-modal.component';
import { RealtimeService } from '../../../../../../core/services/realtime.service';
import { GlobalSettingsService } from '../../../../../../core/services/global-settings.service';
import { AuthService } from '../../../../../auth/auth.service';
import { RecordCountComponent } from '../../../../../../shared/components/ui/record-count/record-count.component';
import { SearchSelectComponent, SearchSelectOption } from '../../../../../../shared/components/ui/search-select/search-select.component';

@Component({
  selector: 'app-bank-roles',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    TranslateModule,
    TableModule,
    ButtonComponent,
    HasPermissionDirective,
    InfiniteScrollDirective,
    RoleOnboardModalComponent,
    ConfirmModalComponent,
    RecordCountComponent,
    SearchSelectComponent,
  ],
  templateUrl: './bank-roles.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class BankRolesComponent implements OnInit, OnDestroy {
  @Input() bankId!: string;
  @Input() currentLayout: string = 'standard';

  private http = inject(HttpClient);
  private router = inject(Router); // 🚀 Injected Router
  private route = inject(ActivatedRoute);
  private messageService = inject(MessageService);
  private cdr = inject(ChangeDetectorRef);
  private realtimeService = inject(RealtimeService);
  private translate = inject(TranslateService);
  private globalSettings = inject(GlobalSettingsService);
  readonly authService = inject(AuthService); // public so template can call hasPermission()

  private destroy$ = new Subject<void>();
  private searchSubject = new Subject<string>();

  public roleState = { data: [] as any[], limit: this.globalSettings.getDefaultPageSize(), offset: 0, hasMore: true, isLoading: false, searchQuery: '', total: 0 };
  public showRoleModal = false;

  public statusFilter = '';
  public readonly statusFilters = [
    { label: 'COMMON.FILTERS.ALL', value: '' },
    { label: 'COMMON.ACTIVE', value: 'true' },
    { label: 'COMMON.INACTIVE', value: 'false' },
  ];

  get statusSelectOptions(): SearchSelectOption[] {
    return this.statusFilters.map((f) => ({ value: f.value, label: this.translate.instant(f.label) }));
  }

  ngOnInit() {
    // Restore filters from the URL — survives a detail-page-and-back trip
    // (BackButtonComponent's Location.back() lands on this exact URL) and a
    // hard refresh (they're literally part of the current URL already).
    const qp = readListFilters(this.route);
    if (qp['search']) this.roleState.searchQuery = qp['search'];
    if (qp['status']) this.statusFilter = qp['status'];

    this.setupSearchDebouncer();
    this.fetchRoles();

    this.realtimeService.onResource('roles')
      .pipe(debounceTime(500), takeUntil(this.destroy$))
      .subscribe((event) => {
        if (!event.bankId || event.bankId === this.bankId) this.fetchRoles(false);
      });
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }

  private setupSearchDebouncer() {
    this.searchSubject.pipe(takeUntil(this.destroy$), debounceTime(500), distinctUntilChanged()).subscribe((query) => {
      this.roleState.searchQuery = query;
      this.persistFilters();
      this.fetchRoles(false);
    });
  }

  private persistFilters() {
    writeListFilters(this.router, this.route, { search: this.roleState.searchQuery, status: this.statusFilter });
  }

  public onSearch(event: Event) {
    this.searchSubject.next((event.target as HTMLInputElement).value);
  }

  public setStatusFilter(v: string) {
    this.statusFilter = v;
    this.persistFilters();
    this.fetchRoles(false);
  }

  public hasActiveFilters(): boolean {
    return !!this.roleState.searchQuery || !!this.statusFilter;
  }

  public clearFilters() {
    this.roleState.searchQuery = '';
    this.statusFilter = '';
    this.persistFilters();
    this.fetchRoles(false);
  }

  public fetchRoles(isLoadMore: boolean = false) {
    if (this.roleState.isLoading || (isLoadMore && !this.roleState.hasMore)) return;

    if (!isLoadMore) {
      this.roleState.offset = 0;
      this.roleState.data = [];
      this.roleState.hasMore = true;
    }

    this.roleState.isLoading = true;
    this.cdr.markForCheck();

    let params = new HttpParams()
      .set('bankId', this.bankId) 
      .set('limit', this.roleState.limit.toString())
      .set('offset', this.roleState.offset.toString());
      
    if (this.roleState.searchQuery) params = params.set('search', this.roleState.searchQuery);
    if (this.statusFilter) params = params.set('isActive', this.statusFilter);

    this.http.get<any>(`/roles`, { params })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.roleState.isLoading = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (res) => {
          const newData = res.data || res || [];
          this.roleState.data = [...this.roleState.data, ...newData];
          this.roleState.offset += newData.length;
          this.roleState.hasMore = res.meta ? res.meta.hasMore : newData.length === this.roleState.limit;
          this.roleState.total = res.meta ? res.meta.total : this.roleState.data.length;
        },
        // Platform-scoped viewer with no active support-access grant for
        // this bank — see the identical note in bank-users.component.ts.
        error: (err) => {
          this.roleState.hasMore = false;
          this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('COMMON.TOASTS.OPERATION_FAILED') });
        },
      });
  }

  public openCreateModal() {
    this.showRoleModal = true;
  }

  public handleRoleCreated(newRole: any) {
    this.roleState.data.unshift(newRole);
    this.cdr.markForCheck();
  }

  public pendingStatusToggle: any = null;
  public showStatusConfirm = false;
  public isTogglingStatus = false;

  public toggleRoleStatus(role: any, event: Event) {
    event.stopPropagation(); // 🛡️ Prevents row click navigation
    if (role.isUpdatingStatus) return;
    this.pendingStatusToggle = role;
    this.showStatusConfirm = true;
  }

  public cancelStatusToggle() {
    this.showStatusConfirm = false;
    this.pendingStatusToggle = null;
  }

  public confirmStatusToggle() {
    const role = this.pendingStatusToggle;
    if (!role) return;
    const newStatus = !role.isActive;
    role.isUpdatingStatus = true;
    this.isTogglingStatus = true;

    this.http.patch(`/roles/${role.id}/status`, { isActive: newStatus })
      .pipe(takeUntil(this.destroy$), finalize(() => {
        role.isUpdatingStatus = false;
        this.isTogglingStatus = false;
        this.showStatusConfirm = false;
        this.pendingStatusToggle = null;
        this.cdr.detectChanges();
      }))
      .subscribe({
        next: () => {
          role.isActive = newStatus;
          this.messageService.add({ severity: 'success', summary: this.translate.instant('COMMON.UPDATED'), detail: this.translate.instant('COMMON.TOASTS.ACCESS_UPDATED') });
        },
        error: (err) => this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.TOASTS.FAILED_SUMMARY'), detail: err?.error?.message || this.translate.instant('COMMON.TOASTS.OPERATION_FAILED') })
      });
  }
  // 🚀 Added Navigation Logic
  public navigateToRole(roleId: string) {
    this.router.navigate(['/banks', this.bankId, 'roles', roleId]);
  }
}