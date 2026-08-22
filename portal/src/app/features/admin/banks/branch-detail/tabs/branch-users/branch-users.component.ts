import { Component, OnInit, OnDestroy, Input, inject, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Router, ActivatedRoute } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { Subject } from 'rxjs';
import { takeUntil, finalize, debounceTime, distinctUntilChanged } from 'rxjs/operators';
import { readListFilters, writeListFilters } from '../../../../../../core/utils/list-filter-sync.util';

// Shared Components
import { ButtonComponent } from '../../../../../../shared/components/ui/button/button.component'; // Keep your existing path
import { UserOnboardModalComponent } from '../../../../../../shared/components/modals/user-onboard-modal/user-onboard-modal.component';

// PrimeNG
import { TableModule } from 'primeng/table';
import { TooltipModule } from 'primeng/tooltip';
import { HasPermissionDirective } from '../../../../../../shared/directives/has-permission.directive';
import { InfiniteScrollDirective } from '../../../../../../shared/directives/infinite-scroll.directive';
import { RealtimeService } from '../../../../../../core/services/realtime.service';
import { GlobalSettingsService } from '../../../../../../core/services/global-settings.service';
import { ConfirmModalComponent } from '../../../../../../shared/components/modals/confirm-modal/confirm-modal.component';
import { roleTypeLabel } from '../../../../../../shared/utils/role-type-label.util';
import { RecordCountComponent } from '../../../../../../shared/components/ui/record-count/record-count.component';
import { SearchSelectComponent, SearchSelectOption } from '../../../../../../shared/components/ui/search-select/search-select.component';
// 🚀 Removed DialogModule & ReactiveFormsModule since they are handled by the shared modal

interface TabState {
  data: any[]; limit: number; offset: number; hasMore: boolean; isLoading: boolean; searchQuery: string; total: number;
}

