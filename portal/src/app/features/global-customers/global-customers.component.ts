import {
  Component, OnInit, OnDestroy, inject, ChangeDetectorRef, ChangeDetectionStrategy,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, ActivatedRoute, RouterModule } from '@angular/router';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Subject } from 'rxjs';
import { takeUntil, finalize, debounceTime, distinctUntilChanged } from 'rxjs/operators';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { AuthService } from '../auth/auth.service';
import { RealtimeService } from '../../core/services/realtime.service';
import { GlobalSettingsService } from '../../core/services/global-settings.service';
import { readListFilters, writeListFilters } from '../../core/utils/list-filter-sync.util';
import { InfiniteScrollDirective } from '../../shared/directives/infinite-scroll.directive';
import { LoadingSkeletonComponent } from '../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { BankFilterComponent } from '../../shared/components/ui/bank-filter/bank-filter.component';
import { BranchFilterComponent } from '../../shared/components/ui/branch-filter/branch-filter.component';
import { RecordCountComponent } from '../../shared/components/ui/record-count/record-count.component';
import { ReferenceListService, DropdownOption } from '../../core/services/reference-list.service';
import { SearchSelectComponent, SearchSelectOption } from '../../shared/components/ui/search-select/search-select.component';
import { LocalizedNamePipe } from '../../shared/pipes/localized-name.pipe';
import { DROPDOWN_OPTIONS } from '../../shared/constants/dropdown-options.constant';
import { CustomerCountCardsComponent, CustomerCardFilter, CustomerCounts } from '../../shared/components/customers/customer-count-cards/customer-count-cards.component';

const KYC_STATUS_FILTERS: { value: string; label: string }[] = [
  { value: '', label: 'COMMON.FILTERS.ALL' },
  { value: 'VERIFIED', label: 'DROPDOWN_VALUES.KYC.VERIFIED' },
  { value: 'PENDING', label: 'DROPDOWN_VALUES.KYC.PENDING' },
  { value: 'REJECTED', label: 'DROPDOWN_VALUES.KYC.REJECTED' },
  { value: 'EXPIRED', label: 'DROPDOWN_VALUES.KYC.EXPIRED' },
];

/**
 * Cross-bank Customers view — backs the "Customers" sidebar item for
 * platform (Platform Owner, sees every bank, filterable down to one) and bank
 * (Bank Admin, always scoped to their own bank across every branch) viewers.
 * Branch-scoped users never reach this: they use /branch/customers instead,
 * and the backend's /customers endpoint outright refuses a branch-scoped caller.
 */
