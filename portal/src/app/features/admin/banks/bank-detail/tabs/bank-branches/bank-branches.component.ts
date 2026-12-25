import {
  Component,
  OnInit,
  OnDestroy,
  Input,
  inject,
  ChangeDetectorRef,
  ChangeDetectionStrategy,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, ActivatedRoute } from '@angular/router';
import { HttpClient, HttpParams } from '@angular/common/http';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { Subject } from 'rxjs';
import { takeUntil, finalize, debounceTime, distinctUntilChanged } from 'rxjs/operators';
import { readListFilters, writeListFilters } from '../../../../../../core/utils/list-filter-sync.util';
import { AuthService } from '../../../../../auth/auth.service';

// Shared Components
import { ButtonComponent } from '../../../../../../shared/components/ui/button/button.component'; // Ensure path is correct
import { BranchOnboardModalComponent } from '../../../../../../shared/components/modals/branch-onboard-modal/branch-onboard-modal.component';
import { ConfirmModalComponent } from '../../../../../../shared/components/modals/confirm-modal/confirm-modal.component';

// PrimeNG
import { TableModule } from 'primeng/table';
import { HasPermissionDirective } from '../../../../../../shared/directives/has-permission.directive';
import { InfiniteScrollDirective } from '../../../../../../shared/directives/infinite-scroll.directive';
import { RealtimeService } from '../../../../../../core/services/realtime.service';
import { GlobalSettingsService } from '../../../../../../core/services/global-settings.service';
import { DROPDOWN_OPTIONS } from '../../../../../../shared/constants/dropdown-options.constant';
import { RecordCountComponent } from '../../../../../../shared/components/ui/record-count/record-count.component';
import { SearchSelectComponent, SearchSelectOption } from '../../../../../../shared/components/ui/search-select/search-select.component';
import { LifecycleReasonComponent, emptyReason, reasonComplete } from '../../../../../../shared/components/ui/lifecycle-reason/lifecycle-reason.component';
interface TabState {
  data: any[];
  limit: number;
  offset: number;
  hasMore: boolean;
  isLoading: boolean;
  searchQuery: string;
  total: number;
}