@Component({
  selector: 'app-branch-users',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, TableModule, TooltipModule, ButtonComponent, UserOnboardModalComponent, ConfirmModalComponent, HasPermissionDirective, InfiniteScrollDirective, RecordCountComponent, SearchSelectComponent],
  templateUrl: './branch-users.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class BranchUsersComponent implements OnInit, OnDestroy {
  @Input() bankId!: string;
  @Input() branchId!: string; 
  @Input() currentLayout: string = 'standard';

  private http = inject(HttpClient);
  private messageService = inject(MessageService);
  private translate = inject(TranslateService);
  private cdr = inject(ChangeDetectorRef);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private realtimeService = inject(RealtimeService);
  private globalSettings = inject(GlobalSettingsService);
  private destroy$ = new Subject<void>();
  private searchSubject = new Subject<string>();

  readonly roleTypeLabel = roleTypeLabel;

  public staffState: TabState = { data: [], limit: this.globalSettings.getDefaultPageSize(), offset: 0, hasMore: true, isLoading: false, searchQuery: '', total: 0 };

  public showCreateModal = false;

  public statusFilter = '';
  public readonly statusFilters = [{ label: 'COMMON.FILTERS.ALL', value: '' }, { label: 'COMMON.ACTIVE', value: 'true' }, { label: 'COMMON.INACTIVE', value: 'false' }];

  get statusSelectOptions(): SearchSelectOption[] {
    return this.statusFilters.map((f) => ({ value: f.value, label: this.translate.instant(f.label) }));
  }

  ngOnInit() {
    // Restore filters from the URL — survives a detail-page-and-back trip
    // (BackButtonComponent's Location.back() lands on this exact URL) and a
    // hard refresh (they're literally part of the current URL already).
    const qp = readListFilters(this.route);
    if (qp['search']) this.staffState.searchQuery = qp['search'];
    if (qp['status']) this.statusFilter = qp['status'];

    this.setupSearchDebouncer();
    this.fetchPaginatedStaff();

    // Live: a staff record created/edited (e.g. isKycApprover/isLoanApprover toggled) refreshes the list.
    this.realtimeService.onResource('users')
      .pipe(debounceTime(500), takeUntil(this.destroy$))
      .subscribe((event) => {
        if (!event.branchId || event.branchId === this.branchId) this.fetchPaginatedStaff(false);
      });
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }

  private setupSearchDebouncer() {
    this.searchSubject.pipe(takeUntil(this.destroy$), debounceTime(500), distinctUntilChanged())
      .subscribe((query) => {
        this.staffState.searchQuery = query;
        this.persistFilters();
        this.fetchPaginatedStaff(false);
      });
  }

  private persistFilters() {
    writeListFilters(this.router, this.route, { search: this.staffState.searchQuery, status: this.statusFilter });
  }

  public onSearch(event: Event) {
    this.searchSubject.next((event.target as HTMLInputElement).value);
  }

  public setStatusFilter(v: string) {
    this.statusFilter = v;
    this.persistFilters();
    this.fetchPaginatedStaff(false);
  }

  public hasActiveFilters(): boolean {
    return !!this.staffState.searchQuery || !!this.statusFilter;
  }

  public clearFilters() {
    this.staffState.searchQuery = '';
    this.statusFilter = '';
    this.persistFilters();
    this.fetchPaginatedStaff(false);
  }

  public fetchPaginatedStaff(isLoadMore: boolean = false) {
    if (this.staffState.isLoading) return;
    if (isLoadMore && !this.staffState.hasMore) return;

    if (!isLoadMore) {
      this.staffState.offset = 0;
      this.staffState.data = [];
      this.staffState.hasMore = true;
    }

    this.staffState.isLoading = true;
    this.cdr.markForCheck();

    let params = new HttpParams().set('limit', this.staffState.limit.toString()).set('offset', this.staffState.offset.toString());
    if (this.staffState.searchQuery) params = params.set('search', this.staffState.searchQuery);
    if (this.statusFilter) params = params.set('isActive', this.statusFilter);

    this.http.get<any>(`/banks/${this.bankId}/branches/${this.branchId}/staff`, { params })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.staffState.isLoading = false; this.cdr.detectChanges(); }))
      .subscribe((res) => {
        const newData = res.data || res || [];
        this.staffState.data = [...this.staffState.data, ...newData];
        this.staffState.offset += this.staffState.limit;
        this.staffState.hasMore = newData.length === this.staffState.limit;
        this.staffState.total = res.total ?? this.staffState.data.length;
      });
  }

  public openCreateModal() {
    this.showCreateModal = true;
  }

  // 🚀 Handles the event emitted from the shared modal
  public handleStaffCreated(newStaff: any) {
    this.staffState.data.unshift(newStaff);
    this.cdr.markForCheck();
  }

  public pendingStatusToggle: any = null;
  public showStatusConfirm = false;
  public isTogglingStatus = false;

  public toggleUserStatus(staff: any, event: Event) {
    event.stopPropagation();
    if (staff.isUpdatingStatus) return;
    this.pendingStatusToggle = staff;
    this.showStatusConfirm = true;
  }

  public cancelStatusToggle() {
    this.showStatusConfirm = false;
    this.pendingStatusToggle = null;
  }

  public confirmStatusToggle() {
    const staff = this.pendingStatusToggle;
    if (!staff) return;
    const newStatus = !staff.isActive;
    staff.isUpdatingStatus = true;
    this.isTogglingStatus = true;

    this.http.patch(`/banks/${this.bankId}/users/${staff.id}/status`, { isActive: newStatus })
      .pipe(takeUntil(this.destroy$), finalize(() => {
        staff.isUpdatingStatus = false;
        this.isTogglingStatus = false;
        this.showStatusConfirm = false;
        this.pendingStatusToggle = null;
        this.cdr.detectChanges();
      }))
      .subscribe({
        next: () => {
          staff.isActive = newStatus;
          this.messageService.add({ severity: 'success', summary: this.translate.instant('COMMON.UPDATED'), detail: this.translate.instant('COMMON.TOASTS.ACCESS_UPDATED') });
        },
        error: (err) => this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.TOASTS.FAILED_SUMMARY'), detail: err.error?.message || this.translate.instant('COMMON.TOASTS.UPDATE_FAILED') })
      });
  }

  public navigateToStaff(staffId: string) {
    // Same forwarding as branch-customers.component.ts's navigateToCustomer()
    // — preserves whatever section this branch-detail page is currently
    // highlighting instead of jumping to "Banks" on click.
    const from = this.route.snapshot.queryParams['from'] ?? '/banks';
    this.router.navigate([
      '/banks',
      this.bankId,
      'branches',
      this.branchId,
      'staff',
      staffId
    ], { queryParams: { from } });
  }
}