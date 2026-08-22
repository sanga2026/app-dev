import { Component, OnInit, OnDestroy, Input, inject, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Router, ActivatedRoute } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { Subject } from 'rxjs';
import { takeUntil, finalize, debounceTime, distinctUntilChanged } from 'rxjs/operators';
import { readListFilters, writeListFilters } from '../../../../../../core/utils/list-filter-sync.util';

import { TableModule } from 'primeng/table';
import { InfiniteScrollDirective } from '../../../../../../shared/directives/infinite-scroll.directive';
import { RealtimeService } from '../../../../../../core/services/realtime.service';
import { GlobalSettingsService } from '../../../../../../core/services/global-settings.service';
import { RecordCountComponent } from '../../../../../../shared/components/ui/record-count/record-count.component';
import { SearchSelectComponent, SearchSelectOption } from '../../../../../../shared/components/ui/search-select/search-select.component';

interface TabState {
  data: any[]; limit: number; offset: number; hasMore: boolean; isLoading: boolean; searchQuery: string; total: number;
}

@Component({
  selector: 'app-role-users',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, TableModule, InfiniteScrollDirective, RecordCountComponent, SearchSelectComponent],
  templateUrl: './role-users.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RoleUsersComponent implements OnInit, OnDestroy {
  @Input() roleId!: string;
  @Input() bankId: string | null = null;

  private http = inject(HttpClient);
  private cdr = inject(ChangeDetectorRef);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private realtimeService = inject(RealtimeService);
  private globalSettings = inject(GlobalSettingsService);
  private translate = inject(TranslateService);
  private destroy$ = new Subject<void>();
  private searchSubject = new Subject<string>();

  public userState: TabState = { data: [], limit: this.globalSettings.getDefaultPageSize(), offset: 0, hasMore: true, isLoading: false, searchQuery: '', total: 0 };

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
    if (qp['search']) this.userState.searchQuery = qp['search'];
    if (qp['status']) this.statusFilter = qp['status'];

    this.setupSearchDebouncer();
    this.fetchPaginatedUsers();

    this.realtimeService.onResource('users')
      .pipe(debounceTime(500), takeUntil(this.destroy$))
      .subscribe(() => this.fetchPaginatedUsers(false));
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
    if (!this.roleId) return;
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

    this.http.get<any>(`/roles/${this.roleId}/users`, { params })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.userState.isLoading = false; this.cdr.detectChanges(); }))
      .subscribe((res) => {
        const newData = res.data || [];
        this.userState.data = [...this.userState.data, ...newData];
        this.userState.offset += this.userState.limit;
        this.userState.hasMore = res.meta ? this.userState.offset < res.meta.total : newData.length === this.userState.limit;
        this.userState.total = res.meta ? res.meta.total : this.userState.data.length;
      });
  }

  public navigateToUser(user: any) {
    // Preserves whatever section this role-detail page itself is currently
    // highlighting ("Roles" or, if reached via the Banks drill-down, "Banks")
    // so clicking through to a user doesn't jump the sidebar to "Banks"
    // just because the shared UserDetailComponent happens to live there.
    const from = this.route.snapshot.queryParams['from'] ?? (this.bankId ? '/banks' : '/roles');
    if (user.branchId && user.bankId) {
      this.router.navigate(['/banks', user.bankId, 'branches', user.branchId, 'staff', user.id], { queryParams: { from } });
    } else if (user.bankId) {
      this.router.navigate(['/banks', user.bankId, 'users', user.id], { queryParams: { from } });
    } else {
      this.router.navigate(['/users', user.id], { queryParams: { from } });
    }
  }
}