@Component({
  selector: 'app-global-customers',
  standalone: true,
  imports: [LocalizedNamePipe, CommonModule, FormsModule, TranslateModule, RouterModule, InfiniteScrollDirective, LoadingSkeletonComponent, BankFilterComponent, BranchFilterComponent, RecordCountComponent, SearchSelectComponent, CustomerCountCardsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './global-customers.component.html',
})
export class GlobalCustomersComponent implements OnInit, OnDestroy {
  /** A stored title code ('Mr.') shown in the reader's language. */
  public titleLabel(code: string | null | undefined): string {
    if (!code) return '';
    const opt = DROPDOWN_OPTIONS.TITLES.find((t) => t.value === code);
    return (opt ? this.translate.instant(opt.label) : code) + ' ';
  }

  private authService = inject(AuthService);
  private http = inject(HttpClient);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private translate = inject(TranslateService);
  private globalSettings = inject(GlobalSettingsService);
  private referenceListSvc = inject(ReferenceListService);
  private realtimeService = inject(RealtimeService);
  readonly cdr = inject(ChangeDetectorRef);
  private destroy$ = new Subject<void>();
  private searchSubject = new Subject<string>();

  categoryOptions: DropdownOption[] = [];
  categoryLabel(cat: string | null | undefined): string {
    return this.categoryOptions.find(c => c.value === (cat || 'PUBLIC'))?.label ?? (cat || 'PUBLIC');
  }

  isPlatformViewer = false;
  myBankId: string | null = null;
  myBankName = '';
  selectedBankId: string | null = null;
  selectedBranchId: string | null = null;
  kycStatus = '';
  readonly kycStatusFilters = KYC_STATUS_FILTERS;

  get kycStatusSelectOptions(): SearchSelectOption[] {
    return this.kycStatusFilters.map((f) => ({ value: f.value, label: this.translate.instant(f.label) }));
  }

  // Customer active/inactive — a separate axis from KYC status.
  statusFilter = '';
  readonly statusFilters = [
    { label: 'COMMON.FILTERS.ALL_STATUS', value: '' }, { label: 'COMMON.ACTIVE', value: 'true' }, { label: 'COMMON.INACTIVE', value: 'false' },
  ];

  get statusSelectOptions(): SearchSelectOption[] {
    return this.statusFilters.map((f) => ({ value: f.value, label: this.translate.instant(f.label) }));
  }

  /** Bank scope the branch filter searches within — a platform viewer must
   * pick a bank first (BankFilterComponent), a bank viewer is always
   * implicitly scoped to their own. */
  branchFilterBankId(): string | null {
    return this.isPlatformViewer ? this.selectedBankId : this.myBankId;
  }

  state = { data: [] as any[], limit: this.globalSettings.getDefaultPageSize(), offset: 0, hasMore: true, isLoading: false, searchQuery: '', total: 0 };

  /** Card counts for head office (whole bank, or the picked branch). Not for the platform. */
  counts: CustomerCounts | null = null;
  flag = '';

  private fetchCounts() {
    if (this.isPlatformViewer) return;
    let params = new HttpParams();
    if (this.selectedBranchId) params = params.set('branchId', this.selectedBranchId);
    this.http.get<any>('/customers/counts', { params }).pipe(takeUntil(this.destroy$))
      .subscribe({ next: (r) => { this.counts = r?.data ?? null; this.cdr.markForCheck(); }, error: () => { this.counts = null; } });
  }

  get cardState() { return { status: this.statusFilter, kyc: this.kycStatus, flag: this.flag, search: this.state.searchQuery }; }

  applyCard(f: CustomerCardFilter) {
    this.state.searchQuery = '';
    this.statusFilter = f.status;
    this.kycStatus = f.kyc;
    this.flag = f.flag;
    this.persistFilters();
    this.fetch(false);
  }

  subtitleText(): string {
    if (this.isPlatformViewer) return this.translate.instant('GLOBAL_CUSTOMERS.SUBTITLE_PLATFORM');
    return this.translate.instant('GLOBAL_CUSTOMERS.SUBTITLE_BANK', { bank: this.myBankName || this.translate.instant('GLOBAL_CUSTOMERS.YOUR_BANK_FALLBACK') });
  }

  ngOnInit() {
    const profile = this.authService.getUserProfile();
    this.isPlatformViewer = !profile?.bankId;
    this.myBankId = profile?.bankId ?? null;

    // Restore filters from the URL — survives a detail-page-and-back trip
    // (BackButtonComponent's Location.back() lands on this exact URL) and a
    // hard refresh (they're literally part of the current URL already).
    const qp = readListFilters(this.route);
    if (qp['search']) this.state.searchQuery = qp['search'];
    if (qp['bankId']) this.selectedBankId = qp['bankId'];
    if (qp['branchId']) this.selectedBranchId = qp['branchId'];
    if (qp['kycStatus']) this.kycStatus = qp['kycStatus'];
    if (qp['status']) this.statusFilter = qp['status'];
    if (qp['flag']) this.flag = qp['flag'];

    this.searchSubject.pipe(takeUntil(this.destroy$), debounceTime(400), distinctUntilChanged()).subscribe((q) => {
      this.state.searchQuery = q;
      this.persistFilters();
      this.fetch(false);
    });

    this.fetch(false);
    this.fetchCounts();
    this.referenceListSvc.options('CUSTOMER_CATEGORY').pipe(takeUntil(this.destroy$)).subscribe((opts) => { this.categoryOptions = opts; this.cdr.markForCheck(); });

    this.realtimeService.onResource('customers')
      .pipe(debounceTime(500), takeUntil(this.destroy$))
      .subscribe((event) => {
        const bankId = this.isPlatformViewer ? this.selectedBankId : this.myBankId;
        if (!bankId || !event.bankId || event.bankId === bankId) { this.fetch(false); this.fetchCounts(); }
      });
  }
  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  private persistFilters() {
    writeListFilters(this.router, this.route, {
      search: this.state.searchQuery,
      bankId: this.selectedBankId,
      branchId: this.selectedBranchId,
      kycStatus: this.kycStatus,
      status: this.statusFilter,
      flag: this.flag,
    });
  }

  onSearch(event: Event) { this.searchSubject.next((event.target as HTMLInputElement).value); }
  onBankFilterChange(bankId: string | null) {
    this.selectedBankId = bankId;
    this.selectedBranchId = null; // a new bank invalidates whatever branch was picked under the old one
    this.persistFilters();
    this.fetch(false);
  }
  onBranchFilterChange(branchId: string | null) { this.selectedBranchId = branchId; this.persistFilters(); this.fetch(false); this.fetchCounts(); }
  setKycStatusFilter(v: string) { this.kycStatus = v; this.persistFilters(); this.fetch(false); }
  setStatusFilter(v: string) { this.statusFilter = v; this.persistFilters(); this.fetch(false); }

  hasActiveFilters(): boolean {
    return !!this.state.searchQuery || !!this.selectedBankId || !!this.selectedBranchId || !!this.kycStatus || !!this.statusFilter || !!this.flag;
  }

  clearFilters() {
    this.state.searchQuery = '';
    this.selectedBankId = null;
    this.selectedBranchId = null;
    this.kycStatus = '';
    this.statusFilter = '';
    this.flag = '';
    this.persistFilters();
    this.fetch(false);
    this.fetchCounts();
  }

  fetch(isLoadMore: boolean) {
    if (this.state.isLoading || (isLoadMore && !this.state.hasMore)) return;

    if (!isLoadMore) {
      this.state.offset = 0;
      this.state.data = [];
      this.state.hasMore = true;
    }

    this.state.isLoading = true;
    this.cdr.markForCheck();

    let params = new HttpParams().set('limit', this.state.limit.toString()).set('offset', this.state.offset.toString());
    if (this.state.searchQuery) params = params.set('search', this.state.searchQuery);
    if (this.selectedBankId) params = params.set('bankId', this.selectedBankId);
    if (this.selectedBranchId) params = params.set('branchId', this.selectedBranchId);
    if (this.kycStatus) params = params.set('kycStatus', this.kycStatus);
    if (this.statusFilter) params = params.set('isActive', this.statusFilter);
    if (this.flag) params = params.set('flag', this.flag);

    this.http.get<any>('/customers', { params })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.state.isLoading = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => {
          const data = r.data ?? r ?? [];
          this.state.data = [...this.state.data, ...data];
          this.state.offset += data.length;
          this.state.hasMore = r.meta ? r.meta.hasMore : data.length === this.state.limit;
          this.state.total = r.meta ? r.meta.total : this.state.data.length;
          if (!this.isPlatformViewer && data[0]?.bank?.name) this.myBankName = data[0].bank.name;
          this.cdr.detectChanges();
        },
        error: () => this.cdr.detectChanges(),
      });
  }

  navigate(c: any) {
    // Keeps the sidebar on "Customers" instead of jumping to "Banks" — the
    // target route only lives under /banks/... for routing reasons.
    this.router.navigate(['/banks', c.bankId, 'branches', c.branchId, 'customers', c.id], { queryParams: { from: '/customers' } });
  }

  bankLink(c: any): any[] | null {
    return c.bankId ? ['/banks', c.bankId] : null;
  }

  branchLink(c: any): any[] | null {
    return c.bankId && c.branchId ? ['/banks', c.bankId, 'branches', c.branchId] : null;
  }
}
