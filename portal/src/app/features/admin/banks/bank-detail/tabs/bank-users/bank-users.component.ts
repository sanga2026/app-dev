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
import { ButtonComponent } from '../../../../../../shared/components/ui/button/button.component'; // Check path
import { UserOnboardModalComponent } from '../../../../../../shared/components/modals/user-onboard-modal/user-onboard-modal.component';
import { ConfirmModalComponent } from '../../../../../../shared/components/modals/confirm-modal/confirm-modal.component';

// PrimeNG
import { TableModule } from 'primeng/table';
import { TooltipModule } from 'primeng/tooltip';
import { HasPermissionDirective } from '../../../../../../shared/directives/has-permission.directive';
import { InfiniteScrollDirective } from '../../../../../../shared/directives/infinite-scroll.directive';
import { RealtimeService } from '../../../../../../core/services/realtime.service';
import { GlobalSettingsService } from '../../../../../../core/services/global-settings.service';
import { RecordCountComponent } from '../../../../../../shared/components/ui/record-count/record-count.component';
import { SearchSelectComponent, SearchSelectOption } from '../../../../../../shared/components/ui/search-select/search-select.component';
// 🚀 Removed DialogModule because the shared component handles it now!

interface TabState {
  data: any[]; limit: number; offset: number; hasMore: boolean; isLoading: boolean; searchQuery: string; total: number;
}

@Component({
  selector: 'app-bank-users',
  standalone: true,
  // 🚀 Replaced ReactiveFormsModule & DialogModule with UserOnboardModalComponent
  imports: [CommonModule, FormsModule, TranslateModule, TableModule, TooltipModule, ButtonComponent, UserOnboardModalComponent, ConfirmModalComponent, HasPermissionDirective, InfiniteScrollDirective, RecordCountComponent, SearchSelectComponent],
  templateUrl: './bank-users.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class BankUsersComponent implements OnInit, OnDestroy {
  @Input() bankId!: string;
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

  public userState: TabState = { data: [], limit: this.globalSettings.getDefaultPageSize(), offset: 0, hasMore: true, isLoading: false, searchQuery: '', total: 0 };

  // 🎛️ Modal trigger flag
  public showUserModal = false;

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
    if (qp['search']) this.userState.searchQuery = qp['search'];
    if (qp['status']) this.statusFilter = qp['status'];

    this.setupSearchDebouncer();
    this.fetchPaginatedUsers();

    this.realtimeService.onResource('users')
      .pipe(debounceTime(500), takeUntil(this.destroy$))
      .subscribe((event) => {
        if (!event.bankId || event.bankId === this.bankId) this.fetchPaginatedUsers(false);
      });
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }

  private setupSearchDebouncer() {
    this.searchSubject.pipe(takeUntil(this.destroy$), debounceTime(500), distinctUntilChanged())
      .subscribe((query) => {
        this.userState.searchQuery = query;
        this.persistFilters();
        this.fetchPaginatedUsers(false);
      });
  }

  private persistFilters() {
    writeListFilters(this.router, this.route, { search: this.userState.searchQuery, status: this.statusFilter });
  }

  public onSearch(event: Event) {
    this.searchSubject.next((event.target as HTMLInputElement).value);
  }

  public setStatusFilter(v: string) {
    this.statusFilter = v;
    this.persistFilters();
    this.fetchPaginatedUsers(false);
  }

  public hasActiveFilters(): boolean {
    return !!this.userState.searchQuery || !!this.statusFilter;
  }

  public clearFilters() {
    this.userState.searchQuery = '';
    this.statusFilter = '';
    this.persistFilters();
    this.fetchPaginatedUsers(false);
  }

  public fetchPaginatedUsers(isLoadMore: boolean = false) {
    if (this.userState.isLoading) return;
    if (isLoadMore && !this.userState.hasMore) return;

    if (!isLoadMore) {
      this.userState.offset = 0;
      this.userState.data = [];
      this.userState.hasMore = true;
    }

    this.userState.isLoading = true;
    this.cdr.markForCheck();

    let params = new HttpParams().set('limit', this.userState.limit.toString()).set('offset', this.userState.offset.toString());
    if (this.userState.searchQuery) params = params.set('search', this.userState.searchQuery);
    if (this.statusFilter) params = params.set('isActive', this.statusFilter);

    this.http.get<any>(`/banks/${this.bankId}/users`, { params })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.userState.isLoading = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (res) => {
          const newData = res.data || res || [];
          this.userState.data = [...this.userState.data, ...newData];
          this.userState.offset += this.userState.limit;
          this.userState.hasMore = newData.length === this.userState.limit;
          this.userState.total = res.meta ? res.meta.total : this.userState.data.length;
        },
        // A platform-scoped viewer with no active support-access grant for
        // this bank gets a 403 here (TenantScope.assertPlatformResourceGrant
        // on the backend) — this used to be pre-empted by hiding the tab
        // entirely; now the tab shows per the permission matrix and this is
        // the actual "you need to request access" signal.
        error: (err) => {
          this.userState.hasMore = false;
          this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('BANK_DETAIL.TOASTS.SYNC_FAILED') });
        },
      });
  }

  public openCreateUserModal() {
    this.showUserModal = true;
  }

  // 🚀 NEW: This receives the new user from the shared modal and updates the table
  public handleUserCreated(newUser: any) {
    this.userState.data.unshift(newUser);
    this.cdr.markForCheck();
  }

  // 🚀 STATUS TOGGLE — asks for confirmation first, same pattern as delete.
  public pendingStatusToggle: any = null;
  public showStatusConfirm = false;
  public isTogglingStatus = false;

  public toggleUserStatus(user: any, event: Event) {
    event.stopPropagation(); // 🛡️ Prevents row click navigation
    if (user.isUpdatingStatus) return;
    this.pendingStatusToggle = user;
    this.showStatusConfirm = true;
  }

  public cancelStatusToggle() {
    this.showStatusConfirm = false;
    this.pendingStatusToggle = null;
  }

  public confirmStatusToggle() {
    const user = this.pendingStatusToggle;
    if (!user) return;
    const newStatus = !user.isActive;
    user.isUpdatingStatus = true;
    this.isTogglingStatus = true;

    this.http.patch(`/banks/${this.bankId}/users/${user.id}/status`, { isActive: newStatus })
      .pipe(takeUntil(this.destroy$), finalize(() => {
        user.isUpdatingStatus = false;
        this.isTogglingStatus = false;
        this.showStatusConfirm = false;
        this.pendingStatusToggle = null;
        this.cdr.detectChanges();
      }))
      .subscribe({
        next: () => {
          user.isActive = newStatus;
          this.messageService.add({ severity: 'success', summary: this.translate.instant('COMMON.UPDATED'), detail: this.translate.instant('COMMON.TOASTS.ACCESS_UPDATED') });
        },
        error: (err) => this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.TOASTS.FAILED_SUMMARY'), detail: err?.error?.message || this.translate.instant('COMMON.TOASTS.OPERATION_FAILED') })
      });
  }

  // 🚀 NAVIGATION LOGIC
  public navigateToUser(userId: string) {
    this.router.navigate(['/banks', this.bankId, 'users', userId]);
  }
}