@Component({
  selector: 'app-bank-branches',
  standalone: true,
  // 🚀 Replaced ReactiveFormsModule & DialogModule with BranchOnboardModalComponent
  imports: [
    LifecycleReasonComponent,
    CommonModule,
    FormsModule,
    TranslateModule,
    TableModule,
    ButtonComponent,
    BranchOnboardModalComponent,
    ConfirmModalComponent,
    HasPermissionDirective,
    InfiniteScrollDirective,
    RecordCountComponent,
    SearchSelectComponent,
  ],
  templateUrl: './bank-branches.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BankBranchesComponent implements OnInit, OnDestroy {
  @Input() bankId!: string;
  @Input() currentLayout: string = 'standard';

  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private http = inject(HttpClient);
  private messageService = inject(MessageService);
  private cdr = inject(ChangeDetectorRef);
  private realtimeService = inject(RealtimeService);
  private globalSettings = inject(GlobalSettingsService);
  private translate = inject(TranslateService);
  private authService = inject(AuthService);

  private destroy$ = new Subject<void>();
  private searchSubject = new Subject<string>();

  private readonly tiers = DROPDOWN_OPTIONS.TIERS;
  public getTierLabel(val: string): string {
    return this.tiers.find(t => t.value === val)?.label || val;
  }

  /** Suspend/resume is bank-tier-or-platform, not this branch's own staff
   * (mirrors BranchesController.assertBankTierOrPlatform(), now also
   * enforced on the backend's PATCH .../status route) — a Branch Manager
   * holds 'branches:update' too but shouldn't independently toggle their
   * own branch's operational status. */
  public canManageStatus(): boolean {
    const level = this.authService.getUserProfile()?.hierarchyLevel;
    return level === 'L1' || level === 'L2';
  }

  /** Same 3-state read BranchDetailComponent's own activationState getter
   * uses. Matters here specifically because the toggle below can only ever
   * flip an already-activated branch between Active/Suspended — clicking
   * it on a never-activated (PENDING) branch hits BranchesService.
   * updateStatus()'s own guard and just fails with a "never activated"
   * error, so the toggle is hidden entirely for that case (see template)
   * rather than offering an action that's guaranteed to reject. Named
   * `deployState`, not `branchState`, to avoid colliding with this
   * component's existing `branchState` pagination/table-state property. */
  public deployState(branch: any): 'PENDING' | 'ACTIVE' | 'SUSPENDED' {
    if (!branch?.activatedAt) return 'PENDING';
    return branch.isActive ? 'ACTIVE' : 'SUSPENDED';
  }

  // 📊 Table State
  public branchState: TabState = {
    data: [],
    limit: this.globalSettings.getDefaultPageSize(),
    offset: 0,
    hasMore: true,
    isLoading: false,
    searchQuery: '',
    total: 0,
  };

  // 🏢 Modal State
  public showBranchModal = false;

  /** '' = All, else ACTIVE | SUSPENDED | PENDING (not yet deployed). */
  public statusFilter = '';
  public readonly statusFilters = [
    { label: 'COMMON.FILTERS.ALL', value: '' },
    { label: 'BRANCH_DETAIL.HEADER.STATE_ACTIVE', value: 'ACTIVE' },
    { label: 'BRANCH_DETAIL.HEADER.STATE_SUSPENDED', value: 'SUSPENDED' },
    { label: 'BRANCH_DETAIL.HEADER.STATE_PENDING', value: 'PENDING' },
  ];

  /** Summary cards — head office only (branch staff see just their branch). */
  public counts: Record<string, number> | null = null;
  public readonly countCards = [
    { key: 'all', value: '', label: 'BANK_DETAIL.BRANCHES.COUNTS.ALL', icon: 'pi-sitemap', tone: 'bg-primary-50 text-primary-600 dark:bg-primary-900/30 dark:text-primary-300' },
    { key: 'active', value: 'ACTIVE', label: 'BANK_DETAIL.BRANCHES.COUNTS.ACTIVE', icon: 'pi-check-circle', tone: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-300' },
    { key: 'suspended', value: 'SUSPENDED', label: 'BANK_DETAIL.BRANCHES.COUNTS.SUSPENDED', icon: 'pi-pause-circle', tone: 'bg-red-50 text-red-600 dark:bg-red-900/30 dark:text-red-300' },
    { key: 'pending', value: 'PENDING', label: 'BANK_DETAIL.BRANCHES.COUNTS.PENDING', icon: 'pi-hourglass', tone: 'bg-amber-50 text-amber-600 dark:bg-amber-900/30 dark:text-amber-300' },
  ];
  public get isHeadOffice(): boolean {
    const p = this.authService.getUserProfile();
    return !!p && !!p.bankId && !p.branchId;
  }
  public fetchCounts() {
    if (!this.isHeadOffice || !this.bankId) return;
    this.http.get<any>(`/banks/${this.bankId}/branches/counts`).pipe(takeUntil(this.destroy$))
      .subscribe({ next: (r) => { this.counts = r?.data ?? null; this.cdr.markForCheck(); }, error: () => { this.counts = null; } });
  }
  public applyCountCard(value: string) {
    this.branchState.searchQuery = '';
    this.setStatusFilter(value);
  }
  public isCountCardOn(value: string): boolean {
    return !this.branchState.searchQuery && this.statusFilter === value;
  }

  get statusSelectOptions(): SearchSelectOption[] {
    return this.statusFilters.map((f) => ({ value: f.value, label: this.translate.instant(f.label) }));
  }

  ngOnInit() {
    // Restore filters from the URL — survives a detail-page-and-back trip
    // (BackButtonComponent's Location.back() lands on this exact URL) and a
    // hard refresh (they're literally part of the current URL already).
    const qp = readListFilters(this.route);
    if (qp['search']) this.branchState.searchQuery = qp['search'];
    if (qp['status'] && this.statusFilters.some((f) => f.value === qp['status'])) this.statusFilter = qp['status'];

    this.setupSearchDebouncer();
    this.fetchPaginatedBranches();
    this.fetchCounts();

    this.realtimeService.onResource('branches')
      .pipe(debounceTime(500), takeUntil(this.destroy$))
      .subscribe((event) => {
        if (!event.bankId || event.bankId === this.bankId) { this.fetchPaginatedBranches(false); this.fetchCounts(); }
      });
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }

  // 🔍 Pagination & Search
  private setupSearchDebouncer() {
    this.searchSubject
      .pipe(takeUntil(this.destroy$), debounceTime(500), distinctUntilChanged())
      .subscribe((query) => {
        this.branchState.searchQuery = query;
        this.persistFilters();
        this.fetchPaginatedBranches(false); // Fetches data from offset 0
      });
  }

  private persistFilters() {
    writeListFilters(this.router, this.route, { search: this.branchState.searchQuery, status: this.statusFilter });
  }

  public onSearch(event: Event) {
    this.searchSubject.next((event.target as HTMLInputElement).value);
  }

  public setStatusFilter(v: string) {
    this.statusFilter = v;
    this.persistFilters();
    this.fetchPaginatedBranches(false);
  }

  public hasActiveFilters(): boolean {
    return !!this.branchState.searchQuery || !!this.statusFilter;
  }

  public clearFilters() {
    this.branchState.searchQuery = '';
    this.statusFilter = '';
    this.persistFilters();
    this.fetchPaginatedBranches(false);
  }

  public fetchPaginatedBranches(isLoadMore: boolean = false) {
    if (this.branchState.isLoading) return;
    if (isLoadMore && !this.branchState.hasMore) return;

    if (!isLoadMore) {
      this.branchState.offset = 0;
      this.branchState.data = [];
      this.branchState.hasMore = true; 
    }

    this.branchState.isLoading = true;
    this.cdr.markForCheck();

    let params = new HttpParams()
      .set('limit', this.branchState.limit.toString())
      .set('offset', this.branchState.offset.toString());

    if (this.branchState.searchQuery) {
      params = params.set('search', this.branchState.searchQuery);
    }
    if (this.statusFilter) {
      params = params.set('state', this.statusFilter);
    }

    this.http
      .get<any>(`/banks/${this.bankId}/branches`, { params })
      .pipe(
        takeUntil(this.destroy$),
        finalize(() => {
          this.branchState.isLoading = false;
          this.cdr.detectChanges();
        })
      )
      .subscribe({
        next: (res) => {
          const newData = res.data || res || [];
          this.branchState.data = [...this.branchState.data, ...newData];
          this.branchState.offset += this.branchState.limit;
          this.branchState.hasMore = newData.length === this.branchState.limit;
          this.branchState.total = res.total ?? this.branchState.data.length;
        },
        // Platform-scoped viewer with no active support-access grant for
        // this bank — see the identical note in bank-users.component.ts.
        error: (err) => {
          this.branchState.hasMore = false;
          this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('COMMON.TOASTS.OPERATION_FAILED') });
        },
      });
  }

  // 🚀 Modal Controls
  public openCreateBranchModal() {
    this.showBranchModal = true;
  }

  // 🚀 Receives the new branch from the shared modal component
  public handleBranchCreated(newBranch: any) {
    this.branchState.data.unshift(newBranch);
    this.branchState.total += 1;
    this.fetchCounts();
    this.cdr.markForCheck();
  }

  // 🔗 Navigation
  public navigateToBranch(branchId: string) {
    this.router.navigate(['/banks', this.bankId, 'branches', branchId]);
  }

  // 🛑 TOGGLE BRANCH STATUS — asks for confirmation first, same pattern as delete.
  public pendingStatusToggle: any = null;
  public showStatusConfirm = false;
  public statusReason = emptyReason();
  public statusReasonError = false;
  public isTogglingStatus = false;

  public toggleBranchStatus(branch: any, event: Event) {
    event.stopPropagation(); // Prevent row click
    if (branch.isUpdatingStatus) return;
    this.statusReason = emptyReason();
    this.statusReasonError = false;
    this.pendingStatusToggle = branch;
    this.showStatusConfirm = true;
  }

  public cancelStatusToggle() {
    this.showStatusConfirm = false;
    this.pendingStatusToggle = null;
  }

  public confirmStatusToggle() {
    const branch = this.pendingStatusToggle;
    if (!branch) return;
    const newStatus = !branch.isActive;
    if (!newStatus && !reasonComplete(this.statusReason)) {
      this.statusReasonError = true;
      this.cdr.detectChanges();
      return;
    }
    branch.isUpdatingStatus = true;
    this.isTogglingStatus = true;

    this.http.patch(`/banks/${this.bankId}/branches/${branch.id}/status`, newStatus ? { isActive: true } : { isActive: false, ...this.statusReason })
      .pipe(
        takeUntil(this.destroy$),
        finalize(() => {
          branch.isUpdatingStatus = false;
          this.isTogglingStatus = false;
          this.showStatusConfirm = false;
          this.pendingStatusToggle = null;
          this.cdr.detectChanges();
        })
      )
      .subscribe({
        next: (res: any) => {
          branch.isActive = newStatus;
          this.fetchCounts();
          this.messageService.add({
            severity: 'success',
            summary: this.translate.instant('COMMON.TOAST.UPDATED'),
            detail: res.message || this.translate.instant('COMMON.TOAST.UPDATED')
          });
        },
        error: (err) => {
          this.messageService.add({
            severity: 'error',
            summary: this.translate.instant('COMMON.TOAST.FAILED'),
            detail: err.error?.message || this.translate.instant('COMMON.TOASTS.OPERATION_FAILED')
          });
        }
      });
  }
}