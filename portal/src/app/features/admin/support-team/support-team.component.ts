import { Component, OnInit, OnDestroy, inject, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpParams } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { Subject } from 'rxjs';
import { takeUntil, finalize, debounceTime, distinctUntilChanged } from 'rxjs/operators';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

import { readListFilters, writeListFilters } from '../../../core/utils/list-filter-sync.util';
import { AddSupportStaffModalComponent } from './add-support-staff-modal.component';
import { LoadingSkeletonComponent } from '../../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { ConfirmModalComponent } from '../../../shared/components/modals/confirm-modal/confirm-modal.component';
import { InfiniteScrollDirective } from '../../../shared/directives/infinite-scroll.directive';
import { RealtimeService } from '../../../core/services/realtime.service';
import { GlobalSettingsService } from '../../../core/services/global-settings.service';
import { ActivatedRoute, Router } from '@angular/router';
import { RecordCountComponent } from '../../../shared/components/ui/record-count/record-count.component';
import { SearchSelectComponent, SearchSelectOption } from '../../../shared/components/ui/search-select/search-select.component';
import { ButtonComponent } from '../../../shared/components/ui/button/button.component';

@Component({
  selector: 'app-support-team',
  standalone: true,
  imports: [
    CommonModule, FormsModule, TranslateModule,
    AddSupportStaffModalComponent, LoadingSkeletonComponent, ConfirmModalComponent, InfiniteScrollDirective, RecordCountComponent, SearchSelectComponent, ButtonComponent,
  ],
  providers: [MessageService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './support-team.component.html',
})
export class SupportTeamComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private msg = inject(MessageService);
  private translate = inject(TranslateService);
  private realtimeService = inject(RealtimeService);
  private globalSettings = inject(GlobalSettingsService);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  readonly cdr = inject(ChangeDetectorRef);
  private destroy$ = new Subject<void>();
  private searchSubject = new Subject<string>();

  state = { data: [] as any[], limit: this.globalSettings.getDefaultPageSize(), offset: 0, hasMore: true, isLoading: false, searchQuery: '', total: 0 };

  statusFilter = '';
  readonly statusFilters = [{ label: 'COMMON.FILTERS.ALL', value: '' }, { label: 'COMMON.ACTIVE', value: 'true' }, { label: 'COMMON.INACTIVE', value: 'false' }];

  get statusSelectOptions(): SearchSelectOption[] {
    return this.statusFilters.map((f) => ({ value: f.value, label: this.translate.instant(f.label) }));
  }

  showAddModal = false;

  pendingStatusToggle: any = null;
  showStatusConfirm = false;
  isTogglingStatus = false;

  pendingDelete: any = null;
  showDeleteConfirm = false;
  isDeleting = false;

  ngOnInit() {
    const qp = readListFilters(this.route);
    if (qp['search']) this.state.searchQuery = qp['search'];
    if (qp['status']) this.statusFilter = qp['status'];

    this.searchSubject.pipe(takeUntil(this.destroy$), debounceTime(500), distinctUntilChanged()).subscribe((query) => {
      this.state.searchQuery = query;
      this.persistFilters();
      this.fetch(false);
    });

    this.fetch(false);

    this.realtimeService.onResource('users')
      .pipe(debounceTime(500), takeUntil(this.destroy$))
      .subscribe(() => this.fetch(false));
  }

  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  private persistFilters() {
    writeListFilters(this.router, this.route, { search: this.state.searchQuery, status: this.statusFilter });
  }

  onSearch(event: Event) { this.searchSubject.next((event.target as HTMLInputElement).value); }

  setStatusFilter(v: string) {
    this.statusFilter = v;
    this.persistFilters();
    this.fetch(false);
  }

  hasActiveFilters(): boolean {
    return !!this.state.searchQuery || !!this.statusFilter;
  }

  clearFilters() {
    this.state.searchQuery = '';
    this.statusFilter = '';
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

    let params = new HttpParams()
      .set('role', 'SUPPORT')
      .set('limit', this.state.limit.toString())
      .set('offset', this.state.offset.toString());
    if (this.state.searchQuery) params = params.set('search', this.state.searchQuery);
    if (this.statusFilter) params = params.set('isActive', this.statusFilter);

    this.http.get<any>('/users', { params })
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

  handleCreated(user: any) {
    this.state.data.unshift(user);
    this.cdr.detectChanges();
  }

  toggleStatus(user: any) {
    this.pendingStatusToggle = user;
    this.showStatusConfirm = true;
  }

  cancelStatusToggle() {
    this.showStatusConfirm = false;
    this.pendingStatusToggle = null;
  }

  confirmStatusToggle() {
    const user = this.pendingStatusToggle;
    if (!user) return;
    this.isTogglingStatus = true;
    this.cdr.detectChanges();
    this.http.patch(`/users/${user.id}/status`, { isActive: !user.isActive })
      .pipe(takeUntil(this.destroy$), finalize(() => {
        this.isTogglingStatus = false;
        this.showStatusConfirm = false;
        this.pendingStatusToggle = null;
        this.cdr.detectChanges();
      }))
      .subscribe({
        next: () => {
          user.isActive = !user.isActive;
          this.msg.add({ severity: 'success', summary: this.translate.instant('SUPPORT_TEAM.TOASTS.UPDATED_TITLE'), detail: `${user.firstName} ${this.translate.instant(user.isActive ? 'SUPPORT_TEAM.TOASTS.ACTIVATED' : 'SUPPORT_TEAM.TOASTS.DEACTIVATED')}.` });
        },
        error: (err) => this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('SUPPORT_TEAM.TOASTS.OPERATION_FAILED') }),
      });
  }

  deleteUser(user: any) {
    this.pendingDelete = user;
    this.showDeleteConfirm = true;
  }

  cancelDelete() {
    this.showDeleteConfirm = false;
    this.pendingDelete = null;
  }

  confirmDelete() {
    const user = this.pendingDelete;
    if (!user) return;
    this.isDeleting = true;
    this.cdr.detectChanges();
    this.http.delete(`/users/${user.id}`)
      .pipe(takeUntil(this.destroy$), finalize(() => {
        this.isDeleting = false;
        this.showDeleteConfirm = false;
        this.pendingDelete = null;
        this.cdr.detectChanges();
      }))
      .subscribe({
        next: () => {
          this.state.data = this.state.data.filter(u => u.id !== user.id);
          this.msg.add({ severity: 'success', summary: this.translate.instant('SUPPORT_TEAM.TOASTS.DELETED_TITLE'), detail: this.translate.instant('SUPPORT_TEAM.TOASTS.DELETED') });
          this.cdr.detectChanges();
        },
        error: (err) => this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('SUPPORT_TEAM.TOASTS.OPERATION_FAILED') }),
      });
  }
}
